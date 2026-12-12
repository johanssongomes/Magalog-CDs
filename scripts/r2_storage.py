"""
Zero-dependency Cloudflare R2 (S3 SigV4) uploader for Python sync scripts.
Reads credentials from environment variables or local .env file:
  R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
"""
import os
import json
import hmac
import hashlib
import datetime
from pathlib import Path
import requests
import urllib3

urllib3.disable_warnings()


def _load_local_env():
    here = Path(__file__).resolve().parent
    for cand in (here.parent / ".env", here / ".env", Path.cwd() / ".env"):
        if cand.exists():
            try:
                for line in cand.read_text(encoding="utf-8", errors="ignore").splitlines():
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip()
                    v = v.strip().strip('"').strip("'")
                    if k and k not in os.environ:
                        os.environ[k] = v
            except Exception:
                pass


_load_local_env()


def is_r2_configured() -> bool:
    return bool(
        os.environ.get("R2_ACCOUNT_ID")
        and os.environ.get("R2_ACCESS_KEY_ID")
        and os.environ.get("R2_SECRET_ACCESS_KEY")
    )


def upload_bytes_to_r2(object_key: str, data: bytes, content_type: str = "application/json", timeout: int = 60) -> bool:
    """
    Uploads bytes to Cloudflare R2 at key `<object_key>` (e.g. 'ns-base/manifest.json').
    Returns True on HTTP 200/201, False if R2 is not configured or upload fails.
    """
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

    canonical_req = "\n".join([
        "PUT",
        path,
        "",
        canonical_headers,
        signed_headers,
        payload_hash,
    ])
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
    sig = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    auth = f"AWS4-HMAC-SHA256 Credential={access_key}/{cred_scope}, SignedHeaders={signed_headers}, Signature={sig}"
    url = f"https://{host}{path}"
    resp = requests.put(
        url,
        data=data,
        timeout=timeout,
        verify=False,
        headers={
            "Content-Type": content_type,
            "x-amz-content-sha256": payload_hash,
            "x-amz-date": amz_date,
            "Authorization": auth,
        },
    )
    if resp.status_code not in (200, 201, 204):
        raise RuntimeError(f"R2 HTTP {resp.status_code}: {resp.text[:200]}")
    return True


def upload_json_to_r2(object_key: str, payload, timeout: int = 60) -> bool:
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return upload_bytes_to_r2(object_key, raw, content_type="application/json", timeout=timeout)
