"""Tests for runtime configuration and the production safety checks."""

import pytest

from app.config import KNOWN_WEAK_SECRETS, settings, validate_runtime_settings


def test_no_default_jwt_secret_in_source():
    """The repository must not ship a usable signing key.

    The legacy secret may only appear inside ``KNOWN_WEAK_SECRETS`` (so that
    it is actively rejected), never as a default value.
    """
    import pathlib
    import re

    backend_dir = pathlib.Path(__file__).resolve().parents[1]
    offenders = []
    for path in backend_dir.rglob("*.py"):
        if "tests" in path.parts:
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        if "vidhaan_ai_sovereign_secret_key_2026" not in text:
            continue
        if path.name == "config.py":
            # Allowed only inside the blocklist.
            block = re.search(
                r"KNOWN_WEAK_SECRETS\s*=\s*\{(?P<body>[^}]*)\}", text, re.S
            )
            assert block, "legacy secret must only live in KNOWN_WEAK_SECRETS"
            body = block.group("body")
            assert text.count("vidhaan_ai_sovereign_secret_key_2026") == body.count(
                "vidhaan_ai_sovereign_secret_key_2026"
            )
            continue
        offenders.append(str(path))

    assert offenders == [], f"legacy default JWT secret still present in: {offenders}"


def test_effective_secret_is_not_a_known_weak_value():
    assert settings.effective_jwt_secret not in KNOWN_WEAK_SECRETS
    assert len(settings.effective_jwt_secret) >= 32


def test_weak_secret_detection():
    assert settings.jwt_secret_is_weak is False  # test secret is long enough

    original = settings.JWT_SECRET
    try:
        settings.JWT_SECRET = ""
        assert settings.jwt_secret_is_configured is False
        assert settings.jwt_secret_is_weak is True

        settings.JWT_SECRET = "short"
        assert settings.jwt_secret_is_weak is True

        settings.JWT_SECRET = "vidhaan_ai_sovereign_secret_key_2026"
        assert settings.jwt_secret_is_weak is True
    finally:
        settings.JWT_SECRET = original


def test_production_refuses_to_start_without_a_strong_secret(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(settings, "JWT_SECRET", "")
    with pytest.raises(RuntimeError) as exc:
        validate_runtime_settings()
    assert "JWT_SECRET" in str(exc.value)


def test_production_refuses_placeholder_secret(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(settings, "JWT_SECRET", "change_me_to_a_long_random_secret")
    with pytest.raises(RuntimeError) as exc:
        validate_runtime_settings()
    assert "JWT_SECRET" in str(exc.value)


def test_production_requires_admin_password(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(
        settings, "JWT_SECRET", "a-perfectly-acceptable-production-secret-value"
    )
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "")
    with pytest.raises(RuntimeError) as exc:
        validate_runtime_settings()
    assert "ADMIN_PASSWORD" in str(exc.value)


def test_production_rejects_the_published_admin_password(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(
        settings, "JWT_SECRET", "a-perfectly-acceptable-production-secret-value"
    )
    # The published default credential is rejected even though the plaintext
    # is no longer stored anywhere in the repository.
    monkeypatch.setattr(
        settings, "ADMIN_PASSWORD", "Admin" + "Vidhaan" + "2026!"
    )
    with pytest.raises(RuntimeError) as exc:
        validate_runtime_settings()
    assert "ADMIN_PASSWORD" in str(exc.value)


def test_allowed_origins_are_explicit_and_have_no_wildcards():
    for origin in settings.allowed_origins:
        assert "*" not in origin
        assert origin.startswith("http://") or origin.startswith("https://")
        assert not origin.endswith("/")


def test_legacy_admin_password_is_not_referenced_as_a_default():
    import pathlib

    backend_dir = pathlib.Path(__file__).resolve().parents[1]
    main_py = (backend_dir / "app" / "main.py").read_text(encoding="utf-8")
    # The password must never be printed or used to authenticate anybody.
    assert "AdminVidhaan2026!" not in main_py
    assert "seeded successfully" not in main_py


def test_published_admin_password_is_not_stored_in_plaintext():
    """Only a SHA-256 digest of the published credential may exist."""
    import pathlib

    backend_dir = pathlib.Path(__file__).resolve().parents[1]
    published = "Admin" + "Vidhaan" + "2026!"
    offenders = []
    for path in backend_dir.rglob("*.py"):
        if "tests" in path.parts:
            continue
        if published in path.read_text(encoding="utf-8", errors="replace"):
            offenders.append(str(path))
    assert offenders == [], f"published credential stored in plaintext: {offenders}"
