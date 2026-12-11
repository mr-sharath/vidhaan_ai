"""Tests for the authentication primitives in ``app.security``."""

import time

import jwt
import pytest

from app.config import settings
from app.security import (
    ACCESS_TOKEN_TYPE,
    REFRESH_TOKEN_TYPE,
    create_access_token,
    create_refresh_token,
    decode_access_token,
    decode_refresh_token,
    hash_one_time_code,
    hash_password,
    hash_refresh_token,
    new_one_time_code,
    password_hash_needs_upgrade,
    refresh_cookie_kwargs,
    token_subject,
    token_version_of,
    verify_password,
)

USER_ID = "11111111-2222-3333-4444-555555555555"


# ---------------------------------------------------------------------------
# Password hashing
# ---------------------------------------------------------------------------


def test_hash_password_round_trip():
    stored = hash_password("CorrectHorseBattery1")
    assert stored != "CorrectHorseBattery1"
    assert "CorrectHorseBattery1" not in stored
    assert verify_password("CorrectHorseBattery1", stored) is True
    assert verify_password("wrong-password", stored) is False


def test_hash_password_is_salted():
    assert hash_password("same-password") != hash_password("same-password")


def test_verify_password_rejects_empty_inputs():
    assert verify_password("", hash_password("something")) is False
    assert verify_password("something", "") is False
    assert verify_password("something", None) is False


def test_verify_password_rejects_malformed_hash():
    assert verify_password("anything", "not-a-hash") is False
    assert verify_password("anything", "pbkdf2_sha256$broken") is False


def test_legacy_hash_is_still_verifiable_and_marked_for_upgrade():
    """Old accounts used ``<salt_hex>:<hash_hex>`` with 100k iterations."""
    import hashlib

    salt_hex = "a" * 32
    legacy = hashlib.pbkdf2_hmac(
        "sha256", b"LegacyPass1", salt_hex.encode("utf-8"), 100_000
    ).hex()
    stored = f"{salt_hex}:{legacy}"

    assert verify_password("LegacyPass1", stored) is True
    assert verify_password("LegacyPass2", stored) is False
    assert password_hash_needs_upgrade(stored) is True

    # After a successful sign-in the hash is upgraded to the current format.
    upgraded = hash_password("LegacyPass1")
    assert password_hash_needs_upgrade(upgraded) is False
    assert verify_password("LegacyPass1", upgraded) is True


def test_current_hash_does_not_need_upgrade():
    assert password_hash_needs_upgrade(hash_password("ValidPassword1")) is False
    assert password_hash_needs_upgrade(None) is True
    assert password_hash_needs_upgrade("") is True


# ---------------------------------------------------------------------------
# Tokens
# ---------------------------------------------------------------------------


def test_access_token_round_trip():
    token = create_access_token(USER_ID, 3)
    payload = decode_access_token(token)
    assert token_subject(payload) == USER_ID
    assert token_version_of(payload) == 3
    assert payload["typ"] == ACCESS_TOKEN_TYPE


def test_refresh_token_is_not_accepted_as_access_token():
    token = create_refresh_token(USER_ID, 0)
    with pytest.raises(jwt.InvalidTokenError):
        decode_access_token(token)


def test_access_token_is_not_accepted_as_refresh_token():
    token = create_access_token(USER_ID, 0)
    with pytest.raises(jwt.InvalidTokenError):
        decode_refresh_token(token)


def test_access_token_expires_within_the_configured_ttl():
    token = create_access_token(USER_ID, 0)
    payload = jwt.decode(token, settings.effective_jwt_secret, algorithms=["HS256"])
    lifetime = payload["exp"] - payload["iat"]
    # The access token must be short lived (not the old 7 day token).
    assert lifetime <= settings.JWT_ACCESS_TOKEN_TTL_MINUTES * 60 + 5
    assert lifetime <= 3600 + 5


def test_token_signed_with_another_secret_is_rejected():
    forged = jwt.encode(
        {"sub": USER_ID, "typ": ACCESS_TOKEN_TYPE, "ver": 0, "exp": int(time.time()) + 60},
        "a-completely-different-signing-secret-value",
        algorithm="HS256",
    )
    with pytest.raises(jwt.InvalidTokenError):
        decode_access_token(forged)


def test_expired_token_is_rejected():
    expired = jwt.encode(
        {
            "sub": USER_ID,
            "typ": ACCESS_TOKEN_TYPE,
            "ver": 0,
            "exp": int(time.time()) - 10,
        },
        settings.effective_jwt_secret,
        algorithm="HS256",
    )
    with pytest.raises(jwt.ExpiredSignatureError):
        decode_access_token(expired)


# ---------------------------------------------------------------------------
# Refresh session bookkeeping
# ---------------------------------------------------------------------------


def test_refresh_token_hash_is_stable_and_not_the_raw_token():
    token = create_refresh_token(USER_ID, 0)
    digest = hash_refresh_token(token)
    assert digest != token
    assert digest == hash_refresh_token(token)
    assert len(digest) == 64  # SHA-256 hex digest


def test_one_time_codes_are_unique_and_hashable():
    code_a = new_one_time_code()
    code_b = new_one_time_code()
    assert code_a != code_b
    assert len(code_a) >= 32
    assert hash_one_time_code(code_a) != code_a
    assert hash_one_time_code(code_a) == hash_one_time_code(code_a)


def test_refresh_cookie_is_http_only():
    kwargs = refresh_cookie_kwargs()
    assert kwargs["httponly"] is True
    assert kwargs["path"] == "/api/auth"
    assert kwargs["samesite"] in ("lax", "none", "strict")
    assert kwargs["max_age"] > 0


def test_refresh_cookie_requires_secure_in_production(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    kwargs = refresh_cookie_kwargs()
    assert kwargs["secure"] is True
    # The API and the frontend are on different sites in production, so the
    # cookie must be SameSite=None to survive cross-site requests.
    assert kwargs["samesite"] == "none"
