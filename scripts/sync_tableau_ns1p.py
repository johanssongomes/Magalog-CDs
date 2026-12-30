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

try:
    import sync_tableau_ns_eclusa as eclusa_sync  # unificado no mesmo runner (NS 1P + NS 1P Eclusa)
except Exception as _eclusa_imp_err:
    eclusa_sync = None
    print(
        f"[TABLEAU AVISO] sync_tableau_ns_eclusa.py não encontrado/falhou ao importar: {_eclusa_imp_err}",
        flush=True,
    )
    print(
        "  -> Copie scripts/sync_tableau_ns_eclusa.py para a mesma pasta de sync_tableau_ns1p.py para ativar o NS 1P Eclusa.",
        flush=True,
    )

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


def _update_sync_status(payload: dict):
    try:
        sb_url, sb_key = _get_supabase_cfg()
        now_iso = datetime.now(timezone.utc).isoformat()
        body = {
            "cell_key": SYNC_CMD_KEY,
            "value": json.dumps({**payload, "updated_at": now_iso}, ensure_ascii=False),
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
            if eclusa_sync is not None:
                try:
                    res2 = eclusa_sync.sync_tableau_ns_eclusa(debug_views=args.debug_views)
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
            if eclusa_sync is None:
                print("  - [AVISO] Rodando apenas NS 1P (falta sync_tableau_ns_eclusa.py na pasta)", flush=True)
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
                    cmd_eclusa = eclusa_sync._poll_command() if eclusa_sync is not None else None
                    run_auto = bool(interval_sec > 0 and time.time() >= next_auto_ts)
                    run_ns1p = run_auto or bool(cmd_ns1p and cmd_ns1p.get("status") == "requested")
                    run_eclusa = (eclusa_sync is not None) and (
                        run_auto or bool(cmd_eclusa and cmd_eclusa.get("status") == "requested")
                    )

                    if run_ns1p:
                        try:
                            sync_tableau_ns1p()
                        except Exception as exc:
                            msg = str(exc)[:300]
                            print(f"[TABLEAU NS1P ERRO] {msg}", flush=True)
                            _update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": msg})

                    if run_eclusa:
                        try:
                            eclusa_sync.sync_tableau_ns_eclusa(debug_views=args.debug_views)
                        except Exception as exc:
                            msg = str(exc)[:300]
                            print(f"[NS ECLUSA TABLEAU ERRO] {msg}", flush=True)
                            eclusa_sync._update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": msg})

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
