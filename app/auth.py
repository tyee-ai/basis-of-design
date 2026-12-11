#!/usr/bin/env python3
"""Session gate for the shared login and optional extra accounts.

Passwords are compared to scrypt hashes (BOD_AUTH_PASSWORD_HASH,
BOD_AUTH_PASSWORD_HASH_2, and BOD_AUTH_PASSWORD_HASH_3). This module never
logs a password, a hash, or the session signing key.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from pathlib import Path

COOKIE_NAME = "bod_session"
_DEFAULT_TTL_SEC = 12 * 60 * 60
_MIN_N = 2**10
_MAX_N = 2**16
_lock = threading.Lock()
_secrets: dict[str, bytes] = {}
_epochs: dict[str, int] = {}


# Primary account, then optional extra accounts. Order is the scrypt order.
_ACCOUNT_ENV = (
    ("BOD_AUTH_USERNAME", "BOD_AUTH_PASSWORD_HASH"),
    ("BOD_AUTH_USERNAME_2", "BOD_AUTH_PASSWORD_HASH_2"),
    ("BOD_AUTH_USERNAME_3", "BOD_AUTH_PASSWORD_HASH_3"),
)


def configured_username() -> str:
    """Primary account name. Empty when that account is unset."""
    return os.environ.get("BOD_AUTH_USERNAME", "").strip()


def password_hash() -> str:
    return os.environ.get("BOD_AUTH_PASSWORD_HASH", "").strip()


def configured_accounts() -> list[tuple[str, str]]:
    """Accounts that have both a username and a parseable scrypt hash."""
    accounts: list[tuple[str, str]] = []
    for user_key, hash_key in _ACCOUNT_ENV:
        username = os.environ.get(user_key, "").strip()
        hashed = os.environ.get(hash_key, "").strip()
        if username and parse_hash(hashed) is not None:
            accounts.append((username, hashed))
    return accounts


def configured() -> bool:
    return bool(configured_accounts())


def session_ttl() -> int:
    raw = os.environ.get("BOD_AUTH_SESSION_TTL_SEC", "").strip()
    if not raw:
        return _DEFAULT_TTL_SEC
    try:
        value = int(raw)
    except ValueError:
        return _DEFAULT_TTL_SEC
    if value < 0:
        return 0
    return min(value, 60 * 60 * 24 * 30)


def _b64e(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64d(text: str) -> bytes:
    if not text or any(
        char not in "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
        for char in text
    ):
        raise ValueError("bad base64")
    pad = "=" * ((4 - len(text) % 4) % 4)
    return base64.urlsafe_b64decode(text + pad)


def _is_pow2(value: int) -> bool:
    return value > 0 and (value & (value - 1)) == 0


def parse_hash(spec: str) -> tuple[int, int, int, bytes, bytes] | None:
    parts = spec.split(":")
    if len(parts) != 6 or parts[0] != "scrypt":
        return None
    try:
        n, r, p = int(parts[1]), int(parts[2]), int(parts[3])
        salt = _b64d(parts[4])
        digest = _b64d(parts[5])
    except (ValueError, TypeError):
        return None
    if not _is_pow2(n) or not _MIN_N <= n <= _MAX_N:
        return None
    if not 1 <= r <= 16 or not 1 <= p <= 4:
        return None
    if not 8 <= len(salt) <= 64 or not 16 <= len(digest) <= 64:
        return None
    return n, r, p, salt, digest


def format_password_hash(
    password: str,
    *,
    salt: bytes | None = None,
    n: int = 2**14,
    r: int = 8,
    p: int = 1,
) -> str:
    """Return a scrypt hash string. Callers must not log `password`."""
    if salt is None:
        salt = secrets.token_bytes(16)
    if not isinstance(password, str) or not password:
        raise ValueError("password required")
    if not _is_pow2(n) or not _MIN_N <= n <= _MAX_N:
        raise ValueError("scrypt n rejected")
    if not 1 <= r <= 16 or not 1 <= p <= 4 or not 8 <= len(salt) <= 64:
        raise ValueError("scrypt parameters rejected")
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=32)
    return f"scrypt:{n}:{r}:{p}:{_b64e(salt)}:{_b64e(digest)}"


def _verify_hash(spec: str, password: str) -> bool:
    parsed = parse_hash(spec)
    if parsed is None:
        return False
    n, r, p, salt, expected = parsed
    try:
        got = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=n,
            r=r,
            p=p,
            dklen=len(expected),
        )
    except (ValueError, OverflowError):
        return False
    return hmac.compare_digest(got, expected)


def verify_password(password: str) -> bool:
    """True when `password` matches the primary account hash."""
    return _verify_hash(password_hash(), password)


def _username_matches(presented: object, expected: str) -> bool:
    if not isinstance(presented, str) or not expected or len(presented) > 256:
        return False
    return hmac.compare_digest(
        hashlib.sha256(presented.encode("utf-8")).digest(),
        hashlib.sha256(expected.encode("utf-8")).digest(),
    )


def _canonical_username(presented: str) -> str | None:
    found: str | None = None
    for username, _hashed in configured_accounts():
        if _username_matches(presented, username):
            found = username
    return found


def authenticated_username(username_value: object, password_value: object) -> str | None:
    """Return the account name that matches, or None.

    Always runs scrypt for every configured hash, including on a bad username
    or a password that belongs to the other account. Does not return early.
    """
    if isinstance(password_value, str) and len(password_value) <= 1024:
        candidate = password_value
    else:
        candidate = "\0"
    matched: str | None = None
    for user_key, hash_key in _ACCOUNT_ENV:
        username = os.environ.get(user_key, "").strip()
        hashed = os.environ.get(hash_key, "").strip()
        if parse_hash(hashed) is None:
            continue
        password_ok = _verify_hash(hashed, candidate)
        if username and password_ok and _username_matches(username_value, username):
            matched = username
    return matched


def check_login(username_value: object, password_value: object) -> bool:
    """Always runs scrypt when a hash is configured, including on a bad username."""
    return authenticated_username(username_value, password_value) is not None


def _file_secret() -> bytes:
    directory = os.environ.get("BOD_DATA_DIR", "/var/lib/bod")
    path = Path(directory) / "auth-session-secret"
    key = str(path)
    with _lock:
        cached = _secrets.get(key)
        if cached:
            return cached
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.is_file() and not path.is_symlink():
            existing = path.read_bytes().strip()
            if existing:
                _secrets[key] = existing
                return existing
        data = secrets.token_hex(32).encode("ascii")
        temporary = path.with_name(path.name + ".tmp")
        temporary.write_bytes(data)
        os.chmod(temporary, 0o600)
        os.replace(temporary, path)
        os.chmod(path, 0o600)
        _secrets[key] = data
        return data


def session_secret() -> bytes:
    env = os.environ.get("BOD_AUTH_SESSION_SECRET", "").strip()
    if env:
        return env.encode("utf-8")
    return _file_secret()


def _epoch_path() -> Path:
    directory = os.environ.get("BOD_DATA_DIR", "/var/lib/bod")
    return Path(directory) / "auth-session-epoch"


def session_epoch() -> int:
    """Logout bumps this counter so a copied cookie stops working."""
    path = _epoch_path()
    key = str(path)
    with _lock:
        cached = _epochs.get(key)
        if cached is not None:
            return cached
        value = 0
        if path.is_file() and not path.is_symlink():
            try:
                value = int(path.read_text(encoding="utf-8").strip() or "0")
            except (OSError, ValueError):
                value = 0
        if value < 0:
            value = 0
        _epochs[key] = value
        return value


def bump_session_epoch() -> None:
    path = _epoch_path()
    key = str(path)
    with _lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        current = _epochs.get(key, 0)
        if key not in _epochs and path.is_file() and not path.is_symlink():
            try:
                current = int(path.read_text(encoding="utf-8").strip() or "0")
            except (OSError, ValueError):
                current = 0
        nxt = current + 1
        temporary = path.with_name(path.name + ".tmp")
        temporary.write_text(str(nxt), encoding="utf-8")
        os.chmod(temporary, 0o600)
        os.replace(temporary, path)
        os.chmod(path, 0o600)
        _epochs[key] = nxt


def issue_token(username: str | None = None) -> str:
    accounts = configured_accounts()
    if not accounts:
        raise RuntimeError("auth is not configured")
    if username is None:
        user = accounts[0][0]
    else:
        user = _canonical_username(username)
        if user is None:
            raise RuntimeError("auth is not configured")
    payload = {"u": user, "exp": int(time.time()) + session_ttl(), "g": session_epoch()}
    body = _b64e(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(session_secret(), body.encode("ascii"), hashlib.sha256).digest()
    return body + "." + _b64e(sig)


def cookie_value(header: str | None, name: str) -> str | None:
    if not header:
        return None
    prefix = name + "="
    for part in header.split(";"):
        item = part.strip()
        if item.startswith(prefix):
            return item[len(prefix) :]
    return None


def user_from_token(token: str) -> str | None:
    if token.count(".") != 1:
        return None
    body, sig = token.split(".", 1)
    try:
        expected = _b64e(hmac.new(session_secret(), body.encode("ascii"), hashlib.sha256).digest())
    except (ValueError, UnicodeError):
        return None
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        payload = json.loads(_b64d(body))
    except (ValueError, json.JSONDecodeError, UnicodeError):
        return None
    if not isinstance(payload, dict):
        return None
    exp = payload.get("exp")
    user = payload.get("u")
    generation = payload.get("g")
    if isinstance(exp, bool) or not isinstance(exp, int) or not isinstance(user, str):
        return None
    if isinstance(generation, bool) or not isinstance(generation, int):
        return None
    if exp <= int(time.time()) or generation != session_epoch():
        return None
    return _canonical_username(user)


def user_from_cookie(header: str | None) -> str | None:
    token = cookie_value(header, COOKIE_NAME)
    if not token:
        return None
    return user_from_token(token)


def session_cookie(token: str, *, secure: bool) -> str:
    parts = [
        f"{COOKIE_NAME}={token}",
        "HttpOnly",
        "Path=/",
        "SameSite=Lax",
        f"Max-Age={session_ttl()}",
    ]
    if secure:
        parts.append("Secure")
    return "; ".join(parts)


def clear_cookie(*, secure: bool) -> str:
    parts = [
        f"{COOKIE_NAME}=",
        "HttpOnly",
        "Path=/",
        "SameSite=Lax",
        "Max-Age=0",
    ]
    if secure:
        parts.append("Secure")
    return "; ".join(parts)
