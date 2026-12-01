"""Sign-in: scrypt password hashes, HMAC-signed bearer tokens, role from the verified token.

Stdlib only. A token is `base64url(payload).base64url(hmac_sha256(payload))`, payload = {uid, exp}.
The role is NOT read from the token: every request reloads the user, so a role change or a disabled
account takes effect immediately.
"""
import base64
import hashlib
import hmac
import json
import secrets
import time

from sqlalchemy import select
from sqlalchemy.orm import Session

import config
from models import User

ROLES = ("officer", "control_owner", "head_of_compliance")

SEED_USERS = [
    ("officer@reglens.local", "Priya Nair", "officer"),
    ("owner@reglens.local", "Rohan Mehta", "control_owner"),
    ("head@reglens.local", "Anita Rao", "head_of_compliance"),
]

_N, _R, _P = 2 ** 14, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P)
    return f"scrypt${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_hex, dk_hex = stored.split("$")
        if scheme != "scrypt":
            return False
        dk = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt_hex), n=_N, r=_R, p=_P)
        return hmac.compare_digest(dk, bytes.fromhex(dk_hex))
    except (ValueError, TypeError):
        return False


# Computed once so a wrong email costs the same as a wrong password (no account enumeration by timing).
_DUMMY_HASH = hash_password(secrets.token_hex(8))


def _secret() -> bytes:
    if config.AUTH_SECRET:
        return config.AUTH_SECRET.encode()
    f = config.DATA_DIR / ".auth_secret"
    if not f.exists():
        f.write_text(secrets.token_hex(32))
    return f.read_text().strip().encode()


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def make_token(user: User) -> str:
    payload = _b64(json.dumps({"uid": user.id, "exp": int(time.time() + config.AUTH_TOKEN_TTL_H * 3600)}).encode())
    sig = _b64(hmac.new(_secret(), payload.encode(), hashlib.sha256).digest())
    return f"{payload}.{sig}"


def read_token(token: str) -> int | None:
    """User id from a valid, unexpired token; None otherwise."""
    try:
        payload, sig = token.split(".")
        good = _b64(hmac.new(_secret(), payload.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, good):
            return None
        data = json.loads(_unb64(payload))
        return int(data["uid"]) if data["exp"] > time.time() else None
    except (ValueError, KeyError, TypeError):
        return None


_jwk_client = None
_token_cache: dict[str, tuple[dict, float]] = {}


def _verify_supabase_via_api(token: str) -> dict | None:
    """Fallback token verification via Supabase /auth/v1/user when PyJWT is unavailable."""
    now = time.time()
    cached = _token_cache.get(token)
    if cached and cached[1] > now:
        return cached[0]
    if not config.SUPABASE_PUBLISHABLE_KEY:
        return None
    try:
        import httpx
        res = httpx.get(
            f"{config.SUPABASE_URL}/auth/v1/user",
            headers={"Authorization": f"Bearer {token}", "apikey": config.SUPABASE_PUBLISHABLE_KEY},
            timeout=5.0,
        )
        if res.status_code != 200:
            return None
        data = res.json()
        claims = {
            "sub": data.get("id", ""),
            "email": data.get("email", ""),
            "user_metadata": data.get("user_metadata") or {},
        }
        _token_cache[token] = (claims, now + 60.0)
        return claims
    except Exception:
        return None


def _verify_supabase_jwt(token: str) -> dict | None:
    """Verify a Supabase Auth JWT via HS256/JWKS (PyJWT) or /auth/v1/user fallback."""
    global _jwk_client
    try:
        import jwt
        header = jwt.get_unverified_header(token)
        alg = header.get("alg", "")
        if alg == "HS256" and config.SUPABASE_JWT_SECRET:
            return jwt.decode(
                token,
                config.SUPABASE_JWT_SECRET,
                algorithms=["HS256"],
                audience="authenticated",
            )
        if _jwk_client is None:
            _jwk_client = jwt.PyJWKClient(f"{config.SUPABASE_URL}/auth/v1/.well-known/jwks.json", cache_keys=True)
        signing_key = _jwk_client.get_signing_key_from_jwt(token)
        return jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256", "ES256"],
            audience="authenticated",
        )
    except ImportError:
        return _verify_supabase_via_api(token)
    except Exception:
        return _verify_supabase_via_api(token)


def _user_for_supabase_claims(db: Session, claims: dict) -> User | None:
    sub = str(claims.get("sub") or "").strip()
    email = str(claims.get("email") or "").strip().lower()
    if not sub:
        return None
    user = db.scalar(select(User).where(User.supabase_uid == sub))
    if user is None and email:
        user = db.scalar(select(User).where(User.email == email))
        if user is not None:
            user.supabase_uid = sub
            db.flush()
    if user is None:
        if not email:
            return None
        meta = claims.get("user_metadata") or {}
        req_role = meta.get("role")
        if config.DEMO_TOOLS and req_role in ROLES:
            role = req_role
        elif db.scalar(select(User.id).limit(1)) is None:
            role = "officer"
        else:
            role = "control_owner"
        name = str(meta.get("name") or email.split("@")[0]).strip()
        user = User(email=email, name=name, role=role, password_hash="", supabase_uid=sub)
        db.add(user)
        db.flush()
    return user if user.active else None


def authenticate(db: Session, email: str, password: str) -> User | None:
    user = db.scalar(select(User).where(User.email == email.strip().lower()))
    ok = verify_password(password, user.password_hash if user else _DUMMY_HASH)
    return user if (user and user.active and ok) else None


def user_for_token(db: Session, token: str) -> User | None:
    if config.SUPABASE_URL:
        claims = _verify_supabase_jwt(token)
        return _user_for_supabase_claims(db, claims) if claims else None
    uid = read_token(token)
    user = db.get(User, uid) if uid is not None else None
    return user if user and user.active else None


def create_user(db: Session, email: str, name: str, role: str, password: str) -> User:
    if role not in ROLES:
        raise ValueError(f"role must be one of {ROLES}")
    user = User(email=email.strip().lower(), name=name, role=role, password_hash=hash_password(password))
    db.add(user)
    db.flush()
    return user


def seed_users(db: Session) -> int:
    """Create the three role accounts on first start. No-op once any user exists or no password is set."""
    if not config.SEED_PASSWORD or db.scalar(select(User.id).limit(1)) is not None:
        return 0
    for email, name, role in SEED_USERS:
        create_user(db, email, name, role, config.SEED_PASSWORD)
    return len(SEED_USERS)


def public(user: User) -> dict:
    return {"id": user.id, "email": user.email, "name": user.name, "role": user.role}
