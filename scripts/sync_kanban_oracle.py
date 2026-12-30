"""
Sincronizador Kanban CD 994 (Oracle WIS50 / MLPDW -> Cloudflare R2)
==================================================================
Extrai as 6 queries SQL oficiais diretamente de:
  Kankan automatico/CarteiraV0.xlsx (xl/connections.xml)
Executa no Oracle (WIS50/MLPSI2 e MLPDW), combina com as abas auxiliares
estáticas (CAD_CLASSE, CAD_PRODUTO, area , FREQUENCIA, END_WIS, TAREFA) e
publica o snapshot JSON no Cloudflare R2 em kanban-cd994/.

Uso:
  py scripts/sync_kanban_oracle.py --once    (executa 1 vez e encerra)
  py scripts/sync_kanban_oracle.py           (ouve o botão "Atualizar Kanban" no site)
"""

import argparse
import datetime
import hashlib
import hmac
import json
import os
import re
import sys
import time
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import requests
import urllib3

urllib3.disable_warnings()

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = BASE_DIR / ".env"
def resolve_xlsx_path() -> Path:
    """Procura automaticamente CarteiraV0.xlsx no projeto, na mesma pasta do script, no Desktop e em Downloads."""
    candidates = []
    env_p = os.environ.get("KANBAN_XLSX_PATH", "").strip()
    if env_p:
        candidates.append(Path(env_p))

    script_dir = Path(__file__).resolve().parent
    home = Path.home()
    candidates.extend([
        BASE_DIR / "Kankan automatico" / "CarteiraV0.xlsx",
        BASE_DIR / "Kanban automatico" / "CarteiraV0.xlsx",
        BASE_DIR / "CarteiraV0.xlsx",
        script_dir / "CarteiraV0.xlsx",
        script_dir / "Kankan automatico" / "CarteiraV0.xlsx",
        Path.cwd() / "CarteiraV0.xlsx",
        Path.cwd() / "Kankan automatico" / "CarteiraV0.xlsx",
        home / "Desktop" / "CarteiraV0.xlsx",
        home / "Desktop" / "Kankan automatico" / "CarteiraV0.xlsx",
        home / "Desktop" / "Kanban automatico" / "CarteiraV0.xlsx",
        home / "Desktop" / "Magalog CDs" / "Kankan automatico" / "CarteiraV0.xlsx",
        home / "Desktop" / "Magalog CDs" / "CarteiraV0.xlsx",
        home / "Downloads" / "CarteiraV0.xlsx",
    ])

    for p in candidates:
        if p.exists() and p.is_file():
            return p

    # Fallback: busca qualquer *carteira*.xlsx diretamente no Desktop ou 1 nível abaixo
    for root_dir in [home / "Desktop", home / "Downloads", BASE_DIR]:
        if not root_dir.exists():
            continue
        for hit in sorted(root_dir.glob("*carteira*.xlsx")):
            if hit.is_file() and not hit.name.startswith("~$"):
                return hit
        for hit in sorted(root_dir.glob("*/*carteira*.xlsx")):
            if hit.is_file() and not hit.name.startswith("~$"):
                return hit

    raise FileNotFoundError(
        "CarteiraV0.xlsx não encontrada (verifiquei pasta do script, Desktop e Downloads). "
        "Coloque o arquivo no Desktop ou defina KANBAN_XLSX_PATH no .env."
    )
R2_PREFIX = "kanban-cd994"
SYNC_CMD_KEY = "kanban_sync_command"

# Carrega .env (sem expor segredos no código)
for env_candidate in [
    BASE_DIR / ".env",
    Path(__file__).resolve().parent / ".env",
    Path.cwd() / ".env",
    Path.home() / "Desktop" / "Magalog CDs" / ".env",
    Path.home() / "Desktop" / ".env",
]:
    if env_candidate.exists() and env_candidate.is_file():
        try:
            with open(env_candidate, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        k, v = line.split("=", 1)
                        os.environ.setdefault(k.strip(), v.strip())
        except OSError:
            pass

SUPABASE_URL = os.environ.get("VITE_SUPABASE_URL", "https://lihxhfcduoaftsvxhsio.supabase.co").rstrip("/")
SUPABASE_KEY = (
    os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    or os.environ.get("VITE_SUPABASE_ANON_KEY", "sb_publishable_5nov7U2W5WelFQnB_c8vJQ_4D8gI4Sh")
)

R2_ACCOUNT_ID = os.environ.get("R2_ACCOUNT_ID", "").strip()
R2_BUCKET = os.environ.get("R2_BUCKET", "magalog-dados").strip() or "magalog-dados"
R2_ACCESS_KEY_ID = os.environ.get("R2_ACCESS_KEY_ID", "").strip()
R2_SECRET_ACCESS_KEY = os.environ.get("R2_SECRET_ACCESS_KEY", "").strip()

ORACLE_USER = os.environ.get("ORACLE_USER", "JOH_GOMES").strip()
ORACLE_PWD = (
    os.environ.get("ORACLE_PWD", "")
    or os.environ.get("ORACLE_PASS", "")
    or os.environ.get("ORACLE_PASSWORD", "")
).strip()
WIS_USER = os.environ.get("WIS_USER", ORACLE_USER).strip()
WIS_PWD = (os.environ.get("WIS_PWD", "") or ORACLE_PWD).strip()

# Conexão -> (aba destino no Kanban, chave DSN)
DYNAMIC_CONNECTIONS = {
    "ABAIXAR": ("ABAIXAR", "WIS"),
    "ALTO": ("ALTO", "WIS"),
    "BASE CARTEIRA": ("BASE_CARTEIRA", "MLPDW"),
    "BASE ENDERECOS 360": ("BASE_ENDERECOS", "WIS"),
    "NORMA": ("BASE_NORMA", "WIS"),
    "REVERSA A": ("REVERSA", "WIS"),
}

STATIC_SHEETS = ["CAD_CLASSE", "CAD_PRODUTO", "area ", "FREQUENCIA", "END_WIS"]

TAREFA_LIVE_SQL = """
WITH TP AS (
SELECT DISTINCT
    TP.CD_APLICACAO,
    NULL AS DS_MOTIVO,
    TP.NU_PRIORIDADE AS PRIORIDADE,
    TO_CHAR(TP.DT_CONVOCACAO, 'DD/MM/YYYY HH24:MI:SS') AS DATA_CONVOCACAO,
    CASE
        WHEN TP.DT_CONVOCACAO IS NOT NULL AND TP.DT_ACEITE IS NULL THEN
            LPAD(FLOOR((SYSDATE - TP.DT_CONVOCACAO) * 24), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_CONVOCACAO) * 24 * 60, 60)), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_CONVOCACAO) * 24 * 3600, 60)), 2, '0')
        WHEN TP.DT_CONVOCACAO IS NOT NULL AND TP.DT_ACEITE IS NOT NULL THEN
            LPAD(FLOOR((TP.DT_ACEITE - TP.DT_CONVOCACAO) * 24), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((TP.DT_ACEITE - TP.DT_CONVOCACAO) * 24 * 60, 60)), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((TP.DT_ACEITE - TP.DT_CONVOCACAO) * 24 * 3600, 60)), 2, '0')
        ELSE NULL
    END AS TEMPO_ESPERA,
    SUBSTR(RE.CD_ENDERECO_ORIGEM, 1, 3) AS RUA,
    RE.CD_ENDERECO_ORIGEM AS ORIGEM,
    RE.CD_ENDERECO_DESTINO AS DESTINO,
    TO_CHAR(RE.CD_PRODUTO) AS ITEM,
    CAB.DS_PRODUTO AS DESCRICAO,
    TO_NUMBER(RE.QT_REALOCACAO) AS PECAS,
    CASE
        WHEN TP.DT_ACEITE IS NOT NULL THEN
            LPAD(FLOOR((SYSDATE - TP.DT_ACEITE) * 24), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_ACEITE) * 24 * 60, 60)), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_ACEITE) * 24 * 3600, 60)), 2, '0')
        ELSE NULL
    END AS TEMPO_EXECUCAO,
    TO_CHAR(TP.DT_ACEITE, 'DD/MM/YYYY HH24:MI:SS') AS DT_ACEITE,
    TP.CD_FUNCIONARIO AS ID,
    (SELECT UPPER(FU.NM_FUNCIONARIO) FROM WIS50.T_FUNCIONARIO FU WHERE TP.CD_FUNCIONARIO = FU.CD_FUNCIONARIO) AS NM_OPERADOR,
    RE.NU_REALOCACAO AS TAREFA,
    TO_CHAR(RE.CD_FUNC_GERACAO) AS ID_ADM,
    (SELECT UPPER(FUN.NM_FUNCIONARIO) FROM WIS50.T_FUNCIONARIO FUN WHERE RE.CD_FUNC_GERACAO = FUN.CD_FUNCIONARIO) AS NOME_ADM
FROM
    WIS50.T_TAREFAS_PENDENTES TP
    LEFT JOIN WIS50.T_REALOCACAO_ESTOQUE RE ON TP.CD_EMPRESA = RE.CD_EMPRESA
    LEFT JOIN WIS50.T_CAB_PRODUTO CAB ON RE.CD_PRODUTO = CAB.CD_PRODUTO
WHERE
    TP.CD_EMPRESA = 1994
    AND SUBSTR(TP.VARIAVEL, 1, INSTR(TP.VARIAVEL, '#', 1, 1) - 1) = RE.CD_ENDERECO_ORIGEM
    AND SUBSTR(TP.VARIAVEL, INSTR(TP.VARIAVEL, '#', 1, 1) + 1, INSTR(TP.VARIAVEL, '#', 1, 2) - INSTR(TP.VARIAVEL, '#', 1, 1) - 1) = TO_CHAR(RE.NU_REALOCACAO)

UNION ALL

SELECT DISTINCT
    TP.CD_APLICACAO,
    NULL AS DS_MOTIVO,
    TP.NU_PRIORIDADE AS PRIORIDADE,
    TO_CHAR(TP.DT_CONVOCACAO, 'DD/MM/YYYY HH24:MI:SS') AS DATA_CONVOCACAO,
    CASE
        WHEN TP.DT_CONVOCACAO IS NOT NULL AND TP.DT_ACEITE IS NULL THEN
            LPAD(FLOOR((SYSDATE - TP.DT_CONVOCACAO) * 24), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_CONVOCACAO) * 24 * 60, 60)), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_CONVOCACAO) * 24 * 3600, 60)), 2, '0')
        WHEN TP.DT_CONVOCACAO IS NOT NULL AND TP.DT_ACEITE IS NOT NULL THEN
            LPAD(FLOOR((TP.DT_ACEITE - TP.DT_CONVOCACAO) * 24), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((TP.DT_ACEITE - TP.DT_CONVOCACAO) * 24 * 60, 60)), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((TP.DT_ACEITE - TP.DT_CONVOCACAO) * 24 * 3600, 60)), 2, '0')
        ELSE NULL
    END AS TEMPO_ESPERA,
    SUBSTR(TP.CD_ENDERECO_ORIGEM, 1, 3) AS RUA,
    TP.CD_ENDERECO_ORIGEM AS ORIGEM,
    TP.CD_ENDERECO_DESTINO AS DESTINO,
    NULL AS ITEM,
    NULL AS DESCRICAO,
    NULL AS PECAS,
    CASE
        WHEN TP.DT_ACEITE IS NOT NULL THEN
            LPAD(FLOOR((SYSDATE - TP.DT_ACEITE) * 24), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_ACEITE) * 24 * 60, 60)), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_ACEITE) * 24 * 3600, 60)), 2, '0')
        ELSE NULL
    END AS TEMPO_EXECUCAO,
    TO_CHAR(TP.DT_ACEITE, 'DD/MM/YYYY HH24:MI:SS') AS DT_ACEITE,
    TP.CD_FUNCIONARIO AS ID,
    (SELECT UPPER(FUN.NM_FUNCIONARIO) FROM WIS50.T_FUNCIONARIO FUN WHERE TP.CD_FUNCIONARIO = FUN.CD_FUNCIONARIO) AS NM_OPERADOR,
    TP.NU_TAREFA AS TAREFA,
    NULL AS ID_ADM,
    NULL AS NOME_ADM
FROM
    WIS50.T_TAREFAS_PENDENTES TP
WHERE
    TP.CD_EMPRESA = 1994
    AND TP.CD_APLICACAO IN ('CMV140WIS')

UNION ALL

SELECT DISTINCT
    TP.CD_APLICACAO,
    LOG.DS_MOTIVO,
    TP.NU_PRIORIDADE AS PRIORIDADE,
    TO_CHAR(TP.DT_CONVOCACAO, 'DD/MM/YYYY HH24:MI:SS') AS DATA_CONVOCACAO,
    CASE
        WHEN TP.DT_CONVOCACAO IS NOT NULL AND TP.DT_ACEITE IS NULL THEN
            LPAD(FLOOR((SYSDATE - TP.DT_CONVOCACAO) * 24), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_CONVOCACAO) * 24 * 60, 60)), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_CONVOCACAO) * 24 * 3600, 60)), 2, '0')
        WHEN TP.DT_CONVOCACAO IS NOT NULL AND TP.DT_ACEITE IS NOT NULL THEN
            LPAD(FLOOR((TP.DT_ACEITE - TP.DT_CONVOCACAO) * 24), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((TP.DT_ACEITE - TP.DT_CONVOCACAO) * 24 * 60, 60)), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((TP.DT_ACEITE - TP.DT_CONVOCACAO) * 24 * 3600, 60)), 2, '0')
        ELSE NULL
    END AS TEMPO_ESPERA,
    SUBSTR(TP.CD_ENDERECO_ORIGEM, 1, 3) AS RUA,
    TP.CD_ENDERECO_ORIGEM AS ORIGEM,
    TP.CD_ENDERECO_DESTINO AS DESTINO,
    NULL AS ITEM,
    NULL AS DESCRICAO,
    NULL AS PECAS,
    CASE
        WHEN TP.DT_ACEITE IS NOT NULL THEN
            LPAD(FLOOR((SYSDATE - TP.DT_ACEITE) * 24), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_ACEITE) * 24 * 60, 60)), 2, '0') || ':' ||
            LPAD(FLOOR(MOD((SYSDATE - TP.DT_ACEITE) * 24 * 3600, 60)), 2, '0')
        ELSE NULL
    END AS TEMPO_EXECUCAO,
    TO_CHAR(TP.DT_ACEITE, 'DD/MM/YYYY HH24:MI:SS') AS DT_ACEITE,
    TP.CD_FUNCIONARIO AS ID,
    (SELECT UPPER(FUN.NM_FUNCIONARIO) FROM WIS50.T_FUNCIONARIO FUN WHERE TP.CD_FUNCIONARIO = FUN.CD_FUNCIONARIO) AS NM_OPERADOR,
    TP.NU_TAREFA AS TAREFA,
    NULL AS ID_ADM,
    NULL AS NOME_ADM
FROM
    WIS50.T_TAREFAS_PENDENTES TP
    LEFT JOIN (
        SELECT
            LOG.CD_EMPRESA,
            LOG.CD_ENDERECO,
            LOG.CD_PRODUTO,
            LOG.CD_MOTIVO,
            (SELECT DS_MOTIVO FROM WIS50.T_MOTIVO_ESTOQUE WHERE CD_MOTIVO = LOG.CD_MOTIVO) AS DS_MOTIVO,
            LOG.DT_ADDROW
        FROM WIS50.T_LOG_BLOQUEIO LOG
        WHERE LOG.CD_EMPRESA = 1994
    ) LOG
        ON ABS((TP.DT_CONVOCACAO - LOG.DT_ADDROW) * 86400) <= 170
        AND TP.CD_EMPRESA = LOG.CD_EMPRESA
        AND TP.CD_ENDERECO_ORIGEM = LOG.CD_ENDERECO
WHERE
    TP.CD_EMPRESA = 1994
    AND TP.CD_APLICACAO IN ('CIV060WIS')
)
SELECT DISTINCT
    TP.CD_APLICACAO,
    MAX(TP.DS_MOTIVO) DS_MOTIVO,
    TP.PRIORIDADE,
    MAX(TP.DATA_CONVOCACAO) AS DATA_CONVOCACAO,
    TP.TEMPO_ESPERA,
    TP.RUA,
    TP.ORIGEM,
    TP.DESTINO,
    TP.ITEM,
    TP.DESCRICAO,
    TP.PECAS,
    TP.TEMPO_EXECUCAO,
    TP.DT_ACEITE,
    TP.ID,
    TP.NM_OPERADOR,
    TP.TAREFA,
    TP.ID_ADM,
    TP.NOME_ADM
FROM TP
GROUP BY
    TP.CD_APLICACAO,
    TP.PRIORIDADE,
    TP.TEMPO_ESPERA,
    TP.RUA,
    TP.ORIGEM,
    TP.DESTINO,
    TP.ITEM,
    TP.DESCRICAO,
    TP.PECAS,
    TP.TEMPO_EXECUCAO,
    TP.DT_ACEITE,
    TP.ID,
    TP.NM_OPERADOR,
    TP.TAREFA,
    TP.ID_ADM,
    TP.NOME_ADM
ORDER BY
    PRIORIDADE,
    CD_APLICACAO
""".strip()

SESSION = requests.Session()


def decode_excel_sql(raw: str) -> str:
    """Decodifica escapes _x000d__x000a_ usados pelo Excel em connections.xml."""
    sql = re.sub(r"_x([0-9A-Fa-f]{4})_", lambda m: chr(int(m.group(1), 16)), raw or "")
    return sql.strip().rstrip(";").strip()


def slugify_sheet(name: str) -> str:
    return re.sub(r"[^a-zA-Z0-9]+", "_", name.strip().lower()).strip("_")


def extract_sql_queries_from_xlsx(xlsx_path: Path) -> dict:
    if not xlsx_path.exists():
        raise FileNotFoundError(f"Planilha não encontrada: {xlsx_path}")
    with zipfile.ZipFile(xlsx_path, "r") as z:
        raw = z.read("xl/connections.xml").decode("utf-8", errors="replace")
    root = ET.fromstring(raw)
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    queries = {}
    for conn in root.findall("m:connection", ns):
        cname = conn.attrib.get("name", "").strip()
        if cname not in DYNAMIC_CONNECTIONS:
            continue
        db = conn.find("m:dbPr", ns)
        if db is None:
            continue
        cmd = decode_excel_sql(db.attrib.get("command", ""))
        if cmd:
            target_sheet, dsn_kind = DYNAMIC_CONNECTIONS[cname]
            queries[target_sheet] = (cname, dsn_kind, cmd)
    return queries


def serialize_cell(val):
    if val is None:
        return ""
    if isinstance(val, datetime.datetime):
        return val.strftime("%d/%m/%Y %H:%M:%S")
    if isinstance(val, datetime.date):
        return val.strftime("%d/%m/%Y")
    if isinstance(val, (int, float, bool)):
        return val
    return str(val)


def connect_oracle(dsn_kind: str):
    """Conecta via oracledb/cx_Oracle (com fallback para pyodbc DSN) usando variáveis do .env."""
    user = WIS_USER if dsn_kind == "WIS" else ORACLE_USER
    pwd = WIS_PWD if dsn_kind == "WIS" else ORACLE_PWD
    missing_var = "WIS_PWD" if dsn_kind == "WIS" else "ORACLE_PWD"

    if not pwd:
        raise RuntimeError(
            f"{missing_var} (ou ORACLE_PWD) não configurado no .env. "
            "Adicione as credenciais Oracle/WIS no .env da pasta do script."
        )

    if dsn_kind == "MLPDW":
        dsn_candidates = [
            os.environ.get("ORACLE_DSN_MLPDW", "").strip(),
            f"{os.environ.get('ORACLE_HOST', 'mlpdwpkg.magazineluiza.intranet')}:{os.environ.get('ORACLE_PORT', '1524')}/{os.environ.get('ORACLE_SERVICE', 'MLPDW')}",
            os.environ.get("ORACLE_DSN", "MLPDW"),
        ]
        odbc_candidates = ["MLPDW", "WIS"]
    else:
        dsn_candidates = [
            os.environ.get("ORACLE_DSN_WIS", "").strip(),
            os.environ.get("ORACLE_WIS_DSN", "").strip(),
            os.environ.get("WIS_DSN", "").strip(),
            "WIS",
            "MLPSI2",
        ]
        odbc_candidates = [os.environ.get("WIS_DSN", "wis").strip() or "wis", "WIS"]

    last_err = None
    try:
        try:
            import oracledb as ora_mod
        except ImportError:
            import cx_Oracle as ora_mod  # type: ignore

        for dsn in [d for d in dsn_candidates if d]:
            try:
                conn = ora_mod.connect(user=user, password=pwd, dsn=dsn)
                print(f"[KANBAN] Conectado em Oracle ({dsn_kind} via '{dsn}').", flush=True)
                return conn
            except Exception as e:
                last_err = e
    except Exception as e:
        last_err = e

    # Fallback para pyodbc usando o DSN configurado no Windows (igual ao Excel)
    try:
        import pyodbc
        for odbc_dsn in odbc_candidates:
            try:
                conn = pyodbc.connect(f"DSN={odbc_dsn};UID={user};PWD={pwd}", timeout=20)
                print(f"[KANBAN] Conectado em ODBC ({dsn_kind} via DSN='{odbc_dsn}').", flush=True)
                return conn
            except Exception as e:
                last_err = e
    except Exception as e:
        last_err = e

    raise RuntimeError(f"Falha ao conectar no Oracle ({dsn_kind}): {last_err}")


def fetch_query_aoa(conn, sql: str):
    cur = conn.cursor()
    cur.arraysize = 1000
    try:
        cur.execute(sql)
        headers = [str(col[0]) for col in cur.description]
        rows = [headers]
        for r in cur:
            rows.append([serialize_cell(v) for v in r])
        return rows
    finally:
        cur.close()


def _col_letters_to_idx(ref: str) -> int:
    m = re.match(r"([A-Za-z]+)", ref or "")
    if not m:
        return 0
    idx = 0
    for ch in m.group(1).upper():
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def read_static_sheets_from_xlsx(xlsx_path: Path) -> dict:
    """Lê as abas auxiliares direto do .xlsx usando apenas stdlib (zipfile + xml), sem depender de openpyxl."""
    out = {}
    ns_main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ns_rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    targets_upper = {t.strip().upper() for t in STATIC_SHEETS}

    with zipfile.ZipFile(xlsx_path, "r") as z:
        names = set(z.namelist())

        # 1) Shared Strings
        shared_strings = []
        if "xl/sharedStrings.xml" in names:
            ss_root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in ss_root.findall(f"{{{ns_main}}}si"):
                parts = [t.text or "" for t in si.iter(f"{{{ns_main}}}t")]
                shared_strings.append("".join(parts))

        # 2) Relacionamentos rId -> target path
        rels = {}
        if "xl/_rels/workbook.xml.rels" in names:
            r_root = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
            for rel in r_root:
                rid = rel.attrib.get("Id")
                tgt = rel.attrib.get("Target", "").lstrip("/")
                if rid and tgt:
                    rels[rid] = tgt if tgt.startswith("xl/") else f"xl/{tgt}"

        # 3) Mapeia nomes das abas -> arquivo XML
        wb_root = ET.fromstring(z.read("xl/workbook.xml"))
        for sh in wb_root.iter(f"{{{ns_main}}}sheet"):
            sname = sh.attrib.get("name", "")
            if sname.strip().upper() not in targets_upper:
                continue
            rid = sh.attrib.get(f"{{{ns_rel}}}id", "")
            target_xml = rels.get(rid, "")
            if not target_xml or target_xml not in names:
                continue

            ws_root = ET.fromstring(z.read(target_xml))
            aoa = []
            max_cols = 0
            for row_el in ws_root.iter(f"{{{ns_main}}}row"):
                cells = {}
                for c_el in row_el.findall(f"{{{ns_main}}}c"):
                    ref = c_el.attrib.get("r", "")
                    col_idx = _col_letters_to_idx(ref)
                    ctype = c_el.attrib.get("t", "")
                    val = ""
                    if ctype == "s":
                        v_el = c_el.find(f"{{{ns_main}}}v")
                        if v_el is not None and v_el.text is not None:
                            try:
                                val = shared_strings[int(v_el.text)]
                            except Exception:
                                val = v_el.text
                    elif ctype == "inlineStr":
                        val = "".join(t.text or "" for t in c_el.iter(f"{{{ns_main}}}t"))
                    elif ctype == "b":
                        v_el = c_el.find(f"{{{ns_main}}}v")
                        val = (v_el is not None and v_el.text == "1")
                    else:
                        v_el = c_el.find(f"{{{ns_main}}}v")
                        if v_el is not None and v_el.text is not None:
                            txt = v_el.text
                            try:
                                num = float(txt)
                                val = int(num) if num.is_integer() and "." not in txt and "e" not in txt.lower() else num
                            except ValueError:
                                val = txt
                    cells[col_idx] = val
                    if col_idx + 1 > max_cols:
                        max_cols = col_idx + 1
                if cells and any(v != "" and v is not None for v in cells.values()):
                    row_list = [cells.get(i, "") for i in range(max_cols)]
                    aoa.append(row_list)
            if aoa:
                # Pad todas as linhas ao mesmo número de colunas
                norm_aoa = [r + [""] * (max_cols - len(r)) for r in aoa]
                out_key = sname.strip() if sname.strip().upper() == "AREA" else sname
                out[out_key] = norm_aoa
    return out


def r2_put(object_key: str, data_bytes: bytes, content_type: str = "application/json; charset=utf-8"):
    if not (R2_ACCOUNT_ID and R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY):
        raise RuntimeError("Variáveis R2_* ausentes no .env.")

    clean_key = object_key.lstrip("/")
    host = f"{R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
    path = f"/{R2_BUCKET}/{clean_key}"
    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    region = "auto"
    service = "s3"

    payload_hash = hashlib.sha256(data_bytes).hexdigest()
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

    def _sign(k: bytes, msg: str) -> bytes:
        return hmac.new(k, msg.encode("utf-8"), hashlib.sha256).digest()

    k_date = _sign(("AWS4" + R2_SECRET_ACCESS_KEY).encode("utf-8"), date_stamp)
    k_region = _sign(k_date, region)
    k_service = _sign(k_region, service)
    k_signing = _sign(k_service, "aws4_request")
    sig = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    auth = f"AWS4-HMAC-SHA256 Credential={R2_ACCESS_KEY_ID}/{cred_scope}, SignedHeaders={signed_headers}, Signature={sig}"
    r = SESSION.put(
        f"https://{host}{path}",
        data=data_bytes,
        headers={
            "Content-Type": content_type,
            "x-amz-content-sha256": payload_hash,
            "x-amz-date": amz_date,
            "Authorization": auth,
        },
        timeout=60,
        verify=False,
    )
    if r.status_code not in (200, 201, 204):
        raise RuntimeError(f"R2 HTTP {r.status_code}: {r.text[:200]}")


D1_API_URL = (os.environ.get("D1_API_URL", "") or "https://magalog-cds.pages.dev/api/db/rest").strip().rstrip("/")


def update_sync_status(payload: dict):
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    payload["updated_at"] = now_iso
    val_str = json.dumps(payload, ensure_ascii=False)
    try:
        if D1_API_URL:
            SESSION.post(
                D1_API_URL,
                json={
                    "op": "upsert",
                    "table": "performance_metrics",
                    "onConflict": "cell_key",
                    "values": {"cell_key": SYNC_CMD_KEY, "value": val_str, "updated_at": now_iso},
                },
                headers={"Content-Type": "application/json"},
                timeout=15,
                verify=False,
            )
            return
        SESSION.post(
            f"{SUPABASE_URL}/rest/v1/performance_metrics?on_conflict=cell_key",
            headers={
                "apikey": SUPABASE_KEY,
                "Authorization": f"Bearer {SUPABASE_KEY}",
                "Content-Type": "application/json",
                "Prefer": "resolution=merge-duplicates",
            },
            json=[{"cell_key": SYNC_CMD_KEY, "value": val_str, "updated_at": now_iso}],
            timeout=15,
            verify=False,
        )
    except Exception as e:
        print(f"[KANBAN] Aviso ao atualizar status: {e}", flush=True)


def fetch_realocacao_200_extras(conn, existing_rows: list) -> list:
    """Busca realocações com situação 200 em WIS50.T_REALOCACAO_ESTOQUE ainda fora de T_TAREFAS_PENDENTES."""
    existing_nums = set()
    if len(existing_rows) > 1:
        header = [str(h).strip().upper() for h in existing_rows[0]]
        t_idx = header.index("TAREFA") if "TAREFA" in header else -1
        if t_idx >= 0:
            for r in existing_rows[1:]:
                if t_idx < len(r) and r[t_idx] not in (None, ""):
                    existing_nums.add(str(r[t_idx]).replace(".0", "").strip())

    cur = conn.cursor()
    try:
        cur.execute(
            "SELECT UPPER(COLUMN_NAME) FROM ALL_TAB_COLUMNS "
            "WHERE OWNER = 'WIS50' AND TABLE_NAME = 'T_REALOCACAO_ESTOQUE'"
        )
        cols = {row[0] for row in cur.fetchall()}
        sit_col = next((c for c in ["CD_SITUACAO", "ID_SITUACAO", "NU_SITUACAO", "SITUACAO"] if c in cols), None)
        dt_col = next((c for c in ["DT_GERACAO", "DT_ADDROW", "DT_CRIACAO", "DATA_GERACAO"] if c in cols), None)
        if not sit_col:
            print("[KANBAN]   (aviso) coluna de situação não localizada em T_REALOCACAO_ESTOQUE.", flush=True)
            return []

        dt_expr = f"TO_CHAR(RE.{dt_col}, 'DD/MM/YYYY HH24:MI:SS')" if dt_col else "NULL"
        dt_filter = f"AND RE.{dt_col} >= TRUNC(SYSDATE) - 2" if dt_col else ""
        sql = f"""
            SELECT
                'DRE030WIS' AS CD_APLICACAO,
                'REALOCACAO GERADA (200)' AS DS_MOTIVO,
                0 AS PRIORIDADE,
                {dt_expr} AS DATA_CONVOCACAO,
                NULL AS TEMPO_ESPERA,
                SUBSTR(RE.CD_ENDERECO_ORIGEM, 1, 3) AS RUA,
                RE.CD_ENDERECO_ORIGEM AS ORIGEM,
                RE.CD_ENDERECO_DESTINO AS DESTINO,
                TO_CHAR(RE.CD_PRODUTO) AS ITEM,
                CAB.DS_PRODUTO AS DESCRICAO,
                TO_NUMBER(RE.QT_REALOCACAO) AS PECAS,
                NULL AS TEMPO_EXECUCAO,
                NULL AS DT_ACEITE,
                NULL AS ID,
                NULL AS NM_OPERADOR,
                RE.NU_REALOCACAO AS TAREFA,
                TO_CHAR(RE.CD_FUNC_GERACAO) AS ID_ADM,
                (SELECT UPPER(FUN.NM_FUNCIONARIO) FROM WIS50.T_FUNCIONARIO FUN WHERE RE.CD_FUNC_GERACAO = FUN.CD_FUNCIONARIO) AS NOME_ADM
            FROM WIS50.T_REALOCACAO_ESTOQUE RE
            LEFT JOIN WIS50.T_CAB_PRODUTO CAB ON RE.CD_PRODUTO = CAB.CD_PRODUTO
            WHERE RE.CD_EMPRESA = 1994
              AND RE.{sit_col} = 200
              {dt_filter}
        """
        cur.execute(sql)
        extras = []
        for r in cur:
            num = str(r[15]).replace(".0", "").strip() if r[15] not in (None, "") else ""
            if num and num in existing_nums:
                continue
            extras.append([serialize_cell(v) for v in r])
        return extras
    except Exception as e:
        print(f"[KANBAN]   (aviso) falha ao buscar realocações situação 200: {e}", flush=True)
        return []
    finally:
        cur.close()


def run_kanban_sync():
    t0 = time.time()
    update_sync_status({"status": "running", "step": "Procurando CarteiraV0.xlsx...", "progress": 5})

    xlsx_path = resolve_xlsx_path()
    print(f"[KANBAN] Usando planilha: {xlsx_path}", flush=True)
    queries = extract_sql_queries_from_xlsx(xlsx_path)
    # 7ª query ao vivo: TAREFA (realocação DRE030/CMV140/CIV060 direto do WIS50)
    queries["TAREFA"] = ("TAREFA (WIS50 ao vivo)", "WIS", TAREFA_LIVE_SQL)
    print(f"[KANBAN] {len(queries)} queries dinâmicas carregadas: {list(queries.keys())}", flush=True)

    sheets_aoa = {}
    conns = {}
    try:
        # 1) Executa as 7 queries dinâmicas no Oracle
        done = 0
        total = len(queries)
        for sheet_name, (cname, dsn_kind, sql) in queries.items():
            done += 1
            pct = 10 + int((done / max(total, 1)) * 60)
            update_sync_status({"status": "running", "step": f"Executando {cname} ({done}/{total})...", "progress": pct})
            if dsn_kind not in conns:
                conns[dsn_kind] = connect_oracle(dsn_kind)
            print(f"[KANBAN] Executando '{cname}' -> aba '{sheet_name}'...", flush=True)
            rows = fetch_query_aoa(conns[dsn_kind], sql)
            if sheet_name == "TAREFA":
                extras_200 = fetch_realocacao_200_extras(conns[dsn_kind], rows)
                if extras_200:
                    rows.extend(extras_200)
                    print(f"[KANBAN]   + {len(extras_200)} realocações situação 200 adicionadas.", flush=True)
            sheets_aoa[sheet_name] = rows
            print(f"[KANBAN]   {sheet_name}: {max(0, len(rows) - 1)} linhas.", flush=True)
    finally:
        for c in conns.values():
            try:
                c.close()
            except Exception:
                pass

    # 2) Lê as abas auxiliares estáticas do próprio CarteiraV0.xlsx
    update_sync_status({"status": "running", "step": "Lendo abas auxiliares do Excel...", "progress": 75})
    static_data = read_static_sheets_from_xlsx(xlsx_path)
    for sname, aoa in static_data.items():
        if sname not in sheets_aoa:
            sheets_aoa[sname] = aoa
            print(f"[KANBAN]   (auxiliar) {sname}: {len(aoa)} linhas.", flush=True)

    # 3) Publica cada aba em JSON no Cloudflare R2 + manifest.json
    update_sync_status({"status": "running", "step": "Publicando snapshot no Cloudflare R2...", "progress": 88})
    manifest_sheets = []
    for sname, aoa in sheets_aoa.items():
        fname = f"sheet_{slugify_sheet(sname)}.json"
        raw = json.dumps({"name": sname, "aoa": aoa}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        r2_put(f"{R2_PREFIX}/{fname}", raw)
        manifest_sheets.append({
            "name": sname,
            "file": fname,
            "rows": max(0, len(aoa) - 1),
            "bytes": len(raw),
        })

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    elapsed = round(time.time() - t0, 1)
    manifest = {
        "updated_at": now_iso,
        "elapsed_seconds": elapsed,
        "total_sheets": len(manifest_sheets),
        "sheets": manifest_sheets,
        "source": "oracle_kanban_sync",
    }
    r2_put(f"{R2_PREFIX}/manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"))

    msg = f"Kanban atualizado: {len(manifest_sheets)} abas em {elapsed}s."
    print(f"[KANBAN] {msg}", flush=True)
    update_sync_status({"status": "success", "step": "Concluído", "progress": 100, "message": msg})


def poll_command():
    try:
        if D1_API_URL:
            r = SESSION.post(
                D1_API_URL,
                json={
                    "op": "select",
                    "table": "performance_metrics",
                    "select": "value",
                    "filters": [{"col": "cell_key", "op": "eq", "val": SYNC_CMD_KEY}],
                    "maybeSingle": True,
                },
                headers={"Content-Type": "application/json"},
                timeout=10,
                verify=False,
            )
            if r.status_code != 200:
                return None
            row = (r.json() or {}).get("data")
            if not row or not row.get("value"):
                return None
            return json.loads(row["value"])
        r = SESSION.get(
            f"{SUPABASE_URL}/rest/v1/performance_metrics?select=value&cell_key=eq.{SYNC_CMD_KEY}",
            headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"},
            timeout=10,
            verify=False,
        )
        if r.status_code != 200:
            return None
        rows = r.json()
        if not rows or not rows[0].get("value"):
            return None
        return json.loads(rows[0]["value"])
    except Exception:
        return None


def main():
    parser = argparse.ArgumentParser(description="Sincronizador Kanban CD 994 (Oracle -> R2)")
    parser.add_argument("--once", action="store_true", help="Executa 1 vez e encerra")
    args = parser.parse_args()

    if args.once:
        run_kanban_sync()
        return

    print("===========================================================", flush=True)
    print(" SINCRONIZADOR KANBAN CD 994 ATIVO (sob demanda via botão)", flush=True)
    print(" Aguardando clique em 'Atualizar Kanban' no site...", flush=True)
    print("===========================================================", flush=True)

    while True:
        cmd = poll_command()
        if cmd and cmd.get("status") == "requested":
            try:
                run_kanban_sync()
            except Exception as e:
                print(f"[KANBAN] ERRO: {e}", flush=True)
                update_sync_status({"status": "error", "step": "Erro", "progress": 0, "message": str(e)[:300]})
        time.sleep(5)


if __name__ == "__main__":
    main()
