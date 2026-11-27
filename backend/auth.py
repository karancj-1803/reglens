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


def authenticate(db: Session, email: str, password: str) -> User | None:
    user = db.scalar(select(User).where(User.email == email.strip().lower()))
    ok = verify_password(password, user.password_hash if user else _DUMMY_HASH)
    return user if (user and user.active and ok) else None


def user_for_token(db: Session, token: str) -> User | None:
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
