"""Supabase Storage helper for circular PDFs (zero local disk writes when SUPABASE_URL is set)."""
from urllib.parse import quote

import httpx

import config

SUPABASE_PREFIX = "supabase://"


def is_supabase_storage_enabled() -> bool:
    return bool(config.SUPABASE_URL)


def _headers() -> dict[str, str]:
    key = config.SUPABASE_SECRET_KEY
    if not key:
        raise RuntimeError("SUPABASE_SECRET_KEY is required in .env to store PDFs in Supabase Storage.")
    return {"apikey": key, "Authorization": f"Bearer {key}"}


def _ensure_bucket(bucket: str) -> None:
    res = httpx.post(
        f"{config.SUPABASE_URL}/storage/v1/bucket",
        headers={**_headers(), "Content-Type": "application/json"},
        json={"id": bucket, "name": bucket, "public": False},
        timeout=15.0,
    )
    if res.status_code not in (200, 201, 409):
        raise RuntimeError(f"Could not create Supabase Storage bucket '{bucket}': {res.status_code} {res.text}")


def _split_uri(uri: str) -> tuple[str, str]:
    rest = uri[len(SUPABASE_PREFIX):]
    bucket, _, key = rest.partition("/")
    return bucket, key


def upload_pdf(object_key: str, data: bytes) -> str:
    """Upload PDF bytes to Supabase Storage and return its supabase://<bucket>/<key> URI."""
    bucket = config.SUPABASE_STORAGE_BUCKET
    encoded_key = quote(object_key, safe="/")
    url = f"{config.SUPABASE_URL}/storage/v1/object/{bucket}/{encoded_key}"
    headers = {**_headers(), "Content-Type": "application/pdf", "x-upsert": "true"}

    res = httpx.post(url, headers=headers, content=data, timeout=60.0)
    # Supabase reports a missing bucket as HTTP 400 with statusCode 404 in the body (older versions: a real 404).
    if res.status_code in (400, 404) and "Bucket not found" in res.text:
        _ensure_bucket(bucket)
        res = httpx.post(url, headers=headers, content=data, timeout=60.0)
    if res.status_code not in (200, 201):
        raise RuntimeError(f"Supabase Storage upload failed: {res.status_code} {res.text}")
    return f"{SUPABASE_PREFIX}{bucket}/{object_key}"


def download_pdf(uri: str) -> bytes | None:
    """Download PDF bytes from a supabase://<bucket>/<key> URI, or None if missing."""
    bucket, key = _split_uri(uri)
    encoded_key = quote(key, safe="/")
    res = httpx.get(
        f"{config.SUPABASE_URL}/storage/v1/object/{bucket}/{encoded_key}",
        headers=_headers(),
        timeout=60.0,
    )
    if res.status_code == 404:
        return None
    if res.status_code != 200:
        raise RuntimeError(f"Supabase Storage download failed: {res.status_code} {res.text}")
    return res.content


def delete_pdf(uri: str) -> None:
    """Delete a PDF object from Supabase Storage (no-op if already missing)."""
    bucket, key = _split_uri(uri)
    encoded_key = quote(key, safe="/")
    res = httpx.delete(
        f"{config.SUPABASE_URL}/storage/v1/object/{bucket}/{encoded_key}",
        headers=_headers(),
        timeout=30.0,
    )
    if res.status_code not in (200, 204, 404):
        raise RuntimeError(f"Supabase Storage delete failed: {res.status_code} {res.text}")
