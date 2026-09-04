"""Auth: PBKDF2 password hashing (stdlib, no native build) + JWT sessions."""
from __future__ import annotations

import hashlib
import hmac
import os
import secrets
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer

from . import store
from .config import get_settings

settings = get_settings()
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")

_ALGO = "HS256"
_PBKDF_ROUNDS = 200_000
MIN_PASSWORD_LENGTH = 10


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _PBKDF_ROUNDS)
    return f"{salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, dk_hex = stored.split("$")
    except ValueError:
        return False
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt_hex), _PBKDF_ROUNDS)
    return hmac.compare_digest(dk.hex(), dk_hex)


def dummy_verify() -> None:
    """Burn the same work as a real check, for accounts that do not exist.

    Without this, a login against an unknown email returns in microseconds while
    a known email takes ~100ms, which enumerates the user list for anyone with a
    stopwatch.
    """
    hashlib.pbkdf2_hmac("sha256", b"x", b"y" * 16, _PBKDF_ROUNDS)


def create_access_token(user_id: str) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_expire_minutes),
        "jti": secrets.token_urlsafe(8),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=_ALGO)


async def get_current_user(token: str = Depends(oauth2_scheme)) -> dict:
    creds_err = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[_ALGO])
        user_id = str(payload.get("sub") or "")
    except (jwt.PyJWTError, TypeError, ValueError) as exc:
        raise creds_err from exc
    if not user_id:
        raise creds_err
    user = await store.get_user(user_id)
    if user is None:
        raise creds_err
    return user
