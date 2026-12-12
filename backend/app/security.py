"""Authentication primitives: password hashing, JWT issuance, revocation.

Design notes
------------
* Passwords are hashed with PBKDF2-HMAC-SHA256 using a per-user random salt
  and a high iteration count.  Comparison uses ``secrets.compare_digest`` so
  verification is constant time.
* Two token kinds are issued:
    - **access** token: short lived (60 minutes by default), sent in the
      ``Authorization: Bearer`` header, never persisted by the browser.
    - **refresh** token: long lived, delivered in an ``httpOnly`` cookie so
      page scripts (and XSS payloads) cannot read it.
* Every token carries the user's ``token_version``.  Bumping that column in
  the database instantly invalidates every token previously issued to that
  user - this is the revocation mechanism.
"""

import base64
import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional, Tuple

import jwt

from app.config import settings

# ---------------------------------------------------------------------------
# Password hashing
# ---------------------------------------------------------------------------

PBKDF2_ALGORITHM = "sha256"
PBKDF2_ITERATIONS = 600_000
PBKDF2_SALT_BYTES = 16

# Legacy hashes produced by the original implementation: "<salt_hex>:<hash_hex>"
# with 100000 iterations.  Kept readable so existing accounts keep working;
# they are transparently upgraded to the current format on next sign-in.
_LEGACY_PBKDF2_ITERATIONS = 100_000


def _b64encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def hash_password(password: str) -> str:
    """Hash a plaintext password with PBKDF2-HMAC-SHA256.

    Format: ``pbkdf2_sha256$<iterations>$<salt>$<hash>`` (url-safe base64).
    """
    if not password:
        raise ValueError("password must not be empty")
    salt = secrets.token_bytes(PBKDF2_SALT_BYTES)
    derived = hashlib.pbkdf2_hmac(
        PBKDF2_ALGORITHM, password.encode("utf-8"), salt, PBKDF2_ITERATIONS
    )
    return f"pbkdf2_{PBKDF2_ALGORITHM}${PBKDF2_ITERATIONS}${_b64encode(salt)}${_b64encode(derived)}"


def verify_password(password: str, stored_hash: Optional[str]) -> bool:
    """Verify a plaintext password against a stored hash (constant time)."""
    if not password or not stored_hash:
        return False
    try:
        if stored_hash.startswith("pbkdf2_"):
            parts = stored_hash.split("$")
            if len(parts) != 4:
                return False
            algorithm = parts[0].split("_", 1)[1]
            iterations = int(parts[1])
            salt = _b64decode(parts[2])
            expected = _b64decode(parts[3])
            derived = hashlib.pbkdf2_hmac(
                algorithm, password.encode("utf-8"), salt, iterations
            )
            return hmac.compare_digest(derived, expected)

        # Legacy "<salt_hex>:<hash_hex>" format (100000 iterations).
        salt_hex, _, hash_hex = stored_hash.partition(":")
        if not salt_hex or not hash_hex:
            return False
        derived = hashlib.pbkdf2_hmac(
            PBKDF2_ALGORITHM,
            password.encode("utf-8"),
            salt_hex.encode("utf-8"),
            _LEGACY_PBKDF2_ITERATIONS,
        )
        return hmac.compare_digest(derived.hex(), hash_hex)
    except (ValueError, TypeError):
        return False


def password_hash_needs_upgrade(stored_hash: Optional[str]) -> bool:
    """True when a stored hash uses an outdated format/iteration count."""
    if not stored_hash:
        return True
    if not stored_hash.startswith("pbkdf2_"):
        return True
    try:
        return int(stored_hash.split("$")[1]) < PBKDF2_ITERATIONS
    except (IndexError, ValueError):
        return True


# ---------------------------------------------------------------------------
# JSON Web Tokens
# ---------------------------------------------------------------------------

ACCESS_TOKEN_TYPE = "access"
REFRESH_TOKEN_TYPE = "refresh"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _encode_token(
    user_id: str,
    token_type: str,
    token_version: int,
    ttl: timedelta,
) -> str:
    now = _now()
    payload: Dict[str, Any] = {
        "sub": str(user_id),
        "typ": token_type,
        "ver": int(token_version or 0),
        "jti": uuid.uuid4().hex,
        "iat": int(now.timestamp()),
        "exp": int((now + ttl).timestamp()),
    }
    token = jwt.encode(payload, settings.effective_jwt_secret, algorithm=settings.JWT_ALGORITHM)
    # PyJWT < 2 returned bytes; normalise for safety across pinned versions.
    return token.decode("utf-8") if isinstance(token, bytes) else token


def create_access_token(user_id: str, token_version: int = 0) -> str:
    """Issue a short lived access token (60 minutes by default)."""
    ttl = timedelta(minutes=max(1, settings.JWT_ACCESS_TOKEN_TTL_MINUTES))
    return _encode_token(user_id, ACCESS_TOKEN_TYPE, token_version, ttl)


def create_refresh_token(user_id: str, token_version: int = 0) -> str:
    """Issue a long lived refresh token (7 days by default)."""
    ttl = timedelta(days=max(1, settings.JWT_REFRESH_TOKEN_TTL_DAYS))
    return _encode_token(user_id, REFRESH_TOKEN_TYPE, token_version, ttl)


def decode_token(token: str, expected_type: Optional[str] = None) -> Dict[str, Any]:
    """Decode and validate a token.

    Raises ``jwt.PyJWTError`` when the token is malformed, expired, signed with
    the wrong key, or (when ``expected_type`` is given) of the wrong kind.
    """
    payload = jwt.decode(
        token,
        settings.effective_jwt_secret,
        algorithms=[settings.JWT_ALGORITHM],
    )
    if expected_type is not None and payload.get("typ") != expected_type:
        raise jwt.InvalidTokenError(f"expected a {expected_type} token")
    return payload


def decode_access_token(token: str) -> Dict[str, Any]:
    return decode_token(token, ACCESS_TOKEN_TYPE)


def decode_refresh_token(token: str) -> Dict[str, Any]:
    return decode_token(token, REFRESH_TOKEN_TYPE)


def token_subject(payload: Dict[str, Any]) -> str:
    """Extract and validate the ``sub`` claim of a decoded token."""
    subject = payload.get("sub")
    if not subject:
        raise jwt.InvalidTokenError("token is missing the sub claim")
    return str(subject)


def token_version_of(payload: Dict[str, Any]) -> int:
    try:
        return int(payload.get("ver", 0))
    except (TypeError, ValueError):
        return 0


# ---------------------------------------------------------------------------
# Refresh session bookkeeping
# ---------------------------------------------------------------------------

REFRESH_COOKIE_NAME = "vidhaan_refresh"
REFRESH_COOKIE_PATH = "/api/auth"


def hash_refresh_token(token: str) -> str:
    """Hash a refresh token for storage (the raw token is never persisted)."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def refresh_cookie_kwargs() -> Dict[str, Any]:
    """Cookie flags for the refresh cookie.

    In production the API and the frontend live on different sites, so the
    cookie must be ``SameSite=None; Secure`` to survive cross-site requests.
    """
    if settings.is_production:
        return {
            "httponly": True,
            "secure": True,
            "samesite": "none",
            "path": REFRESH_COOKIE_PATH,
            "max_age": max(1, settings.JWT_REFRESH_TOKEN_TTL_DAYS) * 24 * 60 * 60,
        }
    return {
        "httponly": True,
        "secure": False,
        "samesite": "lax",
        "path": REFRESH_COOKIE_PATH,
        "max_age": max(1, settings.JWT_REFRESH_TOKEN_TTL_DAYS) * 24 * 60 * 60,
    }


def issue_session(user_id: str, token_version: int) -> Tuple[str, str, str]:
    """Create an access/refresh token pair.

    Returns ``(access_token, refresh_token, refresh_token_hash)``.
    """
    access_token = create_access_token(user_id, token_version)
    refresh_token = create_refresh_token(user_id, token_version)
    return access_token, refresh_token, hash_refresh_token(refresh_token)


def new_one_time_code() -> str:
    """A high entropy, single use code (used for OAuth hand-off)."""
    return secrets.token_urlsafe(32)


def hash_one_time_code(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()
