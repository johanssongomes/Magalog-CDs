"""
Sincronizador da API PCP Magalu (planejamento.magazineluiza.com.br) -> Supabase Storage
========================================================================================
Autentica via SSO Corporativo Magalu (Keycloak OIDC + PKCE -> authentication-sso JWT),
consulta GET /api/branches/994/orders (últimos N dias por Data de Liberação e Data de Corte),
mantém cache diário local em .cache/pcp_api_daily/ para sincronizações incrementais rápidas
e publica chunks mensais compactos + manifest.json no bucket Supabase Storage 'pcp-api-orders'.

Credenciais SSO são lidas exclusivamente de variáveis de ambiente / arquivo .env local
(MAGALU_SSO_USER e MAGALU_SSO_PASS) e nunca devem ser hardcoded no repositório.
"""

import os
import sys
import re
import json
import time
import atexit
import socket
import html
import hmac
import base64
import hashlib
import secrets
import argparse
import threading
import urllib.parse
from pathlib import Path
from datetime import date, datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests
from requests.adapters import HTTPAdapter
import urllib3

urllib3.disable_warnings()

def _disable_windows_quick_edit():
    """Evita que um clique acidental na janela preta do Windows pause o sincronizador."""
    if os.name != "nt":
        return
    try:
        import ctypes
        kernel32 = ctypes.windll.kernel32
        h_stdin = kernel32.GetStdHandle(-10)
        mode = ctypes.c_uint32()
        if kernel32.GetConsoleMode(h_stdin, ctypes.byref(mode)):
            new_mode = (mode.value & ~0x0040) | 0x0080
            kernel32.SetConsoleMode(h_stdin, new_mode)
    except Exception:
        pass

_disable_windows_quick_edit()

# Funciona tanto dentro de scripts/ no projeto quanto copiado avulso na Área de Trabalho do servidor
SCRIPT_DIR = Path(__file__).resolve().parent
BASE_DIR = SCRIPT_DIR.parent if SCRIPT_DIR.name.lower() == "scripts" else SCRIPT_DIR
CACHE_DIR = BASE_DIR / ".cache" / "pcp_api_daily"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
SESSION_CACHE_FILE = BASE_DIR / ".cache" / "pcp_api_session.json"

def _make_pooled_session(pool_size: int = 32) -> requests.Session:
    s = requests.Session()
    adapter = HTTPAdapter(pool_connections=pool_size, pool_maxsize=pool_size)
    s.mount("https://", adapter)
    s.mount("http://", adapter)
    return s

SUPA_SESSION = _make_pooled_session(16)

# Configurações da API Magalu PCP
BRANCH_ID = 994
SSO_AUTH_URL = "https://sso-corp.luizalabs.com/realms/corp/protocol/openid-connect/auth"
SSO_TOKEN_URL = "https://sso-corp.luizalabs.com/realms/corp/protocol/openid-connect/token"
SSO_REDIRECT_URI = "https://magalulog.magazineluiza.com.br"
LOGISTIC_AUTH_URL = "https://logistic-auth-api-ui.magazineluiza.com.br/v1/logistic-auth-api-ui/bf/authentication-sso"
PCP_API_BASE = f"https://pcp-api-ui.magazineluiza.com.br/api"
MOBILE_ENTREGAS_API_BASE = "https://mobile-entregas-api.magazineluiza.com.br"
SANDIEGO_API_BASE = "https://sandiego.magazineluiza.com.br/api"
SANDIEGO_SESSION_FILE = BASE_DIR / ".cache" / "sandiego_session.json"
COMANDAS_API_URL = "https://sonohara-api-internal.magazineluiza.com.br/v1/sonohara-api/command"
STORAGE_BUCKET = "pcp-api-orders"
CARGA_STORAGE_BUCKET = "pcp-controle-carga"
ENTREGAS_STORAGE_BUCKET = "pcp-mobile-entregas"
COMANDAS_STORAGE_BUCKET = "pcp-comandas"
CARGA_CACHE_DIR = BASE_DIR / ".cache" / "pcp_carga_daily"
CARGA_CACHE_DIR.mkdir(parents=True, exist_ok=True)
CARGA_STATUS_MAP = {
    2: "Aguardando Confirmação",
    3: "Confirmada",
    4: "Cancelada",
    5: "Em produção",
    6: "Fechada",
}

# Carrega .env local (procura na pasta do script, na raiz do projeto e no diretório atual)
def load_dotenv_file():
    candidates = [
        SCRIPT_DIR / ".env",
        BASE_DIR / ".env",
        Path.cwd() / ".env",
    ]
    seen = set()
    for env_path in candidates:
        resolved = str(env_path.resolve())
        if resolved in seen or not env_path.exists():
            continue
        seen.add(resolved)
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v

def save_sso_credentials_to_local_env(user: str, password: str) -> Path:
    """Salva MAGALU_SSO_USER e MAGALU_SSO_PASS no .env local (ao lado do script no servidor)."""
    env_path = BASE_DIR / ".env"
    existing_lines = []
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            stripped = line.strip()
            if stripped.startswith("MAGALU_SSO_USER=") or stripped.startswith("MAGALU_SSO_PASS="):
                continue
            existing_lines.append(line)
    existing_lines.append(f"MAGALU_SSO_USER={user}")
    existing_lines.append(f"MAGALU_SSO_PASS={password}")
    env_path.write_text("\n".join(existing_lines) + "\n", encoding="utf-8")
    os.environ["MAGALU_SSO_USER"] = user
    os.environ["MAGALU_SSO_PASS"] = password
    return env_path

load_dotenv_file()

DEFAULT_SUPABASE_URL = "https://lihxhfcduoaftsvxhsio.supabase.co"
DEFAULT_SUPABASE_KEY = "sb_publishable_5nov7U2W5WelFQnB_c8vJQ_4D8gI4Sh"

SUPABASE_URL = os.environ.get("VITE_SUPABASE_URL", "") or DEFAULT_SUPABASE_URL
SUPABASE_KEY = (
    os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    or os.environ.get("VITE_SUPABASE_ANON_KEY", "")
    or DEFAULT_SUPABASE_KEY
)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def supa_headers(content_type="application/json"):
    h = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
    }
    if content_type:
        h["Content-Type"] = content_type
    return h


def update_sync_status(payload: dict):
    """Atualiza o status da sincronização em performance_metrics (pcp_api_sync_command)."""
    try:
        payload["updated_at"] = now_iso()
        body = {
            "cell_key": "pcp_api_sync_command",
            "value": json.dumps(payload, ensure_ascii=False),
            "updated_at": payload["updated_at"],
        }
        requests.post(
            f"{SUPABASE_URL}/rest/v1/performance_metrics?on_conflict=cell_key",
            headers={**supa_headers(), "Prefer": "resolution=merge-duplicates"},
            json=body,
            timeout=20,
            verify=False,
        )
    except Exception as e:
        print(f"[API PCP] Aviso ao atualizar status no Supabase: {e}", flush=True)


def ensure_storage_bucket(bucket_name: str = STORAGE_BUCKET):
    """Garante que o bucket público existe no Supabase Storage."""
    url = f"{SUPABASE_URL}/storage/v1/bucket"
    r = requests.get(url, headers=supa_headers(None), timeout=20, verify=False)
    if r.status_code == 200:
        buckets = r.json() or []
        if any(b.get("id") == bucket_name or b.get("name") == bucket_name for b in buckets):
            return True
    r2 = requests.post(
        url,
        headers=supa_headers(),
        json={
            "id": bucket_name,
            "name": bucket_name,
            "public": True,
            "file_size_limit": 52428800,  # 50MB
        },
        timeout=20,
        verify=False,
    )
    if r2.status_code in (200, 201, 409):
        print(f"[API PCP] Bucket '{bucket_name}' pronto.", flush=True)
        return True
    print(f"[API PCP] Aviso ao criar bucket '{bucket_name}': HTTP {r2.status_code} {r2.text[:200]}", flush=True)
    return False


def _r2_is_configured() -> bool:
    return bool(
        os.environ.get("R2_ACCOUNT_ID", "").strip()
        and os.environ.get("R2_ACCESS_KEY_ID", "").strip()
        and os.environ.get("R2_SECRET_ACCESS_KEY", "").strip()
    )


def _r2_upload_bytes(object_key: str, data: bytes, content_type: str = "application/json", timeout: int = 90) -> bool:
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
    now = datetime.now(timezone.utc)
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
    r = SUPA_SESSION.put(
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


def upload_storage_json(filename: str, data_obj, bucket_name: str = STORAGE_BUCKET) -> bool:
    """Faz upload/upsert de um arquivo JSON priorizando Cloudflare R2 (Egress ilimitado) com fallback para Supabase Storage."""
    raw = json.dumps(data_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if _r2_is_configured():
        for attempt in range(3):
            try:
                if _r2_upload_bytes(f"{bucket_name}/{filename}", raw, "application/json", timeout=90):
                    return True
            except Exception as r2e:
                print(f"[API PCP] R2 upload '{bucket_name}/{filename}' tentativa {attempt+1}: {r2e}", flush=True)
                time.sleep(1.5)
    else:
        print(f"[API PCP AVISO] R2_ACCOUNT_ID/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY não encontrados no .env — subindo '{bucket_name}/{filename}' apenas no Supabase Storage!", flush=True)

    url = f"{SUPABASE_URL}/storage/v1/object/{bucket_name}/{filename}"
    headers = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "x-upsert": "true",
        "cache-control": "60",
    }
    for attempt in range(3):
        try:
            r = SUPA_SESSION.post(url, headers=headers, data=raw, timeout=90, verify=False)
            if r.status_code in (200, 201):
                return True
            print(f"[API PCP] Upload '{bucket_name}/{filename}' falhou (tentativa {attempt+1}): HTTP {r.status_code} {r.text[:200]}", flush=True)
        except Exception as e:
            print(f"[API PCP] Erro upload '{bucket_name}/{filename}' (tentativa {attempt+1}): {e}", flush=True)
        time.sleep(1.5)
    return False


def update_carga_sync_status(payload: dict):
    """Atualiza o status da sincronização de Controle de Carga em performance_metrics."""
    try:
        payload["updated_at"] = now_iso()
        body = {
            "cell_key": "pcp_carga_sync_command",
            "value": json.dumps(payload, ensure_ascii=False),
            "updated_at": payload["updated_at"],
        }
        SUPA_SESSION.post(
            f"{SUPABASE_URL}/rest/v1/performance_metrics?on_conflict=cell_key",
            headers={**supa_headers(), "Prefer": "resolution=merge-duplicates"},
            json=body,
            timeout=20,
            verify=False,
        )
    except Exception as e:
        print(f"[CARGA] Aviso ao atualizar status no Supabase: {e}", flush=True)


class PcpApiClient:
    """Cliente autenticado para pcp-api-ui.magazineluiza.com.br com Keep-Alive, cache de JWT e renovação automática."""

    def __init__(self, username: str = "", password: str = ""):
        self.username = username or os.environ.get("MAGALU_SSO_USER", "")
        self.password = password or os.environ.get("MAGALU_SSO_PASS", "")
        self.jwt = None
        self.user_data_jwt = None
        self._auth_cooldown_until = 0.0
        self._last_auth_error = ""
        self._lock = threading.Lock()
        self.http = _make_pooled_session(32)
        self._load_cached_jwt()

    def _load_cached_jwt(self):
        try:
            if SESSION_CACHE_FILE.exists():
                data = json.loads(SESSION_CACHE_FILE.read_text(encoding="utf-8"))
                saved_at = float(data.get("jwt_saved_at") or 0)
                # Reutiliza JWT por até 45 minutos (sliding refresh renova a cada chamada)
                if data.get("jwt") and (time.time() - saved_at) < 2700:
                    self.jwt = data["jwt"]
                if data.get("user_data_jwt") and (time.time() - saved_at) < 2700:
                    self.user_data_jwt = data["user_data_jwt"]
        except Exception:
            pass

    def _save_cached_session(self, extra: dict = None):
        try:
            cur = {}
            if SESSION_CACHE_FILE.exists():
                try:
                    cur = json.loads(SESSION_CACHE_FILE.read_text(encoding="utf-8"))
                except Exception:
                    cur = {}
            if self.jwt:
                cur["jwt"] = self.jwt
                cur["jwt_saved_at"] = time.time()
            if self.user_data_jwt:
                cur["user_data_jwt"] = self.user_data_jwt
            if extra:
                cur.update(extra)
            SESSION_CACHE_FILE.write_text(json.dumps(cur, ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass

    def get_cached_metadata(self):
        """Retorna (transport_plans, delivery_modes) em cache por até 12h para evitar chamadas redundantes."""
        try:
            if SESSION_CACHE_FILE.exists():
                data = json.loads(SESSION_CACHE_FILE.read_text(encoding="utf-8"))
                meta_ts = float(data.get("meta_saved_at") or 0)
                if (time.time() - meta_ts) < 43200 and data.get("transport_plans") and data.get("delivery_modes"):
                    return data["transport_plans"], data["delivery_modes"]
        except Exception:
            pass
        plans = self.fetch_transport_plans()
        modes = self.fetch_delivery_modes()
        if plans and modes:
            self._save_cached_session({
                "transport_plans": plans,
                "delivery_modes": modes,
                "meta_saved_at": time.time(),
            })
        return plans, modes

    def authenticate(self, force: bool = False) -> str:
        if not self.username or not self.password:
            # Recarrega .env caso tenha sido criado após o import
            load_dotenv_file()
            self.username = self.username or os.environ.get("MAGALU_SSO_USER", "")
            self.password = self.password or os.environ.get("MAGALU_SSO_PASS", "")
        if (not self.username or not self.password) and sys.stdin and sys.stdin.isatty():
            import getpass
            print("\n" + "=" * 60, flush=True)
            print("CONFIGURAÇÃO INICIAL SSO MAGALU (APENAS NA 1ª VEZ NESTE SERVIDOR)", flush=True)
            print("=" * 60, flush=True)
            u = input("Usuário SSO Magalu [joh_gomes]: ").strip() or "joh_gomes"
            p = getpass.getpass("Senha SSO Magalu (não aparece ao digitar): ").strip()
            if u and p:
                saved_path = save_sso_credentials_to_local_env(u, p)
                self.username = u
                self.password = p
                print(f"[API PCP] Credenciais salvas com segurança em: {saved_path}\n", flush=True)
        if not self.username or not self.password:
            raise RuntimeError(
                f"Credenciais SSO não configuradas. Crie o arquivo .env em '{BASE_DIR / '.env'}' com MAGALU_SSO_USER e MAGALU_SSO_PASS (ou execute sync_pcp_api.py no terminal para configurar)."
            )
        with self._lock:
            # Proteção anti-bloqueio: evita martelar o Keycloak em loop quando a conta está bloqueada/senha incorreta
            now_t = time.time()
            if self._auth_cooldown_until > now_t:
                rem = int(self._auth_cooldown_until - now_t)
                raise RuntimeError(
                    f"Aguardando {rem}s antes de tentar novo login SSO (proteção anti-bloqueio). Último motivo: {self._last_auth_error}"
                )

            code_verifier = secrets.token_urlsafe(64)
            digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
            code_challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
            state = secrets.token_urlsafe(16)

            sess = requests.Session()
            sess.headers.update({
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
            })

            r1 = sess.get(
                SSO_AUTH_URL,
                params={
                    "client_id": "magalog",
                    "redirect_uri": SSO_REDIRECT_URI,
                    "response_type": "code",
                    "scope": "openid",
                    "state": state,
                    "code_challenge": code_challenge,
                    "code_challenge_method": "S256",
                },
                verify=False,
                timeout=30,
            )
            r1.raise_for_status()
            m = re.search(r'<form[^>]+action="([^"]+)"', r1.text)
            if not m:
                raise RuntimeError("Formulário de login SSO Corporativo não encontrado.")
            action_url = html.unescape(m.group(1))

            r2 = sess.post(
                action_url,
                data={
                    "username": self.username,
                    "password": self.password,
                    "credentialId": "",
                },
                allow_redirects=False,
                verify=False,
                timeout=30,
            )

            loc = r2.headers.get("Location", "")
            hops = 0
            while loc and "magalulog.magazineluiza.com.br" not in loc and hops < 6:
                rx = sess.get(loc, allow_redirects=False, verify=False, timeout=30)
                loc = rx.headers.get("Location", "")
                hops += 1

            if "code=" not in loc:
                # Extrai mensagem exata do Keycloak para diagnóstico claro
                kc_msg = ""
                body_clean = re.sub(r"<script.*?</script>|<style.*?</style>", " ", r2.text or "", flags=re.S)
                visible = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", body_clean)).strip()
                if "temporarily disabled" in visible.lower():
                    kc_msg = "Conta temporariamente bloqueada no SSO Magalu (Account is temporarily disabled). Aguarde ~15 min ou contate o suporte."
                    self._auth_cooldown_until = time.time() + 300
                elif "invalid username or password" in visible.lower() or "usuário ou senha" in visible.lower():
                    kc_msg = "Usuário ou senha inválidos no SSO Magalu. Atualize MAGALU_SSO_PASS no arquivo .env."
                    self._auth_cooldown_until = time.time() + 300
                else:
                    kc_msg = f"Falha no login SSO Corporativo (HTTP {r2.status_code}). Verifique usuário/senha."
                    self._auth_cooldown_until = time.time() + 60
                self._last_auth_error = kc_msg
                raise RuntimeError(kc_msg)

            qs = urllib.parse.parse_qs(urllib.parse.urlparse(loc).query)
            auth_code = qs["code"][0]

            r3 = sess.post(
                SSO_TOKEN_URL,
                data={
                    "grant_type": "authorization_code",
                    "redirect_uri": SSO_REDIRECT_URI,
                    "code": auth_code,
                    "code_verifier": code_verifier,
                    "client_id": "magalog",
                },
                verify=False,
                timeout=30,
            )
            r3.raise_for_status()
            kc_token = r3.json().get("access_token")
            if not kc_token:
                raise RuntimeError("Keycloak não retornou access_token.")

            r4 = sess.post(
                LOGISTIC_AUTH_URL,
                json={"accessToken": kc_token},
                verify=False,
                timeout=30,
            )
            r4.raise_for_status()
            jwt_token = r4.headers.get("authorization") or r4.headers.get("Authorization")
            if not jwt_token:
                raise RuntimeError("logistic-auth-api-ui não retornou header authorization.")

            try:
                body_r4 = r4.json() or {}
                recs_r4 = body_r4.get("records") or []
                if recs_r4 and isinstance(recs_r4[0], dict) and recs_r4[0].get("userData"):
                    self.user_data_jwt = str(recs_r4[0]["userData"])
            except Exception:
                pass

            self.jwt = jwt_token
            self._save_cached_session()
            return self.jwt

    def _get_mobile_token(self) -> str:
        if not self.user_data_jwt:
            self.authenticate()
        return self.user_data_jwt or self.jwt

    def get_mobile_json(self, path: str, params=None, timeout: int = 45, retries: int = 3):
        """Chamada autenticada para mobile-entregas-api.magazineluiza.com.br usando cookie auth_userData (records[0].userData)."""
        url = f"{MOBILE_ENTREGAS_API_BASE}{path}"
        last_err = None
        for attempt in range(retries):
            token = self._get_mobile_token()
            try:
                r = self.http.get(
                    url,
                    params=params,
                    headers={
                        "authorization": token,
                        "accept": "application/json, text/plain, */*",
                        "origin": "https://mobile-entregas.magazineluiza.com.br",
                        "referer": "https://mobile-entregas.magazineluiza.com.br/",
                    },
                    verify=False,
                    timeout=timeout,
                )
                if r.status_code == 401:
                    self.user_data_jwt = None
                    self.authenticate()
                    continue
                if r.status_code == 404:
                    return {"records": [], "meta": {"totalRecords": 0, "recordCount": 0}}
                r.raise_for_status()
                return r.json()
            except Exception as e:
                last_err = e
                time.sleep(1.0 * (attempt + 1))
        raise RuntimeError(f"Erro na requisição Mobile Entregas {path}: {last_err}")

    def _get_token(self) -> str:
        if not self.jwt:
            return self.authenticate()
        return self.jwt

    def _update_token(self, resp):
        new_tok = resp.headers.get("authorization") or resp.headers.get("Authorization")
        if new_tok:
            with self._lock:
                self.jwt = new_tok

    def get_json(self, path: str, params: dict = None, timeout: int = 90, retries: int = 3):
        url = f"{PCP_API_BASE}{path}"
        last_err = None
        for attempt in range(retries):
            token = self._get_token()
            try:
                r = self.http.get(
                    url,
                    params=params,
                    headers={"authorization": token},
                    verify=False,
                    timeout=timeout,
                )
                self._update_token(r)
                if r.status_code == 401:
                    self.authenticate()
                    continue
                if r.status_code == 404:
                    # A API PCP retorna 404 com "orders not found" quando 0 registros correspondem
                    return {"meta": {"recordCount": 0, "totalRecords": 0}, "records": []}
                if r.status_code >= 500:
                    last_err = f"HTTP {r.status_code}: {r.text[:200]}"
                    time.sleep(3.0 * (attempt + 1))
                    continue
                r.raise_for_status()
                return r.json()
            except Exception as e:
                last_err = str(e)
                time.sleep(3.0 * (attempt + 1))
        raise RuntimeError(f"Erro na requisição {path} ({params}): {last_err}")

    def fetch_transport_plans(self):
        try:
            data = self.get_json(f"/branches/{BRANCH_ID}/transportplans", {"limit": 1250})
            recs = data.get("records") if isinstance(data, dict) else data
            if not isinstance(recs, list):
                return []
            plans = []
            for p in recs:
                pid = p.get("id")
                name = p.get("name") or p.get("description") or ""
                if pid is not None:
                    plans.append({"id": pid, "name": str(name).strip()})
            return plans
        except Exception as e:
            print(f"[API PCP] Aviso ao buscar transportplans: {e}", flush=True)
            return []

    def fetch_delivery_modes(self):
        try:
            data = self.get_json("/deliverymodes", {"limit": 200})
            recs = data.get("records") if isinstance(data, dict) else data
            if not isinstance(recs, list):
                return []
            modes = []
            for m in recs:
                code = m.get("code") or m.get("id")
                desc = m.get("description") or m.get("name") or ""
                if code:
                    modes.append({"code": str(code).strip(), "description": str(desc).strip()})
            return modes
        except Exception as e:
            print(f"[API PCP] Aviso ao buscar deliverymodes: {e}", flush=True)
            return []

    def fetch_orders_by_day(
        self,
        day_iso: str,
        date_mode: str = "liberation",
        page_workers: int = 4,
        on_progress=None,
    ) -> list:
        """
        Busca todos os pedidos de um único dia (limit=100, count=false para máxima velocidade).
        date_mode: 'liberation' (liberationDateStart/End) ou 'cut' (cutDateStart/End).
        """
        base_params = {"limit": 100, "count": "false", "order": "asc"}
        if date_mode == "cut":
            base_params["cutDateStart"] = day_iso
            base_params["cutDateEnd"] = day_iso
        else:
            base_params["liberationDateStart"] = day_iso
            base_params["liberationDateEnd"] = day_iso

        # Primeira página para saber se há dados
        first = self.get_json(f"/branches/{BRANCH_ID}/orders", {**base_params, "offset": 0})
        records = list(first.get("records") or [])
        if on_progress:
            on_progress(day_iso, len(records))
        if len(records) < 100:
            return records

        # Continua em ondas paralelas de `page_workers` páginas até encontrar uma página < 100
        offset = 100
        while True:
            offsets = [offset + i * 100 for i in range(page_workers)]
            batch_results = {}
            with ThreadPoolExecutor(max_workers=page_workers) as pool:
                futs = {
                    pool.submit(
                        self.get_json,
                        f"/branches/{BRANCH_ID}/orders",
                        {**base_params, "offset": off},
                    ): off
                    for off in offsets
                }
                for fut in as_completed(futs):
                    off = futs[fut]
                    data = fut.result()
                    batch_results[off] = data.get("records") or []

            stop = False
            for off in offsets:
                recs = batch_results.get(off) or []
                if recs:
                    records.extend(recs)
                if len(recs) < 100:
                    stop = True
                    break
            if on_progress:
                on_progress(day_iso, len(records))
            if stop:
                break
            offset += page_workers * 100

        return records


def normalize_order(rec: dict) -> dict:
    """Extrai exatamente os 18 campos da tabela Revisão de Pedidos -> Pedidos."""
    ship_info = rec.get("shipmentInfo") or {}
    shipment = ship_info.get("shipment") or {}
    batch = ship_info.get("batch") or {}
    tp_grouping = (rec.get("transportPlans") or {}).get("grouping") or []

    plans_list = []
    for g in tp_grouping:
        desc = (g.get("description") or "").strip()
        if desc:
            plans_list.append(desc)
    if not plans_list and ship_info.get("transportPlan"):
        tp = ship_info["transportPlan"]
        if tp.get("id") or tp.get("name"):
            plans_list.append(f"(ID: {tp.get('id', '')} - {tp.get('name', '')})")

    tot = rec.get("totalizers") or {}
    delivery = rec.get("delivery") or {}
    mode = (delivery.get("mode") or {}).get("code") or ""
    destiny_branch = ((rec.get("destiny") or {}).get("branch") or {}).get("id")
    if destiny_branch is None and ship_info.get("destination"):
        dest_obj = ship_info["destination"]
        if dest_obj.get("type") == "BRANCH":
            destiny_branch = dest_obj.get("id")

    lib_raw = rec.get("liberationDate") or (rec.get("release") or {}).get("date") or ""
    lib_date = str(lib_raw)[:10] if lib_raw else ""
    cut_date = str(rec.get("cutDate") or "")[:10]
    del_date = str(rec.get("deliveryDate") or delivery.get("targetDate") or "")[:10]
    ship_date = str(shipment.get("date") or "")[:10]

    closeness = rec.get("closeness")
    if isinstance(closeness, dict):
        closeness = closeness.get("name") or closeness.get("description") or closeness.get("id") or ""
    elif closeness is None:
        closeness = ""
    else:
        closeness = str(closeness)

    return {
        "status_id": int((rec.get("status") or {}).get("id") or 0),
        "id_carga": str(shipment.get("id")) if shipment.get("id") is not None else "",
        "data_carga": ship_date,
        "planos": plans_list,
        "lote": str(batch.get("id")) if batch.get("id") is not None else "",
        "pedido": str(rec.get("id") or ""),
        "closeness": closeness,
        "tipo_entrega_id": int((rec.get("orderType") or {}).get("id") or 0),
        "modalidade": str(mode).strip(),
        "cep": str(delivery.get("postalCode") or "").strip(),
        "filial_destino": str(destiny_branch) if destiny_branch is not None else "",
        "data_corte": cut_date,
        "data_entrega": del_date,
        "data_liberacao": lib_date,
        "cubagem": round(float(tot.get("volume") or 0), 4),
        "valor": round(float(tot.get("value") or 0), 2),
        "peso": round(float(tot.get("weight") or 0), 2),
        "pecas": int(tot.get("parts") or 0),
    }


def _cache_file(day_iso: str) -> Path:
    return CACHE_DIR / f"{day_iso}.json"


def _publish_chunks_to_supabase(
    all_orders_by_id: dict,
    date_from: str,
    date_to: str,
    days_window: int,
    synced_days: int,
    target_days: int,
    transport_plans: list,
    delivery_modes: list,
):
    """Agrupa pedidos normalizados por mês (YYYY-MM) em formato compacto e sobe no Supabase Storage."""
    by_month = {}
    status_counts = {}

    for o in all_orders_by_id.values():
        sid = str(o["status_id"])
        status_counts[sid] = status_counts.get(sid, 0) + 1
        ref_date = o["data_liberacao"] or o["data_corte"] or date_to
        month = ref_date[:7] if len(ref_date) >= 7 else "outros"
        by_month.setdefault(month, []).append(o)

    chunk_meta = []
    chunk_uploads = []
    for month in sorted(by_month.keys(), reverse=True):
        orders = by_month[month]
        orders.sort(key=lambda x: (x["data_liberacao"] or x["data_corte"], x["pedido"]), reverse=True)

        plan_dict = []
        plan_idx_map = {}
        compact_rows = []

        for o in orders:
            p_indices = []
            for p_desc in o["planos"]:
                idx = plan_idx_map.get(p_desc)
                if idx is None:
                    idx = len(plan_dict)
                    plan_idx_map[p_desc] = idx
                    plan_dict.append(p_desc)
                p_indices.append(idx)

            compact_rows.append([
                o["status_id"],
                o["id_carga"],
                o["data_carga"],
                p_indices,
                o["lote"],
                o["pedido"],
                o["closeness"],
                o["tipo_entrega_id"],
                o["modalidade"],
                o["cep"],
                o["filial_destino"],
                o["data_corte"],
                o["data_entrega"],
                o["data_liberacao"],
                o["cubagem"],
                o["valor"],
                o["peso"],
                o["pecas"],
            ])

        fname = f"chunk_{month}.json"
        chunk_payload = {
            "month": month,
            "plans": plan_dict,
            "rows": compact_rows,
        }
        chunk_uploads.append((fname, chunk_payload))
        chunk_meta.append({"month": month, "file": fname, "count": len(compact_rows)})

    # Upload paralelo dos chunks mensais (muito mais rápido!)
    with ThreadPoolExecutor(max_workers=4) as pool:
        futs = [pool.submit(upload_storage_json, fn, pl) for fn, pl in chunk_uploads]
        for fut in as_completed(futs):
            fut.result()

    manifest = {
        "updated_at": now_iso(),
        "branch": BRANCH_ID,
        "days_window": days_window,
        "date_from": date_from,
        "date_to": date_to,
        "total_orders": len(all_orders_by_id),
        "synced_days": synced_days,
        "target_days": target_days,
        "status_counts": status_counts,
        "transport_plans": transport_plans,
        "delivery_modes": delivery_modes,
        "chunks": chunk_meta,
    }
    upload_storage_json("manifest.json", manifest)
    return manifest


ACTIVE_INDEXED_STATUSES = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19, 20, 21, 22, 23]


def fetch_carteira_order_ids_from_supabase() -> list:
    """Lê todos os numpedven distintos atualmente na carteira pcp_js_martins do Supabase (em paralelo)."""
    ids = set()
    page_size = 1000
    try:
        # 1ª requisição com count=exact para saber quantas páginas buscar em paralelo
        r0 = SUPA_SESSION.get(
            f"{SUPABASE_URL}/rest/v1/pcp_js_martins?select=numpedven&limit={page_size}&offset=0",
            headers={**supa_headers(None), "Prefer": "count=exact"},
            timeout=25,
            verify=False,
        )
        if r0.status_code not in (200, 206):
            return []
        for row in (r0.json() or []):
            ped = str(row.get("numpedven") or "").strip()
            if ped:
                ids.add(ped)
        cr = r0.headers.get("content-range") or r0.headers.get("Content-Range") or ""
        total = int(cr.split("/")[-1]) if "/" in cr and cr.split("/")[-1].isdigit() else len(ids)

        if total > page_size:
            offsets = list(range(page_size, total, page_size))
            def _fetch_page(off):
                r = SUPA_SESSION.get(
                    f"{SUPABASE_URL}/rest/v1/pcp_js_martins?select=numpedven&limit={page_size}&offset={off}",
                    headers=supa_headers(None),
                    timeout=25,
                    verify=False,
                )
                return r.json() if r.status_code in (200, 206) else []
            with ThreadPoolExecutor(max_workers=6) as pool:
                for rows in pool.map(_fetch_page, offsets):
                    for row in (rows or []):
                        ped = str(row.get("numpedven") or "").strip()
                        if ped:
                            ids.add(ped)
    except Exception as e:
        print(f"[API PCP] Aviso ao ler carteira pcp_js_martins: {e}", flush=True)
    return sorted(ids)


def fetch_fast_indexed_orders(client: PcpApiClient, on_status_update=None) -> dict:
    """
    Fase 1 Ultrarrápida (~15-25s com Keep-Alive + pool paralelo, funciona 24h):
    1) Consulta todos os status ativos pelo índice `status` (1, 2, 3, 5..16, 18..23) em paralelo.
    2) Em paralelo já carrega os IDs da carteira pcp_js_martins do Supabase e busca os complementares (4 - Em carga)
       em lotes de 100 via `orderIds` (12 workers).
    """
    orders_map = {}

    if on_status_update:
        on_status_update("Fase 1/2: Baixando todos os status ativos + carteira em paralelo...", 0)

    # Dispara leitura dos IDs da carteira no Supabase em paralelo com a consulta dos status
    carteira_pool = ThreadPoolExecutor(max_workers=1)
    carteira_future = carteira_pool.submit(fetch_carteira_order_ids_from_supabase)

    # 1. Consulta primeira página (count=true) de todos os 21 status ativos em paralelo (10 workers)
    extra_page_tasks = []

    def fetch_status_first(st_id: int):
        first = client.get_json(
            f"/branches/{BRANCH_ID}/orders",
            {"status": str(st_id), "limit": 100, "offset": 0, "count": "true", "order": "asc"},
            timeout=25,
            retries=2,
        )
        recs = list(first.get("records") or [])
        total = int((first.get("meta") or {}).get("totalRecords") or len(recs))
        return st_id, recs, total

    with ThreadPoolExecutor(max_workers=10) as pool:
        futs = {pool.submit(fetch_status_first, st): st for st in ACTIVE_INDEXED_STATUSES}
        for fut in as_completed(futs):
            st_id = futs[fut]
            try:
                _, recs, total = fut.result()
                for rec in recs:
                    norm = normalize_order(rec)
                    if norm["pedido"]:
                        orders_map[norm["pedido"]] = norm
                if total > 100 and len(recs) == 100:
                    for off in range(100, total, 100):
                        extra_page_tasks.append((st_id, off))
                if recs:
                    print(f"[API PCP]   Status {st_id:2d}: {total} pedidos (pág 1 OK)", flush=True)
            except Exception as e:
                print(f"[API PCP]   Aviso status {st_id}: {e}", flush=True)

    # 1b. Baixa TODAS as páginas restantes de todos os status ativos com concorrência segura (6 workers + retry)
    if extra_page_tasks:
        def fetch_status_page(task):
            st_id, off = task
            try:
                data = client.get_json(
                    f"/branches/{BRANCH_ID}/orders",
                    {"status": str(st_id), "limit": 100, "offset": off, "count": "false", "order": "asc"},
                    timeout=30,
                    retries=3,
                )
                return data.get("records") or []
            except Exception as e:
                print(f"[API PCP]   Aviso status {st_id} offset={off}: {e}", flush=True)
                return []

        with ThreadPoolExecutor(max_workers=6) as pool:
            for recs in pool.map(fetch_status_page, extra_page_tasks):
                for rec in recs:
                    norm = normalize_order(rec)
                    if norm["pedido"]:
                        orders_map[norm["pedido"]] = norm

    # 2. Todos os pedidos complementares da carteira pcp_js_martins via orderIds (8 workers)
    carteira_ids = carteira_future.result()
    carteira_pool.shutdown(wait=False)
    missing_ids = [pid for pid in carteira_ids if pid not in orders_map]
    print(f"[API PCP] Carteira Supabase: {len(carteira_ids)} pedidos ({len(missing_ids)} complementares via orderIds)", flush=True)

    if missing_ids:
        if on_status_update:
            on_status_update(
                f"Fase 1/2: Consultando {len(missing_ids):,} pedidos em carga via índice de IDs...".replace(",", "."),
                len(orders_map),
            )
        batches = [missing_ids[i : i + 100] for i in range(0, len(missing_ids), 100)]

        def fetch_id_batch(batch_list):
            data = client.get_json(
                f"/branches/{BRANCH_ID}/orders",
                {"orderIds": ",".join(batch_list), "limit": 100, "offset": 0, "count": "false"},
                timeout=30,
                retries=3,
            )
            return data.get("records") or []

        with ThreadPoolExecutor(max_workers=8) as pool:
            futs = [pool.submit(fetch_id_batch, b) for b in batches]
            for fut in as_completed(futs):
                try:
                    for rec in fut.result():
                        norm = normalize_order(rec)
                        if norm["pedido"]:
                            orders_map[norm["pedido"]] = norm
                except Exception as e:
                    print(f"[API PCP]   Aviso lote orderIds: {e}", flush=True)

    client._save_cached_session()
    print(f"[API PCP] Fase 1 concluída: {len(orders_map):,} pedidos ativos/carteira sincronizados!".replace(",", "."), flush=True)
    return orders_map


def sync_pcp_api_orders(
    days: int = 90,
    force: bool = False,
    refresh_recent_days: int = 4,
    include_cut_date_future: bool = True,
    max_day_workers: int = 2,
    fast_only: bool = False,
):
    """
    Sincronização Híbrida em 2 Fases:
    - Fase 1 (Rápida ~30s, 24h): Baixa todos os status ativos + todos os pedidos da carteira pcp_js_martins
      via índices rápidos (status + orderIds), mescla com o cache diário e publica imediatamente no Supabase.
    - Fase 2 (Histórico por data): Complementa os dias antigos (4 - Em carga) até `days` dias no cache diário,
      com circuit-breaker rápido caso o endpoint de datas da Magalu esteja lento/em manutenção.
    """
    t0 = time.time()
    today = date.today()
    date_from = (today - timedelta(days=days)).isoformat()
    date_to = today.isoformat()

    print(f"[API PCP] Iniciando sincronização CD-{BRANCH_ID} | janela={days} dias ({date_from} a {date_to}) | fast_only={fast_only} | force={force}", flush=True)
    ensure_storage_bucket()
    update_sync_status({
        "status": "running",
        "message": "Autenticando no SSO Corporativo Magalu...",
        "days_window": days,
        "synced_days": 0,
        "target_days": days + 1,
        "total_orders": 0,
    })

    client = PcpApiClient()
    try:
        if not client.jwt:
            client.authenticate()
    except Exception as e:
        msg = f"Falha na autenticação SSO: {e}"
        print(f"[API PCP] ERRO: {msg}", flush=True)
        update_sync_status({"status": "error", "message": msg})
        return {"success": False, "error": msg}

    transport_plans, delivery_modes = client.get_cached_metadata()
    print(f"[API PCP] Sessão pronta (JWT em cache={bool(client.jwt)}) | Planos={len(transport_plans)} | Modais={len(delivery_modes)}", flush=True)

    # Inicia imediatamente o sentinela de consultas ao vivo em paralelo (atende qualquer usuário mesmo durante a sincronização!)
    start_live_query_listener(client)

    # Lista de dias da janela solicitada
    day_list = [(today - timedelta(days=i)).isoformat() for i in range(days + 1)]
    recent_cutoff = (today - timedelta(days=refresh_recent_days)).isoformat()
    target_days = len(day_list)

    all_orders_by_id = {}
    order_cache_day = {}  # pedido -> d_iso do arquivo de cache local

    # 0. Carrega TODOS os dias existentes no cache local dentro da janela (nunca perde histórico já baixado)
    cached_days_set = set()
    for d_iso in day_list:
        cf = _cache_file(d_iso)
        if cf.exists():
            try:
                cached_rows = json.loads(cf.read_text(encoding="utf-8"))
                for o in cached_rows:
                    ped = o.get("pedido")
                    if ped:
                        all_orders_by_id[ped] = o
                        order_cache_day[ped] = d_iso
                cached_days_set.add(d_iso)
            except Exception:
                pass

    # 0b. Se o Supabase Storage já tiver mais dias/pedidos (ex.: sincronizado pelo servidor), hidrata para nunca encolher a base!
    try:
        m_resp = SUPA_SESSION.get(
            f"{SUPABASE_URL}/storage/v1/object/public/{STORAGE_BUCKET}/manifest.json?t={int(time.time())}",
            timeout=15,
            verify=False,
        )
        if m_resp.status_code == 200:
            remote_manifest = m_resp.json() or {}
            remote_total = int(remote_manifest.get("total_orders") or 0)
            remote_days = int(remote_manifest.get("synced_days") or 0)
            if remote_total > len(all_orders_by_id):
                print(
                    f"[API PCP] Hidratando base nuvem ({remote_total:,} pedidos / {remote_days} dias) para preservar histórico completo...".replace(",", "."),
                    flush=True,
                )
                chunks = remote_manifest.get("chunks") or []
                def _load_remote_chunk(ch):
                    r_ch = SUPA_SESSION.get(
                        f"{SUPABASE_URL}/storage/v1/object/public/{STORAGE_BUCKET}/{ch['file']}?t={int(time.time())}",
                        timeout=45,
                        verify=False,
                    )
                    if r_ch.status_code != 200:
                        return []
                    d = r_ch.json() or {}
                    plans = d.get("plans") or []
                    out = []
                    for row in (d.get("rows") or []):
                        ped = str(row[5] or "")
                        if not ped:
                            continue
                        lib_d = str(row[13] or "")
                        cut_d = str(row[11] or "")
                        ref_d = lib_d or cut_d
                        if ref_d and ref_d < date_from:
                            continue
                        out.append({
                            "status_id": int(row[0] or 0),
                            "id_carga": str(row[1] or ""),
                            "data_carga": str(row[2] or ""),
                            "planos": [plans[idx] for idx in (row[3] or []) if isinstance(idx, int) and idx < len(plans)],
                            "lote": str(row[4] or ""),
                            "pedido": ped,
                            "closeness": str(row[6] or ""),
                            "tipo_entrega_id": int(row[7] or 0),
                            "modalidade": str(row[8] or ""),
                            "cep": str(row[9] or ""),
                            "filial_destino": str(row[10] or ""),
                            "data_corte": cut_d,
                            "data_entrega": str(row[12] or ""),
                            "data_liberacao": lib_d,
                            "cubagem": float(row[14] or 0),
                            "valor": float(row[15] or 0),
                            "peso": float(row[16] or 0),
                            "pecas": int(row[17] or 0),
                        })
                    return out

                with ThreadPoolExecutor(max_workers=4) as pool:
                    for rows_ch in pool.map(_load_remote_chunk, chunks):
                        for o in rows_ch:
                            if o["pedido"] not in all_orders_by_id:
                                all_orders_by_id[o["pedido"]] = o
                if remote_days > len(cached_days_set):
                    # Preserva a contagem real de dias já sincronizados no manifest
                    for d_iso in day_list[:remote_days]:
                        cached_days_set.add(d_iso)
    except Exception as e:
        print(f"[API PCP] Aviso ao hidratar base nuvem: {e}", flush=True)

    # ---------------- FASE 1: SINCRONIZAÇÃO ULTRARRÁPIDA (INDEXADA) ----------------
    def _phase1_progress(msg, count):
        update_sync_status({
            "status": "running",
            "message": msg,
            "days_window": days,
            "synced_days": len(cached_days_set),
            "target_days": target_days,
            "total_orders": max(len(all_orders_by_id), count),
        })

    fast_orders = fetch_fast_indexed_orders(client, on_status_update=_phase1_progress)

    # 1c. REVALIDAÇÃO DE STATUS ATIVOS ANTIGOS (evita que pedidos que avançaram para '4 - Em carga' fiquem presos como '2 - Carteira' no cache/ECOM!)
    active_status_set = set(ACTIVE_INDEXED_STATUSES)
    stale_active_ids = [
        ped
        for ped, old_o in all_orders_by_id.items()
        if int(old_o.get("status_id") or 0) in active_status_set and ped not in fast_orders
    ]
    touched_cache_days = set()

    if stale_active_ids:
        print(
            f"[API PCP] Revalidando {len(stale_active_ids)} pedido(s) que saíram de status ativo (ex.: Carteira -> Em carga)...",
            flush=True,
        )
        update_sync_status({
            "status": "running",
            "message": f"Revalidando {len(stale_active_ids)} pedido(s) que mudaram de status (Carteira -> Em carga)...",
            "days_window": days,
            "synced_days": len(cached_days_set),
            "target_days": target_days,
            "total_orders": len(all_orders_by_id),
        })
        stale_batches = [stale_active_ids[i : i + 100] for i in range(0, len(stale_active_ids), 100)]

        def _revalidate_batch(batch_ids):
            try:
                data = client.get_json(
                    f"/branches/{BRANCH_ID}/orders",
                    {"orderIds": ",".join(batch_ids), "limit": 100, "offset": 0, "count": "false"},
                    timeout=30,
                    retries=2,
                )
                return data.get("records") or []
            except Exception as e:
                print(f"[API PCP]   Aviso revalidação lote: {e}", flush=True)
                return []

        revalidated_count = 0
        with ThreadPoolExecutor(max_workers=8) as pool:
            for recs in pool.map(_revalidate_batch, stale_batches):
                for rec in recs:
                    norm = normalize_order(rec)
                    ped = norm["pedido"]
                    if ped:
                        all_orders_by_id[ped] = norm
                        revalidated_count += 1
                        if ped in order_cache_day:
                            touched_cache_days.add(order_cache_day[ped])
        print(f"[API PCP] Revalidação concluída: {revalidated_count} pedido(s) atualizados com o status real da API!", flush=True)

    # Sobrescreve/adiciona com os dados mais atuais da Fase 1
    for ped, norm in fast_orders.items():
        all_orders_by_id[ped] = norm
        if ped in order_cache_day:
            touched_cache_days.add(order_cache_day[ped])

    # Atualiza no disco os arquivos de cache diário que tiveram pedidos revalidados
    if touched_cache_days:
        by_cache_day = {}
        for ped, d_iso in order_cache_day.items():
            if d_iso in touched_cache_days and ped in all_orders_by_id:
                by_cache_day.setdefault(d_iso, []).append(all_orders_by_id[ped])
        for d_iso, rows_day in by_cache_day.items():
            try:
                _cache_file(d_iso).write_text(
                    json.dumps(rows_day, ensure_ascii=False, separators=(",", ":")),
                    encoding="utf-8",
                )
            except Exception:
                pass

    # Publica IMEDIATAMENTE após a Fase 1 (~30s) para o painel já ficar 100% atualizado!
    synced_days = max(len(cached_days_set), 1)
    manifest = _publish_chunks_to_supabase(
        all_orders_by_id,
        date_from,
        date_to,
        days,
        synced_days,
        target_days,
        transport_plans,
        delivery_modes,
    )
    print(f"[API PCP] Publicação Fase 1 no Supabase concluída: {manifest['total_orders']:,} pedidos em {time.time()-t0:.1f}s!".replace(",", "."), flush=True)

    if fast_only:
        elapsed = round(time.time() - t0, 1)
        summary_msg = f"Atualização rápida concluída em {elapsed}s: {manifest['total_orders']:,} pedidos (todos os ativos + carteira + cache).".replace(",", ".")
        update_sync_status({
            "status": "completed",
            "message": summary_msg,
            "days_window": days,
            "synced_days": synced_days,
            "target_days": target_days,
            "total_orders": manifest["total_orders"],
            "elapsed_seconds": elapsed,
        })
        return {"success": True, "manifest": manifest, "elapsed": elapsed, "errors": []}

    # ---------------- FASE 2: COMPLEMENTO HISTÓRICO POR DATA ----------------
    days_to_fetch = []
    for d_iso in day_list:
        if not force and d_iso < recent_cutoff and d_iso in cached_days_set:
            continue
        days_to_fetch.append(d_iso)

    print(f"[API PCP] Fase 2 (Histórico): {len(cached_days_set)} dia(s) em cache | {len(days_to_fetch)} dia(s) p/ complementar por data", flush=True)

    last_wave_report = {"ts": 0.0}
    wave_lock = threading.Lock()

    update_sync_status({
        "status": "running",
        "message": f"Fase 1 publicada ({len(all_orders_by_id):,} pedidos)! Fase 2: complementando histórico ({len(days_to_fetch)} dias)...".replace(",", "."),
        "days_window": days,
        "synced_days": synced_days,
        "target_days": target_days,
        "total_orders": len(all_orders_by_id),
    })

    def _on_wave_progress(d_iso: str, count_in_day: int):
        now_t = time.time()
        with wave_lock:
            print(f"[API PCP]   -> {d_iso}: {count_in_day} pedidos baixados...", flush=True)
            if now_t - last_wave_report["ts"] >= 4.0:
                last_wave_report["ts"] = now_t
                update_sync_status({
                    "status": "running",
                    "message": f"Baixando dia {d_iso} ({count_in_day} pedidos no dia) | Concluídos: {synced_days}/{target_days} ({len(all_orders_by_id):,} acumulados)".replace(",", "."),
                    "days_window": days,
                    "synced_days": synced_days,
                    "target_days": target_days,
                    "total_orders": len(all_orders_by_id),
                })

    def fetch_and_cache_day(d_iso: str):
        raw_lib = client.fetch_orders_by_day(
            d_iso,
            date_mode="liberation",
            page_workers=4,
            on_progress=_on_wave_progress,
        )
        day_map = {}
        for rec in raw_lib:
            norm = normalize_order(rec)
            if norm["pedido"]:
                day_map[norm["pedido"]] = norm

        # Para o dia atual, inclui também pedidos com Data de Corte hoje (mesmo que liberados antes dos 90d)
        if include_cut_date_future and d_iso == date_to:
            raw_cut = client.fetch_orders_by_day(d_iso, date_mode="cut", page_workers=4)
            for rec in raw_cut:
                norm = normalize_order(rec)
                if norm["pedido"]:
                    day_map[norm["pedido"]] = norm

        day_list_norm = list(day_map.values())
        _cache_file(d_iso).write_text(
            json.dumps(day_list_norm, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        return d_iso, day_list_norm

    completed_since_publish = 0
    published_first = False
    consecutive_errors = 0
    aborted_outage = False
    errors = []

    with ThreadPoolExecutor(max_workers=max_day_workers) as pool:
        futs = {}
        day_iter = iter(days_to_fetch)

        # Submete em janela controlada (evita enfileirar todos os 91 dias se a API estiver fora do ar)
        for _ in range(min(max_day_workers, len(days_to_fetch))):
            d = next(day_iter, None)
            if d:
                futs[pool.submit(fetch_and_cache_day, d)] = d

        while futs:
            done_futs = []
            for fut in as_completed(list(futs.keys())):
                done_futs.append(fut)
                break
            for fut in done_futs:
                d_iso = futs.pop(fut)
                try:
                    _, day_rows = fut.result()
                    consecutive_errors = 0
                    for o in day_rows:
                        all_orders_by_id[o["pedido"]] = o
                    synced_days += 1
                    completed_since_publish += 1
                    print(
                        f"[API PCP] Dia {d_iso} OK ({len(day_rows)} pedidos) | Progresso: {synced_days}/{target_days} | Total acumulado: {len(all_orders_by_id)}",
                        flush=True,
                    )
                    update_sync_status({
                        "status": "running",
                        "message": f"Sincronizando dia {d_iso} ({synced_days}/{target_days}) — {len(all_orders_by_id):,} pedidos...".replace(",", "."),
                        "days_window": days,
                        "synced_days": synced_days,
                        "target_days": target_days,
                        "total_orders": len(all_orders_by_id),
                    })

                    # Publica imediatamente no 1º dia concluído e depois a cada 5 dias para o site já exibir os dados!
                    if not published_first or completed_since_publish >= 5:
                        published_first = True
                        completed_since_publish = 0
                        _publish_chunks_to_supabase(
                            all_orders_by_id,
                            date_from,
                            date_to,
                            days,
                            synced_days,
                            target_days,
                            transport_plans,
                            delivery_modes,
                        )
                except Exception as e:
                    consecutive_errors += 1
                    errors.append(f"{d_iso}: {e}")
                    print(f"[API PCP] ERRO dia {d_iso}: {e}", flush=True)
                    # Preserva cache anterior desse dia se existir
                    cf = _cache_file(d_iso)
                    if cf.exists():
                        try:
                            for o in json.loads(cf.read_text(encoding="utf-8")):
                                all_orders_by_id[o["pedido"]] = o
                        except Exception:
                            pass

                    # Circuit-breaker: se 2 dias seguidos falharem (endpoint de datas da Magalu em manutenção), finaliza preservando a Fase 1
                    if consecutive_errors >= 2:
                        aborted_outage = True
                        print("[API PCP] Circuit-breaker Fase 2: endpoint de datas da Magalu instável no momento. Dados da Fase 1 + cache preservados!", flush=True)
                        for pending_fut in list(futs.keys()):
                            pending_fut.cancel()
                        futs.clear()
                        break

                if not aborted_outage:
                    nxt = next(day_iter, None)
                    if nxt:
                        futs[pool.submit(fetch_and_cache_day, nxt)] = nxt

    if aborted_outage and len(all_orders_by_id) == 0:
        msg = "API PCP Magalu temporariamente indisponível (HTTP 500 / Timeout — comum na virada da meia-noite). Base anterior no Supabase foi preservada; tente novamente em alguns minutos."
        update_sync_status({"status": "error", "message": msg})
        return {"success": False, "error": msg}

    if len(all_orders_by_id) == 0:
        msg = "Nenhum pedido retornado pela API PCP. Base anterior no Supabase preservada."
        update_sync_status({"status": "error", "message": msg})
        return {"success": False, "error": msg}

    # Publicação final completa (somente se houver dados válidos!)
    manifest = _publish_chunks_to_supabase(
        all_orders_by_id,
        date_from,
        date_to,
        days,
        synced_days,
        target_days,
        transport_plans,
        delivery_modes,
    )

    elapsed = round(time.time() - t0, 1)
    summary_msg = (
        f"Sincronização concluída em {elapsed}s: {manifest['total_orders']:,} pedidos ({synced_days}/{target_days} dias)."
    ).replace(",", ".")
    if aborted_outage:
        summary_msg = f"Base atualizada em {elapsed}s: {manifest['total_orders']:,} pedidos (todos os ativos + carteira atual; histórico antigo por data temporariamente indisponível na Magalu).".replace(",", ".")
    elif errors:
        summary_msg += f" ({len(errors)} avisos)"

    print(f"[API PCP] {summary_msg}", flush=True)
    update_sync_status({
        "status": "completed",
        "message": summary_msg,
        "days_window": days,
        "synced_days": synced_days,
        "target_days": target_days,
        "total_orders": manifest["total_orders"],
        "elapsed_seconds": elapsed,
        "errors_count": len(errors),
    })
    return {"success": True, "manifest": manifest, "elapsed": elapsed, "errors": errors}


def has_sso_credentials() -> bool:
    """Retorna True se MAGALU_SSO_USER e MAGALU_SSO_PASS estiverem configurados no ambiente ou .env local."""
    load_dotenv_file()
    return bool(os.environ.get("MAGALU_SSO_USER", "").strip() and os.environ.get("MAGALU_SSO_PASS", "").strip())


def run_live_query(filters: dict, client: PcpApiClient = None) -> dict:
    """
    Executa consulta ao vivo na API PCP (reaproveita JWT em cache ou cliente já autenticado).
    """
    if client is None:
        client = PcpApiClient()
    if not client.jwt:
        client.authenticate()

    params = {
        "limit": min(int(filters.get("limit") or 100), 100),
        "offset": int(filters.get("offset") or 0),
        "count": "true" if filters.get("count", True) else "false",
        "order": filters.get("order") or "desc",
    }
    for k in [
        "cutDateStart",
        "cutDateEnd",
        "deliveryDateStart",
        "deliveryDateEnd",
        "liberationDateStart",
        "liberationDateEnd",
        "status",
        "typeOrders",
        "orderIds",
        "organization_in",
    ]:
        val = filters.get(k)
        if val is not None and str(val).strip() != "":
            params[k] = str(val).strip()

    # Se vierem mais de 100 orderIds, pagina automaticamente em lotes de 100 em paralelo
    if "orderIds" in params:
        ids = [x.strip() for x in re.split(r"[,;\s\n]+", params["orderIds"]) if x.strip()]
        batches = [ids[i : i + 100] for i in range(0, len(ids), 100)]
        all_rows = []
        for batch in batches:
            p = {**params, "orderIds": ",".join(batch), "offset": 0, "limit": 100, "count": "false"}
            data = client.get_json(f"/branches/{BRANCH_ID}/orders", p, timeout=30, retries=2)
            for rec in data.get("records") or []:
                all_rows.append(normalize_order(rec))
        client._save_cached_session()
        return {
            "success": True,
            "totalRecords": len(all_rows),
            "records": all_rows,
            "queried_at": now_iso(),
        }

    data = client.get_json(f"/branches/{BRANCH_ID}/orders", params, timeout=35, retries=2)
    client._save_cached_session()
    rows = [normalize_order(rec) for rec in (data.get("records") or [])]
    meta = data.get("meta") or {}
    return {
        "success": True,
        "totalRecords": meta.get("totalRecords", len(rows)),
        "records": rows,
        "queried_at": now_iso(),
    }


# =========================================================================
# CONTROLE DE CARGA (GET /api/reports/batches) -> BUCKET pcp-controle-carga
# =========================================================================

_BRT_TZ = timezone(timedelta(hours=-3))


def _iso_utc_to_brt_str(raw: str) -> str:
    """Converte ISO UTC ('2026-12-03T02:01:00.000Z') para 'YYYY-MM-DD HH:MM:SS' em America/Sao_Paulo (UTC-3)."""
    s = str(raw or "").strip()
    if not s:
        return ""
    try:
        if "T" in s and (s.endswith("Z") or "+" in s[10:] or "-" in s[10:]):
            dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
            dt_brt = dt.astimezone(_BRT_TZ)
            return dt_brt.strftime("%Y-%m-%d %H:%M:%S")
        if "T" in s:
            return s.replace("T", " ")[:19]
        return s[:19]
    except Exception:
        return s.replace("T", " ")[:19]


def normalize_carga(rec: dict) -> dict:
    """Normaliza um registro de GET /api/reports/batches (15 colunas principais + lotes embutidos)."""
    branch = rec.get("branch") or {}
    shipment = rec.get("shipment") or {}
    carrier = rec.get("carrier") or {}
    carrier_type = carrier.get("type") or {}
    carrier_cap = carrier.get("capacity") or {}
    tp = rec.get("transportPlan") or {}
    tot = rec.get("totalizers") or {}

    load_time_brt = _iso_utc_to_brt_str(rec.get("loadTime") or "")
    if not load_time_brt:
        s_date = str(rec.get("shipmentDate") or "")[:10]
        s_hour = str(rec.get("shipmentHour") or "")[:8]
        load_time_brt = f"{s_date} {s_hour}".strip() if s_date else ""

    created_at = _iso_utc_to_brt_str(rec.get("shipmentCreatedAt") or "")

    raw_batches = rec.get("batches") or []
    lotes = []
    for b in raw_batches:
        if not isinstance(b, dict):
            continue
        b_tot = b.get("totalizers") or {}
        b_dest = b.get("destination") or {}
        b_dest_branch = b_dest.get("branch") or {}
        b_dest_cust = b_dest.get("customer") or {}
        b_deliv = b.get("deliveryMode") or {}
        b_line = b.get("productionLine") or {}
        b_class = b.get("classification") or {}
        b_user = b.get("user") or {}

        lotes.append({
            "id": str(b.get("id") or ""),
            "consolidacao": str(b.get("consolidationType") or ""),
            "agrupar_item": str(b.get("groupByItem") or b.get("itemClassification") or ""),
            "data_geracao": _iso_utc_to_brt_str(b.get("batchDate") or ""),
            "modalidade": str(b_deliv.get("description") or ""),
            "closeness": bool(b.get("isCloseness")),
            "tipo_pedido": str(b.get("orderClassification") or ""),
            "linha_producao": str(b_line.get("description") or ""),
            "classificacao": str(b_class.get("description") or ""),
            "usuario": str(b_user.get("name") or ""),
            "destino_filial": str(b_dest_branch.get("description") or ""),
            "destino_cliente": str(b_dest_cust.get("description") or ""),
            "pedidos": int(b_tot.get("orders") or 0),
            "pecas": int(b_tot.get("parts") or 0),
            "cubagem": round(float(b_tot.get("volume") or 0), 4),
            "peso": round(float(b_tot.get("weight") or 0), 2),
            "valor": round(float(b_tot.get("value") or 0), 2),
        })

    return {
        "filial": str(branch.get("id") or BRANCH_ID),
        "id_carga": str(shipment.get("id") or ""),
        "status_id": int(shipment.get("status") or 0),
        "data_criacao": created_at,
        "data_carregamento": load_time_brt,
        "transportador": str(carrier.get("description") or ""),
        "tipo_veiculo": str(carrier_type.get("description") or ""),
        "capacidade_veiculo": round(float(carrier_cap.get("volume") or 0), 2),
        "plano_transporte": str(tp.get("description") or ""),
        "total_lotes": int(tot.get("batches") or len(lotes)),
        "total_pedidos": int(tot.get("orders") or 0),
        "pecas": int(tot.get("parts") or 0),
        "cubagem": round(float(tot.get("volume") or 0), 4),
        "peso": round(float(tot.get("weight") or 0), 2),
        "valor": round(float(tot.get("value") or 0), 2),
        "lotes": lotes,
    }


def _fetch_cargas_window(client: PcpApiClient, d_start: str, d_end: str, date_mode: str = "created") -> list:
    """Busca todas as cargas de um intervalo paginando com limit=500."""
    limit = 500
    offset = 0
    all_records = []
    while True:
        params = {
            "branchId": str(BRANCH_ID),
            "count": "true",
            "offset": offset,
            "limit": limit,
        }
        if date_mode == "load":
            params["startDate"] = d_start
            params["endDate"] = d_end
        else:
            params["startDateCreated"] = d_start
            params["endDateCreated"] = d_end

        data = client.get_json("/reports/batches", params, timeout=45, retries=3)
        recs = data.get("records") or []
        meta = data.get("meta") or {}
        total_records = int(meta.get("totalRecords") or 0)
        if not recs:
            break
        all_records.extend(recs)
        offset += len(recs)
        if total_records > 0 and offset >= total_records:
            break
        if len(recs) < limit:
            break
    return all_records


def _publish_cargas_to_supabase(all_cargas_by_id: dict, date_from: str, date_to: str, days: int) -> dict:
    """Agrupa cargas por mês (YYYY-MM) e publica chunks + manifest.json no bucket pcp-controle-carga."""
    by_month = {}
    status_counts = {}
    total_lotes = 0
    for c in all_cargas_by_id.values():
        ref_dt = c.get("data_carregamento") or c.get("data_criacao") or date_to
        month = str(ref_dt)[:7] if len(str(ref_dt)) >= 7 else date_to[:7]
        by_month.setdefault(month, []).append(c)
        st_key = str(c.get("status_id") or 0)
        status_counts[st_key] = status_counts.get(st_key, 0) + 1
        total_lotes += int(c.get("total_lotes") or 0)

    chunks_meta = []
    for month in sorted(by_month.keys(), reverse=True):
        rows = by_month[month]
        rows.sort(
            key=lambda x: (x.get("data_carregamento") or x.get("data_criacao") or "", x.get("id_carga") or ""),
            reverse=True,
        )
        filename = f"chunk_{month}.json"
        upload_storage_json(
            filename,
            {"month": month, "records": rows},
            bucket_name=CARGA_STORAGE_BUCKET,
        )
        chunks_meta.append({"month": month, "file": filename, "count": len(rows)})

    manifest = {
        "updated_at": now_iso(),
        "branch": BRANCH_ID,
        "days_window": days,
        "date_from": date_from,
        "date_to": date_to,
        "total_cargas": len(all_cargas_by_id),
        "total_lotes": total_lotes,
        "status_counts": status_counts,
        "chunks": chunks_meta,
    }
    upload_storage_json("manifest.json", manifest, bucket_name=CARGA_STORAGE_BUCKET)
    return manifest


def _merge_carga(existing: dict, incoming: dict) -> dict:
    """
    Mescla duas visões da mesma carga (ex.: lotes gerados em dias/janelas diferentes).
    A API /reports/batches filtra batches[] e totalizers apenas para os lotes dentro da janela de data,
    então é obrigatório unir os lotes por ID e recalcular os totalizadores da carga!
    """
    if not existing:
        return incoming
    if not incoming:
        return existing

    # Une lotes preservando todos os IDs únicos
    lotes_by_id = {}
    for l in (existing.get("lotes") or []):
        lid = str(l.get("id") or "")
        if lid:
            lotes_by_id[lid] = l
    for l in (incoming.get("lotes") or []):
        lid = str(l.get("id") or "")
        if lid:
            lotes_by_id[lid] = l

    merged_lotes = sorted(
        lotes_by_id.values(),
        key=lambda x: (x.get("data_geracao") or "", x.get("id") or ""),
        reverse=True,
    )

    merged = dict(existing)
    # Atualiza metadados com a visão mais recente (incoming)
    for k in (
        "filial",
        "status_id",
        "data_criacao",
        "data_carregamento",
        "transportador",
        "tipo_veiculo",
        "capacidade_veiculo",
        "plano_transporte",
    ):
        val = incoming.get(k)
        if val not in (None, "", 0):
            merged[k] = val

    merged["lotes"] = merged_lotes
    if merged_lotes:
        merged["total_lotes"] = len(merged_lotes)
        merged["total_pedidos"] = sum(int(l.get("pedidos") or 0) for l in merged_lotes)
        merged["pecas"] = sum(int(l.get("pecas") or 0) for l in merged_lotes)
        merged["cubagem"] = round(sum(float(l.get("cubagem") or 0) for l in merged_lotes), 4)
        merged["peso"] = round(sum(float(l.get("peso") or 0) for l in merged_lotes), 2)
        merged["valor"] = round(sum(float(l.get("valor") or 0) for l in merged_lotes), 2)
    return merged


def sync_controle_carga(days: int = 90, force: bool = False, refresh_recent_days: int = 7) -> dict:
    """
    Sincroniza o relatório Controle de Carga (GET /api/reports/batches) dos últimos N dias
    para o bucket público Supabase Storage 'pcp-controle-carga'.
    Quando days <= 7 (botão 'Atualizar Agora 7d'), mantém o histórico de 90 dias em cache
    e reconsulta apenas os últimos 7 dias + D+1 para ficar ultrarrápido sem perder histórico.
    """
    t0 = time.time()
    today = date.today()
    # Inclui D+1 para cobrir lotes gerados após 21h BRT (00h UTC) e carregamentos agendados p/ amanhã
    tomorrow = today + timedelta(days=1)
    effective_window_days = max(days, 90) if not force else days
    effective_recent = min(days, refresh_recent_days) if days <= 7 else refresh_recent_days

    date_to = today.isoformat()
    date_from = (today - timedelta(days=effective_window_days)).isoformat()
    recent_cutoff = (today - timedelta(days=effective_recent)).isoformat()

    print(
        f"[CARGA] Iniciando sincronização Controle de Carga: {date_from} até {date_to} "
        f"(janela {effective_window_days}d, refresh recente {effective_recent}d)...",
        flush=True,
    )
    update_carga_sync_status({
        "status": "running",
        "message": f"Autenticando no SSO Magalu (janela {effective_window_days} dias)...",
        "days_window": effective_window_days,
        "total_cargas": 0,
    })

    if not ensure_storage_bucket(CARGA_STORAGE_BUCKET):
        msg = f"Não foi possível preparar o bucket {CARGA_STORAGE_BUCKET} no Supabase."
        update_carga_sync_status({"status": "error", "message": msg})
        return {"success": False, "error": msg}

    client = PcpApiClient()
    try:
        if not client.jwt:
            client.authenticate()
    except Exception as e:
        msg = f"Falha no login SSO Magalu: {e}"
        print(f"[CARGA] ERRO: {msg}", flush=True)
        update_carga_sync_status({"status": "error", "message": msg})
        return {"success": False, "error": msg}

    # Divide a janela em blocos de 5 dias (até amanhã D+1 para não perder lotes noturnos / UTC)
    windows = []
    cur = today - timedelta(days=effective_window_days)
    while cur <= tomorrow:
        w_end = min(cur + timedelta(days=4), tomorrow)
        windows.append((cur.isoformat(), w_end.isoformat()))
        cur = w_end + timedelta(days=1)

    window_results = {}
    windows_to_fetch = []

    for w_start, w_end in windows:
        cache_f = CARGA_CACHE_DIR / f"range_{w_start}_{w_end}.json"
        if not force and w_end < recent_cutoff and cache_f.exists():
            try:
                window_results[(w_start, w_end)] = json.loads(cache_f.read_text(encoding="utf-8"))
                continue
            except Exception:
                pass
        windows_to_fetch.append((w_start, w_end))

    print(
        f"[CARGA] {len(windows) - len(windows_to_fetch)} bloco(s) em cache | {len(windows_to_fetch)} bloco(s) para consultar na API",
        flush=True,
    )
    update_carga_sync_status({
        "status": "running",
        "message": f"Baixando cargas ({len(windows_to_fetch)} blocos de 5 dias)...",
        "days_window": effective_window_days,
        "total_cargas": 0,
    })

    def _fetch_one_window(w_start: str, w_end: str):
        raw_created = _fetch_cargas_window(client, w_start, w_end, date_mode="created")
        w_map = {}
        for rec in raw_created:
            norm = normalize_carga(rec)
            if norm["id_carga"]:
                w_map[norm["id_carga"]] = _merge_carga(w_map.get(norm["id_carga"]), norm)
        # Para blocos recentes, também busca por data de carregamento (pega cargas criadas antes mas carregadas agora)
        if w_end >= recent_cutoff:
            raw_load = _fetch_cargas_window(client, w_start, w_end, date_mode="load")
            for rec in raw_load:
                norm = normalize_carga(rec)
                if norm["id_carga"]:
                    w_map[norm["id_carga"]] = _merge_carga(w_map.get(norm["id_carga"]), norm)
        rows_norm = list(w_map.values())
        cache_f = CARGA_CACHE_DIR / f"range_{w_start}_{w_end}.json"
        try:
            cache_f.write_text(json.dumps(rows_norm, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        except Exception:
            pass
        return w_start, w_end, rows_norm

    errors = []
    done_count = len(windows) - len(windows_to_fetch)
    with ThreadPoolExecutor(max_workers=4) as pool:
        futs = {pool.submit(_fetch_one_window, ws, we): (ws, we) for ws, we in windows_to_fetch}
        for fut in as_completed(futs):
            ws, we = futs[fut]
            try:
                _, _, rows_w = fut.result()
                window_results[(ws, we)] = rows_w
                done_count += 1
                print(
                    f"[CARGA] Bloco {ws}..{we} OK ({len(rows_w)} cargas) | Progresso: {done_count}/{len(windows)}",
                    flush=True,
                )
                update_carga_sync_status({
                    "status": "running",
                    "message": f"Sincronizando {ws}..{we} ({done_count}/{len(windows)})...",
                    "days_window": effective_window_days,
                    "total_cargas": sum(len(v) for v in window_results.values()),
                })
            except Exception as e:
                errors.append(f"{ws}..{we}: {e}")
                print(f"[CARGA] ERRO bloco {ws}..{we}: {e}", flush=True)

    # Mescla TODOS os blocos em ordem cronológica (mais antigo -> mais recente)
    # unindo todos os lotes de cada carga sem nunca sobrescrever lotes de outros dias!
    all_cargas_by_id = {}
    for w_key in windows:
        for c in window_results.get(w_key, []):
            cid = c.get("id_carga")
            if cid:
                all_cargas_by_id[cid] = _merge_carga(all_cargas_by_id.get(cid), c)

    client._save_cached_session()

    if len(all_cargas_by_id) == 0:
        msg = "Nenhuma carga retornada pela API PCP Controle de Carga."
        update_carga_sync_status({"status": "error", "message": msg})
        return {"success": False, "error": msg}

    manifest = _publish_cargas_to_supabase(all_cargas_by_id, date_from, date_to, effective_window_days)
    elapsed = round(time.time() - t0, 1)
    summary_msg = (
        f"Controle de Carga atualizado em {elapsed}s: {manifest['total_cargas']:,} cargas e {manifest['total_lotes']:,} lotes."
    ).replace(",", ".")
    if errors:
        summary_msg += f" ({len(errors)} avisos)"

    print(f"[CARGA] {summary_msg}", flush=True)
    update_carga_sync_status({
        "status": "completed",
        "message": summary_msg,
        "days_window": effective_window_days,
        "total_cargas": manifest["total_cargas"],
        "total_lotes": manifest["total_lotes"],
        "elapsed_seconds": elapsed,
        "errors_count": len(errors),
    })
    return {"success": True, "manifest": manifest, "elapsed": elapsed, "errors": errors}


def run_carga_live_query(filters: dict, client: PcpApiClient = None) -> dict:
    """Executa consulta ao vivo em GET /api/reports/batches (Controle de Carga)."""
    if client is None:
        client = PcpApiClient()
    if not client.jwt:
        client.authenticate()

    params = {
        "branchId": str(BRANCH_ID),
        "limit": min(int(filters.get("limit") or 500), 500),
        "offset": int(filters.get("offset") or 0),
        "count": "true",
    }
    for k in [
        "startDate",
        "endDate",
        "startDateCreated",
        "endDateCreated",
        "status",
        "productionLine",
        "transportPlanId",
        "carrierDescription",
        "shipmentId",
        "batchId",
        "user",
        "orderClassification",
    ]:
        val = filters.get(k)
        if val is not None and str(val).strip() != "":
            params[k] = str(val).strip()

    # A API /reports/batches exige o par (início + fim) sempre que uma data for enviada (senão retorna HTTP 400)
    if "startDateCreated" in params and "endDateCreated" not in params:
        params["endDateCreated"] = params["startDateCreated"]
    elif "endDateCreated" in params and "startDateCreated" not in params:
        params["startDateCreated"] = params["endDateCreated"]

    if "startDate" in params and "endDate" not in params:
        params["endDate"] = params["startDate"]
    elif "endDate" in params and "startDate" not in params:
        params["startDate"] = params["endDate"]

    # Se vierem múltiplos shipmentId ou batchId separados por vírgula/espaço/linha
    for id_key in ("shipmentId", "batchId"):
        if id_key in params:
            ids = [x.strip() for x in re.split(r"[,;\s\n]+", params[id_key]) if x.strip()]
            if len(ids) > 1:
                seen = {}
                for single_id in ids[:50]:
                    p = {**params, id_key: single_id, "offset": 0, "limit": 500, "count": "false"}
                    data = client.get_json("/reports/batches", p, timeout=30, retries=2)
                    for rec in data.get("records") or []:
                        norm = normalize_carga(rec)
                        if norm["id_carga"]:
                            seen[norm["id_carga"]] = norm
                client._save_cached_session()
                rows = list(seen.values())
                return {
                    "success": True,
                    "totalRecords": len(rows),
                    "records": rows,
                    "queried_at": now_iso(),
                }
            elif len(ids) == 1:
                params[id_key] = ids[0]

    data = client.get_json("/reports/batches", params, timeout=40, retries=2)
    client._save_cached_session()
    rows = [normalize_carga(rec) for rec in (data.get("records") or [])]
    meta = data.get("meta") or {}
    return {
        "success": True,
        "totalRecords": int(meta.get("totalRecords") or len(rows)),
        "records": rows,
        "queried_at": now_iso(),
    }


# =========================================================================
# MOBILE ENTREGAS (GET /v1/delivery) -> BUCKET pcp-mobile-entregas
# =========================================================================

def update_entregas_sync_status(payload: dict):
    """Atualiza o status da sincronização de Mobile Entregas em performance_metrics."""
    try:
        payload["updated_at"] = now_iso()
        body = {
            "cell_key": "pcp_entregas_sync_command",
            "value": json.dumps(payload, ensure_ascii=False),
            "updated_at": payload["updated_at"],
        }
        SUPA_SESSION.post(
            f"{SUPABASE_URL}/rest/v1/performance_metrics?on_conflict=cell_key",
            headers={**supa_headers(), "Prefer": "resolution=merge-duplicates"},
            json=body,
            timeout=20,
            verify=False,
        )
    except Exception as e:
        print(f"[ENTREGAS] Aviso ao atualizar status no Supabase: {e}", flush=True)


def normalize_mobile_delivery(rec: dict) -> dict:
    """Normaliza um registro de GET /v1/delivery (10 colunas oficiais + motorista/previsão)."""
    carrier = rec.get("carrier") or {}
    deliveryman = carrier.get("deliveryman") or {}
    event = rec.get("event") or {}
    status = event.get("status") or {}
    load_obj = rec.get("load") or {}
    id_carga = rec.get("loadId") or (load_obj.get("id") if isinstance(load_obj, dict) else "")
    origin_branch = rec.get("originBranchId") or rec.get("branchId") or (
        (rec.get("originBranch") or {}).get("id") if isinstance(rec.get("originBranch"), dict) else ""
    )

    return {
        "id": int(rec.get("id") or 0),
        "uuid": str(rec.get("orderUuid") or ""),
        "pedido_gemco": str(rec.get("backofficeId") or ""),
        "pedido_cliente": str(rec.get("orderCustomerId") or ""),
        "romaneio": str(rec.get("packingList") or "") if rec.get("packingList") is not None else "",
        "id_carga": str(id_carga or ""),
        "modalidade": str(rec.get("modality") or ""),
        "transportadora_id": int(carrier.get("id") or 0),
        "transportadora": str(carrier.get("tradingName") or carrier.get("companyName") or ""),
        "motorista": str(deliveryman.get("name") or ""),
        "status_id": int(status.get("id") or 0),
        "status_nome": str(status.get("name") or ""),
        "finalizado": bool(status.get("isFinish")),
        "data_importacao": _iso_utc_to_brt_str(rec.get("createdAt") or ""),
        "data_status": _iso_utc_to_brt_str(event.get("eventDate") or ""),
        "previsao_entrega": _iso_utc_to_brt_str(rec.get("estimatedDate") or ""),
        "filial_origem": str(origin_branch or ""),
    }


def _resolve_cd994_mobile_carriers(client: PcpApiClient) -> list:
    """
    Descobre os carrier.id do Mobile Entregas pertencentes ao CD 994
    cruzando legacyId das transportadoras do Controle de Carga + transportadoras de Fortaleza.
    Resultado fica em cache por 24h em .cache/pcp_api_session.json.
    """
    try:
        if SESSION_CACHE_FILE.exists():
            data = json.loads(SESSION_CACHE_FILE.read_text(encoding="utf-8"))
            ts = float(data.get("mobile_cd994_carriers_ts") or 0)
            cached = data.get("mobile_cd994_carriers")
            if cached and (time.time() - ts) < 86400:
                return cached
    except Exception:
        pass

    # 1. Coleta legacyIds das transportadoras do CD 994 a partir do cache de Controle de Carga
    cd994_legacy_ids = {2979}  # inclui Brasil Master / Fortaleza (legacyId 2979)
    try:
        for cf in CARGA_CACHE_DIR.glob("*.json"):
            for c in json.loads(cf.read_text(encoding="utf-8")):
                m = re.match(r"^(\d+)\s*-", str(c.get("transportador") or ""))
                if m:
                    cd994_legacy_ids.add(int(m.group(1)))
    except Exception:
        pass

    # 2. Lista todas as transportadoras do Mobile Entregas em paralelo (páginas de 50)
    all_carriers = []
    offset = 0
    while offset <= 3000:
        offsets = [offset + i * 50 for i in range(6)]
        batch_results = []
        with ThreadPoolExecutor(max_workers=6) as pool:
            futs = [pool.submit(client.get_mobile_json, "/v1/carriers", {"limit": 50, "offset": off}, 25, 2) for off in offsets]
            for fut in futs:
                try:
                    d = fut.result()
                    recs = d.get("records") if isinstance(d, dict) else (d if isinstance(d, list) else [])
                    batch_results.append(recs or [])
                except Exception:
                    batch_results.append([])
        any_full = False
        for recs in batch_results:
            all_carriers.extend(recs)
            if len(recs) >= 50:
                any_full = True
        if not any_full:
            break
        offset += 6 * 50

    matched = {}
    for cr in all_carriers:
        cid = cr.get("id")
        if not cid:
            continue
        leg = cr.get("legacyId")
        cname = str(cr.get("companyName") or "").upper()
        tname = str(cr.get("tradingName") or "").upper()
        if (leg is not None and int(leg) in cd994_legacy_ids) or ("FORTALEZA" in cname) or ("FORTALEZA" in tname):
            matched[int(cid)] = {
                "id": int(cid),
                "legacyId": int(leg or 0),
                "name": str(cr.get("tradingName") or cr.get("companyName") or ""),
            }

    result = sorted(matched.values(), key=lambda x: x["id"])
    if result:
        client._save_cached_session({
            "mobile_cd994_carriers": result,
            "mobile_cd994_carriers_ts": time.time(),
        })
    return result


def sync_mobile_entregas(days: int = 2, max_pages: int = 20) -> dict:
    """
    Sincroniza todos os pedidos recentes das transportadoras do CD 994
    em GET /v1/delivery para o bucket público 'pcp-mobile-entregas'.
    """
    t0 = time.time()
    today = date.today()
    date_to = today.isoformat()
    date_from = (today - timedelta(days=max(days - 1, 0))).isoformat()

    print(f"[ENTREGAS] Iniciando sync CD 994 Mobile Entregas ({date_from}..{date_to})...", flush=True)
    update_entregas_sync_status({
        "status": "running",
        "message": f"Autenticando no SSO Magalu e identificando transportadoras do CD 994 ({date_from}..{date_to})...",
        "total_records": 0,
    })

    if not ensure_storage_bucket(ENTREGAS_STORAGE_BUCKET):
        msg = f"Não foi possível preparar o bucket {ENTREGAS_STORAGE_BUCKET}."
        update_entregas_sync_status({"status": "error", "message": msg})
        return {"success": False, "error": msg}

    client = PcpApiClient()
    try:
        client._get_mobile_token()
    except Exception as e:
        msg = f"Falha no login SSO Magalu: {e}"
        update_entregas_sync_status({"status": "error", "message": msg})
        return {"success": False, "error": msg}

    cd994_carriers = _resolve_cd994_mobile_carriers(client)
    print(f"[ENTREGAS] {len(cd994_carriers)} transportadora(s) do CD 994 mapeada(s).", flush=True)

    recs_all = []
    total_api = 0

    if cd994_carriers:
        update_entregas_sync_status({
            "status": "running",
            "message": f"Baixando entregas de {len(cd994_carriers)} transportadoras do CD 994 ({date_from}..{date_to})...",
            "total_records": 0,
        })

        def _fetch_carrier(cr: dict):
            cid = str(cr["id"])
            local_recs = []
            offset = 0
            # Busca até 10 páginas (500 pedidos) por transportadora na janela
            for _ in range(10):
                d = client.get_mobile_json(
                    "/v1/delivery",
                    {
                        "import.init": date_from,
                        "import.end": date_to,
                        "carrier.id": cid,
                        "limit": 50,
                        "offset": offset,
                    },
                    timeout=35,
                    retries=2,
                )
                recs = d.get("records") or []
                if not recs:
                    break
                local_recs.extend(recs)
                tot = int((d.get("meta") or {}).get("totalRecords") or 0)
                offset += len(recs)
                if len(recs) < 50 or (tot > 0 and offset >= tot):
                    break
            return local_recs

        with ThreadPoolExecutor(max_workers=6) as pool:
            futs = [pool.submit(_fetch_carrier, cr) for cr in cd994_carriers]
            for fut in as_completed(futs):
                try:
                    recs_all.extend(fut.result())
                except Exception as e:
                    print(f"[ENTREGAS] Aviso transportadora: {e}", flush=True)
        total_api = len(recs_all)
    else:
        # Fallback caso não encontre transportadoras mapeadas
        base_params = {"import.init": date_from, "import.end": date_to, "limit": 50}
        first = client.get_mobile_json("/v1/delivery", {**base_params, "offset": 0}, timeout=45, retries=3)
        total_api = int((first.get("meta") or {}).get("totalRecords") or 0)
        recs_all = list(first.get("records") or [])

    # Deduplica por id
    by_id = {}
    status_counts = {}
    for rec in recs_all:
        norm = normalize_mobile_delivery(rec)
        key = str(norm["id"] or norm["uuid"] or norm["pedido_gemco"])
        if key:
            by_id[key] = norm

    rows = sorted(by_id.values(), key=lambda x: (x.get("data_importacao") or "", x.get("id") or 0), reverse=True)
    for r in rows:
        sk = str(r.get("status_id") or 0)
        status_counts[sk] = status_counts.get(sk, 0) + 1

    manifest = {
        "updated_at": now_iso(),
        "date_from": date_from,
        "date_to": date_to,
        "total_snapshot": len(rows),
        "total_api": total_api,
        "carriers_count": len(cd994_carriers),
        "status_counts": status_counts,
        "file": "latest.json",
    }
    upload_storage_json("latest.json", {"records": rows}, bucket_name=ENTREGAS_STORAGE_BUCKET)
    upload_storage_json("manifest.json", manifest, bucket_name=ENTREGAS_STORAGE_BUCKET)

    elapsed = round(time.time() - t0, 1)
    summary = (
        f"Mobile Entregas CD 994 atualizado em {elapsed}s: {len(rows):,} pedidos de {len(cd994_carriers)} transportadoras ({date_from}..{date_to})."
    ).replace(",", ".")
    print(f"[ENTREGAS] {summary}", flush=True)
    update_entregas_sync_status({
        "status": "completed",
        "message": summary,
        "total_records": len(rows),
        "total_api": total_api,
        "elapsed_seconds": elapsed,
    })
    return {"success": True, "manifest": manifest, "elapsed": elapsed}


def run_mobile_entregas_live_query(filters: dict, client: PcpApiClient = None) -> dict:
    """
    Executa consulta ao vivo na API Mobile Entregas:
    - filters.detailId -> GET /v1/delivery/{id} (detalhes completos + endereço + NF + eventos)
    - filters.carrierSearch -> GET /v1/carriers?companyName=...
    - filtros normais -> GET /v1/delivery (suporta múltiplos UUID / Pedido Gemco / Pedido Cliente + paginação até 500)
    """
    if client is None:
        client = PcpApiClient()
    client._get_mobile_token()

    # 1. Detalhe completo de um pedido
    if filters.get("detailId"):
        detail_id = str(filters["detailId"]).strip()
        data = client.get_mobile_json(f"/v1/delivery/{detail_id}", timeout=30, retries=2)
        detail_obj = (
            data["records"][0]
            if isinstance(data, dict) and isinstance(data.get("records"), list) and len(data["records"]) > 0
            else data
        )
        return {"success": True, "detail": detail_obj, "records": [], "totalRecords": 1, "queried_at": now_iso()}

    # 2. Autocomplete de transportadoras
    if filters.get("carrierSearch"):
        q = str(filters["carrierSearch"]).strip()
        data = client.get_mobile_json("/v1/carriers", {"companyName": q}, timeout=20, retries=2)
        recs = data.get("records") if isinstance(data, dict) else (data if isinstance(data, list) else [])
        return {"success": True, "carriers": recs or [], "records": [], "totalRecords": len(recs or []), "queried_at": now_iso()}

    # 3. Consulta na lista de pedidos (GET /v1/delivery)
    base_tuples = []
    single_keys = [
        "packing.list",
        "load.id",
        "carrier.id",
        "import.init",
        "import.end",
        "delivery.init",
        "delivery.end",
    ]
    for k in single_keys:
        val = filters.get(k)
        if val is not None and str(val).strip() != "":
            base_tuples.append((k, str(val).strip()))

    # Repeated params: modality & status.id
    for rep_key in ("modality", "status.id"):
        val = filters.get(rep_key)
        if isinstance(val, list):
            for item in val:
                if str(item).strip():
                    base_tuples.append((rep_key, str(item).strip()))
        elif val is not None and str(val).strip() != "":
            for item in re.split(r"[,;\s]+", str(val).strip()):
                if item.strip():
                    base_tuples.append((rep_key, item.strip()))

    # Multi-ID fields (order.uuid, backoffice.id, order.customer.id)
    multi_keys = ["order.uuid", "backoffice.id", "order.customer.id"]
    multi_target = None
    multi_ids = []
    for mk in multi_keys:
        val = filters.get(mk)
        if val is not None and str(val).strip() != "":
            ids = [x.strip() for x in re.split(r"[;,\s\n]+", str(val).strip()) if x.strip()]
            if ids:
                multi_target = mk
                multi_ids = ids[:50]
                break

    if multi_target and len(multi_ids) > 1:
        seen = {}
        def _fetch_one_id(one_id: str):
            p = list(base_tuples) + [(multi_target, one_id), ("limit", "50"), ("offset", "0")]
            d = client.get_mobile_json("/v1/delivery", p, timeout=30, retries=2)
            return d.get("records") or []

        with ThreadPoolExecutor(max_workers=6) as pool:
            for recs in pool.map(_fetch_one_id, multi_ids):
                for rec in recs:
                    norm = normalize_mobile_delivery(rec)
                    k = str(norm["id"] or norm["uuid"] or norm["pedido_gemco"])
                    if k:
                        seen[k] = norm
        rows = sorted(seen.values(), key=lambda x: (x.get("data_importacao") or "", x.get("id") or 0), reverse=True)
        return {"success": True, "totalRecords": len(rows), "records": rows, "queried_at": now_iso()}

    if multi_target and len(multi_ids) == 1:
        base_tuples.append((multi_target, multi_ids[0]))

    # Se nenhum filtro foi enviado, busca importações de hoje para evitar HTTP 400 (errorCode 20042)
    if not base_tuples:
        today_str = date.today().isoformat()
        base_tuples.extend([("import.init", today_str), ("import.end", today_str)])

    limit = min(int(filters.get("limit") or 50), 50)
    offset = int(filters.get("offset") or 0)
    max_pages = min(int(filters.get("maxPages") or 4), 10)  # padrão até 200 registros (4x50)

    first_params = list(base_tuples) + [("limit", str(limit)), ("offset", str(offset))]
    data = client.get_mobile_json("/v1/delivery", first_params, timeout=40, retries=2)
    meta = data.get("meta") or {}
    total_records = int(meta.get("totalRecords") or 0)
    recs_all = list(data.get("records") or [])

    if offset == 0 and max_pages > 1 and total_records > limit:
        extra_pages = min(max_pages, (total_records + limit - 1) // limit)
        def _fetch_extra(pg: int):
            p = list(base_tuples) + [("limit", str(limit)), ("offset", str(pg * limit))]
            d = client.get_mobile_json("/v1/delivery", p, timeout=35, retries=2)
            return d.get("records") or []

        with ThreadPoolExecutor(max_workers=4) as pool:
            for recs in pool.map(_fetch_extra, range(1, extra_pages)):
                recs_all.extend(recs)

    seen = {}
    for rec in recs_all:
        norm = normalize_mobile_delivery(rec)
        k = str(norm["id"] or norm["uuid"] or norm["pedido_gemco"])
        if k:
            seen[k] = norm
    rows = list(seen.values())
    return {
        "success": True,
        "totalRecords": total_records or len(rows),
        "records": rows,
        "queried_at": now_iso(),
    }


# =========================================================================
# SENTINELA MULTIUSUÁRIO PARA CONSULTAS AO VIVO + COMANDOS DO SITE
# =========================================================================

_LIVE_SENTINEL_STARTED = False
_LIVE_SENTINEL_LOCK = threading.Lock()
_PROCESSED_QUERY_IDS = set()
_SYNC_ACTIVE_FLAG = {"running": False, "carga_running": False, "entregas_running": False, "comandas_running": False}


def _format_comanda_status(raw_status: str, vehicle_pendence=0) -> str:
    st = str(raw_status or "").strip().upper()
    if st == "DESATIVADO":
        return "Veículo Liberado"
    if st == "ATIVO":
        return "Ag.Liberação (Pend.)" if int(vehicle_pendence or 0) == 1 else "Ag.Liberação"
    return str(raw_status or "").strip()


def sync_expedicao_comandas(days: int = 15, shared_client: PcpApiClient = None) -> dict:
    """
    Sincroniza Liberação de Comandas (sonohara-api-internal.magazineluiza.com.br)
    para o CD 994 e publica no Cloudflare R2 (pcp-comandas/).
    """
    t0 = time.time()
    days = max(1, min(60, int(days or 15)))
    now_local = datetime.now()
    dt_from = (now_local - timedelta(days=days)).strftime("%Y-%m-%d")
    dt_to = (now_local + timedelta(days=1)).strftime("%Y-%m-%d")

    client = shared_client or PcpApiClient()

    def _fetch_window(start_d: str, end_d: str):
        params = {
            "branch": BRANCH_ID,
            "operation": "ALL",
            "status": "ALL",
            "limit": 1000,
            "beginDate": f"{start_d}T00:00:00",
            "endDate": f"{end_d}T23:59:59",
        }
        last_err = None
        for attempt in range(3):
            if not client.jwt:
                client.authenticate()
            hdrs = {
                "authorization": client.jwt,
                "accept": "application/json, text/plain, */*",
                "origin": "https://expedicao.magazineluiza.com.br",
                "referer": "https://expedicao.magazineluiza.com.br/",
                "user-agent": "Mozilla/5.0",
            }
            try:
                resp = client.http.get(COMANDAS_API_URL, params=params, headers=hdrs, timeout=45, verify=False)
                if resp.status_code in (401, 403):
                    client.jwt = ""
                    client.authenticate()
                    continue
                if resp.status_code == 200:
                    try:
                        client._refresh_token_from_response(resp)
                    except Exception:
                        pass
                    data = resp.json() or {}
                    return data.get("records") or []
                last_err = f"HTTP {resp.status_code}: {resp.text[:160]}"
            except Exception as e:
                last_err = str(e)
            time.sleep(1.0)
        raise RuntimeError(f"Falha ao consultar Comandas ({start_d}..{end_d}): {last_err}")

    try:
        if not client.jwt:
            client.authenticate()
        # Divide em janelas de até 7 dias para nunca estourar o limite de 1000 registros por chamada da Sonohara
        raw_records = []
        cursor_dt = datetime.strptime(dt_from, "%Y-%m-%d")
        end_dt = datetime.strptime(dt_to, "%Y-%m-%d")
        while cursor_dt <= end_dt:
            chunk_end = min(end_dt, cursor_dt + timedelta(days=6))
            raw_records.extend(
                _fetch_window(cursor_dt.strftime("%Y-%m-%d"), chunk_end.strftime("%Y-%m-%d"))
            )
            cursor_dt = chunk_end + timedelta(days=1)
    except Exception as e:
        print(f"[COMANDAS ERRO] {e}", flush=True)
        _upsert_metric("pcp_comandas_sync_command", {"status": "error", "message": str(e), "updated_at": now_iso()})
        return {"success": False, "error": str(e)}

    # Indexa por idcarga mantendo a comanda mais recente (maior commandId)
    by_carga = {}
    for rec in raw_records:
        if not isinstance(rec, dict):
            continue
        raw_id = rec.get("idcarga")
        if raw_id is None or str(raw_id).strip() == "":
            continue
        id_carga = str(raw_id).strip().split(".")[0].lstrip("0") or str(raw_id).strip()
        cmd_id = int(rec.get("commandId") or 0)
        prev = by_carga.get(id_carga)
        if prev and int(prev.get("commandId") or 0) > cmd_id:
            continue
        st_raw = str(rec.get("status") or "").strip()
        vp = int(rec.get("vehiclePendence") or 0)
        by_carga[id_carga] = {
            "idcarga": id_carga,
            "commandId": cmd_id,
            "commandNumber": str(rec.get("commandNumber") or "").strip(),
            "commandDate": str(rec.get("commandDate") or "").strip(),
            "releaseOut": str(rec.get("releaseOut") or "").strip(),
            "status": st_raw,
            "statusLabel": _format_comanda_status(st_raw, vp),
            "vehiclePendence": vp,
            "carPlate": str(rec.get("carPlate") or "").strip(),
            "carrier": str(rec.get("carrier") or "").strip(),
            "driver": str(rec.get("driver") or "").strip(),
            "minutaId": str(rec.get("minutaId") or "").strip(),
        }

    records_list = list(by_carga.values())
    now_str = now_iso()
    manifest = {
        "updated_at": now_str,
        "branch": BRANCH_ID,
        "date_from": dt_from,
        "date_to": dt_to,
        "total_records": len(records_list),
        "raw_count": len(raw_records),
        "file": "comandas.json",
    }

    ok_data = upload_storage_json("comandas.json", {"records": records_list}, bucket_name=COMANDAS_STORAGE_BUCKET)
    ok_man = upload_storage_json("manifest.json", manifest, bucket_name=COMANDAS_STORAGE_BUCKET)
    elapsed = round(time.time() - t0, 1)

    if ok_data and ok_man:
        msg = f"Comandas atualizadas: {len(records_list):,} cargas ({dt_from}..{dt_to}) em {elapsed}s."
        print(f"[COMANDAS] {msg}", flush=True)
        _upsert_metric("pcp_comandas_sync_command", {"status": "completed", "message": msg, "total_records": len(records_list), "updated_at": now_str})
        return {"success": True, "total_records": len(records_list), "elapsed": elapsed}

    err = "Falha ao publicar Comandas no Storage/R2."
    print(f"[COMANDAS ERRO] {err}", flush=True)
    _upsert_metric("pcp_comandas_sync_command", {"status": "error", "message": err, "updated_at": now_str})
    return {"success": False, "error": err}


def _upsert_metric(cell_key: str, data_obj: dict):
    try:
        payload = {
            "cell_key": cell_key,
            "value": json.dumps(data_obj, ensure_ascii=False),
            "updated_at": now_iso(),
        }
        SUPA_SESSION.post(
            f"{SUPABASE_URL}/rest/v1/performance_metrics?on_conflict=cell_key",
            headers={**supa_headers(), "Prefer": "resolution=merge-duplicates"},
            json=payload,
            timeout=20,
            verify=False,
        )
    except Exception as e:
        print(f"[API PCP LIVE] Aviso ao gravar {cell_key}: {e}", flush=True)


def _delete_metric(cell_key: str):
    try:
        SUPA_SESSION.delete(
            f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.{urllib.parse.quote(cell_key, safe='')}",
            headers=supa_headers(None),
            timeout=15,
            verify=False,
        )
    except Exception:
        pass


class SandiegoClient:
    """Cliente autenticado da API San Diego (sandiego.magazineluiza.com.br/api)."""

    def __init__(self):
        self.session = _make_pooled_session(8)
        self._lock = threading.Lock()
        self._authenticated = False
        self._load_cached_session()

    def _load_cached_session(self):
        try:
            if not SANDIEGO_SESSION_FILE.exists():
                return
            data = json.loads(SANDIEGO_SESSION_FILE.read_text(encoding="utf-8"))
            saved_at = float(data.get("saved_at") or 0)
            token = data.get("sandiego_token") or ""
            user_cookie = data.get("sandiego_user") or ""
            # Reutiliza sessão em cache por até 6 horas
            if token and (time.time() - saved_at) < 21600:
                self.session.cookies.set("sandiego_token", token, domain="sandiego.magazineluiza.com.br", path="/")
                if user_cookie:
                    self.session.cookies.set("sandiego_user", user_cookie, domain="sandiego.magazineluiza.com.br", path="/")
                self._authenticated = True
        except Exception:
            pass

    def _save_cached_session(self):
        try:
            token = self.session.cookies.get("sandiego_token") or ""
            user_cookie = self.session.cookies.get("sandiego_user") or ""
            if token:
                SANDIEGO_SESSION_FILE.parent.mkdir(parents=True, exist_ok=True)
                SANDIEGO_SESSION_FILE.write_text(
                    json.dumps(
                        {
                            "sandiego_token": token,
                            "sandiego_user": user_cookie,
                            "saved_at": time.time(),
                        },
                        ensure_ascii=False,
                    ),
                    encoding="utf-8",
                )
        except Exception:
            pass

    def authenticate(self, force: bool = False):
        with self._lock:
            if self._authenticated and not force and self.session.cookies.get("sandiego_token"):
                return
            user = os.environ.get("MAGALU_SSO_USER", "").strip()
            pwd = os.environ.get("MAGALU_SSO_PASS", "").strip()
            if not user or not pwd:
                raise RuntimeError("Credenciais MAGALU_SSO_USER / MAGALU_SSO_PASS não configuradas no .env.")
            self.session.cookies.clear()
            r = self.session.post(
                f"{SANDIEGO_API_BASE}/login",
                json={"username": user, "password": pwd},
                timeout=20,
                verify=False,
            )
            if r.status_code not in (200, 201):
                raise RuntimeError(f"Falha no login San Diego (HTTP {r.status_code}): {r.text[:200]}")
            # Garante cookie sandiego_token mesmo se vier só no JSON
            if not self.session.cookies.get("sandiego_token"):
                try:
                    tok = (r.json() or {}).get("token") or ""
                    if tok:
                        self.session.cookies.set("sandiego_token", tok, domain="sandiego.magazineluiza.com.br", path="/")
                except Exception:
                    pass
            self._authenticated = True
            self._save_cached_session()

    def _get_orders(self, param_name: str, value: str, limit: int = 5):
        if not self._authenticated:
            self.authenticate()
        url = f"{SANDIEGO_API_BASE}/orders"
        params = {param_name: value, "limit": limit, "offset": 0}
        r = self.session.get(url, params=params, timeout=25, verify=False)
        if r.status_code == 401:
            self.authenticate(force=True)
            r = self.session.get(url, params=params, timeout=25, verify=False)
        if r.status_code == 404:
            return []
        if r.status_code != 200:
            raise RuntimeError(f"Erro API San Diego (HTTP {r.status_code}): {r.text[:250]}")
        data = r.json() or {}
        return data.get("records") or []

    def query_order(self, raw_query: str, search_type: str = "auto", limit: int = 5) -> dict:
        q = str(raw_query or "").strip()
        if not q:
            return {"success": False, "error": "Informe um número de Pacote, Pedido ou CPF.", "records": []}
        digits = re.sub(r"\D+", "", q)
        attempts = []
        if search_type == "suborder":
            attempts = [("suborders.id", q)]
        elif search_type == "order":
            attempts = [("id", q)]
        elif search_type == "cpf":
            attempts = [("customer.cpf", digits or q)]
        else:
            # Auto: detecta melhor ordem de busca
            if len(digits) >= 14:
                attempts = [("id", digits), ("suborders.id", digits)]
            elif len(digits) == 11:
                attempts = [("suborders.id", digits), ("customer.cpf", digits), ("id", digits)]
            else:
                attempts = [("suborders.id", digits or q), ("id", digits or q)]

        for param_name, val in attempts:
            recs = self._get_orders(param_name, val, limit=limit)
            if recs:
                return {
                    "success": True,
                    "query": q,
                    "matched_by": param_name,
                    "total": len(recs),
                    "records": recs,
                }

        return {
            "success": True,
            "query": q,
            "matched_by": None,
            "total": 0,
            "records": [],
        }


def _extract_compact_san_statuses(q: str, recs: list) -> list:
    out = []
    for rec in recs or []:
        oid = str(rec.get("id") or "")
        for sub in (rec.get("subOrders") or []):
            sid = str(sub.get("id") or "")
            timeline = ((sub.get("events") or {}).get("timeline") or [])
            public_events = [ev for ev in timeline if (ev.get("status") or "").lower() != "private"]
            last_pub = public_events[-1] if public_events else (timeline[-1] if timeline else {})
            last_ev_obj = sub.get("lastEvent")
            last_desc = (
                last_ev_obj if isinstance(last_ev_obj, str)
                else ((last_ev_obj or {}).get("description") if isinstance(last_ev_obj, dict) else "")
            ) or last_pub.get("description") or ((sub.get("status") or {}).get("description") or "")
            last_date = (
                (last_ev_obj.get("fullDate") or last_ev_obj.get("date")) if isinstance(last_ev_obj, dict) else ""
            ) or last_pub.get("fullDate") or last_pub.get("date") or ""
            delivered_at = str((((sub.get("shipping") or {}).get("deadline") or {}).get("deliveredAt")) or "").strip()
            has_finisher = any((ev.get("status") or "").lower() == "finisher" for ev in timeline)
            desc_low = str(last_desc or "").lower()
            is_delivered = bool(
                delivered_at
                or has_finisher
                or "foi entregue" in desc_low
                or "entregue!" in desc_low
                or "entregue ao cliente" in desc_low
            )
            out.append({
                "query": q,
                "order_id": oid,
                "suborder_id": sid,
                "delivered": is_delivered,
                "delivered_at": delivered_at,
                "last_event": str(last_desc or "").strip(),
                "last_event_date": str(last_date or "").strip(),
                "status_desc": str(((sub.get("status") or {}).get("description")) or "").strip(),
            })
    return out


def run_san_live_query(filters: dict, san_client: SandiegoClient = None) -> dict:
    """Executa consulta ao vivo na API San Diego (um ou vários Pacotes, Pedidos Cliente ou CPFs)."""
    client = san_client or SandiegoClient()
    search_type = str(filters.get("searchType") or "auto").strip().lower()
    limit = min(max(int(filters.get("limit") or 10), 1), 20)
    compact = bool(filters.get("compact"))

    raw_queries = filters.get("queries")
    query_list = []
    if isinstance(raw_queries, list):
        for item in raw_queries:
            s = str(item or "").strip()
            if s:
                query_list.append(s)
    if not query_list:
        raw_str = str(filters.get("query") or filters.get("id") or filters.get("packageId") or "").strip()
        if raw_str:
            query_list = [tok.strip() for tok in re.split(r"[\s,;|]+", raw_str) if tok.strip()]

    # Deduplica mantendo ordem (limite de 50 consultas simultâneas)
    seen_q = set()
    clean_queries = []
    for q in query_list:
        if q not in seen_q:
            seen_q.add(q)
            clean_queries.append(q)
        if len(clean_queries) >= 50:
            break

    if not clean_queries:
        return {"success": False, "error": "Informe ao menos um Pacote, Pedido ou CPF.", "records": [], "statuses": [], "queries": [], "not_found": []}

    # Consulta única: mantém comportamento direto
    if len(clean_queries) == 1:
        res = client.query_order(clean_queries[0], search_type=search_type, limit=limit)
        res["queries"] = clean_queries
        res["not_found"] = [] if res.get("records") else clean_queries
        if compact:
            res["statuses"] = _extract_compact_san_statuses(clean_queries[0], res.get("records") or [])
            res["records"] = []
        return res

    # Consulta múltipla em paralelo: autentica uma vez antes de disparar threads
    if not client._authenticated:
        client.authenticate()

    results_by_q = {}
    max_w = min(8 if compact else 6, len(clean_queries))
    with ThreadPoolExecutor(max_workers=max_w) as pool:
        futs = {pool.submit(client.query_order, q, search_type, limit): q for q in clean_queries}
        for fut in as_completed(futs):
            q = futs[fut]
            try:
                results_by_q[q] = fut.result()
            except Exception as exc:
                results_by_q[q] = {"success": False, "query": q, "error": str(exc), "records": []}

    merged_records = []
    merged_statuses = []
    seen_order_ids = set()
    not_found = []
    matched_types = set()

    for q in clean_queries:
        r = results_by_q.get(q) or {}
        recs = r.get("records") or []
        if not recs:
            not_found.append(q)
            continue
        if r.get("matched_by"):
            matched_types.add(r["matched_by"])
        if compact:
            merged_statuses.extend(_extract_compact_san_statuses(q, recs))
            continue
        for rec in recs:
            oid = str(rec.get("id") or rec.get("uuid") or "")
            if oid and oid in seen_order_ids:
                continue
            if oid:
                seen_order_ids.add(oid)
            merged_records.append(rec)

    return {
        "success": True,
        "query": ", ".join(clean_queries),
        "queries": clean_queries,
        "matched_by": ", ".join(sorted(matched_types)) if matched_types else None,
        "total": len(merged_statuses) if compact else len(merged_records),
        "records": merged_records,
        "statuses": merged_statuses,
        "not_found": not_found,
    }


class ApiPcpLeaderLock:
    """
    Trava distribuída de Líder via Supabase (performance_metrics) com Failover Automático (30s).
    Evita consultas duplicadas e conflitos quando sync_pcp_api.py está aberto em 2+ máquinas.
    """

    def __init__(self, lock_key: str = "sentinel_leader_api_pcp", lease_ttl: float = 30.0, heartbeat_interval: float = 10.0):
        self.lock_key = lock_key
        self.lease_ttl = lease_ttl
        self.heartbeat_interval = heartbeat_interval
        self.host = socket.gethostname()
        self.pid = os.getpid()
        self.instance_id = f"{self.host}_{self.pid}_{secrets.token_hex(3)}"
        self.is_leader = False
        self._lock = threading.Lock()
        self._last_check = 0.0
        self._last_standby_log = 0.0
        self._released = False

    def _read_lock(self):
        try:
            r = SUPA_SESSION.get(
                f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.{self.lock_key}&select=value",
                headers=supa_headers(None),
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
                        "updated_at": now_iso(),
                    },
                    ensure_ascii=False,
                ),
                "updated_at": now_iso(),
            }
            SUPA_SESSION.post(
                f"{SUPABASE_URL}/rest/v1/performance_metrics?on_conflict=cell_key",
                headers={**supa_headers(), "Prefer": "resolution=merge-duplicates"},
                json=payload,
                timeout=8,
                verify=False,
            )
            return True
        except Exception:
            return False

    def check_or_renew(self, force: bool = False) -> bool:
        with self._lock:
            now = time.time()
            if not force and (now - self._last_check) < self.heartbeat_interval:
                return self.is_leader
            self._last_check = now

            cur = self._read_lock()
            cur_id = str((cur or {}).get("leader_id") or "")
            cur_host = str((cur or {}).get("host") or "desconhecido")
            cur_ts = float((cur or {}).get("heartbeat_ts") or 0.0)
            age = max(0.0, now - cur_ts) if cur_ts > 0 else 999999.0

            if not cur_id or cur_id == self.instance_id or age > self.lease_ttl:
                was_leader = self.is_leader
                if self._write_lock(now):
                    if not was_leader:
                        time.sleep(1.5)
                        verify = self._read_lock()
                        if str((verify or {}).get("leader_id") or "") != self.instance_id:
                            self.is_leader = False
                            other_host = str((verify or {}).get("host") or cur_host)
                            print(f"[API PCP RESERVA] Outra máquina ({other_host}) assumiu como LÍDER. Mantendo em reserva.", flush=True)
                            return False
                        self.is_leader = True
                        print(f"\n[API PCP LÍDER ATIVO] Esta máquina ({self.host} | PID {self.pid}) assumiu como LÍDER! Atendendo consultas e sincronizações.\n", flush=True)
                    else:
                        self.is_leader = True
                    return True
                return self.is_leader

            if self.is_leader:
                print(f"\n[API PCP RESERVA] Liderança transferida para {cur_host}. Entrando em modo standby...\n", flush=True)
            self.is_leader = False
            if (now - self._last_standby_log) >= 120.0 or self._last_standby_log == 0.0:
                self._last_standby_log = now
                print(
                    f"[API PCP RESERVA] Líder ativo: {cur_host} (heartbeat há {int(age)}s). "
                    f"Esta máquina ({self.host}) assumirá automaticamente se o líder ficar offline >{int(self.lease_ttl)}s.",
                    flush=True,
                )
            return False

    def release(self):
        with self._lock:
            if self._released or not self.is_leader:
                return
            self._released = True
            try:
                self._write_lock(0.0)
                print(f"[API PCP LÍDER] Trava liberada por {self.host}. Máquina reserva pode assumir imediatamente.", flush=True)
            except Exception:
                pass


API_PCP_LEADER = ApiPcpLeaderLock("sentinel_leader_api_pcp", lease_ttl=30.0, heartbeat_interval=10.0)
atexit.register(API_PCP_LEADER.release)


def _cleanup_old_live_queries():
    """Remove chaves temporárias pcp_api_qreq_*/qres_*, pcp_carga_qreq_*/qres_*, pcp_entregas_qreq_*/qres_* e pcp_san_qreq_*/qres_* com mais de 5 minutos."""
    try:
        cutoff = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
        for prefix in (
            "pcp_api_qreq_", "pcp_api_qres_",
            "pcp_carga_qreq_", "pcp_carga_qres_",
            "pcp_entregas_qreq_", "pcp_entregas_qres_",
            "pcp_san_qreq_", "pcp_san_qres_",
        ):
            SUPA_SESSION.delete(
                f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=like.{prefix}*&updated_at=lt.{urllib.parse.quote(cutoff, safe='')}",
                headers=supa_headers(None),
                timeout=15,
                verify=False,
            )
    except Exception:
        pass


def start_live_query_listener(shared_client: PcpApiClient = None):
    """
    Inicia uma thread daemon que escuta continuamente requisições de 'Buscar na API ao Vivo'
    de QUALQUER usuário do site (chaves pcp_api_qreq_<id> + legado pcp_api_query_command).
    Funciona em paralelo mesmo durante uma sincronização de 90 dias!
    """
    global _LIVE_SENTINEL_STARTED
    with _LIVE_SENTINEL_LOCK:
        if _LIVE_SENTINEL_STARTED:
            return
        _LIVE_SENTINEL_STARTED = True

    client = shared_client or PcpApiClient()
    san_client = SandiegoClient()
    query_pool = ThreadPoolExecutor(max_workers=6)

    def _handle_one_query(req_key: str, cmd: dict, is_legacy: bool = False, mode: str = "orders"):
        req_id = str(cmd.get("request_id") or "").strip()
        if not req_id:
            return
        if mode == "carga":
            res_key = f"pcp_carga_qres_{req_id}"
            tag = "CARGA LIVE"
        elif mode == "entregas":
            res_key = f"pcp_entregas_qres_{req_id}"
            tag = "ENTREGAS LIVE"
        elif mode == "san":
            res_key = f"pcp_san_qres_{req_id}"
            tag = "SAN DIEGO LIVE"
        else:
            res_key = "pcp_api_query_result" if is_legacy else f"pcp_api_qres_{req_id}"
            tag = "API PCP LIVE"
        t_q = time.time()
        try:
            filters = cmd.get("filters") or {}
            print(f"[{tag}] Atendendo consulta {req_id} ({filters})...", flush=True)
            if mode == "carga":
                res = run_carga_live_query(filters, client=client)
            elif mode == "entregas":
                res = run_mobile_entregas_live_query(filters, client=client)
            elif mode == "san":
                res = run_san_live_query(filters, san_client=san_client)
            else:
                res = run_live_query(filters, client=client)
            res["request_id"] = req_id
            res["status"] = "completed"
            _upsert_metric(res_key, res)
            print(
                f"[{tag}] Consulta {req_id} OK: {len(res.get('records', []))} registro(s) em {time.time()-t_q:.2f}s!",
                flush=True,
            )
        except Exception as e:
            print(f"[{tag}] ERRO consulta {req_id}: {e}", flush=True)
            _upsert_metric(res_key, {
                "request_id": req_id,
                "status": "error",
                "error": str(e),
                "records": [],
            })
        finally:
            if not is_legacy:
                _delete_metric(req_key)

    def _loop():
        print("[API PCP LIVE] Sentinela multiusuário ativo (com Trava de Líder / Failover 30s)!", flush=True)
        last_cleanup = time.time()
        while True:
            try:
                if not API_PCP_LEADER.check_or_renew():
                    time.sleep(2.5)
                    continue
                # 1. Busca todas as requisições pendentes multiusuário (pcp_api_qreq_*)
                r = SUPA_SESSION.get(
                    f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=like.pcp_api_qreq_*&select=cell_key,value",
                    headers=supa_headers(None),
                    timeout=10,
                    verify=False,
                )
                if r.status_code == 200:
                    for row in (r.json() or []):
                        ck = row.get("cell_key") or ""
                        val = row.get("value")
                        if not val:
                            continue
                        cmd = json.loads(val) if isinstance(val, str) else val
                        if not isinstance(cmd, dict) or cmd.get("status") != "requested":
                            continue
                        req_id = str(cmd.get("request_id") or "")
                        if req_id and req_id not in _PROCESSED_QUERY_IDS:
                            _PROCESSED_QUERY_IDS.add(req_id)
                            query_pool.submit(_handle_one_query, ck, cmd, False, "orders")

                # 1b. Busca todas as requisições pendentes de Controle de Carga (pcp_carga_qreq_*)
                r_c = SUPA_SESSION.get(
                    f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=like.pcp_carga_qreq_*&select=cell_key,value",
                    headers=supa_headers(None),
                    timeout=10,
                    verify=False,
                )
                if r_c.status_code == 200:
                    for row in (r_c.json() or []):
                        ck = row.get("cell_key") or ""
                        val = row.get("value")
                        if not val:
                            continue
                        cmd = json.loads(val) if isinstance(val, str) else val
                        if not isinstance(cmd, dict) or cmd.get("status") != "requested":
                            continue
                        req_id = str(cmd.get("request_id") or "")
                        if req_id and req_id not in _PROCESSED_QUERY_IDS:
                            _PROCESSED_QUERY_IDS.add(req_id)
                            query_pool.submit(_handle_one_query, ck, cmd, False, "carga")

                # 1c. Busca todas as requisições pendentes de Mobile Entregas (pcp_entregas_qreq_*)
                r_e = SUPA_SESSION.get(
                    f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=like.pcp_entregas_qreq_*&select=cell_key,value",
                    headers=supa_headers(None),
                    timeout=10,
                    verify=False,
                )
                if r_e.status_code == 200:
                    for row in (r_e.json() or []):
                        ck = row.get("cell_key") or ""
                        val = row.get("value")
                        if not val:
                            continue
                        cmd = json.loads(val) if isinstance(val, str) else val
                        if not isinstance(cmd, dict) or cmd.get("status") != "requested":
                            continue
                        req_id = str(cmd.get("request_id") or "")
                        if req_id and req_id not in _PROCESSED_QUERY_IDS:
                            _PROCESSED_QUERY_IDS.add(req_id)
                            query_pool.submit(_handle_one_query, ck, cmd, False, "entregas")

                # 1d. Busca todas as requisições pendentes do San Diego (pcp_san_qreq_*)
                r_s = SUPA_SESSION.get(
                    f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=like.pcp_san_qreq_*&select=cell_key,value",
                    headers=supa_headers(None),
                    timeout=10,
                    verify=False,
                )
                if r_s.status_code == 200:
                    for row in (r_s.json() or []):
                        ck = row.get("cell_key") or ""
                        val = row.get("value")
                        if not val:
                            continue
                        cmd = json.loads(val) if isinstance(val, str) else val
                        if not isinstance(cmd, dict) or cmd.get("status") != "requested":
                            continue
                        req_id = str(cmd.get("request_id") or "")
                        if req_id and req_id not in _PROCESSED_QUERY_IDS:
                            _PROCESSED_QUERY_IDS.add(req_id)
                            query_pool.submit(_handle_one_query, ck, cmd, False, "san")

                # 2. Compatibilidade com canal legado (pcp_api_query_command)
                r_leg = SUPA_SESSION.get(
                    f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.pcp_api_query_command&select=value",
                    headers=supa_headers(None),
                    timeout=10,
                    verify=False,
                )
                if r_leg.status_code == 200:
                    rows_leg = r_leg.json() or []
                    if rows_leg and rows_leg[0].get("value"):
                        cmd = json.loads(rows_leg[0]["value"]) if isinstance(rows_leg[0]["value"], str) else rows_leg[0]["value"]
                        if isinstance(cmd, dict) and cmd.get("status") == "requested":
                            req_id = str(cmd.get("request_id") or "")
                            if req_id and req_id not in _PROCESSED_QUERY_IDS:
                                _PROCESSED_QUERY_IDS.add(req_id)
                                query_pool.submit(_handle_one_query, "pcp_api_query_command", cmd, True)

                # Limpeza periódica a cada 3 minutos
                if time.time() - last_cleanup > 180:
                    last_cleanup = time.time()
                    _cleanup_old_live_queries()
                    if len(_PROCESSED_QUERY_IDS) > 1000:
                        _PROCESSED_QUERY_IDS.clear()
            except Exception as e:
                print(f"[API PCP LIVE AVISO] {e}", flush=True)
            time.sleep(1.2)

    t = threading.Thread(target=_loop, daemon=True)
    t.start()


def run_sentinel_forever(shared_client: PcpApiClient = None):
    """
    Mantém o sync_pcp_api.py vivo no servidor ouvindo continuamente:
    - Consultas ao vivo de qualquer usuário (pcp_api_qreq_*)
    - Botões 'Atualizar Agora (~30s)' e 'Sincronizar 90 dias' (pcp_api_sync_command)
    """
    client = shared_client or PcpApiClient()
    if not client.jwt:
        client.authenticate()
    start_live_query_listener(client)

    print("\n" + "=" * 70, flush=True)
    print("MODO SENTINELA API PCP ATIVO (FAILOVER AUTOMÁTICO 30s — CD-994)", flush=True)
    print(f"  - Máquina: {API_PCP_LEADER.host} (PID {API_PCP_LEADER.pid}) | Trava: sentinel_leader_api_pcp", flush=True)
    print("  - 'Buscar na API ao Vivo' (API PCP, Cargas, Entregas, SAN — multiusuário)", flush=True)
    print("  - 'Atualizar Agora (~30s)' e 'Sincronizar 90 dias'", flush=True)
    print("Mantenha esta janela aberta/minimizada no servidor. Ctrl+C para sair.", flush=True)
    print("=" * 70 + "\n", flush=True)

    last_sync_req = ""
    last_carga_sync_req = ""
    last_entregas_sync_req = ""
    last_comandas_sync_req = ""
    last_comandas_auto_run = 0.0
    while True:
        try:
            if not API_PCP_LEADER.check_or_renew():
                time.sleep(3.0)
                continue
            r = SUPA_SESSION.get(
                f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.pcp_api_sync_command&select=value",
                headers=supa_headers(None),
                timeout=10,
                verify=False,
            )
            if r.status_code == 200:
                rows = r.json() or []
                if rows and rows[0].get("value"):
                    cmd = json.loads(rows[0]["value"]) if isinstance(rows[0]["value"], str) else rows[0]["value"]
                    if isinstance(cmd, dict) and cmd.get("status") == "requested":
                        req_at = str(cmd.get("requested_at") or "")
                        if req_at and req_at != last_sync_req and not _SYNC_ACTIVE_FLAG["running"]:
                            last_sync_req = req_at
                            days_arg = int(cmd.get("days") or 90)
                            force_arg = bool(cmd.get("force"))
                            fast_arg = bool(cmd.get("fast"))
                            print(f"\n[API PCP] Comando recebido do site ({req_at}): days={days_arg}, fast={fast_arg}, force={force_arg}", flush=True)

                            def _bg_sync(d=days_arg, f=force_arg, fa=fast_arg):
                                _SYNC_ACTIVE_FLAG["running"] = True
                                try:
                                    sync_pcp_api_orders(days=d, force=f, fast_only=fa)
                                finally:
                                    _SYNC_ACTIVE_FLAG["running"] = False

                            threading.Thread(target=_bg_sync, daemon=True).start()

            # Canal Controle de Carga (pcp_carga_sync_command)
            r_carga = SUPA_SESSION.get(
                f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.pcp_carga_sync_command&select=value",
                headers=supa_headers(None),
                timeout=10,
                verify=False,
            )
            if r_carga.status_code == 200:
                rows_c = r_carga.json() or []
                if rows_c and rows_c[0].get("value"):
                    cmd_c = json.loads(rows_c[0]["value"]) if isinstance(rows_c[0]["value"], str) else rows_c[0]["value"]
                    if isinstance(cmd_c, dict) and cmd_c.get("status") == "requested":
                        req_at_c = str(cmd_c.get("requested_at") or "")
                        if req_at_c and req_at_c != last_carga_sync_req and not _SYNC_ACTIVE_FLAG["carga_running"]:
                            last_carga_sync_req = req_at_c
                            days_c = int(cmd_c.get("days") or 90)
                            force_c = bool(cmd_c.get("force"))
                            print(f"\n[CARGA] Comando recebido do site ({req_at_c}): days={days_c}, force={force_c}", flush=True)

                            def _bg_carga_sync(d=days_c, f=force_c):
                                _SYNC_ACTIVE_FLAG["carga_running"] = True
                                try:
                                    sync_controle_carga(days=d, force=f)
                                finally:
                                    _SYNC_ACTIVE_FLAG["carga_running"] = False

                            threading.Thread(target=_bg_carga_sync, daemon=True).start()

            # Canal Mobile Entregas (pcp_entregas_sync_command)
            r_ent = SUPA_SESSION.get(
                f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.pcp_entregas_sync_command&select=value",
                headers=supa_headers(None),
                timeout=10,
                verify=False,
            )
            if r_ent.status_code == 200:
                rows_e = r_ent.json() or []
                if rows_e and rows_e[0].get("value"):
                    cmd_e = json.loads(rows_e[0]["value"]) if isinstance(rows_e[0]["value"], str) else rows_e[0]["value"]
                    if isinstance(cmd_e, dict) and cmd_e.get("status") == "requested":
                        req_at_e = str(cmd_e.get("requested_at") or "")
                        if req_at_e and req_at_e != last_entregas_sync_req and not _SYNC_ACTIVE_FLAG["entregas_running"]:
                            last_entregas_sync_req = req_at_e
                            days_e = int(cmd_e.get("days") or 2)
                            print(f"\n[ENTREGAS] Comando recebido do site ({req_at_e}): days={days_e}", flush=True)

                            def _bg_entregas_sync(d=days_e):
                                _SYNC_ACTIVE_FLAG["entregas_running"] = True
                                try:
                                    sync_mobile_entregas(days=d)
                                finally:
                                    _SYNC_ACTIVE_FLAG["entregas_running"] = False

                            threading.Thread(target=_bg_entregas_sync, daemon=True).start()

            # Canal Comandas Expedição (pcp_comandas_sync_command) + Auto-sync leve a cada 2 minutos
            r_com = SUPA_SESSION.get(
                f"{SUPABASE_URL}/rest/v1/performance_metrics?cell_key=eq.pcp_comandas_sync_command&select=value",
                headers=supa_headers(None),
                timeout=10,
                verify=False,
            )
            if r_com.status_code == 200:
                rows_cm = r_com.json() or []
                if rows_cm and rows_cm[0].get("value"):
                    cmd_cm = json.loads(rows_cm[0]["value"]) if isinstance(rows_cm[0]["value"], str) else rows_cm[0]["value"]
                    if isinstance(cmd_cm, dict) and cmd_cm.get("status") == "requested":
                        req_at_cm = str(cmd_cm.get("requested_at") or "")
                        if req_at_cm and req_at_cm != last_comandas_sync_req and not _SYNC_ACTIVE_FLAG["comandas_running"]:
                            last_comandas_sync_req = req_at_cm
                            days_cm = int(cmd_cm.get("days") or 15)
                            last_comandas_auto_run = time.time()
                            print(f"\n[COMANDAS] Comando recebido do site ({req_at_cm}): days={days_cm}", flush=True)

                            def _bg_comandas_sync(d=days_cm):
                                _SYNC_ACTIVE_FLAG["comandas_running"] = True
                                try:
                                    sync_expedicao_comandas(days=d, shared_client=client)
                                except Exception as ex_cm:
                                    print(f"[COMANDAS ERRO THREAD] {ex_cm}", flush=True)
                                    _upsert_metric("pcp_comandas_sync_command", {"status": "error", "message": str(ex_cm), "updated_at": now_iso()})
                                finally:
                                    _SYNC_ACTIVE_FLAG["comandas_running"] = False

                            threading.Thread(target=_bg_comandas_sync, daemon=True).start()

            now_cm = time.time()
            if (now_cm - last_comandas_auto_run) >= 120.0 and not _SYNC_ACTIVE_FLAG["comandas_running"]:
                last_comandas_auto_run = now_cm

                def _bg_comandas_auto():
                    _SYNC_ACTIVE_FLAG["comandas_running"] = True
                    try:
                        sync_expedicao_comandas(days=15, shared_client=client)
                    except Exception as ex_cm:
                        print(f"[COMANDAS AUTO ERRO THREAD] {ex_cm}", flush=True)
                        _upsert_metric("pcp_comandas_sync_command", {"status": "error", "message": str(ex_cm), "updated_at": now_iso()})
                    finally:
                        _SYNC_ACTIVE_FLAG["comandas_running"] = False

                threading.Thread(target=_bg_comandas_auto, daemon=True).start()
        except Exception as e:
            print(f"[API PCP SENTINELA AVISO] {e}", flush=True)
        time.sleep(2.0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Sincronizador API PCP Magalu -> Supabase")
    parser.add_argument("--days", type=int, default=90, help="Janela em dias (padrão: 90)")
    parser.add_argument("--force", action="store_true", help="Ignora cache diário local e baixa tudo novamente")
    parser.add_argument("--recent", type=int, default=4, help="Quantos dias recentes sempre re-consultar (padrão: 4)")
    parser.add_argument("--workers", type=int, default=2, help="Dias em paralelo (padrão: 2)")
    parser.add_argument("--fast", action="store_true", help="Roda apenas a Fase 1 ultrarrápida (todos ativos + carteira + cache)")
    parser.add_argument("--once", action="store_true", help="Executa a sincronização uma vez e encerra (sem modo sentinela)")
    parser.add_argument("--watch", action="store_true", help="Entra direto no modo sentinela sem sincronização inicial")
    parser.add_argument("--live-query", type=str, default="", help="JSON com filtros para consulta ao vivo de pedidos")
    parser.add_argument("--cargas", action="store_true", help="Sincroniza o relatório Controle de Carga (pcp-controle-carga)")
    parser.add_argument("--cargas-live-query", type=str, default="", help="JSON com filtros para consulta ao vivo de Controle de Carga")
    parser.add_argument("--entregas", action="store_true", help="Sincroniza snapshot recente do Mobile Entregas (pcp-mobile-entregas)")
    parser.add_argument("--comandas", action="store_true", help="Sincroniza Liberação de Comandas da Expedição (pcp-comandas)")
    parser.add_argument("--entregas-live-query", type=str, default="", help="JSON com filtros para consulta ao vivo do Mobile Entregas")
    parser.add_argument("--san-live-query", type=str, default="", help="JSON com filtros para consulta ao vivo no San Diego")
    args = parser.parse_args()

    try:
        if args.live_query:
            res = run_live_query(json.loads(args.live_query))
            print(json.dumps(res, ensure_ascii=False))
        elif args.cargas_live_query:
            res = run_carga_live_query(json.loads(args.cargas_live_query))
            print(json.dumps(res, ensure_ascii=False))
        elif args.entregas_live_query:
            res = run_mobile_entregas_live_query(json.loads(args.entregas_live_query))
            print(json.dumps(res, ensure_ascii=False))
        elif args.san_live_query:
            res = run_san_live_query(json.loads(args.san_live_query))
            print(json.dumps(res, ensure_ascii=False))
        elif args.cargas:
            res = sync_controle_carga(days=args.days, force=args.force)
            if args.once:
                if not res.get("success"):
                    sys.exit(1)
            else:
                run_sentinel_forever()
        elif args.entregas:
            res = sync_mobile_entregas(days=min(args.days, 7))
            if args.once:
                if not res.get("success"):
                    sys.exit(1)
            else:
                run_sentinel_forever()
        elif args.comandas:
            res = sync_expedicao_comandas(days=min(args.days, 15))
            if args.once:
                if not res.get("success"):
                    sys.exit(1)
            else:
                run_sentinel_forever()
        elif args.watch:
            run_sentinel_forever()
        else:
            if args.once:
                res = sync_pcp_api_orders(
                    days=args.days,
                    force=args.force,
                    refresh_recent_days=args.recent,
                    max_day_workers=args.workers,
                    fast_only=args.fast,
                )
                if not res.get("success"):
                    sys.exit(1)
            else:
                # Só faz sincronização inicial se assumir como LÍDER (se outra máquina já for líder, entra direto em RESERVA/STANDBY)
                if API_PCP_LEADER.check_or_renew(force=True):
                    sync_pcp_api_orders(
                        days=args.days,
                        force=args.force,
                        refresh_recent_days=args.recent,
                        max_day_workers=args.workers,
                        fast_only=args.fast,
                    )
                else:
                    print("[API PCP RESERVA] Outra máquina já é LÍDER. Pulando sincronização inicial e entrando em modo reserva...", flush=True)
                run_sentinel_forever()
    except KeyboardInterrupt:
        print("\n[API PCP] Encerrado pelo usuário.", flush=True)
        API_PCP_LEADER.release()
    except Exception as exc:
        print(f"\n[ERRO CRÍTICO API PCP] {exc}", flush=True)
        is_cli_mode = bool(args.once or args.live_query or args.cargas_live_query or args.entregas_live_query or args.san_live_query)
        if not is_cli_mode and sys.stdin and sys.stdin.isatty():
            if "inválid" in str(exc).lower() or "credenciais" in str(exc).lower():
                try:
                    resp = input("\nDeseja atualizar usuário/senha no .env agora? (s/N): ").strip().lower()
                    if resp == "s":
                        import getpass
                        u = input("Usuário SSO Magalu [joh_gomes]: ").strip() or "joh_gomes"
                        p = getpass.getpass("Nova senha SSO Magalu (não aparece ao digitar): ").strip()
                        if u and p:
                            saved = save_sso_credentials_to_local_env(u, p)
                            print(f"[API PCP] Credenciais atualizadas em: {saved}. Abra o script novamente.", flush=True)
                except Exception:
                    pass
            try:
                input("\nPressione ENTER para fechar esta janela...")
            except Exception:
                pass
        sys.exit(1)
