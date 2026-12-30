"""
Sincronizador Nível de Serviço 1P — Tableau Server (bi.luizalabs.com) -> Cloudflare R2 (ns-1p-tableau/)

Credenciais (SOMENTE via variáveis de ambiente ou arquivo .env local/servidor — NUNCA hardcode no código!):
  TABLEAU_SERVER_URL=https://bi.luizalabs.com
  TABLEAU_SITE_URL=rede
  TABLEAU_USER=<usuario>
  TABLEAU_PASS=<senha>
"""

import argparse
import csv
import io
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
import urllib3

urllib3.disable_warnings()

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

import sync_pcp_api as pcp_sync  # reutiliza load_dotenv_file + upload_storage_json (R2/Supabase)

# =============================================================================
# NS 1P ECLUSA TABLEAU (Workbook NS_CD -> ns-eclusa-tableau/manifest.json)
# Embutido aqui para o arquivo sync_tableau_ns1p.py funcionar 100% sozinho!
# =============================================================================
ECLUSA_STORAGE_PREFIX = "ns-eclusa-tableau"
ECLUSA_SYNC_CMD_KEY = "tableau_ns_eclusa_sync_command"
ECLUSA_WORKBOOK_CONTENT_URL = "NS_CD"


def _eclusa_update_sync_status(payload: dict):
    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        val_str = json.dumps({**payload, "updated_at": now_iso}, ensure_ascii=False)
        d1_url = _d1_api_url()
        if d1_url:
            requests.post(
                d1_url,
                json={
                    "op": "upsert",
                    "table": "performance_metrics",
                    "onConflict": "cell_key",
                    "values": {"cell_key": ECLUSA_SYNC_CMD_KEY, "value": val_str, "updated_at": now_iso},
                },
                headers={"Content-Type": "application/json"},
                verify=False,
                timeout=10,
            )
            return
        sb_url, sb_key = _get_supabase_cfg()
        body = {
            "cell_key": ECLUSA_SYNC_CMD_KEY,
            "value": val_str,
            "updated_at": now_iso,
        }
        requests.post(
            f"{sb_url}/rest/v1/performance_metrics?on_conflict=cell_key",
            json=body,
            headers={
                "apikey": sb_key,
                "Authorization": f"Bearer {sb_key}",
                "Content-Type": "application/json",
                "Prefer": "resolution=merge-duplicates,return=minimal",
            },
            verify=False,
            timeout=10,
        )
    except Exception:
        pass


def _eclusa_poll_command():
    try:
        d1_url = _d1_api_url()
        if d1_url:
            r = requests.post(
                d1_url,
                json={
                    "op": "select",
                    "table": "performance_metrics",
                    "select": "value",
                    "filters": [{"col": "cell_key", "op": "eq", "val": ECLUSA_SYNC_CMD_KEY}],
                    "maybeSingle": True,
                },
                headers={"Content-Type": "application/json"},
                verify=False,
                timeout=10,
            )
            if r.status_code != 200:
                return None
            row = (r.json() or {}).get("data")
            if not row or not row.get("value"):
                return None
            return json.loads(row["value"])
        sb_url, sb_key = _get_supabase_cfg()
        r = requests.get(
            f"{sb_url}/rest/v1/performance_metrics?select=value&cell_key=eq.{ECLUSA_SYNC_CMD_KEY}",
            headers={"apikey": sb_key, "Authorization": f"Bearer {sb_key}"},
            verify=False,
            timeout=10,
        )
        if r.status_code != 200:
            return None
        rows = r.json()
        if not rows or not rows[0].get("value"):
            return None
        return json.loads(rows[0]["value"])
    except Exception:
        return None


def _parse_num_br(val: str) -> float:
    s = str(val or "").strip().replace("%", "").strip()
    if not s:
        return 0.0
    if "." in s and "," in s:
        s = s.replace(".", "").replace(",", ".")
    elif "," in s:
        s = s.replace(",", ".")
    elif re.match(r"^\d{1,3}(\.\d{3})+$", s):
        s = s.replace(".", "")
    try:
        return float(s)
    except ValueError:
        return 0.0


def _norm_key(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "").strip().lower())


def _eclusa_find_workbook_views(server: str, site_id: str, hdrs: dict):
    json_hdrs = {**hdrs, "Accept": "application/json"}
    page = 1
    while page <= 20:
        r = requests.get(
            f"{server}/api/{TABLEAU_API_VERSION}/sites/{site_id}/workbooks?pageSize=100&pageNumber={page}",
            headers=json_hdrs,
            verify=False,
            timeout=30,
        )
        if r.status_code != 200:
            break
        data = r.json()
        wbs = (data.get("workbooks") or {}).get("workbook") or []
        for wb in wbs:
            cu = str(wb.get("contentUrl") or "").strip().lower()
            nm = str(wb.get("name") or "").strip().lower()
            if cu == ECLUSA_WORKBOOK_CONTENT_URL.lower() or ("ns saida cd" in nm and "1p" in nm):
                wb_id = wb["id"]
                rv = requests.get(
                    f"{server}/api/{TABLEAU_API_VERSION}/sites/{site_id}/workbooks/{wb_id}/views",
                    headers=json_hdrs,
                    verify=False,
                    timeout=30,
                )
                views = ((rv.json().get("views") or {}).get("view") or []) if rv.status_code == 200 else []
                return wb, views
        pag = data.get("pagination") or {}
        if page * int(pag.get("pageSize", 100)) >= int(pag.get("totalAvailable", 0)):
            break
        page += 1
    return None, []


def _eclusa_fetch_view_csv(server: str, site_id: str, view_id: str, hdrs: dict, params=None):
    url = f"{server}/api/{TABLEAU_API_VERSION}/sites/{site_id}/views/{view_id}/data"
    r = requests.get(url, headers=hdrs, params=params or {}, verify=False, timeout=90)
    if r.status_code != 200:
        return [], []
    text = _decode_csv_bytes(r.content)
    reader = csv.reader(io.StringIO(text))
    headers = next(reader, [])
    rows = [row for row in reader if row and any(str(c).strip() for c in row)]
    return headers, rows


def _eclusa_extract_pct(headers_norm: list, row: list):
    for i, h in enumerate(headers_norm):
        if ("%ns" in h or "ns cd" in h or "ns_cd" in h or "measure values" in h) and i < len(row):
            v = _parse_num_br(row[i])
            if 0 < v <= 1.0:
                return round(v * 100.0, 2)
            if 1.0 < v <= 100.0:
                return round(v, 2)
    return None


def _eclusa_extract_qtd(headers_norm: list, row: list) -> int:
    for i, h in enumerate(headers_norm):
        if ("qtd" in h or "ped" in h) and "%" not in h and i < len(row):
            v = _parse_num_br(row[i])
            if v > 0:
                return int(round(v))
    return 0


def sync_tableau_ns_eclusa(debug_views: bool = False) -> dict:
    t0 = time.time()
    pcp_sync.load_dotenv_file()

    server = (os.environ.get("TABLEAU_SERVER_URL") or "https://bi.luizalabs.com").rstrip("/")
    site_content_url = (os.environ.get("TABLEAU_SITE_URL") or "rede").strip()
    username = (os.environ.get("TABLEAU_USER") or "").strip()
    password = (os.environ.get("TABLEAU_PASS") or "").strip()

    if not username or not password:
        msg = "Credenciais Tableau não configuradas (TABLEAU_USER / TABLEAU_PASS no .env)."
        print(f"[NS ECLUSA TABLEAU ERRO] {msg}", flush=True)
        _eclusa_update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": msg})
        return {"success": False, "error": msg}

    print(f"[NS ECLUSA TABLEAU] Conectando em {server} (site='{site_content_url}')...", flush=True)
    _eclusa_update_sync_status({"status": "running", "step": "Conectando ao Tableau (NS_CD)...", "progress": 10})

    r = requests.post(
        f"{server}/api/{TABLEAU_API_VERSION}/auth/signin",
        json={
            "credentials": {
                "name": username,
                "password": password,
                "site": {"contentUrl": site_content_url},
            }
        },
        headers={"Accept": "application/json", "Content-Type": "application/json"},
        verify=False,
        timeout=25,
    )
    if r.status_code != 200:
        msg = f"Falha na autenticação Tableau (HTTP {r.status_code})."
        print(f"[NS ECLUSA TABLEAU ERRO] {msg}", flush=True)
        _eclusa_update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": msg})
        return {"success": False, "error": msg}

    creds = r.json()["credentials"]
    tok = creds["token"]
    site_id = creds["site"]["id"]
    hdrs = {"X-Tableau-Auth": tok}

    try:
        wb, views = _eclusa_find_workbook_views(server, site_id, hdrs)
        if not wb:
            msg = "Workbook 'NS_CD' (Pós Venda - NS Saida CD - 1P + 3P Full) não encontrado para este usuário."
            print(f"[NS ECLUSA TABLEAU ERRO] {msg}", flush=True)
            _eclusa_update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": msg})
            return {"success": False, "error": msg}

        print(f"[NS ECLUSA TABLEAU] Workbook: {wb.get('name')} ({len(views)} views)", flush=True)
        if debug_views:
            for v in views:
                print(f"  - view: '{v.get('name')}' | contentUrl='{v.get('contentUrl')}' | id={v.get('id')}", flush=True)

        _eclusa_update_sync_status({"status": "running", "step": "Baixando dados de Modal e NS Saída CD...", "progress": 35})

        modal_view = None
        daily_view = None
        main_view = None
        for v in views:
            nm = _norm_key(v.get("name"))
            cu = _norm_key(v.get("contentUrl"))
            if "modal" in nm or "modal" in cu:
                modal_view = v
            if "dia a dia" in nm or "saida eclusa" in nm or "dia" in cu:
                daily_view = v
            if "nivelservicocd" in cu or nm == "nivel serviço cd" or nm == "nivel servico cd":
                main_view = v

        target_views = [v for v in [modal_view, main_view, daily_view] if v]
        seen_vids = {v["id"] for v in target_views}
        for v in views:
            if v["id"] not in seen_vids:
                target_views.append(v)
                seen_vids.add(v["id"])

        filter_params_994 = {
            "vf_CD Faturamento (grupo)": "994",
            "vf_CD_FAT": "994",
            "vf_tipo_malha (grupo)": "1P CD",
            "vf_ECC": "Normal",
            "vf_Mes_Vigente": "Mês Vigente",
        }

        def _extract_994_ns_cd(headers_norm: list, rows_list: list):
            for rw in rows_list:
                if "994" in " ".join(str(c) for c in rw[:2]):
                    pct = _eclusa_extract_pct(headers_norm, rw)
                    if pct is not None:
                        return pct
            return None

        modais_result = {}
        total_pedidos = 0
        total_ns_pct = None
        daily_rows = []
        source_updated_at = ""
        debug_info = []

        for v in target_views:
            vid = v["id"]
            vname = v.get("name", "")
            headers, rows = _eclusa_fetch_view_csv(server, site_id, vid, hdrs, params=filter_params_994)
            if not rows:
                headers, rows = _eclusa_fetch_view_csv(server, site_id, vid, hdrs)
            h_norm = [_norm_key(h) for h in headers]
            debug_info.append({"view": vname, "id": vid, "headers": headers[:15], "row_count": len(rows)})
            print(f"[NS ECLUSA TABLEAU] View '{vname}': {len(rows)} linhas | colunas={headers[:8]}", flush=True)
            if not rows:
                continue

            for i, h in enumerate(h_norm):
                if "atualiza" in h and i < len(rows[0]) and str(rows[0][i]).strip():
                    source_updated_at = str(rows[0][i]).strip()

            for row in rows:
                joined_up = " ".join(str(c).upper() for c in row)
                for modal_key in ("MICRO", "COURIER", "RODO"):
                    if re.search(rf"\b{modal_key}\b", joined_up):
                        if "3P" in joined_up and "1P" not in joined_up:
                            continue
                        pct = _eclusa_extract_pct(h_norm, row)
                        qtd = _eclusa_extract_qtd(h_norm, row)
                        if pct is not None or qtd > 0:
                            prev = modais_result.get(modal_key)
                            if not prev or qtd >= prev.get("qtd", 0):
                                modais_result[modal_key] = {
                                    "modal": modal_key,
                                    "qtd": qtd,
                                    "ns_pct": pct if pct is not None else (prev["ns_pct"] if prev else 0.0),
                                }

                if ("994" in joined_up or "TOTAL" in joined_up) and not any(m in joined_up for m in ("MICRO", "COURIER", "RODO")):
                    pct = _eclusa_extract_pct(h_norm, row)
                    qtd = _eclusa_extract_qtd(h_norm, row)
                    if pct is not None and total_ns_pct is None:
                        total_ns_pct = pct
                    if qtd > total_pedidos:
                        total_pedidos = qtd

            dt_idx = next((i for i, h in enumerate(h_norm) if "dt_eclusa" in h or "data" in h or "dt_" in h), None)
            if dt_idx is not None and not daily_rows:
                tmp_daily = []
                for row in rows:
                    if dt_idx >= len(row):
                        continue
                    dt_val = str(row[dt_idx]).strip()
                    if not re.match(r"^\d{2}/\d{2}", dt_val) and not re.match(r"^\d{4}-\d{2}-\d{2}", dt_val):
                        continue
                    pct = _eclusa_extract_pct(h_norm, row)
                    qtd = _eclusa_extract_qtd(h_norm, row)
                    if pct is not None:
                        tmp_daily.append({"data": dt_val, "ns_pct": pct, "qtd": qtd})
                if tmp_daily:
                    daily_rows = sorted(tmp_daily, key=lambda x: x["data"])

        # Se algum modal (MICRO/COURIER/RODO) não apareceu diretamente em nenhuma view CSV,
        # consulta a view principal aplicando o filtro vf_Modal Transp na API do Tableau!
        if main_view and len(modais_result) < 3:
            _eclusa_update_sync_status({"status": "running", "step": "Consultando NS por modal (MICRO / COURIER / RODO)...", "progress": 60})
            for modal_key in ("MICRO", "COURIER", "RODO"):
                if modal_key in modais_result and modais_result[modal_key].get("ns_pct", 0) > 0:
                    continue
                m_params = {**filter_params_994, "vf_Modal Transp": modal_key}
                mh, mrows = _eclusa_fetch_view_csv(server, site_id, main_view["id"], hdrs, params=m_params)
                if mrows:
                    mh_norm = [_norm_key(h) for h in mh]
                    mpct = _extract_994_ns_cd(mh_norm, mrows)
                    mqtd = 0
                    for mr in mrows:
                        if "994" in " ".join(str(c) for c in mr[:2]):
                            mqtd = max(mqtd, _eclusa_extract_qtd(mh_norm, mr))
                    if mpct is not None:
                        modais_result[modal_key] = {
                            "modal": modal_key,
                            "qtd": mqtd,
                            "ns_pct": mpct,
                        }
                        print(f"[NS ECLUSA TABLEAU] Modal {modal_key} (filtro direto): {mpct:.2f}% ({mqtd} ped)", flush=True)

        modais_list = [modais_result[k] for k in ("MICRO", "COURIER", "RODO") if k in modais_result]
        if modais_list:
            sum_qtd = sum(m["qtd"] for m in modais_list)
            if sum_qtd > 0:
                if total_pedidos == 0:
                    total_pedidos = sum_qtd
                if total_ns_pct is None:
                    weighted = sum((m["ns_pct"] or 0.0) * (m["qtd"] or 0) for m in modais_list)
                    total_ns_pct = round(weighted / sum_qtd, 2)

        now_iso = datetime.now(timezone.utc).isoformat()
        latest_date = daily_rows[-1]["data"] if daily_rows else datetime.now().strftime("%d/%m/%Y")
        daily_ns_pct = daily_rows[-1]["ns_pct"] if daily_rows else total_ns_pct

        manifest = {
            "updated_at": now_iso,
            "source_updated_at": source_updated_at or latest_date,
            "workbook": wb.get("name") or ECLUSA_WORKBOOK_CONTENT_URL,
            "cd": "994",
            "total_pedidos": total_pedidos,
            "ns_pct": total_ns_pct if total_ns_pct is not None else 0.0,
            "diario_data": latest_date,
            "diario_ns_pct": daily_ns_pct if daily_ns_pct is not None else 0.0,
            "modais": modais_list,
            "daily": daily_rows,
            "views_debug": debug_info,
        }

        _eclusa_update_sync_status({"status": "running", "step": "Publicando snapshot no Cloudflare R2...", "progress": 80})
        ok = pcp_sync.upload_storage_json("manifest.json", manifest, bucket_name=ECLUSA_STORAGE_PREFIX)
        if not ok:
            msg = "Falha ao enviar ns-eclusa-tableau/manifest.json para o R2."
            print(f"[NS ECLUSA TABLEAU ERRO] {msg}", flush=True)
            _eclusa_update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": msg})
            return {"success": False, "error": msg}

        elapsed = round(time.time() - t0, 1)
        msg = (
            f"NS 1P Eclusa atualizado: {manifest['ns_pct']:.2f}% "
            f"({total_pedidos:,} pedidos | {len(modais_list)} modais) em {elapsed}s."
        )
        print(f"[NS ECLUSA TABLEAU] {msg}", flush=True)
        _eclusa_update_sync_status({"status": "success", "step": "Concluído", "progress": 100, "message": msg})
        return {"success": True, **manifest}
    finally:
        try:
            requests.post(f"{server}/api/{TABLEAU_API_VERSION}/auth/signout", headers=hdrs, verify=False, timeout=10)
        except Exception:
            pass

TABLEAU_API_VERSION = "3.19"
STORAGE_PREFIX = "ns-1p-tableau"
VIEW_ID_TABELA_V2 = "336016b6-3f2d-4237-9649-6abd33ba8c90"  # Tabela NS Magalu 1P v2
VIEW_ID_NS_DIARIO = "56bbff30-579e-4bfb-a7ae-d72de2ef8d6c"  # NS Diário (data máx. atualização)
CHUNK_SIZE = 20000
SYNC_CMD_KEY = "tableau_ns1p_sync_command"


def _get_supabase_cfg():
    url = (os.environ.get("VITE_SUPABASE_URL") or "https://lihxhfcduoaftsvxhsio.supabase.co").rstrip("/")
    key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or os.environ.get("VITE_SUPABASE_ANON_KEY")
        or "sb_publishable_5nov7U2W5WelFQnB_c8vJQ_4D8gI4Sh"
    )
    return url, key


def _d1_api_url() -> str:
    return (os.environ.get("D1_API_URL") or "https://magalog-cds.pages.dev/api/db/rest").strip().rstrip("/")


def _update_sync_status(payload: dict):
    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        val_str = json.dumps({**payload, "updated_at": now_iso}, ensure_ascii=False)
        d1_url = _d1_api_url()
        if d1_url:
            requests.post(
                d1_url,
                json={
                    "op": "upsert",
                    "table": "performance_metrics",
                    "onConflict": "cell_key",
                    "values": {"cell_key": SYNC_CMD_KEY, "value": val_str, "updated_at": now_iso},
                },
                headers={"Content-Type": "application/json"},
                verify=False,
                timeout=10,
            )
            return
        sb_url, sb_key = _get_supabase_cfg()
        body = {
            "cell_key": SYNC_CMD_KEY,
            "value": val_str,
            "updated_at": now_iso,
        }
        requests.post(
            f"{sb_url}/rest/v1/performance_metrics?on_conflict=cell_key",
            json=body,
            headers={
                "apikey": sb_key,
                "Authorization": f"Bearer {sb_key}",
                "Content-Type": "application/json",
                "Prefer": "resolution=merge-duplicates,return=minimal",
            },
            verify=False,
            timeout=10,
        )
    except Exception:
        pass


def _poll_command():
    try:
        d1_url = _d1_api_url()
        if d1_url:
            r = requests.post(
                d1_url,
                json={
                    "op": "select",
                    "table": "performance_metrics",
                    "select": "value",
                    "filters": [{"col": "cell_key", "op": "eq", "val": SYNC_CMD_KEY}],
                    "maybeSingle": True,
                },
                headers={"Content-Type": "application/json"},
                verify=False,
                timeout=10,
            )
            if r.status_code != 200:
                return None
            row = (r.json() or {}).get("data")
            if not row or not row.get("value"):
                return None
            return json.loads(row["value"])
        sb_url, sb_key = _get_supabase_cfg()
        r = requests.get(
            f"{sb_url}/rest/v1/performance_metrics?select=value&cell_key=eq.{SYNC_CMD_KEY}",
            headers={"apikey": sb_key, "Authorization": f"Bearer {sb_key}"},
            verify=False,
            timeout=10,
        )
        if r.status_code != 200:
            return None
        rows = r.json()
        if not rows or not rows[0].get("value"):
            return None
        return json.loads(rows[0]["value"])
    except Exception:
        return None


def _decode_csv_bytes(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "latin-1"):
        try:
            text = raw.decode(enc)
            # Detecta mojibake típico de UTF-8 lido como Latin-1
            if "Ã" in text and enc == "latin-1":
                continue
            return text
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def _parse_int(val: str) -> int:
    s = str(val or "").strip().replace(".", "").replace(",", "")
    if not s:
        return 0
    try:
        return int(float(s))
    except ValueError:
        return 0


def sync_tableau_ns1p() -> dict:
    t0 = time.time()
    pcp_sync.load_dotenv_file()

    server = (os.environ.get("TABLEAU_SERVER_URL") or "https://bi.luizalabs.com").rstrip("/")
    site_content_url = (os.environ.get("TABLEAU_SITE_URL") or "rede").strip()
    username = (os.environ.get("TABLEAU_USER") or "").strip()
    password = (os.environ.get("TABLEAU_PASS") or "").strip()

    if not username or not password:
        msg = (
            "Credenciais Tableau não configuradas. "
            f"Defina TABLEAU_USER e TABLEAU_PASS no arquivo .env em '{BASE_DIR / '.env'}' "
            "ou nas variáveis de ambiente."
        )
        print(f"[TABLEAU NS1P ERRO] {msg}", flush=True)
        return {"success": False, "error": msg}

    signin_url = f"{server}/api/{TABLEAU_API_VERSION}/auth/signin"
    payload = {
        "credentials": {
            "name": username,
            "password": password,
            "site": {"contentUrl": site_content_url},
        }
    }

    print(f"[TABLEAU NS1P] Conectando em {server} (site='{site_content_url}')...", flush=True)
    _update_sync_status({"status": "running", "step": "Conectando ao Tableau (bi.luizalabs.com)...", "progress": 10})
    r = requests.post(
        signin_url,
        json=payload,
        headers={"Accept": "application/json", "Content-Type": "application/json"},
        verify=False,
        timeout=25,
    )
    if r.status_code != 200:
        msg = f"Falha na autenticação Tableau (HTTP {r.status_code})."
        print(f"[TABLEAU NS1P ERRO] {msg}", flush=True)
        _update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": msg})
        return {"success": False, "error": msg}

    creds = r.json()["credentials"]
    tok = creds["token"]
    site_id = creds["site"]["id"]
    hdrs = {"X-Tableau-Auth": tok}

    try:
        # 1) Data máxima de atualização do painel (NS Diário)
        source_updated_at = ""
        try:
            rd_ts = requests.get(
                f"{server}/api/{TABLEAU_API_VERSION}/sites/{site_id}/views/{VIEW_ID_NS_DIARIO}/data",
                headers=hdrs,
                verify=False,
                timeout=30,
            )
            if rd_ts.status_code == 200:
                ts_lines = [ln.strip() for ln in _decode_csv_bytes(rd_ts.content).splitlines() if ln.strip()]
                if len(ts_lines) >= 2:
                    source_updated_at = ts_lines[1].strip('"').strip()
        except Exception:
            pass

        # 2) Exporta Tabela NS Magalu 1P v2 (todos os CDs)
        print("[TABLEAU NS1P] Baixando 'Tabela NS Magalu 1P v2'...", flush=True)
        _update_sync_status({"status": "running", "step": "Baixando dados do Tableau (19 CDs)...", "progress": 30})
        rd = requests.get(
            f"{server}/api/{TABLEAU_API_VERSION}/sites/{site_id}/views/{VIEW_ID_TABELA_V2}/data",
            headers=hdrs,
            verify=False,
            timeout=90,
        )
        if rd.status_code != 200:
            msg = f"Falha ao exportar 'Tabela NS Magalu 1P v2' (HTTP {rd.status_code})."
            print(f"[TABLEAU NS1P ERRO] {msg}", flush=True)
            _update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": msg})
            return {"success": False, "error": msg}

        csv_text = _decode_csv_bytes(rd.content)
        reader = csv.reader(io.StringIO(csv_text))
        headers = next(reader, [])
        if not headers:
            return {"success": False, "error": "CSV vazio retornado pelo Tableau."}

        # Normaliza nomes das colunas para índices fixos
        norm_hdr = {h.strip().lower(): i for i, h in enumerate(headers)}
        def _col(names, default_idx):
            for n in names:
                if n in norm_hdr:
                    return norm_hdr[n]
            return default_idx

        i_cd = _col(["cd responsavel", "cd responsável", "cd_resp"], 0)
        i_dt = _col(["data entrega prevista cliente", "data prometida"], 1)
        i_mod = _col(["modal transp", "modal"], 2)
        i_prz = _col(["prazo_cliente (grupo)", "prazo_cliente", "faixa prazo"], 3)
        i_st = _col(["status"], 4)
        i_tr = _col(["transportador (grupo)", "transportador"], 5)
        i_lin = _col(["linha"], 6)
        i_qtd = _col(["qtd ped", "qtd pedidos"], 7)

        # Compactação com dicionários de strings para carregamento ultrarrápido no navegador
        cds_set = set()
        modais = []
        modal_idx = {}
        prazos = []
        prazo_idx = {}
        statuses = []
        status_idx = {}
        transps = []
        transp_idx = {}
        linhas = []
        linha_idx = {}

        def _intern(val: str, arr: list, mp: dict) -> int:
            s = str(val or "").strip()
            idx = mp.get(s)
            if idx is None:
                idx = len(arr)
                mp[s] = idx
                arr.append(s)
            return idx

        rows = []
        total_pedidos = 0
        for rec in reader:
            if not rec or len(rec) <= max(i_cd, i_qtd):
                continue
            cd = str(rec[i_cd] or "").strip().split(".")[0]
            if not cd:
                continue
            dt = str(rec[i_dt] or "").strip()
            qtd = _parse_int(rec[i_qtd])
            if qtd <= 0:
                continue
            cds_set.add(cd)
            total_pedidos += qtd
            rows.append([
                cd,
                dt,
                _intern(rec[i_mod] if i_mod < len(rec) else "", modais, modal_idx),
                _intern(rec[i_prz] if i_prz < len(rec) else "", prazos, prazo_idx),
                _intern(rec[i_st] if i_st < len(rec) else "", statuses, status_idx),
                _intern(rec[i_tr] if i_tr < len(rec) else "", transps, transp_idx),
                _intern(rec[i_lin] if i_lin < len(rec) else "", linhas, linha_idx),
                qtd,
            ])

        print(
            f"[TABLEAU NS1P] Processadas {len(rows):,} linhas | {total_pedidos:,} pedidos | {len(cds_set)} CDs.",
            flush=True,
        )

        # Divide em chunks e publica no R2/Supabase
        _update_sync_status({"status": "running", "step": f"Publicando {len(rows):,} linhas no Cloudflare R2...", "progress": 75})
        chunk_files = []
        for idx_start in range(0, len(rows), CHUNK_SIZE):
            part = rows[idx_start : idx_start + CHUNK_SIZE]
            fname = f"chunk_{len(chunk_files):03d}.json"
            ok = pcp_sync.upload_storage_json(fname, {"rows": part}, bucket_name=STORAGE_PREFIX)
            if not ok:
                return {"success": False, "error": f"Falha ao enviar {fname} para o R2/Storage."}
            chunk_files.append(fname)

        now_str = datetime.now(timezone.utc).isoformat()
        cds_sorted = sorted(cds_set, key=lambda x: (int(x) if x.isdigit() else 999999, x))
        manifest = {
            "updated_at": now_str,
            "source_updated_at": source_updated_at,
            "workbook": "NveldeservioDEZ2023-PILOTO",
            "view": "Tabela NS Magalu 1P v2",
            "total_rows": len(rows),
            "total_pedidos": total_pedidos,
            "cds": cds_sorted,
            "dicts": {
                "modais": modais,
                "prazos": prazos,
                "statuses": statuses,
                "transps": transps,
                "linhas": linhas,
            },
            "files": chunk_files,
        }
        ok_man = pcp_sync.upload_storage_json("manifest.json", manifest, bucket_name=STORAGE_PREFIX)
        if not ok_man:
            return {"success": False, "error": "Falha ao publicar manifest.json no R2/Storage."}

        elapsed = round(time.time() - t0, 1)
        msg = (
            f"NS 1P Tableau atualizado: {total_pedidos:,} pedidos em {len(rows):,} linhas "
            f"({len(cds_sorted)} CDs) em {elapsed}s."
        )
        print(f"[TABLEAU NS1P] {msg}", flush=True)
        _update_sync_status({"status": "success", "step": "Concluído", "progress": 100, "message": msg})
        return {
            "success": True,
            "total_rows": len(rows),
            "total_pedidos": total_pedidos,
            "cds": len(cds_sorted),
            "elapsed": elapsed,
            "source_updated_at": source_updated_at,
        }
    finally:
        try:
            requests.post(f"{server}/api/{TABLEAU_API_VERSION}/auth/signout", headers=hdrs, verify=False, timeout=10)
        except Exception:
            pass


if __name__ == "__main__":
    try:
        parser = argparse.ArgumentParser(description="Sincronizador Unificado Tableau (NS 1P + NS 1P Eclusa) -> R2")
        parser.add_argument("--once", action="store_true", help="Executa uma única vez (NS 1P + NS 1P Eclusa) e encerra")
        parser.add_argument("--debug-views", action="store_true", help="Lista todas as views do workbook NS_CD")
        parser.add_argument("--interval", type=int, default=30, help="Intervalo de atualização em minutos (0 = somente sob demanda)")
        args = parser.parse_args()

        if args.once:
            ok_all = True
            try:
                res1 = sync_tableau_ns1p()
                if not res1.get("success"):
                    ok_all = False
            except Exception as exc:
                print(f"[TABLEAU NS1P ERRO CRÍTICO] {exc}", flush=True)
                ok_all = False
            try:
                res2 = sync_tableau_ns_eclusa(debug_views=args.debug_views)
                if not res2.get("success"):
                    ok_all = False
            except Exception as exc:
                print(f"[NS ECLUSA TABLEAU ERRO CRÍTICO] {exc}", flush=True)
                ok_all = False
            if not ok_all:
                sys.exit(1)
        else:
            pcp_sync.load_dotenv_file()
            interval_min = int(args.interval or 30)
            interval_sec = max(60, interval_min * 60) if interval_min > 0 else 0
            print("=" * 68, flush=True)
            print("SINCRONIZADOR TABLEAU UNIFICADO ATIVO (NS 1P + NS 1P ECLUSA -> R2)", flush=True)
            if interval_sec > 0:
                print(f"  - Atualização automática a cada {interval_min} min + botões 'Atualizar Tableau'", flush=True)
            else:
                print("  - Modo sob demanda: aguardando clique em 'Atualizar Tableau' no site", flush=True)
            print("  - Mantenha esta janela minimizada. Ctrl+C para sair.", flush=True)
            print("=" * 68 + "\n", flush=True)
            next_auto_ts = time.time() if interval_sec > 0 else 0
            try:
                while True:
                    cmd_ns1p = _poll_command()
                    cmd_eclusa = _eclusa_poll_command()
                    run_auto = bool(interval_sec > 0 and time.time() >= next_auto_ts)
                    run_ns1p = run_auto or bool(cmd_ns1p and cmd_ns1p.get("status") == "requested")
                    run_eclusa = run_auto or bool(cmd_eclusa and cmd_eclusa.get("status") == "requested")

                    if run_ns1p:
                        try:
                            sync_tableau_ns1p()
                        except Exception as exc:
                            msg = str(exc)[:300]
                            print(f"[TABLEAU NS1P ERRO] {msg}", flush=True)
                            _update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": msg})

                    if run_eclusa:
                        try:
                            sync_tableau_ns_eclusa(debug_views=args.debug_views)
                        except Exception as exc:
                            msg = str(exc)[:300]
                            print(f"[NS ECLUSA TABLEAU ERRO] {msg}", flush=True)
                            _eclusa_update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": msg})

                    if run_auto and interval_sec > 0:
                        next_auto_ts = time.time() + interval_sec
                        next_str = datetime.fromtimestamp(next_auto_ts).strftime("%d/%m/%Y %H:%M:%S")
                        print(f"[TABLEAU] Próxima atualização automática em {interval_min} min ({next_str})...\n", flush=True)
                    time.sleep(5)
            except KeyboardInterrupt:
                print("\n[TABLEAU] Encerrado pelo usuário.", flush=True)
    except Exception as _fatal:
        import traceback
        print("\n[TABLEAU ERRO FATAL]", flush=True)
        traceback.print_exc()
        if sys.stdin and sys.stdin.isatty():
            input("\nPressione ENTER para fechar...")
        sys.exit(1)
