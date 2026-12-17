"""
Sincronizador Autônomo e Sentinela Unificado: Oracle MLPDW -> Supabase
========================================================================
Copie este arquivo e 'atualizar_carteira_servidor.bat' para a Área de Trabalho 
do servidor da empresa (ml-ibm-vpnts02).

Ele roda automaticamente:
1. Faz a sincronização imediata da Carteira PCP J's Martins (7.900+ registros).
2. Mantém o Modo Sentinela Unificado ativo na barra de tarefas para responder:
   - Botão 'Atualizar Carteira' no site (canal: pcp_sync_command)
   - Botão 'Atualizar Supply' no site   (canal: supply_sync_command)
"""

import os
import sys
import json
import time
import atexit
import socket
import secrets
import base64
import hashlib
import hmac
import re
import datetime
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import urllib3
import requests
from requests.adapters import HTTPAdapter

urllib3.disable_warnings()

# Sessão HTTP compartilhada com Keep-Alive e pool de conexões para o Supabase
SUPA_HTTP = requests.Session()
_supa_adapter = HTTPAdapter(pool_connections=16, pool_maxsize=16)
SUPA_HTTP.mount("https://", _supa_adapter)
SUPA_HTTP.mount("http://", _supa_adapter)

def _disable_windows_quick_edit():
    """Desativa o Modo QuickEdit do console Windows para evitar que um clique na janela pause o sincronizador."""
    if os.name != "nt":
        return
    try:
        import ctypes
        kernel32 = ctypes.windll.kernel32
        h_stdin = kernel32.GetStdHandle(-10)  # STD_INPUT_HANDLE
        mode = ctypes.c_uint32()
        if kernel32.GetConsoleMode(h_stdin, ctypes.byref(mode)):
            ENABLE_QUICK_EDIT_MODE = 0x0040
            ENABLE_EXTENDED_FLAGS = 0x0080
            new_mode = (mode.value & ~ENABLE_QUICK_EDIT_MODE) | ENABLE_EXTENDED_FLAGS
            kernel32.SetConsoleMode(h_stdin, new_mode)
    except Exception:
        pass

_disable_windows_quick_edit()

BASE_DIR = Path(__file__).resolve().parent
STATUS_FILE = BASE_DIR / "sync_pcp_status.json"
CACHE_JSON_FILE = BASE_DIR / "pcp_planning_summary.json"

def _load_local_dotenv():
    """Carrega .env local (pasta do script, pai ou CWD) para credenciais R2/Supabase quando executado standalone."""
    for env_path in (BASE_DIR / ".env", BASE_DIR.parent / ".env", Path.cwd() / ".env"):
        try:
            if not env_path.exists():
                continue
            for raw_line in env_path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
            break
        except Exception:
            pass

_load_local_dotenv()


def _r2_is_configured_embedded() -> bool:
    return bool(
        os.environ.get("R2_ACCOUNT_ID", "").strip()
        and os.environ.get("R2_ACCESS_KEY_ID", "").strip()
        and os.environ.get("R2_SECRET_ACCESS_KEY", "").strip()
    )


def _r2_upload_bytes_embedded(object_key: str, data: bytes, content_type: str = "application/json", timeout: int = 90) -> bool:
    """Upload direto para Cloudflare R2 (AWS SigV4 puro, sem depender de boto3 nem arquivo externo)."""
    account_id = os.environ.get("R2_ACCOUNT_ID", "").strip()
    bucket = os.environ.get("R2_BUCKET", "magalog-dados").strip() or "magalog-dados"
    access_key = os.environ.get("R2_ACCESS_KEY_ID", "").strip()
    secret_key = os.environ.get("R2_SECRET_ACCESS_KEY", "").strip()
    if not (account_id and access_key and secret_key):
        return False

    clean_key = object_key.lstrip("/")
    host = f"{account_id}.r2.cloudflarestorage.com"
    path = f"/{bucket}/{clean_key}"
    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    region = "auto"
    service = "s3"

    payload_hash = hashlib.sha256(data).hexdigest()
    headers_to_sign = {
        "content-type": content_type,
        "host": host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    signed_keys = sorted(headers_to_sign.keys())
    canonical_headers = "".join(f"{k}:{headers_to_sign[k]}\n" for k in signed_keys)
    signed_headers = ";".join(signed_keys)
    canonical_req = "\n".join(["PUT", path, "", canonical_headers, signed_headers, payload_hash])
    cred_scope = f"{date_stamp}/{region}/{service}/aws4_request"
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256",
        amz_date,
        cred_scope,
        hashlib.sha256(canonical_req.encode("utf-8")).hexdigest(),
    ])

    def _sign(key: bytes, msg: str) -> bytes:
        return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()

    k_date = _sign(("AWS4" + secret_key).encode("utf-8"), date_stamp)
    k_region = _sign(k_date, region)
    k_service = _sign(k_region, service)
    k_signing = _sign(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    auth_header = f"AWS4-HMAC-SHA256 Credential={access_key}/{cred_scope}, SignedHeaders={signed_headers}, Signature={signature}"
    url = f"https://{host}{path}"
    r = SUPA_HTTP.put(
        url,
        data=data,
        headers={
            "Content-Type": content_type,
            "x-amz-content-sha256": payload_hash,
            "x-amz-date": amz_date,
            "Authorization": auth_header,
        },
        timeout=timeout,
        verify=False,
    )
    if r.status_code in (200, 201, 204):
        return True
    raise RuntimeError(f"R2 HTTP {r.status_code}: {r.text[:160]}")

# Credenciais Oracle MLPDW
ORACLE_USER = os.environ.get("ORACLE_USER", "JOH_GOMES")
ORACLE_PWD = os.environ.get("ORACLE_PWD", "m@SSW0RD")
ORACLE_DSN = os.environ.get("ORACLE_DSN", "MLPDW")
ORACLE_HOST = os.environ.get("ORACLE_HOST", "mlpdwpkg.magazineluiza.intranet")
ORACLE_HOST_FALLBACK = "100.64.0.6"
ORACLE_PORT = int(os.environ.get("ORACLE_PORT", 1524))
ORACLE_SERVICE = os.environ.get("ORACLE_SERVICE", "MLPDW")

# Credenciais Supabase com fallback seguro embutido
DEFAULT_SUPABASE_URL = "https://lihxhfcduoaftsvxhsio.supabase.co"
DEFAULT_SUPABASE_KEY = "sb_publishable_5nov7U2W5WelFQnB_c8vJQ_4D8gI4Sh"

SUPABASE_URL = os.environ.get("VITE_SUPABASE_URL", "") or DEFAULT_SUPABASE_URL
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "") or os.environ.get("VITE_SUPABASE_ANON_KEY", "") or DEFAULT_SUPABASE_KEY

# Query PCP Carteira (53 colunas)
ORACLE_QUERY = """
select 
 max(a.filorig) filorig,
 max(a.codfil) codfil,
 max(a.filentrega) filentrega,
 max(a.numlote) numlote,
 max(a.fllibfat) fllibfat,
 max(a.tpnota) tpnota,
 a.numpedven,
 max(a.numpedcomp) numpedcomp,
 max(a.dtpedido) dtpedido,
 max(a.dtentrega) dtentrega,
 max(a.dtlibfat) dtlibfat,
 max(a.preventrega) preventrega,
 max( cast(a.coditprod || a.digitprod as int)) item,
 max(a.codproddf) ibm,
 max(a.descricao) descricao,
 max(a.coditforn) ref,
 max(bb.fantasia) fantasia,
 max(a.qtcomp) qtcomp,
 max(a.fisico) fisico,
 max(a.resfis) resfis,
 max(a.logico) logico,
 max(a.reslog) reslog,
 max(a.tecnico) tecnico,
 max(a.futuro) futuro,
 max(a.transito) transito,
 max(case to_char(a.status)
    when '1' then 'NAO LIBERADO'
    when '2' then 'LIBERADO'
    when '3' then 'LOTE MONTADO'
    when '4' then 'LOTE EM SEPARACAO'
    when '5' then 'LOTE EM CONFERENCIA'
    when '6' then 'CONFERIDO AGUARDA FATURAMENTO'
    when '7' then 'STATUS NÃO DEFINIDO'
    when '8' then 'VENDA PENDETE SEFAZ'
    when '9' then 'BLOQUEADO EXPEDICAO'
    else to_char(a.status)
 end) status,
 max(a.situacao) situacao,
 max(a.linha) linha,
 max(d.linha_ajustada) linha_ajustada,
 max(d.nucleo) nucleo,
 max(a.familia) familia,
 max(a.codrota) codrota,
 max(a.descricaorota) descricaorota,
 max(a.codmodal) codmodal,
 max(a.descricaomodal) descricaomodal,
 max(decode(nvl(a.numlote, 0), 0, 'EM CARTEIRA', 'EM PROCESSO')) status_operacao,
 max(b.tp_operacao) operacao,
 max(a.dtalter) dtalter,
 max(trunc(((a.altura * a.largura * a.comp) * a.qtcomp) / 1000000, 3)) cub_tot,
 max(a.pesoliq) pesoliq,
 max(a.precounit) precounit,
 max(a.vltotal) vltotal,
 max(b.qtped) qtped,
 max(a.flestornocxa) flag_estorno_caixa,
 count(1) n, 
 max(a.turnoagendado) turnoagendado,
 max(a.dtentregaagendada) dtentregaagendada,
 max(a.cod_vendedor) cod_vendedor,
 max(a.prazo_entrega) prazo_entrega,
 max(a.data_entrega_prevista) data_entrega_prevista,
 max(a.cep_entrega) cep_entrega,
 max(h.dtlibfat_mod) dt_hr_libfat,
 max(b.faixa_dias_reduzida) faixa_dias_reduzida
  from usr_cargadiaria.mag_t_pedidos_wms      a, 
       usr_cargadiaria.mag_t_produto_gemco    aa,
       adm.mag_t_dados_fornec                 bb,
       usr_luizagol.mag_t_rellog_calc_cartped b, 
       usr_luizagol.mag_t_rellog_cad_filial   c, 
       usr_luizagol.mag_t_rellog_cad_linha    d, 
       usr_luizagol.mag_t_rellog_cad_modal    e, 
       usr_luizagol.mag_t_rellog_cad_rota     f, 
       usr_luizagol.mag_t_rellog_cad_promocao g,
       usr_logistica.mag_t_pedidos_wms_60     h
 where a.coditprod = aa.coditprod           
   and aa.codforne = bb.codforne(+)         
   and a.filorig = b.filorig(+)             
   and a.numpedven = b.numpedven(+)         
   and a.coditprod = b.coditprod(+)         
   and a.filentrega = c.codfil(+)           
   and a.codlin = d.codlinha(+)             
   and a.codmodal = e.codmodal(+)           
   and a.codrota = f.codrota(+)             
   and b.codigo_promocao = g.codpromocao(+) 
   and nvl(c.status, 0) = 0                 
   and nvl(d.status, 0) = 0                 
   and nvl(e.status, 0) = 0                 
   and nvl(f.status, 0) = 0                 
   and nvl(g.status, 0) = 0
   and a.numpedven = h.numpedven(+)
   and a.filorig in (994)  
   and a.FILENTREGA <> 98
 group by a.numpedven, a.coditprod
 order by n desc
"""

# Query Supply Lojas Otimizada (Filtra CD 994 primeiro para evitar full scan no DBLink @PRODUCAO)
SUPPLY_QUERY = """
WITH PRODUTOS_994 AS (
    SELECT /*+ MATERIALIZE */
        A.CODFIL,
        A.CODITPROD,
        NVL(A.FISICO, 0) AS FISICO_994,
        NVL(A.TECNICO, 0) AS TECNICO_994,
        NVL(A.RESFIS, 0) AS RESFIS_994,
        NVL(A.RESLOG, 0) AS RESLOG_994,
        NVL(A.LOGICO, 0) AS LOGICO_994,
        NVL(A.TRANSITO, 0) AS TRANSITO_994,
        (NVL(A.FISICO, 0) + NVL(A.TECNICO, 0)) AS ESTOQUE_994
    FROM GEMCO.CAD_PRODLOC@PRODUCAO A
    WHERE A.CODFIL = 994
      AND (NVL(A.FISICO, 0) + NVL(A.TECNICO, 0) > 0)
)
SELECT /*+ LEADING(P) */
    P.CODFIL,
    P.CODITPROD || B.DIGITPROD AS CODIGO_PRODUTO,
    B.CODPRODDF,
    C.DESCRICAO,
    P.FISICO_994,
    P.TECNICO_994,
    P.RESFIS_994,
    P.RESLOG_994,
    P.LOGICO_994,
    P.TRANSITO_994,
    P.ESTOQUE_994,
    L.CODFIL AS FILIAL,
    NVL(L.FISICO, 0) AS FISICO,
    NVL(L.TECNICO, 0) AS TECNICO,
    NVL(L.RESFIS, 0) AS RESFIS,
    NVL(L.RESLOG, 0) AS RESLOG,
    NVL(L.LOGICO, 0) AS LOGICO,
    NVL(L.TRANSITO, 0) AS TRANSITO,
    NVL(L.FISICO, 0) + NVL(L.TECNICO, 0) AS ESTOQUE_LOJA,
    D.CMUP,
    (P.ESTOQUE_994 * NVL(D.CMUP, 0)) AS VALOR_ESTOQUE_994,
    CASE WHEN NVL(L.FISICO, 0) > 0 THEN 'LOJA COM FISICO' ELSE 'LOJA SEM FISICO' END AS STATUS_ESTOQUE,
    D.DESCLINHA
FROM PRODUTOS_994 P
LEFT JOIN GEMCO.CAD_PRODLOC@PRODUCAO L
    ON L.CODITPROD = P.CODITPROD
    AND L.CODFIL IN (
        727, 742, 743, 745, 755, 757, 873,
        1345, 1347, 1207, 1386, 1363, 1344,
        1341, 1236, 984, 820, 785, 736, 752,
        746, 751, 802, 710, 734, 740, 809,
        840, 778, 835, 846, 662, 842, 857,
        871, 872, 1206, 1217, 1349, 1223,
        1376, 761, 765, 847, 1411
    )
LEFT JOIN GEMCO.CAD_ITPROD@PRODUCAO B ON B.CODITPROD = P.CODITPROD
LEFT JOIN GEMCO.CAD_PROD@PRODUCAO C ON C.CODPROD = B.CODPROD
LEFT JOIN ADM.MAG_T_ARVORE_PRODUTO D ON D.CODITPROD = P.CODITPROD
ORDER BY P.CODITPROD, L.CODFIL
"""

def write_status(data):
    """Atualiza status local e notifica Supabase"""
    try:
        data["updated_at"] = datetime.datetime.now().isoformat()
        try:
            with open(STATUS_FILE, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
        except Exception:
            pass
    except Exception:
        pass

    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics"
        headers = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates"
        }
        payload = {
            "cell_key": "pcp_sync_command",
            "value": json.dumps(data, ensure_ascii=False),
            "updated_at": datetime.datetime.now().isoformat()
        }
        requests.post(url, headers=headers, json=payload, verify=False, timeout=8)
    except Exception:
        pass

def write_supply_status(data):
    """Atualiza status do Supply no Supabase"""
    try:
        data["updated_at"] = datetime.datetime.now().isoformat()
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics"
        headers = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates"
        }
        payload = {
            "cell_key": "supply_sync_command",
            "value": json.dumps(data, ensure_ascii=False),
            "updated_at": datetime.datetime.now().isoformat()
        }
        requests.post(url, headers=headers, json=payload, verify=False, timeout=8)
    except Exception:
        pass

def get_oracle_connection():
    """Conecta ao Oracle usando pyodbc (DSN MLPDW) ou oracledb"""
    errors = []
    try:
        import pyodbc
        for conn_str in [
            f"DSN={ORACLE_DSN};UID={ORACLE_USER};PWD={ORACLE_PWD};DBQ={ORACLE_DSN};",
            f"DSN={ORACLE_DSN};UID={ORACLE_USER};PWD={ORACLE_PWD};",
            f"DRIVER={{Oracle em OraClient11g_home1}};DBQ={ORACLE_DSN};UID={ORACLE_USER};PWD={ORACLE_PWD};"
        ]:
            try:
                name = conn_str.split(";")[0]
                print(f"[ORACLE] Conectando via ODBC ({name})...")
                conn = pyodbc.connect(conn_str, timeout=15)
                print("[ORACLE] Conectado com sucesso via ODBC!")
                return conn, "pyodbc_odbc"
            except Exception as e:
                errors.append(f"pyodbc ({name}): {e}")
    except ImportError:
        errors.append("pyodbc não instalado")

    client_bin = r"C:\Oracle\product\11.2.0\client_1\bin"
    if os.path.exists(client_bin):
        try:
            import oracledb
            try:
                oracledb.init_oracle_client(lib_dir=client_bin)
            except Exception:
                pass
            dsn = oracledb.makedsn(ORACLE_HOST, ORACLE_PORT, service_name=ORACLE_SERVICE)
            conn = oracledb.connect(user=ORACLE_USER, password=ORACLE_PWD, dsn=dsn)
            print("[ORACLE] Conectado com sucesso via oracledb thick!")
            return conn, "oracledb_thick"
        except Exception as e:
            errors.append(f"oracledb thick: {e}")

    try:
        import oracledb
        for host in [ORACLE_HOST, ORACLE_HOST_FALLBACK]:
            try:
                print(f"[ORACLE] Tentando oracledb thin mode em {host}...")
                dsn = oracledb.makedsn(host, ORACLE_PORT, service_name=ORACLE_SERVICE)
                conn = oracledb.connect(user=ORACLE_USER, password=ORACLE_PWD, dsn=dsn)
                print(f"[ORACLE] Conectado via thin em {host}!")
                return conn, "oracledb_thin"
            except Exception as e:
                errors.append(f"oracledb thin ({host}): {e}")
    except ImportError:
        errors.append("oracledb não instalado")

    raise RuntimeError("Falha ao conectar no Oracle MLPDW:\n" + "\n".join(errors))

INT_COLS = {
    "filorig", "codfil", "filentrega", "tpnota", "filial",
    "qtcomp", "fisico", "resfis", "logico", "reslog", "tecnico",
    "futuro", "transito", "qtped"
}

FLOAT_COLS = {
    "cub_tot", "pesoliq", "precounit", "vltotal",
    "fisico_994", "tecnico_994", "resfis_994", "reslog_994", "logico_994", "transito_994", "estoque_994",
    "estoque_loja", "cmup", "valor_estoque_994"
}

def serialize_row(col_names, row):
    item = {}
    for col, val in zip(col_names, row):
        k = col.lower()
        if val is None or str(val).strip() in ("", "None", "null", "NULL"):
            item[k] = None
        elif k in INT_COLS:
            try:
                item[k] = int(round(float(str(val).replace(",", "."))))
            except (ValueError, TypeError):
                item[k] = None
        elif k in FLOAT_COLS:
            try:
                item[k] = round(float(str(val).replace(",", ".")), 4)
            except (ValueError, TypeError):
                item[k] = 0.0
        elif isinstance(val, (datetime.date, datetime.datetime)):
            item[k] = val.strftime("%Y-%m-%d %H:%M:%S")
        else:
            s = str(val).strip()
            if s.endswith(".0") and k in {"item", "ibm", "codmodal", "numpedven", "numlote", "codrota"}:
                s = s[:-2]
            item[k] = s if s else None
    return item

def sync_carteira():
    """Executa a sincronização completa da Carteira PCP J's Martins"""
    start_time = time.time()
    conn = None
    print("\n" + "=" * 70)
    print("INICIANDO SINCRONIZAÇÃO AUTOMÁTICA DA CARTEIRA PCP J'S MARTINS")
    print("=" * 70)

    try:
        write_status({
            "status": "running",
            "step": "connecting",
            "progress": 10,
            "message": "Conectando ao banco Oracle MLPDW..."
        })

        conn, driver_used = get_oracle_connection()
        print(f"[ORACLE] Conexão estabelecida com sucesso usando '{driver_used}'.")

        write_status({
            "status": "running",
            "step": "querying",
            "progress": 30,
            "message": "Executando consulta SQL da Carteira (53 colunas)..."
        })

        print("[ORACLE] Executando consulta da Carteira...")
        t_oracle = time.time()
        cursor = conn.cursor()
        try:
            cursor.arraysize = 5000
        except Exception:
            pass
        cursor.execute(ORACLE_QUERY)
        col_names = [d[0] for d in cursor.description]
        rows = cursor.fetchall()
        total_rows = len(rows)
        t_oracle_elapsed = round(time.time() - t_oracle, 1)
        print(f"[ORACLE] Total de pedidos/itens retornados: {total_rows:,} registros em {t_oracle_elapsed}s.")

        if total_rows == 0:
            print("[AVISO] Nenhum registro retornado da consulta.")
            write_status({
                "status": "success",
                "step": "completed",
                "progress": 100,
                "total": 0,
                "message": "Nenhum dado retornado para a Carteira."
            })
            return {"success": True, "count": 0}

        write_status({
            "status": "running",
            "step": "clearing",
            "progress": 50,
            "total_found": total_rows,
            "message": f"{total_rows:,} registros obtidos. Limpando dados antigos no Supabase..."
        })

        # Limpa dados antigos da filial 994
        t_del = time.time()
        del_headers = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}"
        }
        del_res = SUPA_HTTP.delete(
            f"{SUPABASE_URL}/rest/v1/pcp_js_martins?filorig=eq.994",
            headers=del_headers,
            verify=False,
            timeout=45
        )
        if del_res.status_code not in (200, 204):
            print(f"[SUPABASE WARNING] Limpeza retornou status {del_res.status_code}")
        print(f"[SUPABASE] Limpeza concluída em {round(time.time() - t_del, 1)}s.")

        write_status({
            "status": "running",
            "step": "uploading",
            "progress": 60,
            "total_found": total_rows,
            "message": f"Gravando {total_rows:,} registros em paralelo no Supabase..."
        })

        t_up = time.time()
        batch_size = 500
        serialized = [serialize_row(col_names, r) for r in rows]
        batches = [
            (i // batch_size + 1, serialized[i : i + batch_size])
            for i in range(0, total_rows, batch_size)
        ]
        total_batches = len(batches)

        headers = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
            "Prefer": "return=minimal"
        }

        def _upload_batch(b_idx, batch):
            last_err = None
            for attempt in range(3):
                try:
                    res = SUPA_HTTP.post(
                        f"{SUPABASE_URL}/rest/v1/pcp_js_martins",
                        headers=headers,
                        json=batch,
                        verify=False,
                        timeout=45
                    )
                    if res.status_code in (200, 201):
                        return b_idx, len(batch)
                    last_err = f"{res.status_code} - {res.text[:200]}"
                except Exception as e:
                    last_err = str(e)
                time.sleep(1.0 * (attempt + 1))
            raise RuntimeError(f"Erro ao inserir lote {b_idx}: {last_err}")

        inserted_total = 0
        completed_batches = 0
        last_status_ts = 0.0

        with ThreadPoolExecutor(max_workers=6) as pool:
            futs = [pool.submit(_upload_batch, b_idx, batch) for b_idx, batch in batches]
            for fut in as_completed(futs):
                _, batch_len = fut.result()
                inserted_total += batch_len
                completed_batches += 1
                now_ts = time.time()
                if completed_batches == total_batches or (now_ts - last_status_ts) >= 1.5:
                    last_status_ts = now_ts
                    pct = 60 + int((inserted_total / total_rows) * 35)
                    write_status({
                        "status": "running",
                        "step": "uploading",
                        "progress": pct,
                        "current_batch": completed_batches,
                        "total_batches": total_batches,
                        "inserted": inserted_total,
                        "total": total_rows,
                        "message": f"Gravando lote {completed_batches}/{total_batches} ({inserted_total:,}/{total_rows:,})..."
                    })

        t_up_elapsed = round(time.time() - t_up, 1)
        elapsed = round(time.time() - start_time, 1)
        success_msg = f"Carteira atualizada com sucesso! {inserted_total:,} itens sincronizados em {elapsed}s (Oracle {t_oracle_elapsed}s · Upload {t_up_elapsed}s)."
        print(f"\n[SUCESSO] {success_msg}\n")

        write_status({
            "status": "success",
            "step": "completed",
            "progress": 100,
            "total": inserted_total,
            "elapsed_seconds": elapsed,
            "message": success_msg
        })
        return {"success": True, "count": inserted_total, "elapsed": elapsed}

    except Exception as e:
        err_text = str(e)
        print(f"\n[FALHA NA SINCRONIZAÇÃO] {err_text}\n")
        write_status({
            "status": "error",
            "step": "failed",
            "progress": 0,
            "message": err_text
        })
        return {"success": False, "error": err_text}
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass

def sync_supply():
    """Executa a sincronização de Supply Lojas"""
    start_time = time.time()
    conn = None
    print("\n" + "=" * 70)
    print("INICIANDO SINCRONIZAÇÃO DE SUPPLY LOJAS (CD 994 x 45 Lojas)")
    print("=" * 70)

    try:
        write_supply_status({
            "status": "running",
            "step": "connecting",
            "progress": 10,
            "message": "Conectando ao Oracle MLPDW..."
        })

        conn, driver_used = get_oracle_connection()
        print(f"[ORACLE] Conexão estabelecida com sucesso usando '{driver_used}'.")
        write_supply_status({
            "status": "running",
            "step": "querying",
            "progress": 30,
            "message": "Consultando estoque Supply de 45 lojas no Oracle..."
        })

        print("[ORACLE] Executando consulta SQL do Supply (CD 994 com estoque > 0 x 45 Lojas)...")
        print("[ORACLE] Aguardando retorno da query no banco Oracle MLPDW...")
        q_start = time.time()
        cursor = conn.cursor()
        cursor.execute(SUPPLY_QUERY)
        col_names = [d[0] for d in cursor.description]
        rows = cursor.fetchall()
        total_rows = len(rows)
        q_time = round(time.time() - q_start, 1)
        print(f"[ORACLE] Total retornado Supply: {total_rows:,} registros em {q_time}s.")

        cursor.close()
        conn.close()
        conn = None

        if total_rows == 0:
            write_supply_status({
                "status": "success",
                "step": "completed",
                "progress": 100,
                "total": 0,
                "message": "Nenhum dado retornado para Supply."
            })
            return {"success": True, "count": 0}

        write_supply_status({
            "status": "running",
            "step": "clearing",
            "progress": 50,
            "total_found": total_rows,
            "message": f"Obtidos {total_rows:,} registros. Limpando tabela antiga no Supabase..."
        })

        # Limpa dados de supply_lojas
        print("[SUPABASE] Limpando tabela antiga de supply_lojas...")
        del_res = requests.delete(
            f"{SUPABASE_URL}/rest/v1/supply_lojas?codfil=eq.994",
            headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"},
            verify=False,
            timeout=30
        )
        print(f"[SUPABASE] Limpeza concluída (Status {del_res.status_code}).")

        write_supply_status({
            "status": "running",
            "step": "uploading",
            "progress": 60,
            "total_found": total_rows,
            "message": f"Gravando {total_rows:,} registros em lotes no Supabase..."
        })

        batch_size = 500
        serialized = [serialize_row(col_names, r) for r in rows]
        inserted = 0
        total_batches = (total_rows + batch_size - 1) // batch_size
        headers = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
            "Prefer": "return=minimal"
        }

        for i in range(0, total_rows, batch_size):
            batch = serialized[i : i + batch_size]
            b_idx = i // batch_size + 1
            res = requests.post(
                f"{SUPABASE_URL}/rest/v1/supply_lojas",
                headers=headers,
                json=batch,
                verify=False,
                timeout=45
            )
            if res.status_code not in (200, 201):
                raise RuntimeError(f"Erro ao inserir lote Supply {b_idx}: {res.status_code} - {res.text}")
            inserted += len(batch)
            pct = 60 + int((inserted / total_rows) * 35)
            if b_idx % 10 == 0 or inserted == total_rows:
                print(f"[SUPABASE] Progresso Supply: lote {b_idx}/{total_batches} ({inserted:,}/{total_rows:,} registros)...")
            write_supply_status({
                "status": "running",
                "step": "uploading",
                "progress": pct,
                "current_batch": b_idx,
                "total_batches": total_batches,
                "inserted": inserted,
                "total": total_rows,
                "message": f"Gravando lote {b_idx}/{total_batches} ({inserted:,}/{total_rows:,})..."
            })

        elapsed = round(time.time() - start_time, 1)
        success_msg = f"Supply sincronizado com sucesso! {inserted:,} itens em {elapsed}s."
        print(f"[SUCESSO SUPPLY] {success_msg}")
        write_supply_status({
            "status": "success",
            "step": "completed",
            "progress": 100,
            "total": inserted,
            "elapsed_seconds": elapsed,
            "message": success_msg
        })
        return {"success": True, "count": inserted, "elapsed": elapsed}

    except Exception as e:
        err_msg = str(e)
        print(f"[ERRO SUPPLY] {err_msg}")
        write_supply_status({"status": "error", "progress": 0, "message": err_msg})
        return {"success": False, "error": err_msg}
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass

def get_supabase_command():
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.pcp_sync_command&select=value"
        res = requests.get(url, headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}, verify=False, timeout=8)
        if res.status_code == 200:
            data = res.json()
            if data and "value" in data[0]:
                return json.loads(data[0]["value"])
    except Exception:
        pass
    return None

def get_supabase_supply_command():
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.supply_sync_command&select=value"
        res = requests.get(url, headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}, verify=False, timeout=8)
        if res.status_code == 200:
            data = res.json()
            if data and "value" in data[0]:
                return json.loads(data[0]["value"])
    except Exception:
        pass
    return None

def get_supabase_estoque_command():
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.estoque_sync_command&select=value"
        res = requests.get(url, headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}, verify=False, timeout=8)
        if res.status_code == 200:
            data = res.json()
            if data and "value" in data[0]:
                return json.loads(data[0]["value"])
    except Exception:
        pass
    return None

# Configuração ODBC WIS
WIS_DSN = os.environ.get("WIS_DSN", "wis")
WIS_USER = os.environ.get("WIS_USER", "joh_gomes")
WIS_PWD = os.environ.get("WIS_PWD", "vAstLW3Ut4Opr2FAhoD251uj!H")

MAPPING_CATEGORIAS = {
    '99ACE': 'Madeira',
    '99AER': 'Mercado',
    '99ALM': 'Mercado',
    '99BDC': 'Mercado',
    '99BEB': 'Mercado',
    '99COF': 'Cofre',
    '99COL': 'Colchão/Estofado',
    '99DIV': 'Diversos',
    '99ECC': 'Colchão/Estofado',
    '99EIS': 'Diversos',
    '99HIG': 'Mercado',
    '99LIM': 'Mercado',
    '99LIV': 'Mercado',
    '99LNB': 'Eletro Pesado',
    '99MOV': 'Madeira',
    '99PDE': 'Diversos',
    '99PET': 'Mercado',
    '99PNE': 'Pneu',
    '99TV': 'Imagem'
}

CAPACIDADES = {
    'Cofre': 127,
    'Colchão/Estofado': 5226,
    'Diversos': 2975,
    'Eletro Pesado': 13128,
    'Linha Branca': 13128,
    'Imagem': 2535,
    'Madeira': 2798,
    'Mercado': 358,
    'Pneu': 372
}

def get_faixa_dias(dias):
    if dias is None or dias == 0:
        return '0 DIAS'
    if dias <= 7:
        return '7 DIAS'
    if dias <= 30:
        return '30 DIAS'
    if dias <= 90:
        return '90 DIAS'
    if dias <= 120:
        return '120 DIAS'
    return 'ACIMA DE 120 DIAS'

WIS_ESTOQUE_QUERY = """
SELECT 
    TRIM(A.CD_EMPRESA) || ' - ' || TRIM(B.NM_EMPRESA) AS EMPRESA,
    CASE WHEN MOD(TO_NUMBER(SUBSTR(TRIM(A.CD_ENDERECO), 4, 3)), 2) = 0 THEN 'PAR' ELSE 'IMPAR' END AS PARIDADE,
    SUBSTR(TRIM(A.CD_ENDERECO), 1, 1) AS END1,
    SUBSTR(TRIM(A.CD_ENDERECO), 1, 3) AS END2,
    TRIM(A.CD_ENDERECO) AS END3,
    TRIM(L.CD_PRODUTO) AS CODIGO,
    CASE 
        WHEN INSTR(TRIM(L.CD_PRODUTO), '/') > 0 THEN SUBSTR(TRIM(L.CD_PRODUTO), 1, INSTR(TRIM(L.CD_PRODUTO), '/') - 1)
        ELSE TRIM(L.CD_PRODUTO)
    END AS COD_GEMCO,
    TRIM(S.DS_PRODUTO) AS DS_ITEM,
    TO_NUMBER(TRIM(L.QT_ESTOQUE)) AS QNTS,
    TO_NUMBER(TRIM(L.QT_RESERVA_SAIDA)) AS RESERVA,
    TO_NUMBER(TRIM(L.QT_TRANSITO_ENTRADA)) AS TRANSITO,
    (K.VL_ALTURA * K.VL_LARGURA * K.VL_PROFUNDIDADE) / 1000000 AS CUBAGEM,
    ROUND((K.VL_ALTURA * K.VL_LARGURA * K.VL_PROFUNDIDADE) / 1000000 * L.QT_ESTOQUE, 3) AS CUB_TOTAL,
    TRIM(S.CD_CLASSE) AS CLASSE_ITEM,
    TRIM(S.CD_CLASSE) || ' - ' || D.DS_CLASSE AS DS_CLASSE_ITEM,
    TO_NUMBER(TRIM(LI.CD_LINHA)) AS CD_LINHA,
    LI.DS_LINHA,
    TO_NUMBER(TRIM(FA.CD_FAMILIA)) AS CD_FAMILIA,
    FA.DS_FAMILIA,
    TRIM(A.CD_TIPO_ENDERECO) || ' - ' || TRIM(C.DS_TIPO_ENDERECO) AS TIPO_DE_END,
    C.CD_TIPO_ENDERECO,
    C.DS_TIPO_ENDERECO,
    C.QT_CAPAC_PALETES,
    C.QT_PRODUTOS_DISTINTOS,
    C.ID_VARIOS_PRODUTOS,
    C.CD_TIPO_ESTRUTURA,
    C.VL_ALTURA,
    C.VL_LARGURA,
    C.VL_PROFUNDIDADE,
    C.VL_PESO_MAXIMO,
    K.PS_LIQUIDO,
    K.PS_BRUTO,
    TO_NUMBER(REPLACE(((C.VL_ALTURA * C.VL_LARGURA * C.VL_PROFUNDIDADE * C.QT_CAPAC_PALETES)/1000000), '.', '')) AS CUB_ESTRUTURA,
    TRIM(A.CD_CLASSE) || ' - ' || TRIM(D.DS_CLASSE) AS CLASSE_ENDERECO,
    TRIM(A.CD_ROTATIVIDADE) || ' - ' || TRIM(F.DS_ROTATIVIDADE) AS ROTATIVIDADE,
    TRIM(A.CD_SITUACAO) || ' - ' || TRIM(E.DS_SITUACAO) AS SITUACAO,
    TRIM(TA.CD_AREA_ARMAZ) || ' - ' || TRIM(TA.DS_AREA_ARMAZ) AS AREA_ARMEZENAGEM,
    TA.DS_AREA_ERP,
    CASE WHEN TRIM(A.ID_ARMAZ_FLEXIVEL) = 'S' THEN 'SIM' WHEN TRIM(A.ID_ARMAZ_FLEXIVEL) = 'N' THEN 'NAO' END AS FLEXIVEL,
    CASE WHEN TRIM(A.ID_ENDERECO_BAIXO) = 'S' THEN 'BAIXO' WHEN TRIM(A.ID_ENDERECO_BAIXO) = 'N' THEN 'ALTO' END AS NIVEL,
    TRIM(A.TP_PALETE) || ' - ' || TRIM(G.DS_PALETE) AS TIPO_DE_PALETE,
    CASE WHEN (SELECT COUNT(DISTINCT L2.CD_PRODUTO) FROM WIS50.T_ESTOQUE L2 WHERE L2.CD_ENDERECO = A.CD_ENDERECO AND L2.CD_EMPRESA = A.CD_EMPRESA) > 1 THEN 1 ELSE 0 END AS MULTIPLO_CODIGO,
    L.DT_FABRICACAO,
    L.DT_VALIDADE,
    CASE WHEN L.DT_VALIDADE IS NULL THEN NULL WHEN L.DT_VALIDADE < SYSDATE THEN 'VENCIDO' ELSE TO_CHAR(TRUNC(L.DT_VALIDADE - SYSDATE)) END AS DIAS_PARA_VENCIMENTO,
    S.ID_CONTROLE_VALIDADE,
    S.QT_DIAS_BLOQUEIO_VALIDADE,
    TO_CHAR(L.DT_ULTIMO_INVENTARIO, 'DD/MM/YYYY') AS DATA_ARMAZENAGEM,
    TO_CHAR(DET.MAX_DT_SEPARACAO, 'DD/MM/YYYY') AS DATA_SEPARACAO,
    ROUND(SYSDATE - L.DT_ULTIMO_INVENTARIO) AS DIAS_ARMAZENAGEM,
    CASE WHEN DET.MAX_DT_SEPARACAO IS NULL THEN NULL ELSE ROUND(SYSDATE - DET.MAX_DT_SEPARACAO) END AS DIAS_SEPARACAO,
    CASE 
        WHEN DET.MAX_DT_SEPARACAO IS NULL AND L.DT_ULTIMO_INVENTARIO IS NOT NULL THEN
            CASE 
                WHEN (ROUND(SYSDATE - L.DT_ULTIMO_INVENTARIO)) > 120 THEN 'ACIMA DE 120 DIAS'
                WHEN (ROUND(SYSDATE - L.DT_ULTIMO_INVENTARIO)) BETWEEN 91 AND 120 THEN '120 DIAS'
                WHEN (ROUND(SYSDATE - L.DT_ULTIMO_INVENTARIO)) BETWEEN 31 AND 90 THEN '90 DIAS'
                ELSE '30 DIAS'
            END
        WHEN DET.MAX_DT_SEPARACAO IS NOT NULL THEN
            CASE 
                WHEN (ROUND(SYSDATE - DET.MAX_DT_SEPARACAO)) > 120 THEN 'ACIMA DE 120 DIAS'
                WHEN (ROUND(SYSDATE - DET.MAX_DT_SEPARACAO)) BETWEEN 91 AND 120 THEN '120 DIAS'
                WHEN (ROUND(SYSDATE - DET.MAX_DT_SEPARACAO)) BETWEEN 31 AND 90 THEN '90 DIAS'
                ELSE '30 DIAS'
            END
        ELSE NULL 
    END AS PERIODO_MOVIMENTACAO,
    TO_CHAR(L.DT_ULTIMO_INVENTARIO, 'YYYY') AS ANO_ARMAZENAGEM,
    TO_CHAR(L.DT_ULTIMO_INVENTARIO, 'MM') AS MES_ARMAZENAGEM,
    NVL(TO_CHAR(DET.MAX_DT_SEPARACAO, 'YYYY'), '') AS ANO_SEPARACAO,
    NVL(TO_CHAR(DET.MAX_DT_SEPARACAO, 'MM'), '') AS MES_SEPARACAO,
    L.DT_ULTIMO_INVENTARIO
FROM WIS50.T_ENDERECO_ESTOQUE A
JOIN WIS50.T_EMPRESA B ON A.CD_EMPRESA = B.CD_EMPRESA
JOIN WIS50.T_TIPO_ENDERECO C ON A.CD_TIPO_ENDERECO = C.CD_TIPO_ENDERECO
JOIN WIS50.T_CLASSE D ON A.CD_CLASSE = D.CD_CLASSE
JOIN WIS50.T_SITUACAO E ON A.CD_SITUACAO = E.CD_SITUACAO
JOIN WIS50.T_ROTATIVIDADE F ON A.CD_ROTATIVIDADE = F.CD_ROTATIVIDADE
JOIN WIS50.T_TIPO_PALETE G ON A.TP_PALETE = G.TP_PALETE
LEFT JOIN WIS50.T_ESTOQUE L ON L.CD_ENDERECO = A.CD_ENDERECO AND L.CD_EMPRESA = A.CD_EMPRESA
LEFT JOIN WIS50.T_PRODUTO S ON S.CD_PRODUTO = L.CD_PRODUTO AND L.CD_EMPRESA = S.CD_EMPRESA
LEFT JOIN WIS50.T_CAB_PRODUTO K ON K.CD_PRODUTO = S.CD_PRODUTO
LEFT JOIN WIS50.T_LINHA LI ON K.CD_LINHA = LI.CD_LINHA
LEFT JOIN WIS50.T_FAMILIA_PRODUTO FA ON K.CD_FAMILIA = FA.CD_FAMILIA
LEFT JOIN WIS50.T_TIPO_AREA TA ON A.CD_AREA_ARMAZ = TA.CD_AREA_ARMAZ
LEFT JOIN (
    SELECT 
        CD_EMPRESA, 
        CD_PRODUTO, 
        MAX(DT_SEPARACAO) AS MAX_DT_SEPARACAO
    FROM WIS50.T_DET_SEPARACAO
    WHERE CD_EMPRESA in (1994)
      AND SUBSTR(CD_ENDERECO, 1, 1) <> 'T'
      AND DT_SEPARACAO >= SYSDATE - 130
    GROUP BY CD_EMPRESA, CD_PRODUTO
) DET ON L.CD_EMPRESA = DET.CD_EMPRESA AND L.CD_PRODUTO = DET.CD_PRODUTO
WHERE A.CD_EMPRESA IN (1994)
ORDER BY L.QT_ESTOQUE, A.CD_ENDERECO
"""

def update_estoque_status(status, message, progress=0, total=0, elapsed_seconds=0):
    try:
        now = datetime.datetime.now().isoformat()
        status_obj = {
            "status": status,
            "message": message,
            "progress": progress,
            "total": total,
            "elapsed_seconds": elapsed_seconds,
            "updated_at": now
        }
        headers = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates"
        }
        for key in ["estoque_sync_status", "estoque_sync_command"]:
            payload = {
                "cell_key": key,
                "value": json.dumps(status_obj, ensure_ascii=False),
                "updated_at": now
            }
            requests.post(f"{SUPABASE_URL}/rest/v1/performance_metrics", json=payload, headers=headers, timeout=10)
    except Exception as e:
        print("[STATUS ERROR ESTOQUE]", e)

def sync_estoque():
    """Executa a sincronização completa do Estoque WIS (EstoqueCD.sql) diretamente no banco"""
    t0 = time.time()
    print("\n" + "=" * 70)
    print("INICIANDO SINCRONIZAÇÃO DE ESTOQUE WIS50 -> DASHBOARD")
    print("=" * 70)
    update_estoque_status("running", "Conectando ao banco de dados Oracle WIS (ODBC)...", 10)

    try:
        import pyodbc
    except ImportError:
        err = "pyodbc não está instalado neste ambiente."
        print(f"[ERRO ESTOQUE WIS] {err}")
        update_estoque_status("error", err, 0)
        return False

    mapa_custos = {}
    base_dir = Path(__file__).resolve().parent
    possiveis_caminhos_custos = [
        base_dir / "src" / "data" / "base_valores_custos.json",
        base_dir.parent / "src" / "data" / "base_valores_custos.json",
        base_dir / "Magalog CDs" / "src" / "data" / "base_valores_custos.json",
        Path.home() / "Desktop" / "Magalog CDs" / "src" / "data" / "base_valores_custos.json",
        Path(r"C:\Users\joh_gomes\Desktop\Magalog CDs\src\data\base_valores_custos.json"),
        base_dir / "base_valores_custos.json"
    ]
    for p in possiveis_caminhos_custos:
        if p.exists():
            try:
                with open(p, "r", encoding="utf-8") as f:
                    candidato = json.load(f)
                if isinstance(candidato, dict) and len(candidato) > len(mapa_custos):
                    mapa_custos = candidato
                    print(f"[WIS] Base de custos carregada de '{p.name}' ({len(mapa_custos):,} produtos)!")
            except Exception:
                pass

    conn_str = f"DSN={WIS_DSN};UID={WIS_USER};PWD={WIS_PWD}"
    print(f"[WIS] Conectando com DSN '{WIS_DSN}'...")
    try:
        cnxn = pyodbc.connect(conn_str, timeout=15)
        cursor = cnxn.cursor()
    except Exception as e:
        err = f"Erro na conexão ODBC com '{WIS_DSN}': {e}"
        print(f"[ERRO ESTOQUE WIS] {err}")
        update_estoque_status("error", err, 0)
        return False

    update_estoque_status("running", "Executando consulta SQL de Estoque no WIS50...", 30)
    print("[WIS] Executando consulta SQL de Estoque...")

    sql_query = WIS_ESTOQUE_QUERY
    sql_source = "embedded:WIS_ESTOQUE_QUERY"
    sql_candidates = [
        base_dir / "Estoque" / "EstoqueCD.sql",
        base_dir.parent / "Estoque" / "EstoqueCD.sql",
        Path(r"C:\Users\joh_gomes\Desktop\Magalog CDs\Estoque\EstoqueCD.sql"),
    ]
    for sp in sql_candidates:
        if sp.exists():
            try:
                raw_sql = sp.read_text(encoding="utf-8-sig").strip().rstrip(";").strip()
                if raw_sql:
                    sql_query = raw_sql
                    sql_source = str(sp.name)
                    print(f"[WIS] SQL carregado de '{sp}' ({len(raw_sql):,} chars)")
                    break
            except Exception as e:
                print(f"[WIS AVISO] Falha ao ler '{sp}': {e}")

    try:
        cursor.execute(sql_query)
        rows = cursor.fetchall()
        cols = [c[0] for c in cursor.description]
        print(f"[WIS] Consulta finalizada! {len(rows):,} linhas e {len(cols)} colunas retornadas.")
    except Exception as e:
        err = f"Erro na execução do SQL: {e}"
        print(f"[ERRO ESTOQUE WIS] {err}")
        update_estoque_status("error", err, 0)
        try:
            cnxn.close()
        except Exception:
            pass
        return False

    try:
        cnxn.close()
    except Exception:
        pass

    update_estoque_status("running", f"Processando {len(rows):,} itens e calculando cubagem/valores...", 70)

    master_volumes_count = {}
    for r in rows:
        row_dict = dict(zip(cols, r))
        codigo = str(row_dict.get("CODIGO") or "").strip()
        gemco = str(row_dict.get("COD_GEMCO") or "").strip()
        ds_item = str(row_dict.get("DS_ITEM") or "").upper()
        if "/" in codigo:
            parts = codigo.split("/")
            master = parts[0]
            try:
                vol_num = int(parts[1])
                master_volumes_count[master] = max(master_volumes_count.get(master, 0), vol_num)
            except Exception:
                pass
        import re
        m = re.search(r"VOL:?\s*(\d+)\s*/\s*(\d+)", ds_item)
        if m:
            master = gemco or (codigo.split("/")[0] if codigo else "")
            try:
                tot_vols = int(m.group(2))
                master_volumes_count[master] = max(master_volumes_count.get(master, 0), tot_vols)
            except Exception:
                pass

    # Se mapa de custos estiver vazio ou incompleto, busca automaticamente do Supabase (base_valores)
    distinct_codes = set()
    for r in rows:
        row_dict = dict(zip(cols, r))
        c_cod = str(row_dict.get("CODIGO") or "").strip()
        c_gem = str(row_dict.get("COD_GEMCO") or "").strip()
        c_mast = c_gem or (c_cod.split("/")[0] if c_cod else "")
        if c_mast:
            distinct_codes.add(c_mast)
        if c_cod:
            distinct_codes.add(c_cod)

    missing_codes = [c for c in distinct_codes if c not in mapa_custos]
    if missing_codes:
        print(f"[WIS] Buscando custos de {len(missing_codes):,} produtos no Supabase (tabela base_valores)...")
        update_estoque_status("running", f"Buscando custos de {len(missing_codes):,} produtos no Supabase...", 60)
        batch_size = 300
        for i in range(0, len(missing_codes), batch_size):
            batch = missing_codes[i : i + batch_size]
            in_clause = ",".join(batch)
            try:
                url = f"{SUPABASE_URL}/rest/v1/base_valores?select=codigo,custo_inv&codigo=in.({in_clause})"
                headers = {"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}
                res = requests.get(url, headers=headers, verify=False, timeout=15)
                if res.status_code == 200:
                    for item in res.json():
                        c_code = str(item.get("codigo") or "").strip()
                        c_val = float(item.get("custo_inv") or 0.0)
                        if c_code:
                            mapa_custos[c_code] = c_val
            except Exception as e:
                print(f"[WIS AVISO] Erro ao buscar lote de custos: {e}")

        # Salva em cache local para as próximas consultas apenas se tiver mais produtos
        try:
            cache_file = base_dir / "base_valores_custos.json"
            deve_salvar = True
            if cache_file.exists():
                try:
                    with open(cache_file, "r", encoding="utf-8") as f_old:
                        old_map = json.load(f_old)
                    if isinstance(old_map, dict) and len(old_map) >= len(mapa_custos):
                        deve_salvar = False
                except Exception:
                    pass
            if deve_salvar:
                with open(cache_file, "w", encoding="utf-8") as f:
                    json.dump(mapa_custos, f, ensure_ascii=False)
                print(f"[WIS] Cache local de custos salvo ({len(mapa_custos):,} produtos)!")
        except Exception:
            pass

    def summarize_dataset(filter_bom=False):
        cat_totals = {}
        total_cub = 0.0
        total_qtd = 0
        total_valor = 0.0
        count_rows = 0

        for r in rows:
            row_dict = dict(zip(cols, r))
            area = str(row_dict.get("DS_AREA_ERP") or "").strip().upper()
            if filter_bom and area != "BOM":
                continue

            count_rows += 1
            codigo = str(row_dict.get("CODIGO") or "").strip()
            gemco = str(row_dict.get("COD_GEMCO") or "").strip()
            master = gemco or (codigo.split("/")[0] if codigo else "")
            classe = str(row_dict.get("CLASSE_ITEM") or "").strip()
            cat = MAPPING_CATEGORIAS.get(classe, "Diversos")

            cub = float(row_dict.get("CUB_TOTAL") or 0.0)
            qnts = int(row_dict.get("QNTS") or 0)

            custo_master = float(
                mapa_custos.get(master)
                or mapa_custos.get(master.lstrip("0"))
                or mapa_custos.get(codigo)
                or mapa_custos.get(codigo.lstrip("0"))
                or 0.0
            )
            num_vols = master_volumes_count.get(master, 1)
            custo_unit_vol = (custo_master / num_vols) if num_vols > 1 else custo_master
            valor_item = qnts * custo_unit_vol

            if cat not in cat_totals:
                cat_totals[cat] = {"cubagem": 0.0, "pecas": 0, "valor": 0.0, "itens": 0}
            cat_totals[cat]["cubagem"] += cub
            cat_totals[cat]["pecas"] += qnts
            cat_totals[cat]["valor"] += valor_item
            cat_totals[cat]["itens"] += 1

            total_cub += cub
            total_qtd += qnts
            total_valor += valor_item

        total_capacidade = 27519
        categorias_list = []
        for nome, val in cat_totals.items():
            cap = CAPACIDADES.get(nome, 0)
            cub_round = round(val["cubagem"], 2)
            ocupacao = round((cub_round / cap * 100), 1) if cap > 0 else 0.0
            categorias_list.append({
                "nome": nome,
                "cubagem": cub_round,
                "capacidade": cap,
                "ocupacao": ocupacao,
                "pecas": val["pecas"],
                "valor": round(val["valor"], 2),
                "itens": val["itens"],
                "percentual": round((cub_round / total_cub * 100), 1) if total_cub > 0 else 0.0
            })

        categorias_list.sort(key=lambda x: x["cubagem"], reverse=True)

        return {
            "totalCubagem": round(total_cub, 2),
            "totalCapacidade": total_capacidade,
            "totalOcupacao": round((total_cub / total_capacidade * 100), 1) if total_capacidade > 0 else 0.0,
            "totalPecas": total_qtd,
            "totalValor": round(total_valor, 2),
            "totalLinhas": count_rows,
            "categorias": categorias_list
        }

    def summarize_bloqueios():
        bloq_rows = []
        for r in rows:
            row_dict = dict(zip(cols, r))
            if str(row_dict.get("DS_AREA_ERP") or "").strip().upper() == "BLOQUEADO":
                bloq_rows.append(row_dict)

        motivos_map = {}
        total_pecas = 0
        total_cub = 0.0
        total_valor = 0.0
        all_skus = set()
        total_faixas = {
            '0 DIAS': 0.0,
            '7 DIAS': 0.0,
            '30 DIAS': 0.0,
            '90 DIAS': 0.0,
            '120 DIAS': 0.0,
            'ACIMA DE 120 DIAS': 0.0
        }

        for r in bloq_rows:
            raw_motivo = str(r.get("AREA_ARMEZENAGEM") or "OUTROS").strip()
            import re
            motivo = re.sub(r"^\d+\s*-\s*", "", raw_motivo).strip()
            codigo = str(r.get("CODIGO") or "").strip()
            gemco = str(r.get("COD_GEMCO") or "").strip()
            master = gemco or (codigo.split("/")[0] if codigo else "")

            qnts = int(r.get("QNTS") or 0)
            cub = float(r.get("CUB_TOTAL") or 0.0)
            dias = int(r.get("DIAS_ARMAZENAGEM") or 0)
            faixa = get_faixa_dias(dias)

            custo_master = float(
                mapa_custos.get(master)
                or mapa_custos.get(master.lstrip("0"))
                or mapa_custos.get(codigo)
                or mapa_custos.get(codigo.lstrip("0"))
                or 0.0
            )
            num_vols = master_volumes_count.get(master, 1)
            custo_unit_vol = (custo_master / num_vols) if num_vols > 1 else custo_master
            valor_item = qnts * custo_unit_vol

            all_skus.add(master)
            total_pecas += qnts
            total_cub += cub
            total_valor += valor_item
            total_faixas[faixa] += valor_item

            if motivo not in motivos_map:
                motivos_map[motivo] = {
                    "motivo": motivo,
                    "skusSet": set(),
                    "pecas": 0,
                    "cubagem": 0.0,
                    "valorTotal": 0.0,
                    "faixas": {
                        '0 DIAS': 0.0,
                        '7 DIAS': 0.0,
                        '30 DIAS': 0.0,
                        '90 DIAS': 0.0,
                        '120 DIAS': 0.0,
                        'ACIMA DE 120 DIAS': 0.0
                    },
                    "itemsMap": {}
                }

            item = motivos_map[motivo]
            item["skusSet"].add(master)
            item["pecas"] += qnts
            item["cubagem"] += cub
            item["valorTotal"] += valor_item
            item["faixas"][faixa] += valor_item

            if master:
                if master not in item["itemsMap"]:
                    item["itemsMap"][master] = {
                        "empresa": r.get("EMPRESA") or "1994 - CD994-MARACANAU",
                        "sku": master,
                        "descricao": r.get("DS_ITEM") or "",
                        "linha": r.get("DS_LINHA") or "",
                        "classe": r.get("CLASSE_ITEM") or "",
                        "endereco": r.get("END3") or "",
                        "diasBloq": dias,
                        "pecas": 0,
                        "cubagem": 0.0,
                        "valorTotal": 0.0
                    }
                it = item["itemsMap"][master]
                it["pecas"] += qnts
                it["cubagem"] += cub
                it["valorTotal"] += valor_item
                if dias > it["diasBloq"]:
                    it["diasBloq"] = dias

        motivos_list = []
        for m in motivos_map.values():
            items_list = list(m["itemsMap"].values())
            for it in items_list:
                it["cubagem"] = round(it["cubagem"], 3)
                it["valorTotal"] = round(it["valorTotal"], 2)
            items_list.sort(key=lambda x: x["valorTotal"], reverse=True)

            motivos_list.append({
                "motivo": m["motivo"],
                "skus": len(m["skusSet"]),
                "pecas": m["pecas"],
                "cubagem": round(m["cubagem"], 2),
                "valorTotal": round(m["valorTotal"], 2),
                "faixas": {k: round(v, 2) for k, v in m["faixas"].items()},
                "items": items_list
            })

        motivos_list.sort(key=lambda x: x["valorTotal"], reverse=True)

        return {
            "totalLinhas": len(bloq_rows),
            "totalSkus": len(all_skus),
            "totalPecas": total_pecas,
            "totalCubagem": round(total_cub, 2),
            "totalValor": round(total_valor, 2),
            "totalFaixas": {k: round(v, 2) for k, v in total_faixas.items()},
            "motivos": motivos_list
        }

    bom_summary = summarize_dataset(filter_bom=True)
    todos_summary = summarize_dataset(filter_bom=False)
    bloq_summary = summarize_bloqueios()

    full_payload = {
        "updatedAt": datetime.datetime.now().isoformat(),
        "capacidades": CAPACIDADES,
        "bomOnly": bom_summary,
        "todos": todos_summary,
        "bloqueios": bloq_summary
    }

    try:
        now_str = datetime.datetime.now().isoformat()
        sb_payload = {
            "cell_key": "estoque_categoria_summary",
            "value": json.dumps(full_payload, ensure_ascii=False),
            "updated_at": now_str
        }
        headers = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates"
        }
        requests.post(f"{SUPABASE_URL}/rest/v1/performance_metrics", json=sb_payload, headers=headers, timeout=15)
        print("[WIS] Supabase atualizado com sucesso em estoque_categoria_summary!")
    except Exception as e:
        print("[ERRO SUPABASE ESTOQUE]", e)

    # Publica snapshot completo (todas as colunas do EstoqueCD.sql) no Supabase Storage (bucket rpp-estoque)
    try:
        from decimal import Decimal
        update_estoque_status("running", f"Publicando {len(rows):,} linhas ({len(cols)} colunas) em R.P.P -> Estoque...", 85)
        bucket_name = "rpp-estoque"
        bucket_url = f"{SUPABASE_URL}/storage/v1/bucket"
        storage_hdrs = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
        }
        r_chk = SUPA_HTTP.get(bucket_url, headers=storage_hdrs, timeout=20, verify=False)
        exists = False
        if r_chk.status_code == 200:
            exists = any(b.get("id") == bucket_name or b.get("name") == bucket_name for b in (r_chk.json() or []))
        if not exists:
            SUPA_HTTP.post(
                bucket_url,
                headers={**storage_hdrs, "Content-Type": "application/json"},
                json={"id": bucket_name, "name": bucket_name, "public": True, "file_size_limit": 52428800},
                timeout=20,
                verify=False,
            )

        def _serialize_val(v):
            if v is None:
                return ""
            if isinstance(v, Decimal):
                f = float(v)
                return int(f) if f.is_integer() else round(f, 4)
            if isinstance(v, (datetime.datetime, datetime.date)):
                if isinstance(v, datetime.datetime):
                    if v.hour == 0 and v.minute == 0 and v.second == 0:
                        return v.strftime("%Y-%m-%d")
                    return v.strftime("%Y-%m-%d %H:%M:%S")
                return v.strftime("%Y-%m-%d")
            if isinstance(v, float):
                return int(v) if v.is_integer() else round(v, 4)
            if isinstance(v, (int, bool)):
                return v
            return str(v).strip()

        def _upload_rpp_json(fname, obj):
            raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            try:
                for cand in (str(BASE_DIR), str(BASE_DIR / "scripts")):
                    if cand not in sys.path:
                        sys.path.insert(0, cand)
                import r2_storage
                if r2_storage.is_r2_configured():
                    for attempt in range(3):
                        try:
                            if r2_storage.upload_bytes_to_r2(f"{bucket_name}/{fname}", raw, "application/json", timeout=90):
                                return True
                        except Exception as r2e:
                            print(f"[RPP ESTOQUE] R2 upload '{fname}' tentativa {attempt+1} falhou: {r2e}")
                            time.sleep(1.2)
            except Exception:
                pass
            u_url = f"{SUPABASE_URL}/storage/v1/object/{bucket_name}/{fname}"
            u_hdrs = {
                **storage_hdrs,
                "Content-Type": "application/json",
                "x-upsert": "true",
                "cache-control": "60",
            }
            for attempt in range(3):
                try:
                    ru = SUPA_HTTP.post(u_url, headers=u_hdrs, data=raw, timeout=90, verify=False)
                    if ru.status_code in (200, 201):
                        return True
                    print(f"[RPP ESTOQUE] Upload '{fname}' tentativa {attempt+1} falhou: HTTP {ru.status_code} {ru.text[:160]}")
                except Exception as ue:
                    print(f"[RPP ESTOQUE] Erro upload '{fname}' tentativa {attempt+1}: {ue}")
                time.sleep(1.2)
            return False

        chunk_size = 15000
        chunk_files = []
        total_rows = len(rows)
        if total_rows == 0:
            if _upload_rpp_json("chunk_0.json", {"rows": []}):
                chunk_files.append("chunk_0.json")
        else:
            for ci, start in enumerate(range(0, total_rows, chunk_size)):
                end = min(start + chunk_size, total_rows)
                chunk_rows = [[_serialize_val(cell) for cell in r] for r in rows[start:end]]
                fname = f"chunk_{ci}.json"
                if _upload_rpp_json(fname, {"rows": chunk_rows}):
                    chunk_files.append(fname)
                    print(f"[RPP ESTOQUE] Chunk {ci + 1} enviado ({len(chunk_rows):,} linhas) -> {fname}")

        manifest = {
            "updated_at": datetime.datetime.now().isoformat(),
            "total_rows": total_rows,
            "columns": cols,
            "files": chunk_files,
            "sql_source": sql_source,
        }
        if _upload_rpp_json("manifest.json", manifest):
            print(f"[RPP ESTOQUE] Manifest atualizado ({total_rows:,} linhas, {len(cols)} colunas, {len(chunk_files)} arquivo(s))!")
    except Exception as e:
        print("[ERRO RPP ESTOQUE STORAGE]", e)

    elapsed = round(time.time() - t0, 1)
    msg_sucesso = f"Estoque atualizado com sucesso! {len(rows):,} registros processados em {elapsed}s."
    update_estoque_status("success", msg_sucesso, 100, len(rows), elapsed)
    print(f"\n[SUCESSO ESTOQUE] {msg_sucesso}\n")
    return True


# ========================================================================
# CHECK IN EXPEDIÇÃO (WIS50 -> Cloudflare R2 pcp-checkin-expedicao)
# ========================================================================
# Bloco 1: Itens já separados (usa índice B.DT_SEPARACAO -> super rápido)
WIS_CHECKIN_SEPARADOS_SQL = """
SELECT DISTINCT
  B.CD_EMPRESA,
  B.NU_CONTENEDOR,
  B.NU_SEQ_SEPARACAO,
  B.NU_SEPARACAO,
  B.NU_TAREFA,
  A.ID_CARGA_PCP,
  A.CD_CARGA,
  C.DT_CONVOCACAO,
  C.DT_ACEITE,
  C.DT_CONCLUSAO,
  C.CD_FUNCIONARIO,
  C.NU_TAREFA AS NU_TAREFA_2,
  C.NU_PRIORIDADE,
  D.CD_BARRAS_ORIGINAL,
  B.CD_PRODUTO,
  D.DS_PRODUTO,
  B.CD_ENDERECO,
  E.ID_ENDERECO_BAIXO,
  B.CD_ENDERECO_DESTINO,
  A.CD_PORTA,
  B.QT_PRODUTO,
  B.QT_SEPARADO,
  B.NU_SEPARACAO AS NU_SEPARACAO_2,
  B.NU_TAREFA AS NU_TAREFA_3,
  B.CD_FUNCIONARIO AS CD_FUNCIONARIO_2,
  M.NM_FUNCIONARIO,
  TR.DT_CONVOCACAO AS DT_CONVOCACAO_2,
  TR.DT_ACEITE AS DT_ACEITE_2,
  B.DT_SEPARACAO,
  TR.DT_CONCLUSAO AS DT_CONCLUSAO_2,
  B.DT_INICIO_DISTRIBUICAO,
  B.DT_DISTRIBUICAO,
  B.QT_CONFERIDO,
  B.NU_NOTA,
  B.DT_NOTA_FISCAL,
  (D.VL_ALTURA * D.VL_LARGURA * D.VL_PROFUNDIDADE) / 1000000 AS CUBAGEM,
  A.DS_MODAL_FRETE,
  A.NU_PEDIDO_ORIGEM,
  F.DS_SITUACAO,
  A.CD_FILIAL_VENDA,
  A.DT_ENTREGA,
  A.DT_CARREGAMENTO_PCP,
  B.CD_GRUPO_SEPARACAO,
  X.CD_POSTO,
  G.DS_POSTO
FROM WIS50.T_DET_SEPARACAO B
INNER JOIN WIS50.T_CAB_PEDIDO_SAIDA A ON B.CD_CARGA = A.CD_CARGA AND B.CD_EMPRESA = A.CD_EMPRESA AND A.NU_PEDIDO = B.NU_PEDIDO
LEFT JOIN WIS50.T_CAB_PRODUTO D ON D.CD_PRODUTO = B.CD_PRODUTO
LEFT JOIN WIS50.T_TAREFAS_PENDENTES C ON B.NU_TAREFA = C.NU_TAREFA AND B.CD_EMPRESA = C.CD_EMPRESA
LEFT JOIN WIS50.T_ENDERECO_ESTOQUE E ON B.CD_ENDERECO = E.CD_ENDERECO AND B.CD_EMPRESA = E.CD_EMPRESA
LEFT JOIN WIS50.T_SITUACAO F ON A.CD_SITUACAO = F.CD_SITUACAO
LEFT JOIN WIS50.T_POSTO_ENDERECO X ON X.CD_EMPRESA = B.CD_EMPRESA AND B.CD_ENDERECO = X.CD_ENDERECO
LEFT JOIN WIS50.T_POSTO_TRABALHO G ON G.CD_POSTO = X.CD_POSTO AND G.CD_EMPRESA = X.CD_EMPRESA
LEFT JOIN WIS50.T_FUNCIONARIO M ON M.CD_FUNCIONARIO = B.CD_FUNCIONARIO
LEFT JOIN WIS50.T_TAREFAS_REALIZADAS TR ON TR.NU_TAREFA = B.NU_TAREFA AND TR.CD_EMPRESA = B.CD_EMPRESA
WHERE B.CD_EMPRESA = 1994
  AND B.DT_SEPARACAO BETWEEN TO_DATE('{date_start_br}', 'DD/MM/YYYY') AND TO_DATE('{date_end_br}', 'DD/MM/YYYY')
"""

# Bloco 2a: Itens já na T_DET_SEPARACAO mas ainda pendentes de bipar (DT_SEPARACAO IS NULL, usa índice A.DT_ADDROW)
WIS_CHECKIN_PENDENTES_DET_SQL = """
SELECT DISTINCT
  B.CD_EMPRESA,
  B.NU_CONTENEDOR,
  B.NU_SEQ_SEPARACAO,
  B.NU_SEPARACAO,
  B.NU_TAREFA,
  A.ID_CARGA_PCP,
  A.CD_CARGA,
  C.DT_CONVOCACAO,
  C.DT_ACEITE,
  C.DT_CONCLUSAO,
  C.CD_FUNCIONARIO,
  C.NU_TAREFA AS NU_TAREFA_2,
  C.NU_PRIORIDADE,
  D.CD_BARRAS_ORIGINAL,
  B.CD_PRODUTO,
  D.DS_PRODUTO,
  B.CD_ENDERECO,
  E.ID_ENDERECO_BAIXO,
  B.CD_ENDERECO_DESTINO,
  A.CD_PORTA,
  B.QT_PRODUTO,
  B.QT_SEPARADO,
  B.NU_SEPARACAO AS NU_SEPARACAO_2,
  B.NU_TAREFA AS NU_TAREFA_3,
  B.CD_FUNCIONARIO AS CD_FUNCIONARIO_2,
  M.NM_FUNCIONARIO,
  TR.DT_CONVOCACAO AS DT_CONVOCACAO_2,
  TR.DT_ACEITE AS DT_ACEITE_2,
  B.DT_SEPARACAO,
  TR.DT_CONCLUSAO AS DT_CONCLUSAO_2,
  B.DT_INICIO_DISTRIBUICAO,
  B.DT_DISTRIBUICAO,
  B.QT_CONFERIDO,
  B.NU_NOTA,
  B.DT_NOTA_FISCAL,
  (D.VL_ALTURA * D.VL_LARGURA * D.VL_PROFUNDIDADE) / 1000000 AS CUBAGEM,
  A.DS_MODAL_FRETE,
  A.NU_PEDIDO_ORIGEM,
  F.DS_SITUACAO,
  A.CD_FILIAL_VENDA,
  A.DT_ENTREGA,
  A.DT_CARREGAMENTO_PCP,
  B.CD_GRUPO_SEPARACAO,
  X.CD_POSTO,
  G.DS_POSTO
FROM WIS50.T_CAB_PEDIDO_SAIDA A
INNER JOIN WIS50.T_DET_SEPARACAO B ON B.CD_CARGA = A.CD_CARGA AND B.CD_EMPRESA = A.CD_EMPRESA AND A.NU_PEDIDO = B.NU_PEDIDO
LEFT JOIN WIS50.T_CAB_PRODUTO D ON D.CD_PRODUTO = B.CD_PRODUTO
LEFT JOIN WIS50.T_TAREFAS_PENDENTES C ON B.NU_TAREFA = C.NU_TAREFA AND B.CD_EMPRESA = C.CD_EMPRESA
LEFT JOIN WIS50.T_ENDERECO_ESTOQUE E ON B.CD_ENDERECO = E.CD_ENDERECO AND B.CD_EMPRESA = E.CD_EMPRESA
LEFT JOIN WIS50.T_SITUACAO F ON A.CD_SITUACAO = F.CD_SITUACAO
LEFT JOIN WIS50.T_POSTO_ENDERECO X ON X.CD_EMPRESA = B.CD_EMPRESA AND B.CD_ENDERECO = X.CD_ENDERECO
LEFT JOIN WIS50.T_POSTO_TRABALHO G ON G.CD_POSTO = X.CD_POSTO AND G.CD_EMPRESA = X.CD_EMPRESA
LEFT JOIN WIS50.T_FUNCIONARIO M ON M.CD_FUNCIONARIO = B.CD_FUNCIONARIO
LEFT JOIN WIS50.T_TAREFAS_REALIZADAS TR ON TR.NU_TAREFA = B.NU_TAREFA AND TR.CD_EMPRESA = B.CD_EMPRESA
WHERE A.CD_EMPRESA = 1994
  AND A.DT_ADDROW BETWEEN TO_DATE('{date_start_br}', 'DD/MM/YYYY') AND TO_DATE('{date_end_br}', 'DD/MM/YYYY')
  AND B.DT_SEPARACAO IS NULL
"""

# Bloco 2b: Pedidos/lotes ainda SEM onda gerada em T_DET_SEPARACAO (busca produto/qtde em T_DET_PEDIDO_SAIDA)
WIS_CHECKIN_SEM_ONDA_SQL = """
SELECT DISTINCT
  A.CD_EMPRESA,
  CAST(NULL AS VARCHAR2(30)) AS NU_CONTENEDOR,
  CAST(NULL AS NUMBER) AS NU_SEQ_SEPARACAO,
  CAST(NULL AS NUMBER) AS NU_SEPARACAO,
  CAST(NULL AS NUMBER) AS NU_TAREFA,
  A.ID_CARGA_PCP,
  A.CD_CARGA,
  CAST(NULL AS DATE) AS DT_CONVOCACAO,
  CAST(NULL AS DATE) AS DT_ACEITE,
  CAST(NULL AS DATE) AS DT_CONCLUSAO,
  CAST(NULL AS NUMBER) AS CD_FUNCIONARIO,
  CAST(NULL AS NUMBER) AS NU_TAREFA_2,
  CAST(NULL AS NUMBER) AS NU_PRIORIDADE,
  D.CD_BARRAS_ORIGINAL,
  P.{prod_col} AS CD_PRODUTO,
  D.DS_PRODUTO,
  CAST(NULL AS VARCHAR2(30)) AS CD_ENDERECO,
  CAST(NULL AS VARCHAR2(5)) AS ID_ENDERECO_BAIXO,
  CAST(NULL AS VARCHAR2(30)) AS CD_ENDERECO_DESTINO,
  A.CD_PORTA,
  P.{qt_col} AS QT_PRODUTO,
  CAST(NULL AS NUMBER) AS QT_SEPARADO,
  CAST(NULL AS NUMBER) AS NU_SEPARACAO_2,
  CAST(NULL AS NUMBER) AS NU_TAREFA_3,
  CAST(NULL AS NUMBER) AS CD_FUNCIONARIO_2,
  CAST(NULL AS VARCHAR2(80)) AS NM_FUNCIONARIO,
  CAST(NULL AS DATE) AS DT_CONVOCACAO_2,
  CAST(NULL AS DATE) AS DT_ACEITE_2,
  CAST(NULL AS DATE) AS DT_SEPARACAO,
  CAST(NULL AS DATE) AS DT_CONCLUSAO_2,
  CAST(NULL AS DATE) AS DT_INICIO_DISTRIBUICAO,
  CAST(NULL AS DATE) AS DT_DISTRIBUICAO,
  CAST(NULL AS NUMBER) AS QT_CONFERIDO,
  CAST(NULL AS VARCHAR2(30)) AS NU_NOTA,
  CAST(NULL AS DATE) AS DT_NOTA_FISCAL,
  (D.VL_ALTURA * D.VL_LARGURA * D.VL_PROFUNDIDADE) / 1000000 AS CUBAGEM,
  A.DS_MODAL_FRETE,
  A.NU_PEDIDO_ORIGEM,
  F.DS_SITUACAO,
  A.CD_FILIAL_VENDA,
  A.DT_ENTREGA,
  A.DT_CARREGAMENTO_PCP,
  CAST(NULL AS VARCHAR2(30)) AS CD_GRUPO_SEPARACAO,
  CAST(NULL AS NUMBER) AS CD_POSTO,
  CAST(NULL AS VARCHAR2(60)) AS DS_POSTO
FROM WIS50.T_CAB_PEDIDO_SAIDA A
INNER JOIN WIS50.T_DET_PEDIDO_SAIDA P ON P.CD_EMPRESA = A.CD_EMPRESA AND P.NU_PEDIDO = A.NU_PEDIDO
LEFT JOIN WIS50.T_CAB_PRODUTO D ON D.CD_PRODUTO = P.{prod_col}
LEFT JOIN WIS50.T_SITUACAO F ON A.CD_SITUACAO = F.CD_SITUACAO
WHERE A.CD_EMPRESA = 1994
  AND A.DT_ADDROW BETWEEN TO_DATE('{date_start_br}', 'DD/MM/YYYY') AND TO_DATE('{date_end_br}', 'DD/MM/YYYY')
  AND NOT EXISTS (
    SELECT 1
    FROM WIS50.T_DET_SEPARACAO B2
    WHERE B2.CD_EMPRESA = A.CD_EMPRESA
      AND B2.CD_CARGA = A.CD_CARGA
      AND B2.NU_PEDIDO = A.NU_PEDIDO
      AND B2.CD_PRODUTO = P.{prod_col}
  )
"""


def get_supabase_checkin_expedicao_command():
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.checkin_expedicao_sync_command&select=value"
        res = SUPA_HTTP.get(url, headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}, verify=False, timeout=8)
        if res.status_code == 200:
            data = res.json()
            if data and "value" in data[0]:
                val = data[0]["value"]
                return json.loads(val) if isinstance(val, str) else val
    except Exception:
        pass
    return None


def get_supabase_checkin_autosync_config():
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.checkin_expedicao_autosync_config&select=value"
        res = SUPA_HTTP.get(url, headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}, verify=False, timeout=8)
        if res.status_code == 200:
            data = res.json()
            if data and "value" in data[0]:
                val = data[0]["value"]
                parsed = json.loads(val) if isinstance(val, str) else val
                if isinstance(parsed, dict):
                    return parsed
    except Exception:
        pass
    return None


def update_checkin_expedicao_status(status, message, progress=0, total=0, elapsed_seconds=0, date_start="", date_end=""):
    try:
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        status_obj = {
            "status": status,
            "message": message,
            "progress": progress,
            "total": total,
            "elapsed_seconds": elapsed_seconds,
            "date_start": date_start,
            "date_end": date_end,
            "updated_at": now,
        }
        headers = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates",
        }
        for key in ["checkin_expedicao_sync_status", "checkin_expedicao_sync_command"]:
            payload = {
                "cell_key": key,
                "value": json.dumps(status_obj, ensure_ascii=False),
                "updated_at": now,
            }
            SUPA_HTTP.post(
                f"{SUPABASE_URL}/rest/v1/performance_metrics?on_conflict=cell_key",
                json=payload,
                headers=headers,
                timeout=10,
                verify=False,
            )
    except Exception as e:
        print("[STATUS ERROR CHECKIN EXPEDICAO]", e)


def _normalize_iso_to_br_date(iso_str: str, fallback_dt: datetime.date):
    """Converte YYYY-MM-DD (validado) em (YYYY-MM-DD, DD/MM/YYYY)."""
    s = str(iso_str or "").strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        try:
            dt = datetime.datetime.strptime(s, "%Y-%m-%d").date()
            return dt.strftime("%Y-%m-%d"), dt.strftime("%d/%m/%Y")
        except Exception:
            pass
    return fallback_dt.strftime("%Y-%m-%d"), fallback_dt.strftime("%d/%m/%Y")


def sync_checkin_expedicao(date_start=None, date_end=None):
    """Executa a consulta Check in Expedição (check in.sql) no WIS50 e publica em Cloudflare R2 (pcp-checkin-expedicao/)."""
    t0 = time.time()
    today = datetime.date.today()
    iso_start, br_start = _normalize_iso_to_br_date(date_start, today)
    iso_end, br_end = _normalize_iso_to_br_date(date_end, today + datetime.timedelta(days=1))

    print("\n" + "=" * 70)
    print(f"INICIANDO SINCRONIZAÇÃO CHECK IN EXPEDIÇÃO WIS50 ({br_start} até {br_end})")
    print("=" * 70)
    update_checkin_expedicao_status(
        "running",
        f"Conectando ao banco WIS50 ({br_start} até {br_end})...",
        10,
        0,
        0,
        iso_start,
        iso_end,
    )

    try:
        import pyodbc
    except ImportError:
        err = "pyodbc não está instalado neste ambiente."
        print(f"[ERRO CHECKIN EXPEDICAO] {err}")
        update_checkin_expedicao_status("error", err, 0, 0, 0, iso_start, iso_end)
        return False

    conn_str = f"DSN={WIS_DSN};UID={WIS_USER};PWD={WIS_PWD}"
    try:
        cnxn = pyodbc.connect(conn_str, timeout=20)
        cursor = cnxn.cursor()
    except Exception as e:
        err = f"Erro na conexão ODBC com '{WIS_DSN}': {e}"
        print(f"[ERRO CHECKIN EXPEDICAO] {err}")
        update_checkin_expedicao_status("error", err, 0, 0, 0, iso_start, iso_end)
        return False

    update_checkin_expedicao_status(
        "running",
        f"Executando Bloco 1/3 (Separados WIS50: {br_start} até {br_end})...",
        25,
        0,
        0,
        iso_start,
        iso_end,
    )

    rows = []
    cols = []
    try:
        # Bloco 1: Itens já separados (índice B.DT_SEPARACAO)
        sql_1 = WIS_CHECKIN_SEPARADOS_SQL.format(date_start_br=br_start, date_end_br=br_end)
        cursor.execute(sql_1)
        rows_1 = cursor.fetchall()
        cols = [c[0] for c in cursor.description]
        rows.extend(rows_1)
        print(f"[CHECKIN WIS] Bloco 1 (Separados): {len(rows_1):,} linhas em {round(time.time() - t0, 1)}s.")

        # Bloco 2a: Itens na T_DET_SEPARACAO ainda pendentes (DT_SEPARACAO IS NULL, índice A.DT_ADDROW)
        update_checkin_expedicao_status(
            "running",
            f"Executando Bloco 2/3 (Pendentes de separação: {br_start} até {br_end})...",
            42,
            len(rows),
            round(time.time() - t0, 1),
            iso_start,
            iso_end,
        )
        sql_2a = WIS_CHECKIN_PENDENTES_DET_SQL.format(date_start_br=br_start, date_end_br=br_end)
        cursor.execute(sql_2a)
        rows_2a = cursor.fetchall()
        rows.extend(rows_2a)
        print(f"[CHECKIN WIS] Bloco 2a (Pendentes T_DET_SEPARACAO): {len(rows_2a):,} linhas em {round(time.time() - t0, 1)}s.")

        # Bloco 2b: Itens ainda sem onda gerada (consulta WIS50.T_DET_PEDIDO_SAIDA com autodetecção de colunas)
        update_checkin_expedicao_status(
            "running",
            f"Executando Bloco 3/3 (Itens sem onda gerada: {br_start} até {br_end})...",
            58,
            len(rows),
            round(time.time() - t0, 1),
            iso_start,
            iso_end,
        )
        try:
            cursor.execute(
                "SELECT COLUMN_NAME FROM ALL_TAB_COLUMNS WHERE OWNER = 'WIS50' AND TABLE_NAME = 'T_DET_PEDIDO_SAIDA'"
            )
            det_cols = {str(r[0]).upper() for r in cursor.fetchall()}
            prod_col = next((c for c in ("CD_PRODUTO", "CD_ITEM") if c in det_cols), None)
            qt_col = next(
                (c for c in ("QT_PRODUTO", "QT_PEDIDA", "QT_SOLICITADA", "QT_PEDIDO", "QT_ITEM") if c in det_cols),
                None,
            )
            if prod_col and qt_col:
                sql_2b = WIS_CHECKIN_SEM_ONDA_SQL.format(
                    date_start_br=br_start,
                    date_end_br=br_end,
                    prod_col=prod_col,
                    qt_col=qt_col,
                )
                cursor.execute(sql_2b)
                rows_2b = cursor.fetchall()
                rows.extend(rows_2b)
                print(
                    f"[CHECKIN WIS] Bloco 2b (Sem onda via T_DET_PEDIDO_SAIDA.{prod_col}/{qt_col}): "
                    f"{len(rows_2b):,} linhas em {round(time.time() - t0, 1)}s."
                )
            else:
                print(f"[CHECKIN WIS AVISO] T_DET_PEDIDO_SAIDA sem colunas esperadas (encontradas: {sorted(det_cols)[:15]}).")
        except Exception as e2b:
            print(f"[CHECKIN WIS AVISO] Bloco 2b (T_DET_PEDIDO_SAIDA) ignorado: {e2b}")

        print(f"[CHECKIN WIS] Consulta completa finalizada! {len(rows):,} linhas e {len(cols)} colunas em {round(time.time() - t0, 1)}s.")
    except Exception as e:
        err = f"Erro na execução do SQL Check in Expedição: {e}"
        print(f"[ERRO CHECKIN EXPEDICAO] {err}")
        update_checkin_expedicao_status("error", err, 0, 0, 0, iso_start, iso_end)
        try:
            cnxn.close()
        except Exception:
            pass
        return False

    try:
        cnxn.close()
    except Exception:
        pass

    from decimal import Decimal

    def _ser(v):
        if v is None:
            return ""
        if isinstance(v, Decimal):
            f = float(v)
            return int(f) if f.is_integer() else round(f, 4)
        if isinstance(v, (datetime.datetime, datetime.date)):
            if isinstance(v, datetime.datetime):
                if v.hour == 0 and v.minute == 0 and v.second == 0:
                    return v.strftime("%Y-%m-%d")
                return v.strftime("%Y-%m-%d %H:%M:%S")
            return v.strftime("%Y-%m-%d")
        if isinstance(v, float):
            return int(v) if v.is_integer() else round(v, 4)
        if isinstance(v, (int, bool)):
            return v
        return str(v).strip()

    bucket_name = "pcp-checkin-expedicao"
    storage_hdrs = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
    }

    def _upload_checkin_json(fname, obj):
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if _r2_is_configured_embedded():
            for attempt in range(3):
                try:
                    if _r2_upload_bytes_embedded(f"{bucket_name}/{fname}", raw, "application/json", timeout=90):
                        return True
                except Exception as r2e:
                    print(f"[CHECKIN EXPEDICAO] R2 upload '{fname}' tentativa {attempt + 1} falhou: {r2e}")
                    time.sleep(1.2)
        # Fallback para Supabase Storage caso R2 não esteja configurado no .env
        u_url = f"{SUPABASE_URL}/storage/v1/object/{bucket_name}/{fname}"
        u_hdrs = {
            **storage_hdrs,
            "Content-Type": "application/json",
            "x-upsert": "true",
            "cache-control": "60",
        }
        for attempt in range(3):
            try:
                ru = SUPA_HTTP.post(u_url, headers=u_hdrs, data=raw, timeout=90, verify=False)
                if ru.status_code in (200, 201):
                    return True
            except Exception as se:
                print(f"[CHECKIN EXPEDICAO] Supabase upload '{fname}' tentativa {attempt + 1} falhou: {se}")
                time.sleep(1.2)
        return False

    try:
        total_rows = len(rows)
        update_checkin_expedicao_status(
            "running",
            f"Publicando {total_rows:,} registros ({len(cols)} colunas) no Cloudflare R2...",
            70,
            total_rows,
            round(time.time() - t0, 1),
            iso_start,
            iso_end,
        )
        chunk_size = 5000
        chunk_files = []
        serialized_all = [[_ser(v) for v in r] for r in rows]
        num_chunks = max(1, (total_rows + chunk_size - 1) // chunk_size)
        for idx in range(num_chunks):
            part = serialized_all[idx * chunk_size : (idx + 1) * chunk_size]
            fname = f"chunk_{idx:03d}.json"
            if not _upload_checkin_json(fname, {"columns": cols, "rows": part}):
                raise RuntimeError(f"Falha ao publicar {fname}")
            chunk_files.append(fname)

        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        manifest = {
            "updated_at": now_iso,
            "total_rows": total_rows,
            "columns": cols,
            "files": chunk_files,
            "date_start": iso_start,
            "date_end": iso_end,
            "date_start_br": br_start,
            "date_end_br": br_end,
            "sql_source": "check in.sql",
        }
        if not _upload_checkin_json("manifest.json", manifest):
            raise RuntimeError("Falha ao publicar manifest.json")
        print(f"[CHECKIN EXPEDICAO] Manifest atualizado ({total_rows:,} linhas, {len(cols)} colunas, {len(chunk_files)} arquivo(s))!")
    except Exception as e:
        err = f"Erro ao publicar Check in Expedição: {e}"
        print(f"[ERRO CHECKIN EXPEDICAO STORAGE] {err}")
        update_checkin_expedicao_status("error", err, 0, len(rows), round(time.time() - t0, 1), iso_start, iso_end)
        return False

    elapsed = round(time.time() - t0, 1)
    msg_ok = f"Check in Expedição atualizado! {len(rows):,} registros ({br_start} a {br_end}) em {elapsed}s."
    update_checkin_expedicao_status("success", msg_ok, 100, len(rows), elapsed, iso_start, iso_end)
    print(f"\n[SUCESSO CHECKIN EXPEDICAO] {msg_ok}\n")
    return True

active_syncs = {
    "pcp": False,
    "supply": False,
    "estoque": False,
    "checkin_expedicao": False,
    "gchat": False,
    "api_pcp": False,
    "api_pcp_query": False,
    "pcp_carga": False,
}

def _import_gchat_module():
    for candidate in (str(BASE_DIR), str(BASE_DIR / "scripts")):
        if candidate not in sys.path:
            sys.path.insert(0, candidate)
    import enviar_painel_gchat
    return enviar_painel_gchat

def _import_api_pcp_module():
    for candidate in (str(BASE_DIR), str(BASE_DIR / "scripts")):
        if candidate not in sys.path:
            sys.path.insert(0, candidate)
    import sync_pcp_api
    return sync_pcp_api

def get_supabase_api_pcp_command():
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.pcp_api_sync_command&select=value"
        res = requests.get(url, headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}, verify=False, timeout=8)
        if res.status_code == 200:
            data = res.json()
            if data and "value" in data[0]:
                val = data[0]["value"]
                return json.loads(val) if isinstance(val, str) else val
    except Exception:
        pass
    return None

def get_supabase_api_pcp_query_command():
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.pcp_api_query_command&select=value"
        res = requests.get(url, headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}, verify=False, timeout=8)
        if res.status_code == 200:
            data = res.json()
            if data and "value" in data[0]:
                val = data[0]["value"]
                return json.loads(val) if isinstance(val, str) else val
    except Exception:
        pass
    return None

def write_api_pcp_query_result(data):
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics?on_conflict=cell_key"
        headers = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates"
        }
        payload = {
            "cell_key": "pcp_api_query_result",
            "value": json.dumps(data, ensure_ascii=False),
            "updated_at": datetime.datetime.now().isoformat()
        }
        requests.post(url, headers=headers, json=payload, verify=False, timeout=20)
    except Exception as e:
        print(f"[API PCP QUERY AVISO] {e}")

def get_supabase_pcp_carga_command():
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.pcp_carga_sync_command&select=value"
        res = requests.get(url, headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}, verify=False, timeout=8)
        if res.status_code == 200:
            data = res.json()
            if data and "value" in data[0]:
                val = data[0]["value"]
                return json.loads(val) if isinstance(val, str) else val
    except Exception:
        pass
    return None

def _run_pcp_carga_sync_thread(days=90, force=False):
    active_syncs["pcp_carga"] = True
    try:
        mod = _import_api_pcp_module()
        if hasattr(mod, "has_sso_credentials") and not mod.has_sso_credentials():
            print("[CARGA] Ignorando sync (sem .env SSO local; será atendida pelo sync_pcp_api.py).")
            return
        mod.sync_controle_carga(days=int(days or 90), force=bool(force))
    except Exception as e:
        print(f"[CARGA SYNC ERRO] {e}")
    finally:
        active_syncs["pcp_carga"] = False

def _run_api_pcp_sync_thread(days=90, force=False, fast_only=False):
    active_syncs["api_pcp"] = True
    try:
        mod = _import_api_pcp_module()
        mod.sync_pcp_api_orders(days=int(days or 90), force=bool(force), fast_only=bool(fast_only))
    except Exception as e:
        print(f"[API PCP SYNC ERRO] {e}")
    finally:
        active_syncs["api_pcp"] = False

def _run_api_pcp_query_thread(cmd_payload):
    active_syncs["api_pcp_query"] = True
    req_id = (cmd_payload or {}).get("request_id", "")
    try:
        mod = _import_api_pcp_module()
        if hasattr(mod, "has_sso_credentials") and not mod.has_sso_credentials():
            # Se esta instância do sincronizador não tem .env SSO, ignora para deixar o sync_pcp_api.py do servidor responder
            print(f"[API PCP LIVE] Ignorando consulta {req_id} (sem .env SSO local; será atendida pelo sync_pcp_api.py).")
            return
        res = mod.run_live_query((cmd_payload or {}).get("filters") or {})
        res["request_id"] = req_id
        res["status"] = "completed"
        write_api_pcp_query_result(res)
    except Exception as e:
        print(f"[API PCP QUERY ERRO] {e}")
        write_api_pcp_query_result({"request_id": req_id, "status": "error", "error": str(e), "records": []})
    finally:
        active_syncs["api_pcp_query"] = False

def get_supabase_gchat_command():
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.pcp_gchat_send_command&select=value"
        res = requests.get(url, headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}, verify=False, timeout=8)
        if res.status_code == 200:
            data = res.json()
            if data and "value" in data[0]:
                val = data[0]["value"]
                return json.loads(val) if isinstance(val, str) else val
    except Exception:
        pass
    return None

def write_gchat_command_status(data):
    try:
        url = f"{SUPABASE_URL}/rest/v1/performance_metrics"
        headers = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates"
        }
        payload = {
            "cell_key": "pcp_gchat_send_command",
            "value": json.dumps(data, ensure_ascii=False),
            "updated_at": datetime.datetime.now().isoformat()
        }
        requests.post(url, headers=headers, json=payload, verify=False, timeout=10)
    except Exception:
        pass

def _run_gchat_thread(origin="Agendado", cmd_payload=None):
    active_syncs["gchat"] = True
    try:
        gchat = _import_gchat_module()
        if cmd_payload and cmd_payload.get("imageBase64"):
            write_gchat_command_status({"status": "running", "message": "Subindo print e enviando ao GChat..."})
            img_url = gchat.send_base64_image_to_gchat(
                image_base64=cmd_payload["imageBase64"],
                webhook_url=cmd_payload.get("webhookUrl", ""),
                title=cmd_payload.get("title", "Painel Operacional por Modalidade - CD 994"),
                subtitle=cmd_payload.get("subtitle", ""),
                summary_text=cmd_payload.get("summaryText", ""),
                origin=origin
            )
            write_gchat_command_status({"status": "success", "imageUrl": img_url, "message": "Painel enviado ao GChat com sucesso!"})
        else:
            if cmd_payload:
                write_gchat_command_status({"status": "running", "message": "Gerando print atualizado do painel..."})
            img_url = gchat.send_operational_panel_to_gchat(origin=origin)
            if cmd_payload:
                write_gchat_command_status({"status": "success", "imageUrl": img_url, "message": "Painel enviado ao GChat com sucesso!"})
    except Exception as e:
        print(f"[GCHAT ERRO] {e}")
        if cmd_payload:
            write_gchat_command_status({"status": "error", "message": str(e)})
    finally:
        active_syncs["gchat"] = False

def _run_pcp_thread():
    active_syncs["pcp"] = True
    try:
        res = sync_carteira()
        if res and res.get("success") and not active_syncs["gchat"]:
            try:
                gchat = _import_gchat_module()
                cfg = gchat.fetch_gchat_config()
                if cfg.get("sendAfterSync") and cfg.get("webhookUrl"):
                    print("[GCHAT] Envio pós-sincronização ativo! Disparando painel para o GChat...")
                    threading.Thread(target=_run_gchat_thread, args=("Pós-Sync Carteira", None), daemon=True).start()
            except Exception as ge:
                print(f"[GCHAT AVISO PÓS-SYNC] {ge}")
    finally:
        active_syncs["pcp"] = False

def _run_supply_thread():
    active_syncs["supply"] = True
    try:
        sync_supply()
    finally:
        active_syncs["supply"] = False

def _run_checkin_expedicao_thread(date_start=None, date_end=None):
    active_syncs["checkin_expedicao"] = True
    try:
        sync_checkin_expedicao(date_start=date_start, date_end=date_end)
    finally:
        active_syncs["checkin_expedicao"] = False

def _run_estoque_thread():
    active_syncs["estoque"] = True
    try:
        sync_estoque()
    finally:
        active_syncs["estoque"] = False

class SentinelLeaderLock:
    """
    Trava distribuída de Líder via Supabase (performance_metrics) com Failover Automático.
    - Apenas 1 máquina (LÍDER) executa sincronizações e agendamentos por vez.
    - Outras máquinas ligadas ficam em MODO RESERVA (STANDBY) sem conflito.
    - Se o líder cair / travar / ficar offline por >30s, a máquina reserva assume automaticamente!
    """

    def __init__(self, lock_key: str, lease_ttl: float = 30.0, heartbeat_interval: float = 10.0):
        self.lock_key = lock_key
        self.lease_ttl = lease_ttl
        self.heartbeat_interval = heartbeat_interval
        self.host = socket.gethostname()
        self.pid = os.getpid()
        self.instance_id = f"{self.host}_{self.pid}_{secrets.token_hex(3)}"
        self.is_leader = False
        self._last_check = 0.0
        self._last_standby_log = 0.0
        self._current_leader_host = ""
        self._released = False

    def _headers(self, content_type="application/json"):
        h = {
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
        }
        if content_type:
            h["Content-Type"] = content_type
        return h

    def _read_lock(self):
        try:
            r = SUPA_HTTP.get(
                f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.{self.lock_key}&select=value",
                headers=self._headers(None),
                timeout=8,
                verify=False,
            )
            if r.status_code == 200:
                rows = r.json() or []
                if rows and rows[0].get("value"):
                    val = rows[0]["value"]
                    return json.loads(val) if isinstance(val, str) else val
        except Exception:
            pass
        return None

    def _write_lock(self, heartbeat_ts: float):
        try:
            payload = {
                "cell_key": self.lock_key,
                "value": json.dumps(
                    {
                        "leader_id": self.instance_id,
                        "host": self.host,
                        "pid": self.pid,
                        "heartbeat_ts": heartbeat_ts,
                        "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    },
                    ensure_ascii=False,
                ),
                "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            }
            SUPA_HTTP.post(
                f"{SUPABASE_URL}/rest/v1/performance_metrics?on_conflict=cell_key",
                headers={**self._headers(), "Prefer": "resolution=merge-duplicates"},
                json=payload,
                timeout=8,
                verify=False,
            )
            return True
        except Exception:
            return False

    def check_or_renew(self, force: bool = False) -> bool:
        now = time.time()
        if not force and (now - self._last_check) < self.heartbeat_interval:
            return self.is_leader
        self._last_check = now

        cur = self._read_lock()
        cur_id = str((cur or {}).get("leader_id") or "")
        cur_host = str((cur or {}).get("host") or "desconhecido")
        cur_ts = float((cur or {}).get("heartbeat_ts") or 0.0)
        age = max(0.0, now - cur_ts) if cur_ts > 0 else 999999.0

        # Se eu já sou o líder ou o líder anterior expirou (>30s) ou liberou (heartbeat_ts=0)
        if not cur_id or cur_id == self.instance_id or age > self.lease_ttl:
            was_leader = self.is_leader
            if self._write_lock(now):
                if not was_leader:
                    # Confirmação anti-corrida caso duas reservas tentem assumir no mesmo segundo
                    time.sleep(1.5)
                    verify = self._read_lock()
                    if str((verify or {}).get("leader_id") or "") != self.instance_id:
                        self.is_leader = False
                        self._current_leader_host = str((verify or {}).get("host") or cur_host)
                        print(f"[RESERVA / STANDBY] Outra máquina ({self._current_leader_host}) assumiu como LÍDER. Mantendo em reserva.", flush=True)
                        return False
                    self.is_leader = True
                    self._current_leader_host = self.host
                    print(f"\n[LÍDER ATIVO] Esta máquina ({self.host} | PID {self.pid}) assumiu como LÍDER! Atendendo comandos normalmente.\n", flush=True)
                else:
                    self.is_leader = True
                return True
            return self.is_leader

        # Existe outro líder saudável (heartbeat <= 30s)
        if self.is_leader:
            print(f"\n[RESERVA / STANDBY] Liderança transferida para {cur_host}. Entrando em modo reserva...\n", flush=True)
        self.is_leader = False
        self._current_leader_host = cur_host
        if (now - self._last_standby_log) >= 120.0 or self._last_standby_log == 0.0:
            self._last_standby_log = now
            print(
                f"[RESERVA / STANDBY] Líder ativo: {cur_host} (heartbeat há {int(age)}s). "
                f"Esta máquina ({self.host}) assumirá automaticamente se o líder ficar offline >{int(self.lease_ttl)}s.",
                flush=True,
            )
        return False

    def release(self):
        if self._released or not self.is_leader:
            return
        self._released = True
        try:
            self._write_lock(0.0)
            print(f"[LÍDER] Trava liberada por {self.host}. Máquina reserva pode assumir imediatamente.", flush=True)
        except Exception:
            pass


ORACLE_LEADER = SentinelLeaderLock("sentinel_leader_oracle", lease_ttl=30.0, heartbeat_interval=10.0)
atexit.register(ORACLE_LEADER.release)


def sentinel_loop():
    print("=" * 70)
    print("MODO SENTINELA UNIFICADO ATIVO (MULTITHREADING + FAILOVER AUTOMÁTICO)")
    print(f"Máquina: {ORACLE_LEADER.host} (PID {ORACLE_LEADER.pid}) | Trava: sentinel_leader_oracle (TTL 30s)")
    print("Ouvindo os canais do site + Agendador GChat simultaneamente:")
    print("  [PCP]     'Atualizar Carteira' -> canal pcp_sync_command")
    print("  [SUPPLY]  'Atualizar Supply'   -> canal supply_sync_command")
    print("  [ESTOQUE] 'Atualizar Estoque'  -> canal estoque_sync_command")
    print("  [CHECKIN] 'Check in Expedição' -> canal checkin_expedicao_sync_command")
    print("  [API_PCP] 'Sincronizar API'    -> canais pcp_api_sync_command + pcp_api_query_command")
    print("  [GCHAT]   'Envio & Horários'   -> canal pcp_gchat_send_command + pcp_gchat_config")
    print("Consultas rodam em paralelo! Mantenha esta janela minimizada.")
    print("Pressione Ctrl+C para encerrar quando quiser.")
    print("=" * 70 + "\n")

    # Só dispara pedidos pendentes iniciais se esta máquina for a LÍDER ativa
    if ORACLE_LEADER.check_or_renew(force=True):
        try:
            init_cmd = get_supabase_command()
            if init_cmd and isinstance(init_cmd, dict) and init_cmd.get("status") == "requested":
                print("[PCP] Pedido pendente encontrado! Disparando Carteira...")
                threading.Thread(target=_run_pcp_thread, daemon=True).start()
        except Exception:
            pass

        try:
            init_supply = get_supabase_supply_command()
            if init_supply and isinstance(init_supply, dict) and init_supply.get("status") == "requested":
                print("[SUPPLY] Pedido pendente encontrado! Disparando Supply...")
                threading.Thread(target=_run_supply_thread, daemon=True).start()
        except Exception:
            pass

        try:
            init_estoque = get_supabase_estoque_command()
            if init_estoque and isinstance(init_estoque, dict) and init_estoque.get("status") == "requested":
                print("[ESTOQUE] Pedido pendente encontrado! Disparando Estoque WIS...")
                threading.Thread(target=_run_estoque_thread, daemon=True).start()
        except Exception:
            pass

        try:
            init_checkin = get_supabase_checkin_expedicao_command()
            if init_checkin and isinstance(init_checkin, dict) and init_checkin.get("status") == "requested":
                print("[CHECKIN] Pedido pendente encontrado! Disparando Check in Expedição WIS...")
                threading.Thread(
                    target=_run_checkin_expedicao_thread,
                    args=(init_checkin.get("date_start"), init_checkin.get("date_end")),
                    daemon=True,
                ).start()
        except Exception:
            pass

    last_pcp_time = ""
    last_supply_time = ""
    last_estoque_time = ""
    last_checkin_time = ""
    last_checkin_cfg_check = 0.0
    last_checkin_auto_run = 0.0
    cached_checkin_auto_cfg = None
    last_gchat_time = ""
    last_api_pcp_time = ""
    last_api_pcp_query_id = ""
    last_pcp_carga_time = ""
    last_gchat_schedule_check = 0.0
    sent_schedule_slots = set()
    weekday_map = ["SEG", "TER", "QUA", "QUI", "SEX", "SAB", "DOM"]

    while True:
        try:
            # Trava de Líder: se esta máquina estiver em RESERVA (STANDBY), apenas monitora o heartbeat do líder
            if not ORACLE_LEADER.check_or_renew():
                time.sleep(3)
                continue
            # --- Canal PCP ---
            cmd = get_supabase_command()
            if cmd and isinstance(cmd, dict):
                status = cmd.get("status")
                req_time = cmd.get("requested_at", "")
                if status == "requested" and req_time != last_pcp_time:
                    last_pcp_time = req_time
                    if not active_syncs["pcp"]:
                        print(f"\n[PCP] Sinal detectado do site às {req_time}. Iniciando sync da Carteira em paralelo...")
                        threading.Thread(target=_run_pcp_thread, daemon=True).start()
                    else:
                        print(f"\n[PCP] Sincronização da Carteira já em andamento. Aguardando...")

            # --- Canal Supply ---
            supply_cmd = get_supabase_supply_command()
            if supply_cmd and isinstance(supply_cmd, dict):
                s_status = supply_cmd.get("status")
                s_req_time = supply_cmd.get("requested_at", "")
                if s_status == "requested" and s_req_time != last_supply_time:
                    last_supply_time = s_req_time
                    if not active_syncs["supply"]:
                        print(f"\n[SUPPLY] Sinal detectado do site às {s_req_time}. Iniciando sync do Supply em paralelo...")
                        threading.Thread(target=_run_supply_thread, daemon=True).start()
                    else:
                        print(f"\n[SUPPLY] Sincronização do Supply já em andamento. Aguardando...")

            # --- Canal Estoque WIS ---
            estoque_cmd = get_supabase_estoque_command()
            if estoque_cmd and isinstance(estoque_cmd, dict):
                e_status = estoque_cmd.get("status")
                e_req_time = estoque_cmd.get("requested_at", "")
                if e_status == "requested" and e_req_time != last_estoque_time:
                    last_estoque_time = e_req_time
                    if not active_syncs["estoque"]:
                        print(f"\n[ESTOQUE] Sinal detectado do site às {e_req_time}. Iniciando sync do Estoque WIS em paralelo...")
                        threading.Thread(target=_run_estoque_thread, daemon=True).start()
                    else:
                        print(f"\n[ESTOQUE] Sincronização do Estoque WIS já em andamento. Aguardando...")

            # --- Canal Check in Expedição WIS ---
            checkin_cmd = get_supabase_checkin_expedicao_command()
            if checkin_cmd and isinstance(checkin_cmd, dict):
                c_status = checkin_cmd.get("status")
                c_req_time = checkin_cmd.get("requested_at", "")
                if c_status == "requested" and c_req_time != last_checkin_time:
                    last_checkin_time = c_req_time
                    if not active_syncs["checkin_expedicao"]:
                        ds = checkin_cmd.get("date_start")
                        de = checkin_cmd.get("date_end")
                        last_checkin_auto_run = time.time()
                        print(f"\n[CHECKIN] Sinal detectado do site às {c_req_time} ({ds} -> {de}). Iniciando sync WIS em paralelo...")
                        threading.Thread(target=_run_checkin_expedicao_thread, args=(ds, de), daemon=True).start()
                    else:
                        print(f"\n[CHECKIN] Sincronização do Check in Expedição já em andamento. Aguardando...")

            # --- Agendador Automático Check in Expedição (intervalo configurável salvo no Supabase) ---
            now_ci = time.time()
            if now_ci - last_checkin_cfg_check >= 15.0:
                last_checkin_cfg_check = now_ci
                cfg_ci = get_supabase_checkin_autosync_config()
                if cfg_ci is not None:
                    cached_checkin_auto_cfg = cfg_ci
            if cached_checkin_auto_cfg and cached_checkin_auto_cfg.get("enabled") and not active_syncs["checkin_expedicao"]:
                interval_sec = max(60.0, float(cached_checkin_auto_cfg.get("intervalMinutes") or 2) * 60.0)
                if (now_ci - last_checkin_auto_run) >= interval_sec:
                    last_checkin_auto_run = now_ci
                    if cached_checkin_auto_cfg.get("dateMode") == "custom":
                        ds_auto = cached_checkin_auto_cfg.get("dateStart")
                        de_auto = cached_checkin_auto_cfg.get("dateEnd")
                    else:
                        today_d = datetime.date.today()
                        ds_auto = today_d.strftime("%Y-%m-%d")
                        de_auto = (today_d + datetime.timedelta(days=1)).strftime("%Y-%m-%d")
                    print(
                        f"\n[CHECKIN AUTO] Disparo automático (a cada {int(interval_sec // 60)} min | {ds_auto} -> {de_auto})..."
                    )
                    threading.Thread(target=_run_checkin_expedicao_thread, args=(ds_auto, de_auto), daemon=True).start()

            # --- Canal API PCP (Sincronização 90d via Site) ---
            api_pcp_cmd = get_supabase_api_pcp_command()
            if api_pcp_cmd and isinstance(api_pcp_cmd, dict):
                ap_status = api_pcp_cmd.get("status")
                ap_req_time = api_pcp_cmd.get("requested_at", "")
                if ap_status == "requested" and ap_req_time != last_api_pcp_time:
                    last_api_pcp_time = ap_req_time
                    if not active_syncs["api_pcp"]:
                        days_arg = api_pcp_cmd.get("days", 90)
                        force_arg = api_pcp_cmd.get("force", False)
                        fast_arg = api_pcp_cmd.get("fast", False)
                        print(f"\n[API PCP] Sinal detectado do site às {ap_req_time} (days={days_arg}, fast={fast_arg}, force={force_arg}). Iniciando sync...")
                        threading.Thread(
                            target=_run_api_pcp_sync_thread,
                            args=(days_arg, force_arg, fast_arg),
                            daemon=True
                        ).start()

            # --- Canal API PCP (Consulta ao Vivo por IDs/Filtros via Site) ---
            api_q_cmd = get_supabase_api_pcp_query_command()
            if api_q_cmd and isinstance(api_q_cmd, dict):
                aq_status = api_q_cmd.get("status")
                aq_id = api_q_cmd.get("request_id", "")
                if aq_status == "requested" and aq_id and aq_id != last_api_pcp_query_id:
                    last_api_pcp_query_id = aq_id
                    if not active_syncs["api_pcp_query"]:
                        print(f"\n[API PCP LIVE] Consulta ao vivo {aq_id} recebida do site. Executando...")
                        threading.Thread(
                            target=_run_api_pcp_query_thread,
                            args=(api_q_cmd,),
                            daemon=True
                        ).start()

            # --- Canal Controle de Carga (Sincronização via Site) ---
            pcp_carga_cmd = get_supabase_pcp_carga_command()
            if pcp_carga_cmd and isinstance(pcp_carga_cmd, dict):
                pc_status = pcp_carga_cmd.get("status")
                pc_req_time = pcp_carga_cmd.get("requested_at", "")
                if pc_status == "requested" and pc_req_time != last_pcp_carga_time:
                    last_pcp_carga_time = pc_req_time
                    if not active_syncs["pcp_carga"]:
                        days_c = pcp_carga_cmd.get("days", 90)
                        force_c = pcp_carga_cmd.get("force", False)
                        print(f"\n[CARGA] Sinal detectado do site às {pc_req_time} (days={days_c}, force={force_c}). Iniciando sync...")
                        threading.Thread(
                            target=_run_pcp_carga_sync_thread,
                            args=(days_c, force_c),
                            daemon=True
                        ).start()

            # --- Canal GChat (Envio Manual via Site) ---
            gchat_cmd = get_supabase_gchat_command()
            if gchat_cmd and isinstance(gchat_cmd, dict):
                g_status = gchat_cmd.get("status")
                g_req_time = gchat_cmd.get("requested_at", "")
                if g_status == "requested" and g_req_time != last_gchat_time:
                    last_gchat_time = g_req_time
                    if not active_syncs["gchat"]:
                        print(f"\n[GCHAT] Envio manual solicitado pelo site às {g_req_time}. Processando...")
                        threading.Thread(
                            target=_run_gchat_thread,
                            args=(gchat_cmd.get("origin", "Manual"), gchat_cmd),
                            daemon=True
                        ).start()

            # --- Agendador Automático de Horários GChat (checa a cada 20s com trava anti-duplicidade) ---
            now_ts = time.time()
            if now_ts - last_gchat_schedule_check >= 20.0:
                last_gchat_schedule_check = now_ts
                try:
                    if not active_syncs["gchat"]:
                        gchat = _import_gchat_module()
                        threading.Thread(
                            target=lambda: gchat.check_and_run_schedule(tolerance_minutes=2),
                            daemon=True
                        ).start()
                except Exception as ge:
                    print(f"[GCHAT AGENDADOR AVISO] {ge}")

        except KeyboardInterrupt:
            print("\n[SENTINELA] Encerrado pelo usuário.")
            ORACLE_LEADER.release()
            break
        except Exception as e:
            print(f"[SENTINELA AVISO] {e}")

        time.sleep(2)

if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "--hybrid"
    if mode == "--now":
        result = sync_carteira()
        if not result.get("success"):
            sys.exit(1)
    elif mode == "--watch":
        sentinel_loop()
    else:
        # Modo Padrão: só sincroniza na abertura se assumir como LÍDER (evita conflito se o servidor já estiver ativo!)
        if ORACLE_LEADER.check_or_renew(force=True):
            sync_carteira()
        else:
            print("[RESERVA / STANDBY] Outra máquina já é LÍDER. Pulando sincronização inicial e entrando em modo reserva...")
        sentinel_loop()
