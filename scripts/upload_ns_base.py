"""
Publica a planilha NS/CD_RESP_Dados completos_data.csv no Supabase Storage (bucket 'ns-base')
em chunks JSON compactos + manifest.json para carregamento instantâneo na subpágina NS Base.
"""
import csv
import datetime
import json
import os
import sys
import time
from pathlib import Path
import requests
import urllib3

urllib3.disable_warnings()

BASE_DIR = Path(__file__).resolve().parent.parent
CSV_PATH = BASE_DIR / "NS" / "CD_RESP_Dados completos_data.csv"

# Carrega .env se existir
env_file = BASE_DIR / ".env"
if env_file.exists():
    for line in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

SUPABASE_URL = os.environ.get("VITE_SUPABASE_URL") or "https://lihxhfcduoaftsvxhsio.supabase.co"
SUPABASE_KEY = (
    os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    or os.environ.get("VITE_SUPABASE_ANON_KEY")
    or ""
)
BUCKET = "ns-base"


def ensure_bucket(session: requests.Session):
    url = f"{SUPABASE_URL}/storage/v1/bucket"
    hdrs = {"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}
    r = session.get(url, headers=hdrs, timeout=20, verify=False)
    if r.status_code == 200:
        if any(b.get("id") == BUCKET or b.get("name") == BUCKET for b in (r.json() or [])):
            return True
    r2 = session.post(
        url,
        headers={**hdrs, "Content-Type": "application/json"},
        json={"id": BUCKET, "name": BUCKET, "public": True, "file_size_limit": 52428800},
        timeout=20,
        verify=False,
    )
    print(f"[NS BASE] Criar bucket '{BUCKET}': HTTP {r2.status_code}")
    return r2.status_code in (200, 201, 409)


def upload_json(session: requests.Session, fname: str, obj):
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    try:
        import r2_storage
        if r2_storage.is_r2_configured():
            for attempt in range(3):
                try:
                    if r2_storage.upload_bytes_to_r2(f"{BUCKET}/{fname}", raw, "application/json", timeout=90):
                        return True
                except Exception as r2e:
                    print(f"[NS BASE] R2 upload '{fname}' tentativa {attempt+1} falhou: {r2e}")
                    time.sleep(1.5)
    except Exception:
        pass

    url = f"{SUPABASE_URL}/storage/v1/object/{BUCKET}/{fname}"
    hdrs = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "x-upsert": "true",
        "cache-control": "60",
    }
    for attempt in range(3):
        r = session.post(url, headers=hdrs, data=raw, timeout=90, verify=False)
        if r.status_code in (200, 201):
            return True
        print(f"[NS BASE] Upload '{fname}' tentativa {attempt+1} falhou: HTTP {r.status_code} {r.text[:200]}")
        time.sleep(1.5)
    return False


def main():
    if not CSV_PATH.exists():
        print(f"[NS BASE] Arquivo não encontrado: {CSV_PATH}")
        sys.exit(1)
    if not SUPABASE_KEY:
        print("[NS BASE] Chave do Supabase não encontrada no ambiente/.env")
        sys.exit(1)

    t0 = time.time()
    print(f"[NS BASE] Lendo {CSV_PATH.name}...")
    with open(CSV_PATH, "r", encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f, delimiter=";")
        header = next(reader, [])
        columns = [c.strip() for c in header]
        rows = [[cell.strip() for cell in r] for r in reader if any(cell.strip() for cell in r)]

    print(f"[NS BASE] {len(rows):,} linhas e {len(columns)} colunas lidas em {time.time() - t0:.1f}s.")
    session = requests.Session()
    ensure_bucket(session)

    chunk_size = 5000
    files = []
    for ci, start in enumerate(range(0, len(rows), chunk_size)):
        slice_rows = rows[start : start + chunk_size]
        fname = f"chunk_{ci}.json"
        if not upload_json(session, fname, {"rows": slice_rows}):
            print(f"[NS BASE] Falha crítica ao enviar {fname}")
            sys.exit(1)
        files.append(fname)
        print(f"[NS BASE] Chunk {ci + 1} enviado ({len(slice_rows):,} linhas) -> {fname}")

    manifest = {
        "updated_at": datetime.datetime.now().isoformat(),
        "total_rows": len(rows),
        "columns": columns,
        "files": files,
        "source_file": CSV_PATH.name,
    }
    if not upload_json(session, "manifest.json", manifest):
        print("[NS BASE] Falha ao enviar manifest.json")
        sys.exit(1)

    print(f"[NS BASE] Concluído com sucesso em {time.time() - t0:.1f}s! ({len(rows):,} linhas, {len(columns)} colunas)")


if __name__ == "__main__":
    main()
