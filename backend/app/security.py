"""Password hashing, signed access tokens and pseudonymisation keys.

Only the Python standard library is used:
* passwords: PBKDF2-HMAC-SHA256, 310,000 rounds, random 16-byte salt per user
* access tokens: HMAC-SHA256 signed, expire after AUTH_TOKEN_HOURS
* constant-time comparisons everywhere a secret is checked
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Any

from app.config import settings
from app.logging_config import get_logger

logger = get_logger(__name__)

_PBKDF2_ROUNDS = 310_000
_RUNTIME_SECRET: str | None = None


def _secret() -> bytes:
    global _RUNTIME_SECRET
    if settings.auth_secret:
        return settings.auth_secret.encode()
    if not (settings.is_development or settings.is_testing):
        raise RuntimeError("AUTH_SECRET must be set outside development")
    if _RUNTIME_SECRET is None:
        _RUNTIME_SECRET = secrets.token_urlsafe(48)
        logger.warning("auth_secret_missing_using_temporary_secret")
    return _RUNTIME_SECRET.encode()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    rounds = 1_000 if settings.is_testing else _PBKDF2_ROUNDS  # fast tests only
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, rounds)
    return f"pbkdf2_sha256${rounds}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, rounds, salt_hex, hash_hex = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt_hex), int(rounds))
        return hmac.compare_digest(dk.hex(), hash_hex)
    except (ValueError, TypeError):
        return False


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def create_token(user_id: str, role: str, hours: float | None = None) -> str:
    now = int(time.time())
    payload = {
        "sub": user_id,
        "role": role,
        "iat": now,
        "exp": now + int((hours or settings.auth_token_hours) * 3600),
        "jti": secrets.token_hex(8),
    }
    body = _b64(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode())
    sig = _b64(hmac.new(_secret(), body.encode(), hashlib.sha256).digest())
    return f"ht1.{body}.{sig}"


def read_token(token: str) -> dict[str, Any] | None:
    try:
        prefix, body, sig = token.split(".")
        if prefix != "ht1":
            return None
        expected = _b64(hmac.new(_secret(), body.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(expected, sig):
            return None
        payload = json.loads(_unb64(body))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except (ValueError, TypeError, json.JSONDecodeError):
        return None
