"""
Gerador de Print Fiel + Envio Automático do Painel Operacional PCP -> Google Chat
=================================================================================
- Busca os dados mais recentes da carteira PCP no Supabase (pcp_js_martins)
- Busca Metas & Capacidades e Configuração GChat em performance_metrics
- Gera HTML 100% fiel ao 'Painel Operacional por Modalidade' e renderiza PNG em alta resolução
  usando Microsoft Edge ou Google Chrome em modo headless (sem dependências externas).
- Sobe o PNG no bucket público Supabase Storage 'pcp-gchat-prints'
- Envia Card com imagem para o Webhook do Google Chat.

Uso:
  python scripts/enviar_painel_gchat.py                -> envia agora (origem: Manual)
  python scripts/enviar_painel_gchat.py --scheduled    -> envia como Agendado
  python scripts/enviar_painel_gchat.py --preview      -> gera apenas o PNG local sem enviar
"""

import os
import sys
import json
import time
import math
import base64
import shutil
import tempfile
import datetime
import subprocess
from pathlib import Path
import urllib3
import requests

urllib3.disable_warnings()

DEFAULT_SUPABASE_URL = "https://alwkfgqylejckbgienju.supabase.co"
_B64_KEY = "c2Jfc2VjcmV0XzRpOG5HSnpHQmFSSkYySE5YS1RDbEFfWVV1aTRLQ3k="
DEFAULT_SUPABASE_KEY = base64.b64decode(_B64_KEY).decode("utf-8")

SUPABASE_URL = os.environ.get("VITE_SUPABASE_URL", "") or DEFAULT_SUPABASE_URL
SUPABASE_KEY = (
    os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    or os.environ.get("VITE_SUPABASE_ANON_KEY", "")
    or DEFAULT_SUPABASE_KEY
)

STORAGE_BUCKET = "pcp-gchat-prints"

DEFAULT_MODAL_MAP = {
    "RD1": "RODOVIARIO", "PRO": "RODOVIARIO", "EAL": "ABA", "TRA": "RODOVIARIO",
    "ABA": "ABA", "CD0": "COURRIER", "RDP": "COURRIER", "DIF": "TRANSFERENCIA",
    "LEN": "ABA", "COU": "COURRIER", "ESE": "COURRIER", "SOA": "ABA",
    "RET": "ABA", "ROM": "RODOVIARIO", "PRM": "ABA", "SPO": "ABA",
    "RLE": "ABA", "MUL": "TRANSFERENCIA", "ABR": "ABA", "INA": "ABA",
    "RTY": "TRANSFERENCIA", "PRF": "ABA", "RBL": "RODOVIARIO", "RBK": "RODOVIARIO",
    "CBK": "COURRIER", "POF": "ABA", "ATV": "ABA", "RYR": "TRANSFERENCIA",
    "BAL": "TRANSFERENCIA", "REG": "ABA", "DIN": "ABA", "DIP": "ABA",
    "SOS": "TRANSFERENCIA", "DTZ": "COURRIER", "COP": "COURRIER", "CSE": "COURRIER",
    "SED": "COURRIER", "COG": "COURRIER", "DEN": "COURRIER", "RPA": "ABA",
    "TEL": "ABA", "TEP": "ABA", "TFP": "ABA",
}

WEEKDAY_PT = ["SEG", "TER", "QUA", "QUI", "SEX", "SAB", "DOM"]
BRT_TZ = datetime.timezone(datetime.timedelta(hours=-3))


def now_brt():
    return datetime.datetime.now(BRT_TZ)


def _sb_headers(extra=None):
    h = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
    }
    if extra:
        h.update(extra)
    return h


def fmt_br_int(val):
    return f"{int(round(val)):,}".replace(",", ".")


def fmt_br_dec(val, decimals=1):
    s = f"{float(val):,.{decimals}f}"
    return s.replace(",", "_").replace(".", ",").replace("_", ".")


def parse_date_only(val):
    if not val:
        return None
    s = str(val).strip()
    if not s or s == "-":
        return None
    # Tenta ISO YYYY-MM-DD
    if len(s) >= 10 and s[4] == "-" and s[7] == "-":
        try:
            return datetime.date(int(s[0:4]), int(s[5:7]), int(s[8:10]))
        except Exception:
            pass
    # Tenta DD/MM/YYYY
    if "/" in s:
        parts = s.split(" ")[0].split("/")
        if len(parts) == 3:
            try:
                d, m, y = int(parts[0]), int(parts[1]), int(parts[2])
                if y < 100:
                    y += 2000
                return datetime.date(y, m, d)
            except Exception:
                pass
    return None


def get_prazo_faixa(row, is_aba, ref_date):
    cod = str(row.get("codmodal") or row.get("CODMODAL") or "").strip().upper()
    is_aba_vendas = cod in ("RET", "LEN", "RLE")
    is_aba_eff = is_aba and not is_aba_vendas

    if is_aba_eff:
        dt = parse_date_only(row.get("dtpedido") or row.get("DTPEDIDO"))
        if not dt:
            return "D+"
        diff = (ref_date - dt).days
        if diff <= 0:
            return "D0"
        if diff <= 7:
            return f"D{diff}"
        return "D+"

    # Venda / Transferência -> PREVENTREGA
    dt = parse_date_only(
        row.get("preventrega")
        or row.get("PREVENTREGA")
        or row.get("data_entrega_prevista")
        or row.get("prazo_entrega")
    )
    if not dt:
        return "D+"
    if dt < ref_date:
        return "Vencido"
    if dt.weekday() in (5, 6):  # Sábado / Domingo
        return "Erro"
    if dt == ref_date:
        return "D0"
    # Conta dias úteis entre ref_date e dt
    cur = ref_date
    bdays = 0
    while cur < dt:
        cur += datetime.timedelta(days=1)
        if cur.weekday() < 5:
            bdays += 1
        if bdays > 7:
            return "D+"
    return f"D{bdays}"


def fetch_performance_metrics(keys):
    keys_str = ",".join(keys)
    url = f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=in.({keys_str})&select=cell_key,value"
    res = requests.get(url, headers=_sb_headers(), verify=False, timeout=20)
    out = {}
    if res.status_code == 200:
        for item in res.json():
            out[item["cell_key"]] = item.get("value")
    return out


def fetch_gchat_config():
    metrics = fetch_performance_metrics(["pcp_gchat_config"])
    raw = metrics.get("pcp_gchat_config")
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    try:
        return json.loads(raw)
    except Exception:
        return {}


def fetch_all_pcp_rows():
    rows = []
    cols = (
        "numpedven,fllibfat,codmodal,descricaomodal,status_operacao,numlote,"
        "qtcomp,fisico,qtped,cub_tot,precounit,vltotal,preventrega,dtpedido,"
        "data_entrega_prevista,prazo_entrega,faixa_dias_reduzida"
    )
    page_size = 1000
    offset = 0
    while True:
        url = f"{SUPABASE_URL}/rest/v1/pcp_js_martins?select={cols}&order=id.asc"
        headers = _sb_headers({"Range": f"{offset}-{offset + page_size - 1}"})
        res = requests.get(url, headers=headers, verify=False, timeout=30)
        if res.status_code not in (200, 206):
            raise RuntimeError(f"Erro ao ler pcp_js_martins: {res.status_code} {res.text[:200]}")
        batch = res.json()
        if not batch:
            break
        rows.extend(batch)
        if len(batch) < page_size:
            break
        offset += page_size
    return rows


def fetch_modal_map():
    m = dict(DEFAULT_MODAL_MAP)
    try:
        url = f"{SUPABASE_URL}/rest/v1/pcp_modal_params?select=codmodal,modalidade"
        res = requests.get(url, headers=_sb_headers(), verify=False, timeout=15)
        if res.status_code == 200:
            for item in res.json():
                cod = str(item.get("codmodal") or "").strip().upper()
                mod = str(item.get("modalidade") or "").strip().upper()
                if cod and mod:
                    m[cod] = mod
    except Exception:
        pass
    return m


def compute_operational_metrics(rows, modal_map, meta_fat, cap_aba, cap_venda, cap_courrier):
    op_order = ["ABA", "VENDAS", "COURRIER", "TRANSFERENCIA"]
    data_map = {
        cat: {
            "carteira": {"peds": set(), "pecas": 0.0, "vol": 0.0, "valor": 0.0},
            "processo": {"peds": set(), "pecas": 0.0, "vol": 0.0, "valor": 0.0},
        }
        for cat in op_order
    }

    ref_date = now_brt().date()
    atraso_venda_peds = set()
    atraso_aba_pecas = 0.0

    for r in rows:
        cod = str(r.get("codmodal") or "").strip().upper()
        desc = str(r.get("descricaomodal") or "").strip().upper()
        mod = modal_map.get(cod, desc)
        raw = f"{mod} {desc} {cod}"

        is_ret_len_rle = (
            cod in ("RET", "LEN", "RLE")
            or "RET" in desc or "LEN" in desc or "RLE" in desc
            or "RET" in mod or "LEN" in mod or "RLE" in mod
        )
        is_aba_raw = "ABA" in raw
        is_transf_raw = any(k in raw for k in ("TRANSF", "DIF", "MUL", "RTY", "RYR", "BAL"))
        is_venda_for_atraso = (not is_aba_raw and not is_transf_raw) or is_ret_len_rle

        prazo = get_prazo_faixa(r, is_aba_raw, ref_date)
        ped = str(r.get("numpedven") or "").strip()

        if is_venda_for_atraso and prazo == "Vencido" and ped:
            atraso_venda_peds.add(ped)

        fllibfat = str(r.get("fllibfat") or "").strip().upper()
        if fllibfat != "S":
            continue

        if is_ret_len_rle:
            cat = "VENDAS"
        elif "ABA" in raw:
            cat = "ABA"
        elif any(k in raw for k in ("COUR", "SEDEX", "RDP", "ESE", "CD0", "CBK")):
            cat = "COURRIER"
        elif is_transf_raw:
            cat = "TRANSFERENCIA"
        else:
            cat = "VENDAS"

        numlote = str(r.get("numlote") or "").strip()
        status_op = str(r.get("status_operacao") or "").strip().upper()
        if not status_op:
            status_op = "EM PROCESSO" if (numlote and numlote != "0") else "EM CARTEIRA"
        is_proc = "PROCESSO" in status_op

        qtcomp = float(r.get("qtcomp") or 0)
        qtd = qtcomp if qtcomp != 0 else float(r.get("fisico") or r.get("qtped") or 1)
        vol = float(r.get("cub_tot") or 0)
        pr = float(r.get("precounit") or 0)
        vlr = (pr * qtcomp) if (pr > 0 and qtcomp > 0) else float(r.get("vltotal") or 0)

        bucket = data_map[cat]["processo" if is_proc else "carteira"]
        if ped:
            bucket["peds"].add(ped)
        bucket["pecas"] += qtd
        bucket["vol"] += vol
        bucket["valor"] += vlr

        if cat == "ABA" and not is_ret_len_rle and (prazo == "D+" or str(r.get("faixa_dias_reduzida") or "").strip() == "D+"):
            atraso_aba_pecas += qtd

    cap_soma = (cap_aba or 440) + (cap_venda or 400)
    cap_geral = cap_soma if cap_soma > 0 else 1055

    op_rows = []
    cart_peds_total = set()
    proc_peds_total = set()
    cons_peds_total = set()

    for cat in op_order:
        c = data_map[cat]["carteira"]
        p = data_map[cat]["processo"]
        all_p = c["peds"] | p["peds"]
        cart_peds_total |= c["peds"]
        proc_peds_total |= p["peds"]
        cons_peds_total |= all_p

        d_cart = c["vol"] / cap_geral if cap_geral > 0 else 0.0
        d_proc = p["vol"] / cap_geral if cap_geral > 0 else 0.0
        d_geral = d_cart + d_proc

        op_rows.append({
            "categoria": cat,
            "carteira": {"pedidos": len(c["peds"]), "pecas": c["pecas"], "vol": c["vol"], "valor": c["valor"]},
            "processo": {"pedidos": len(p["peds"]), "pecas": p["pecas"], "vol": p["vol"], "valor": p["valor"]},
            "consolidado": {"pedidos": len(all_p), "pecas": c["pecas"] + p["pecas"], "vol": c["vol"] + p["vol"], "valor": c["valor"] + p["valor"]},
            "dias": {"carteira": d_cart, "processo": d_proc, "geral": d_geral},
        })

    tot_cart_pecas = sum(r["carteira"]["pecas"] for r in op_rows)
    tot_cart_vol = sum(r["carteira"]["vol"] for r in op_rows)
    tot_proc_pecas = sum(r["processo"]["pecas"] for r in op_rows)
    tot_proc_vol = sum(r["processo"]["vol"] for r in op_rows)
    tot_cons_pecas = tot_cart_pecas + tot_proc_pecas
    tot_cons_vol = tot_cart_vol + tot_proc_vol

    # Valores (VENDAS + ABA padrão)
    vlr_cart = data_map["VENDAS"]["carteira"]["valor"] + data_map["ABA"]["carteira"]["valor"]
    vlr_proc = data_map["VENDAS"]["processo"]["valor"] + data_map["ABA"]["processo"]["valor"]
    vlr_cons = vlr_cart + vlr_proc
    pct_cart = (vlr_cart / vlr_cons * 100) if vlr_cons > 0 else 0.0
    pct_proc = (vlr_proc / vlr_cons * 100) if vlr_cons > 0 else 0.0
    pct_meta = (vlr_cons / meta_fat * 100) if meta_fat > 0 else 0.0
    saldo_meta = vlr_cons - meta_fat

    tot_dias_cart = sum(r["dias"]["carteira"] for r in op_rows)
    tot_dias_proc = sum(r["dias"]["processo"] for r in op_rows)
    tot_dias_geral = tot_dias_cart + tot_dias_proc

    return {
        "op_rows": op_rows,
        "cap_aba": cap_aba,
        "cap_venda": cap_venda,
        "cap_courrier": cap_courrier,
        "cap_soma": cap_soma,
        "meta_fat": meta_fat,
        "atraso_venda": len(atraso_venda_peds),
        "atraso_aba_pecas": atraso_aba_pecas,
        "tot_cart_peds": len(cart_peds_total),
        "tot_cart_pecas": tot_cart_pecas,
        "tot_cart_vol": tot_cart_vol,
        "tot_proc_peds": len(proc_peds_total),
        "tot_proc_pecas": tot_proc_pecas,
        "tot_proc_vol": tot_proc_vol,
        "tot_cons_peds": len(cons_peds_total),
        "tot_cons_pecas": tot_cons_pecas,
        "tot_cons_vol": tot_cons_vol,
        "vlr_cart": vlr_cart,
        "vlr_proc": vlr_proc,
        "vlr_cons": vlr_cons,
        "pct_cart": pct_cart,
        "pct_proc": pct_proc,
        "pct_meta": pct_meta,
        "saldo_meta": saldo_meta,
        "tot_dias_cart": tot_dias_cart,
        "tot_dias_proc": tot_dias_proc,
        "tot_dias_geral": tot_dias_geral,
    }


def _thermo_html(title, cap, atual, unit, is_int=False):
    is_over = atual > cap
    pct = min(100.0, max(8.0, (atual / cap) * 100.0 if cap > 0 else 8.0))
    fill_grad = (
        "linear-gradient(to top, #dc2626, #f43f5e, #fb7185)"
        if is_over
        else "linear-gradient(to top, #059669, #10b981, #2dd4bf)"
    )
    fill_glow = "0 0 10px rgba(244,63,94,0.75)" if is_over else "0 0 10px rgba(16,185,129,0.75)"
    badge_bg = "rgba(136,19,55,0.8)" if is_over else "rgba(6,78,59,0.8)"
    badge_color = "#fda4af" if is_over else "#6ee7b7"
    badge_border = "rgba(244,63,94,0.45)" if is_over else "rgba(16,185,129,0.45)"
    badge_txt = "ACIMA" if is_over else "DENTRO"
    atual_color = "#fb7185" if is_over else "#34d399"
    atual_fmt = str(int(round(atual))) if is_int else fmt_br_dec(atual, 1)

    return f"""
    <div class="thermo-card">
      <div class="card-title">{title}</div>
      <div class="thermo-mid">
        <div class="thermo-scale-wrap">
          <div class="thermo-scale">
            <span>{int(cap)}</span>
            <span>{int(round(cap * 0.66))}</span>
            <span>{int(round(cap * 0.33))}</span>
            <span>0</span>
          </div>
          <div class="thermo-tube">
            <div class="thermo-fill" style="height:{pct:.1f}%;background:{fill_grad};box-shadow:{fill_glow};"></div>
          </div>
        </div>
        <div class="thermo-cap-box">
          <div class="thermo-cap-val">{int(cap)}{unit}</div>
          <div class="thermo-badge" style="background:{badge_bg};color:{badge_color};border-color:{badge_border};">{badge_txt}</div>
        </div>
      </div>
      <div class="atual-pill">
        <span class="atual-lbl">ATUAL:</span>
        <span class="atual-num" style="color:{atual_color};">{atual_fmt}</span>
      </div>
    </div>
    """


def _gauge_html(title, atrasos, mid_threshold, unit_singular, unit_plural):
    angle = 195 if atrasos == 0 else (270 if atrasos <= mid_threshold else 345)
    rad = math.radians(angle)
    x2 = 50 + 29 * math.cos(rad)
    y2 = 50 + 29 * math.sin(rad)
    unit = unit_singular if atrasos == 1 else unit_plural
    val_fmt = fmt_br_int(atrasos)
    return f"""
    <div class="thermo-card">
      <div class="card-title">{title}</div>
      <div class="gauge-wrap">
        <svg viewBox="0 0 100 62" width="164" height="94" style="overflow:visible;">
          <path d="M 12 50 A 38 38 0 0 1 88 50" fill="none" stroke="#1e293b" stroke-width="17" />
          <path d="M 12 50 A 38 38 0 0 1 32 23" fill="none" stroke="#22c55e" stroke-width="15" />
          <path d="M 32 23 A 38 38 0 0 1 68 23" fill="none" stroke="#f59e0b" stroke-width="15" />
          <path d="M 68 23 A 38 38 0 0 1 88 50" fill="none" stroke="#ef4444" stroke-width="15" />
          <text x="18" y="37" font-size="6" fill="#ffffff" font-weight="900" text-anchor="middle">Bom</text>
          <text x="50" y="21" font-size="6" fill="#ffffff" font-weight="900" text-anchor="middle">Regular</text>
          <text x="82" y="37" font-size="6" fill="#ffffff" font-weight="900" text-anchor="middle">Ruim</text>
          <line x1="50" y1="50" x2="{x2:.2f}" y2="{y2:.2f}" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round" />
          <circle cx="50" cy="50" r="5" fill="#38bdf8" stroke="#ffffff" stroke-width="1" />
          <text x="50" y="47" font-size="14" font-weight="900" fill="#ffffff" text-anchor="middle" font-family="Consolas,monospace">{int(round(atrasos))}</text>
        </svg>
      </div>
      <div class="atual-pill">
        <span class="atual-num" style="color:#e0f2fe;">{val_fmt} {unit.upper()}</span>
      </div>
    </div>
    """


def build_panel_html(m, timestamp_str):
    rows = m["op_rows"]

    giro_rows_html = "".join(
        f"""<div class="grid-3">
          <div class="cell dark-cell">{fmt_br_dec(r['dias']['geral'], 1)}</div>
          <div class="cell dark-cell">{fmt_br_dec(r['dias']['carteira'], 1)}</div>
          <div class="cell dark-cell">{fmt_br_dec(r['dias']['processo'], 1)}</div>
        </div>"""
        for r in rows
    )

    cart_rows_html = "".join(
        f"""<div class="grid-4">
          <div class="cell cat-cell">{r['categoria']}</div>
          <div class="cell orange-cell">{int(r['carteira']['pedidos'])}</div>
          <div class="cell orange-cell">{int(round(r['carteira']['pecas']))}</div>
          <div class="cell orange-cell">{fmt_br_dec(r['carteira']['vol'], 1)}</div>
        </div>"""
        for r in rows
    )

    proc_rows_html = "".join(
        f"""<div class="grid-4">
          <div class="cell cat-cell">{r['categoria']}</div>
          <div class="cell green-cell">{int(r['processo']['pedidos'])}</div>
          <div class="cell green-cell">{int(round(r['processo']['pecas']))}</div>
          <div class="cell green-cell">{fmt_br_dec(r['processo']['vol'], 1)}</div>
        </div>"""
        for r in rows
    )

    cons_rows_html = "".join(
        f"""<div class="grid-3-eq">
          <div class="cell blue-dark-cell">{int(r['consolidado']['pedidos'])}</div>
          <div class="cell blue-dark-cell">{int(round(r['consolidado']['pecas']))}</div>
          <div class="cell blue-dark-cell bold-w">{int(round(r['consolidado']['vol']))} m³</div>
        </div>"""
        for r in rows
    )

    courrier_geral = rows[2]["dias"]["geral"]
    courrier_cart = rows[2]["dias"]["carteira"]

    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    background: #0a192f;
    font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    color: #fff;
    width: 1580px;
    overflow: hidden;
  }}
  .panel {{
    background: #0a192f;
    border: 1.5px solid rgba(56, 189, 248, 0.3);
    border-radius: 18px;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 1580px;
  }}
  .topbar {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid rgba(56, 189, 248, 0.2);
    padding-bottom: 10px;
  }}
  .topbar-left {{ display: flex; align-items: center; gap: 10px; }}
  .topbar-title {{ font-size: 14px; font-weight: 900; letter-spacing: 0.08em; text-transform: uppercase; color: #e0f2fe; }}
  .pill-sub {{
    font-size: 10.5px; font-weight: 700; color: #7dd3fc;
    background: rgba(8, 47, 73, 0.85); border: 1px solid rgba(56, 189, 248, 0.35);
    padding: 3px 10px; border-radius: 999px;
  }}
  .pill-ts {{
    font-size: 11px; font-weight: 700; color: #bae6fd;
    background: rgba(7, 29, 55, 0.9); border: 1px solid rgba(56, 189, 248, 0.3);
    padding: 4px 12px; border-radius: 10px; font-family: Consolas, monospace;
  }}
  .top-cards {{
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 12px;
  }}
  .thermo-card {{
    background: #0c213a;
    border: 1px solid rgba(56, 189, 248, 0.25);
    border-radius: 14px;
    padding: 12px 10px;
    min-height: 168px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    box-shadow: 0 8px 18px rgba(0,0,0,0.28);
  }}
  .card-title {{
    font-size: 10.5px; font-weight: 900; color: #fcd34d;
    letter-spacing: 0.06em; text-transform: uppercase; text-align: center;
  }}
  .thermo-mid {{ display: flex; align-items: center; justify-content: center; gap: 12px; margin: 4px 0; }}
  .thermo-scale-wrap {{ display: flex; align-items: center; gap: 6px; }}
  .thermo-scale {{
    display: flex; flex-direction: column; justify-content: space-between;
    height: 82px; font-size: 8px; font-family: Consolas, monospace;
    color: rgba(125, 211, 252, 0.85); font-weight: 700; text-align: right; padding: 2px 0;
  }}
  .thermo-tube {{
    width: 22px; height: 84px; background: #071526;
    border: 2px solid rgba(56, 189, 248, 0.45); border-radius: 999px;
    padding: 2px; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden;
  }}
  .thermo-fill {{ width: 100%; border-radius: 999px; }}
  .thermo-cap-box {{ display: flex; flex-direction: column; align-items: center; }}
  .thermo-cap-val {{ font-size: 21px; font-weight: 900; font-family: Consolas, monospace; color: #fff; }}
  .thermo-badge {{
    font-size: 9px; font-weight: 800; text-transform: uppercase;
    padding: 2px 8px; border-radius: 999px; border: 1px solid; margin-top: 3px;
  }}
  .atual-pill {{
    padding: 4px 14px; border-radius: 999px; background: #071d37;
    border: 1px solid rgba(56, 189, 248, 0.5);
    display: flex; align-items: center; gap: 6px;
    font-family: Consolas, monospace; font-size: 13px; font-weight: 900;
  }}
  .atual-lbl {{ font-family: 'Segoe UI', sans-serif; font-size: 10px; color: #7dd3fc; font-weight: 800; letter-spacing: 0.05em; }}
  .gauge-wrap {{ display: flex; align-items: center; justify-content: center; }}
  .table-box {{
    background: #0c213a;
    border: 1px solid rgba(56, 189, 248, 0.25);
    border-radius: 16px;
    padding: 12px;
    display: flex;
    align-items: stretch;
    gap: 10px;
  }}
  .col-block {{ display: flex; flex-direction: column; gap: 4px; }}
  .col-flex {{ flex: 1; min-width: 0; }}
  .sec-title {{
    font-size: 9.5px; font-weight: 900; letter-spacing: 0.06em;
    text-transform: uppercase; text-align: center; height: 16px;
    display: flex; align-items: center; justify-content: center;
  }}
  .grid-3 {{ display: grid; grid-template-columns: repeat(3, 38px); gap: 4px; }}
  .grid-4 {{ display: grid; grid-template-columns: 92px repeat(3, 1fr); gap: 4px; }}
  .grid-3-eq {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }}
  .hdr-cell {{
    padding: 5px 4px; border-radius: 5px; font-size: 8.5px; font-weight: 900;
    text-transform: uppercase; text-align: center; white-space: nowrap;
  }}
  .hdr-blue {{ background: #132c4a; color: #e0f2fe; }}
  .hdr-green {{ background: #064e3b; color: #d1fae5; }}
  .hdr-cons {{ background: #0f2e4a; color: #e0f2fe; }}
  .hdr-cap {{ background: #4c0519; color: #fecdd3; border: 1px solid rgba(244,63,94,0.3); }}
  .cell {{
    height: 30px; border-radius: 5px; display: flex; align-items: center; justify-content: center;
    font-family: Consolas, monospace; font-size: 12px; font-weight: 800;
  }}
  .dark-cell {{ background: #173252; color: #f1f5f9; border: 1px solid rgba(56,189,248,0.2); }}
  .cat-cell {{
    background: #173252; color: #e0f2fe; font-family: 'Segoe UI', sans-serif;
    font-size: 9px; font-weight: 800; text-transform: uppercase;
    border: 1px solid rgba(56,189,248,0.2);
  }}
  .orange-cell {{ background: #d97706; color: #fff; }}
  .green-cell {{ background: #059669; color: #fff; }}
  .blue-dark-cell {{ background: #163b60; color: #e0f2fe; border: 1px solid rgba(56,189,248,0.22); }}
  .bold-w {{ color: #fff; font-weight: 900; }}
  .tot-blue {{ background: #0284c7; color: #fff; font-weight: 900; }}
  .tot-sky {{ background: #0369a1; color: #fff; font-weight: 900; border: 1px solid rgba(56,189,248,0.4); }}
  .tot-green {{ background: #047857; color: #fff; font-weight: 900; }}
  .tot-cons {{ background: #0e2a47; color: #bae6fd; font-weight: 900; border: 1px solid rgba(56,189,248,0.35); }}
  .cap-cell {{ background: rgba(131,24,67,0.88); color: #ffe4e6; border: 1px solid rgba(244,63,94,0.3); }}
  .tot-lbl {{ font-family: 'Segoe UI', sans-serif; font-size: 9px; text-transform: uppercase; }}
  .footer-bar {{ display: flex; gap: 4px; margin-top: 4px; }}
  .ft-pill {{
    padding: 6px 8px; border-radius: 8px; font-family: Consolas, monospace;
    font-size: 11px; font-weight: 900; text-align: center; white-space: nowrap;
  }}
  .right-col {{
    border-left: 1px solid rgba(56, 189, 248, 0.25);
    padding-left: 12px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: center;
    min-width: 195px;
  }}
  .mini-cards {{ display: flex; align-items: center; gap: 8px; }}
  .mini-card {{ display: flex; flex-direction: column; align-items: center; }}
  .mini-hdr {{
    padding: 4px 8px; border-radius: 6px; font-size: 8.5px; font-weight: 900;
    text-transform: uppercase; text-align: center; line-height: 1.2; color: #fff;
  }}
  .mini-big {{
    margin-top: 5px; width: 58px; height: 34px; border-radius: 8px;
    display: flex; align-items: center; justify-content: center;
    font-family: Consolas, monospace; font-size: 14px; font-weight: 900; color: #fff;
  }}
  .mini-sm {{
    margin-top: 4px; width: 58px; height: 24px; border-radius: 6px;
    background: #071d37; display: flex; align-items: center; justify-content: center;
    font-family: Consolas, monospace; font-size: 11px; font-weight: 900;
  }}
  .brand {{ display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 4px 0; }}
  .brand-name {{ font-size: 10px; font-weight: 700; color: #e0f2fe; }}
  .brand-magalu {{ font-size: 19px; font-weight: 900; letter-spacing: -0.04em; color: #38bdf8; line-height: 1; }}
  .brand-bar {{
    width: 82px; height: 4px; border-radius: 999px; margin-top: 2px;
    background: linear-gradient(to right, #3b82f6, #4ade80, #facc15, #ef4444);
  }}
</style>
</head>
<body>
  <div class="panel">
    <div class="topbar">
      <div class="topbar-left">
        <span class="topbar-title">⚡ Painel Operacional por Modalidade</span>
        <span class="pill-sub">Capacidade &amp; Giro Diário • CD 994</span>
      </div>
      <span class="pill-ts">Atualizado: {timestamp_str}</span>
    </div>

    <div class="top-cards">
      {_thermo_html("Capacidade ABA M³", m["cap_aba"], rows[0]["consolidado"]["vol"], "m³", False)}
      {_thermo_html("Capacidade Venda M³", m["cap_venda"], rows[1]["consolidado"]["vol"], "m³", False)}
      {_thermo_html("Capacidade Courrier Pedidos", m["cap_courrier"], rows[2]["consolidado"]["pedidos"], "P", True)}
      {_gauge_html("Atraso Fat Venda", m["atraso_venda"], 5, "pedido", "pedidos")}
      {_gauge_html("Atraso Fat ABA (Peças)", m["atraso_aba_pecas"], 100, "peça", "peças")}
    </div>

    <div class="table-box">
      <!-- 1. GIRO (DIAS) -->
      <div class="col-block">
        <div class="sec-title" style="color:#7dd3fc;">GIRO (DIAS)</div>
        <div class="grid-3">
          <div class="hdr-cell hdr-blue">GERAL</div>
          <div class="hdr-cell hdr-blue">CART</div>
          <div class="hdr-cell hdr-blue">PROC</div>
        </div>
        {giro_rows_html}
        <div class="grid-3" style="margin-top:2px;">
          <div class="cell tot-sky">{fmt_br_dec(m['tot_dias_geral'], 1)}</div>
          <div class="cell tot-sky">{fmt_br_dec(m['tot_dias_cart'], 1)}</div>
          <div class="cell tot-sky">{fmt_br_dec(m['tot_dias_proc'], 1)}</div>
        </div>
      </div>

      <!-- 2. EM CARTEIRA -->
      <div class="col-block col-flex">
        <div class="sec-title" style="color:#7dd3fc;">EM CARTEIRA</div>
        <div class="grid-4">
          <div class="hdr-cell hdr-blue">EM CARTEIRA</div>
          <div class="hdr-cell hdr-blue">PEDIDO</div>
          <div class="hdr-cell hdr-blue">PEÇAS</div>
          <div class="hdr-cell hdr-blue">VOL M³</div>
        </div>
        {cart_rows_html}
        <div class="grid-4" style="margin-top:2px;">
          <div class="cell tot-blue tot-lbl">Total Geral</div>
          <div class="cell tot-blue">{m['tot_cart_peds']}</div>
          <div class="cell tot-blue">{int(round(m['tot_cart_pecas']))}</div>
          <div class="cell tot-blue">{fmt_br_dec(m['tot_cart_vol'], 1)}</div>
        </div>
        <div class="footer-bar">
          <div class="ft-pill" style="flex:1;background:#0369a1;color:#fff;">R$ {fmt_br_dec(m['vlr_cart'], 2)}</div>
          <div class="ft-pill" style="width:48px;background:#0284c7;color:#fff;">{int(round(m['pct_cart']))}%</div>
        </div>
      </div>

      <!-- 3. EM PROCESSO -->
      <div class="col-block col-flex">
        <div class="sec-title" style="color:#6ee7b7;">EM PROCESSO</div>
        <div class="grid-4">
          <div class="hdr-cell hdr-green">EM PROCESSO</div>
          <div class="hdr-cell hdr-green">PEDIDO</div>
          <div class="hdr-cell hdr-green">PEÇAS</div>
          <div class="hdr-cell hdr-green">VOL M³</div>
        </div>
        {proc_rows_html}
        <div class="grid-4" style="margin-top:2px;">
          <div class="cell tot-green tot-lbl">Total Geral</div>
          <div class="cell tot-green">{m['tot_proc_peds']}</div>
          <div class="cell tot-green">{int(round(m['tot_proc_pecas']))}</div>
          <div class="cell tot-green">{fmt_br_dec(m['tot_proc_vol'], 1)}</div>
        </div>
        <div class="footer-bar">
          <div class="ft-pill" style="flex:1;background:#047857;color:#fff;">R$ {fmt_br_dec(m['vlr_proc'], 2)}</div>
          <div class="ft-pill" style="width:48px;background:#059669;color:#fff;">{int(round(m['pct_proc']))}%</div>
        </div>
      </div>

      <!-- 4. CONSOLIDADO -->
      <div class="col-block col-flex">
        <div class="sec-title" style="color:#bae6fd;">EM CARTEIRA + EM PROCESSO</div>
        <div class="grid-3-eq">
          <div class="hdr-cell hdr-cons">PEDIDOS</div>
          <div class="hdr-cell hdr-cons">PEÇAS</div>
          <div class="hdr-cell hdr-cons">CUBAGEM</div>
        </div>
        {cons_rows_html}
        <div class="grid-3-eq" style="margin-top:2px;">
          <div class="cell tot-cons">{m['tot_cons_peds']}</div>
          <div class="cell tot-cons">{int(round(m['tot_cons_pecas']))}</div>
          <div class="cell tot-cons" style="color:#fff;">{int(round(m['tot_cons_vol']))} m³</div>
        </div>
        <div class="footer-bar" style="flex-wrap:wrap;">
          <div class="ft-pill" style="flex:1;min-width:fit-content;background:#0e2a47;color:#fff;border:1px solid rgba(56,189,248,0.3);font-size:10px;">R$ {fmt_br_dec(m['vlr_cons'], 2)}</div>
          <div class="ft-pill" style="flex:1;min-width:fit-content;background:#b45309;color:#fef3c7;font-size:9.5px;">R$ {fmt_br_dec(m['saldo_meta'], 2)} ({int(round(m['pct_meta']))}%)</div>
          <div class="ft-pill" style="flex:1;min-width:fit-content;background:#831843;color:#ffe4e6;font-size:9.5px;">META R$ {fmt_br_dec(m['meta_fat'], 2)}</div>
        </div>
      </div>

      <!-- 5. CAPACIDADE -->
      <div class="col-block" style="width:86px;">
        <div class="sec-title" style="color:#fda4af;">CAPACIDADE</div>
        <div class="hdr-cell hdr-cap">CAP {int(m['cap_soma'])}M³</div>
        <div class="cell cap-cell">{int(m['cap_aba'])} M³</div>
        <div class="cell cap-cell">{int(m['cap_venda'])} M³</div>
        <div class="cell cap-cell">{int(m['cap_courrier'])} P</div>
        <div class="cell cap-cell">-</div>
      </div>

      <!-- 6. RODO / COURRIER & MAGALU -->
      <div class="right-col">
        <div class="mini-cards">
          <div class="mini-card">
            <div class="mini-hdr" style="background:#0284c7;">RODO<br/>DIAS EM CARTEIRA</div>
            <div class="mini-big" style="background:#0284c7;border:1px solid rgba(125,211,252,0.35);">{m['tot_dias_geral']:.1f}</div>
            <div class="mini-sm" style="color:#bae6fd;border:1px solid rgba(56,189,248,0.35);">{m['tot_dias_cart']:.1f}</div>
          </div>
          <span style="color:#7dd3fc;font-size:18px;font-weight:900;">+</span>
          <div class="mini-card">
            <div class="mini-hdr" style="background:#0d9488;">COURRIER (RDP)<br/>DIAS EM CARTEIRA</div>
            <div class="mini-big" style="background:#0d9488;border:1px solid rgba(94,234,212,0.35);">{courrier_geral:.1f}</div>
            <div class="mini-sm" style="color:#99f6e4;border:1px solid rgba(45,212,191,0.35);">{courrier_cart:.1f}</div>
          </div>
        </div>
        <div class="brand">
          <svg viewBox="0 0 40 40" width="38" height="38" style="fill:#7dd3fc;">
            <polygon points="20,2 24,16 38,20 24,24 20,38 16,24 2,20 16,16" />
          </svg>
          <span class="brand-name">Johansson Martins de Meneses Gomes</span>
          <span class="brand-magalu">magalu</span>
          <div class="brand-bar"></div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>"""


def find_browser_exe():
    candidates = [
        shutil.which("google-chrome"),
        shutil.which("chromium"),
        shutil.which("chromium-browser"),
        shutil.which("msedge"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        shutil.which("chrome"),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for c in candidates:
        if c and os.path.exists(c):
            return c
    raise RuntimeError("Microsoft Edge, Google Chrome ou Chromium não encontrado para gerar a imagem.")


def render_html_to_png(html_content, out_png_path):
    browser = find_browser_exe()
    tmp_html = Path(tempfile.gettempdir()) / f"pcp_painel_gchat_{int(time.time())}.html"
    tmp_html.write_text(html_content, encoding="utf-8")
    try:
        cmd = [
            browser,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--hide-scrollbars",
            "--force-device-scale-factor=3",
            "--window-size=1580,555",
            f"--screenshot={str(out_png_path)}",
            tmp_html.as_uri(),
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=45)
        if not Path(out_png_path).exists() or Path(out_png_path).stat().st_size < 1000:
            raise RuntimeError("Arquivo PNG não foi gerado corretamente pelo navegador headless.")
    finally:
        try:
            tmp_html.unlink(missing_ok=True)
        except Exception:
            pass


def upload_png_to_supabase(png_bytes, filename=None):
    fname = filename or f"painel_operacional_{int(time.time() * 1000)}.png"
    url = f"{SUPABASE_URL}/storage/v1/object/{STORAGE_BUCKET}/{fname}"
    headers = _sb_headers({"Content-Type": "image/png", "x-upsert": "true"})
    res = requests.post(url, data=png_bytes, headers=headers, verify=False, timeout=30)
    if res.status_code not in (200, 201):
        raise RuntimeError(f"Erro ao subir PNG para Supabase Storage ({res.status_code}): {res.text[:250]}")
    return f"{SUPABASE_URL}/storage/v1/object/public/{STORAGE_BUCKET}/{fname}"


def post_image_card_to_gchat(webhook_url, image_url, title, subtitle, summary_text=""):
    widgets = [
        {
            "image": {
                "imageUrl": image_url,
                "altText": title,
                "onClick": {"openLink": {"url": image_url}},
            }
        }
    ]
    if summary_text:
        widgets.append({
            "decoratedText": {
                "topLabel": "Resumo Consolidado",
                "text": summary_text,
                "wrapText": True,
            }
        })
    widgets.append({
        "buttonList": {
            "buttons": [
                {
                    "text": "Ampliar Imagem (Alta Resolução)",
                    "onClick": {"openLink": {"url": image_url}},
                }
            ]
        }
    })
    payload = {
        "cardsV2": [
            {
                "cardId": f"pcp-painel-{int(time.time())}",
                "card": {
                    "header": {"title": title, "subtitle": subtitle},
                    "sections": [{"widgets": widgets}],
                },
            }
        ]
    }
    res = requests.post(
        webhook_url,
        json=payload,
        headers={"Content-Type": "application/json; charset=UTF-8"},
        verify=False,
        timeout=25,
    )
    if res.status_code not in (200, 201):
        raise RuntimeError(f"Google Chat retornou {res.status_code}: {res.text[:300]}")
    return True


def save_last_send_status(status, message, origin, image_url="", slot_key=""):
    now_dt = now_brt()
    now_str = now_dt.strftime("%d/%m/%Y às %H:%M")
    payload = {
        "cell_key": "pcp_gchat_last_send",
        "value": json.dumps({
            "sent_at": now_str,
            "sent_iso": now_dt.isoformat(),
            "origin": origin,
            "status": status,
            "image_url": image_url,
            "slot_key": slot_key,
            "message": message,
        }, ensure_ascii=False),
        "updated_at": now_dt.isoformat(),
    }
    try:
        requests.post(
            f"{SUPABASE_URL}/rest/v1/performance_metrics",
            json=payload,
            headers=_sb_headers({"Content-Type": "application/json", "Prefer": "resolution=merge-duplicates"}),
            verify=False,
            timeout=15,
        )
    except Exception:
        pass


def fetch_last_send_status():
    metrics = fetch_performance_metrics(["pcp_gchat_last_send"])
    raw = metrics.get("pcp_gchat_last_send")
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    try:
        return json.loads(raw)
    except Exception:
        return {}


def send_base64_image_to_gchat(image_base64, webhook_url="", title="Painel Operacional por Modalidade - CD 994", subtitle="", summary_text="", origin="Manual", slot_key=""):
    cfg = fetch_gchat_config()
    wh = (webhook_url or cfg.get("webhookUrl") or "").strip()
    if not wh:
        raise RuntimeError("Webhook do GChat não configurado em pcp_gchat_config.")
    raw_b64 = image_base64.split(",", 1)[-1]
    png_bytes = base64.b64decode(raw_b64)
    img_url = upload_png_to_supabase(png_bytes)
    now_str = now_brt().strftime("%d/%m/%Y às %H:%M")
    sub = subtitle or f"Atualizado em {now_str} • Envio {origin}"
    post_image_card_to_gchat(wh, img_url, title, sub, summary_text)
    save_last_send_status("success", f"Enviado com sucesso ({origin}) em {now_str}", origin, img_url, slot_key)
    return img_url


def send_operational_panel_to_gchat(origin="Manual", preview_only=False, slot_key=""):
    cfg = fetch_gchat_config()
    webhook_url = (cfg.get("webhookUrl") or "").strip()
    title = cfg.get("title") or "Painel Operacional por Modalidade - CD 994"

    if not preview_only and not webhook_url:
        raise RuntimeError("URL do Webhook do GChat não encontrada em pcp_gchat_config.")

    metrics_cfg = fetch_performance_metrics([
        "pcp_op_meta_faturamento",
        "pcp_op_cap_aba_m3",
        "pcp_op_cap_venda_m3",
        "pcp_op_cap_courrier_ped",
    ])
    meta_fat = float(metrics_cfg.get("pcp_op_meta_faturamento") or 1268000)
    cap_aba = float(metrics_cfg.get("pcp_op_cap_aba_m3") or 500)
    cap_venda = float(metrics_cfg.get("pcp_op_cap_venda_m3") or 623)
    cap_courrier = float(metrics_cfg.get("pcp_op_cap_courrier_ped") or 1000)

    print("[GCHAT] Buscando carteira PCP no Supabase...")
    rows = fetch_all_pcp_rows()
    modal_map = fetch_modal_map()
    m = compute_operational_metrics(rows, modal_map, meta_fat, cap_aba, cap_venda, cap_courrier)

    now_str = now_brt().strftime("%d/%m/%Y às %H:%M")
    html = build_panel_html(m, now_str)
    out_png = Path(tempfile.gettempdir()) / "pcp_painel_operacional_latest.png"
    print(f"[GCHAT] Renderizando imagem PNG HD 3x do painel ({len(rows)} registros)...")
    render_html_to_png(html, out_png)

    if preview_only:
        print(f"[GCHAT PREVIEW] Imagem gerada em: {out_png}")
        return str(out_png)

    png_bytes = out_png.read_bytes()
    print("[GCHAT] Subindo imagem para Supabase Storage...")
    img_url = upload_png_to_supabase(png_bytes)

    summary_text = (
        f"Pedidos: {fmt_br_int(m['tot_cons_peds'])}  |  "
        f"Peças: {fmt_br_int(m['tot_cons_pecas'])}  |  "
        f"Cubagem: {int(round(m['tot_cons_vol']))} m³  |  "
        f"Faturamento: R$ {fmt_br_dec(m['vlr_cons'], 2)} ({int(round(m['pct_meta']))}% da meta)"
    )
    subtitle = f"Atualizado em {now_str} • Envio {origin}"
    print("[GCHAT] Enviando card com imagem para o grupo no Google Chat...")
    post_image_card_to_gchat(webhook_url, img_url, title, subtitle, summary_text)
    save_last_send_status("success", f"Enviado com sucesso ({origin}) em {now_str}", origin, img_url, slot_key)
    print(f"[GCHAT SUCESSO] Painel enviado ({origin})! Imagem: {img_url}")
    return img_url


def check_and_run_schedule(tolerance_minutes=14):
    cfg = fetch_gchat_config()
    if not cfg.get("enabled"):
        print("[GCHAT SCHEDULE] Agendamento desativado em pcp_gchat_config. Nada a fazer.")
        return False
    if not (cfg.get("webhookUrl") or "").strip():
        print("[GCHAT SCHEDULE] Webhook não configurado. Nada a fazer.")
        return False

    schedules = [str(s).strip() for s in (cfg.get("schedules") or []) if str(s).strip()]
    if not schedules:
        print("[GCHAT SCHEDULE] Nenhum horário cadastrado em pcp_gchat_config.")
        return False

    now_dt = now_brt()
    today_sigla = WEEKDAY_PT[now_dt.weekday()]
    allowed_days = [str(d).upper().replace("Á", "A") for d in (cfg.get("days") or [])]
    if allowed_days and today_sigla not in allowed_days:
        print(f"[GCHAT SCHEDULE] Hoje ({today_sigla}) não está nos dias ativos {allowed_days}.")
        return False

    now_minutes = now_dt.hour * 60 + now_dt.minute
    last_send = fetch_last_send_status()
    last_slot = str(last_send.get("slot_key") or "")

    for hhmm in sorted(schedules):
        try:
            parts = hhmm.split(":")
            sched_min = int(parts[0]) * 60 + int(parts[1])
        except Exception:
            continue
        diff = now_minutes - sched_min
        # Janela 0..tolerance_minutes garante que mesmo com atraso do cron na nuvem, o horário é entregue sem falhar
        if 0 <= diff <= tolerance_minutes:
            slot_key = f"{now_dt.strftime('%Y-%m-%d')}_{hhmm}"
            if last_slot == slot_key:
                print(f"[GCHAT SCHEDULE] Horário {hhmm} (slot {slot_key}) já foi enviado anteriormente. Pulando duplicata.")
                return False
            print(f"[GCHAT SCHEDULE] Horário {hhmm} ({today_sigla}, BRT {now_dt.strftime('%H:%M')}) correspondido! Disparando...")
            send_operational_panel_to_gchat(origin=f"Agendado ({hhmm})", slot_key=slot_key)
            return True

    print(f"[GCHAT SCHEDULE] Sem horário correspondente agora ({today_sigla} {now_dt.strftime('%H:%M')} BRT). Agendados: {schedules}")
    return False


if __name__ == "__main__":
    arg = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        if arg == "--preview":
            send_operational_panel_to_gchat(origin="Preview", preview_only=True)
        elif arg == "--check-schedule":
            check_and_run_schedule(tolerance_minutes=14)
        elif arg == "--scheduled":
            send_operational_panel_to_gchat(origin="Agendado")
        else:
            send_operational_panel_to_gchat(origin="Manual")
    except Exception as e:
        print(f"[GCHAT ERRO] {e}", file=sys.stderr)
        save_last_send_status("error", str(e), "Agendado" if arg in ("--scheduled", "--check-schedule") else "Manual")
        sys.exit(1)
