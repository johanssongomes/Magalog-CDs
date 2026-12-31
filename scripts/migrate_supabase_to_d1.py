"""
Migrador Supabase -> Cloudflare D1 (via https://magalog-cds.pages.dev/api/db/rest)
===================================================================================
Como usar quando a cota REST do Supabase estiver suspensa:
  1. No painel do Supabase (SQL Editor), rode:
       SELECT json_agg(t) FROM public.app_users t;
     (ou exporte cada tabela em CSV/JSON pelo Table Editor do Supabase)
  2. Salve cada arquivo JSON em uma pasta (ex.: migration_dump/app_users.json)
  3. Rode:
       py scripts/migrate_supabase_to_d1.py --dir migration_dump

Ou, se quiser criar o seu usuário Admin direto no D1 para entrar em 10 segundos:
  py scripts/migrate_supabase_to_d1.py --seed-admin seu@email.com "Seu Nome" "SuaSenha"
"""

import argparse
import json
import sys
import uuid
from pathlib import Path

import requests
import urllib3

urllib3.disable_warnings()

DEFAULT_D1_API = "https://magalog-cds.pages.dev/api/db/rest"

TABLES = [
    "app_users",
    "performance_metrics",
    "pcp_modal_params",
    "colaboradores",
    "base_valores",
    "useful_links",
    "supply_lojas",
    "pmt_imports",
    "pmt_records",
    "corporate_meetings",
    "corporate_meeting_minutes",
    "corporate_action_plans",
    "corporate_events",
]


def d1_upsert(api_url: str, table: str, rows: list, chunk_size: int = 200):
    total = len(rows)
    if table == "performance_metrics":
        chunk_size = 40
    on_conflict = "email" if table == "app_users" else None
    for i in range(0, total, chunk_size):
        chunk = rows[i : i + chunk_size]
        payload = {"op": "upsert", "table": table, "values": chunk}
        if on_conflict:
            payload["onConflict"] = on_conflict
        r = requests.post(
            api_url,
            json=payload,
            headers={"Content-Type": "application/json"},
            timeout=90,
            verify=False,
        )
        if r.status_code != 200:
            raise RuntimeError(f"Erro D1 ({table}, HTTP {r.status_code}): {r.text[:300]}")
        print(f"  [{table}] {min(i + chunk_size, total)}/{total} enviados", flush=True)


def preserve_existing_passwords(api_url: str, rows: list) -> list:
    """Preserva id e password_hash já gravados no D1 e remove emails duplicados no dump."""
    try:
        r = requests.post(
            api_url,
            json={"op": "select", "table": "app_users", "select": "id,email,password_hash"},
            headers={"Content-Type": "application/json"},
            timeout=20,
            verify=False,
        )
        existing = {}
        if r.status_code == 200:
            for row in (r.json() or {}).get("data") or []:
                em = str(row.get("email") or "").strip().lower()
                if em:
                    existing[em] = row
    except Exception:
        existing = {}

    seen_emails = set()
    out = []
    for row in rows:
        item = dict(row)
        em = str(item.get("email") or "").strip().lower()
        if not em or em in seen_emails:
            continue
        seen_emails.add(em)
        item["email"] = em
        if em in existing:
            if existing[em].get("id"):
                item["id"] = existing[em]["id"]
            if not item.get("password_hash") and existing[em].get("password_hash"):
                item["password_hash"] = existing[em]["password_hash"]
        out.append(item)
    return out


def seed_admin(api_url: str, email: str, name: str, password: str):
    all_pages = [
        "dashboard", "performance", "catalog", "pmts", "inventory",
        "pcp", "links", "agenda", "settings", "users", "kanban",
    ]
    user = {
        "id": str(uuid.uuid4()),
        "user_id": str(uuid.uuid4()),
        "email": email.strip().lower(),
        "password_hash": password,
        "name": name.strip(),
        "role": "admin",
        "allowed_pages": all_pages,
        "allowed_subpages": [],
        "active": True,
    }
    d1_upsert(api_url, "app_users", [user])
    print(f"\n[OK] Admin criado/atualizado no D1: {user['email']}", flush=True)


def main():
    parser = argparse.ArgumentParser(description="Migra tabelas JSON para Cloudflare D1")
    parser.add_argument("--api", default=DEFAULT_D1_API, help="URL do endpoint /api/db/rest")
    parser.add_argument("--dir", help="Pasta com arquivos <table>.json exportados do Supabase")
    parser.add_argument("--bundle", help="Arquivo único JSON contendo todas as tabelas (exportação única do Supabase)")
    parser.add_argument("--seed-admin", nargs=3, metavar=("EMAIL", "NOME", "SENHA"), help="Cria/atualiza admin direto no D1")
    args = parser.parse_args()

    if args.seed_admin:
        seed_admin(args.api, args.seed_admin[0], args.seed_admin[1], args.seed_admin[2])
        return

    if args.bundle:
        bf = Path(args.bundle)
        if not bf.exists():
            print(f"[ERRO] Arquivo não encontrado: {bf}", flush=True)
            sys.exit(1)
        raw = json.loads(bf.read_text(encoding="utf-8"))
        # Suporta [{"bundle": {...}}], [{"json_build_object": {...}}] ou {...} direto
        bundle = raw
        if isinstance(raw, list) and len(raw) == 1 and isinstance(raw[0], dict):
            first = raw[0]
            if "bundle" in first and isinstance(first["bundle"], dict):
                bundle = first["bundle"]
            elif "json_build_object" in first and isinstance(first["json_build_object"], dict):
                bundle = first["json_build_object"]
            else:
                bundle = first
        if not isinstance(bundle, dict):
            print("[ERRO] Formato inválido de bundle JSON.", flush=True)
            sys.exit(1)
        for table in TABLES:
            rows = bundle.get(table) or []
            if not rows:
                print(f"  [{table}] vazio, pulando.", flush=True)
                continue
            if table == "app_users":
                rows = preserve_existing_passwords(args.api, rows)
            print(f"[{table}] migrando {len(rows)} registros...", flush=True)
            d1_upsert(args.api, table, rows)
        print("\n[OK] Migração completa (bundle único) para Cloudflare D1 concluída!", flush=True)
        return

    if not args.dir:
        parser.print_help()
        sys.exit(1)

    dump_dir = Path(args.dir)
    if not dump_dir.exists():
        print(f"[ERRO] Pasta não encontrada: {dump_dir}", flush=True)
        sys.exit(1)

    for table in TABLES:
        f = dump_dir / f"{table}.json"
        if not f.exists():
            continue
        raw = json.loads(f.read_text(encoding="utf-8"))
        # Suporta tanto array direto [...] quanto retorno json_agg [{"json_agg": [...]}]
        if isinstance(raw, list) and len(raw) == 1 and isinstance(raw[0], dict) and "json_agg" in raw[0]:
            rows = raw[0]["json_agg"] or []
        elif isinstance(raw, list):
            rows = raw
        else:
            rows = []
        if not rows:
            print(f"  [{table}] vazio, pulando.", flush=True)
            continue
        if table == "app_users":
            rows = preserve_existing_passwords(args.api, rows)
        print(f"[{table}] migrando {len(rows)} registros...", flush=True)
        d1_upsert(args.api, table, rows)

    print("\n[OK] Migração para Cloudflare D1 concluída!", flush=True)


if __name__ == "__main__":
    main()
