"""Password hashing and session tokens for clinic accounts."""

from __future__ import annotations

import hashlib
import secrets
from functools import cache

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

SESSION_COOKIE_NAME = "booking_session"

# OWASP's minimum for Argon2id (19 MiB, two passes, one lane): signing in has to stay cheap on
# the small VM the demo runs on.
_hasher = PasswordHasher(time_cost=2, memory_cost=19_456, parallelism=1)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


@cache
def _unknown_account_hash() -> str:
    return _hasher.hash(secrets.token_urlsafe(16))


def spend_password_check(password: str) -> None:
    """Take as long as a real check, so response times do not tell which emails exist."""
    verify_password(_unknown_account_hash(), password)


def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def session_token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
