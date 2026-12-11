"""Database backed tests for the authentication and rate limiting flows.

These require a PostgreSQL database and are skipped when
``TEST_DATABASE_URL`` is not configured.
"""

import datetime

import pytest

from app.db import OAuthCode, RefreshSession, User
from app.security import hash_password, hash_one_time_code, new_one_time_code


# ---------------------------------------------------------------------------
# Sign-in takeover
# ---------------------------------------------------------------------------


def test_signin_does_not_claim_a_passwordless_account(db_client, db):
    """An OAuth-only account must never be claimed with a guessed password.

    The old implementation did::

        if not user.password_hash:
            user.password_hash = hash_password(password)

    which allowed anybody to take over a Google account by guessing (or
    simply *supplying*) any password.
    """
    oauth_user = User(
        email="oauth-user@example.com",
        password_hash=None,
        google_id="google-oauth-id-123",
        email_verified=True,
        role="user",
    )
    db.add(oauth_user)
    db.commit()
    db.refresh(oauth_user)

    response = db_client.post(
        "/api/auth/signin",
        json={"email": "oauth-user@example.com", "password": "AttackerPass1"},
    )

    assert response.status_code == 403
    assert "Google" in response.json()["detail"]

    db.expire_all()
    refreshed = db.query(User).filter(User.id == oauth_user.id).first()
    assert refreshed.password_hash is None, "password must not have been set"


def test_signin_with_a_wrong_password_leaves_the_hash_untouched(db_client, db):
    stored_hash = hash_password("CorrectPassword1")
    user = User(email="pw-user@example.com", password_hash=stored_hash, role="user")
    db.add(user)
    db.commit()
    db.refresh(user)

    response = db_client.post(
        "/api/auth/signin",
        json={"email": "pw-user@example.com", "password": "WrongPassword1"},
    )

    assert response.status_code == 401
    db.expire_all()
    refreshed = db.query(User).filter(User.id == user.id).first()
    assert refreshed.password_hash == stored_hash


def test_signin_for_unknown_user_returns_401_not_500(db_client):
    response = db_client.post(
        "/api/auth/signin",
        json={"email": "nobody@example.com", "password": "WhateverPass1"},
    )
    assert response.status_code == 401


def test_signin_success_issues_an_access_token_and_a_refresh_cookie(db_client, db):
    user = User(
        email="good@example.com",
        password_hash=hash_password("CorrectPassword1"),
        role="user",
    )
    db.add(user)
    db.commit()

    response = db_client.post(
        "/api/auth/signin",
        json={"email": "good@example.com", "password": "CorrectPassword1"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]
    assert body["expires_in"] <= 3600

    # The refresh token must live in an httpOnly cookie, never in the body.
    assert "refresh_token" not in body
    cookie_header = response.headers.get("set-cookie", "")
    assert "vidhaan_refresh=" in cookie_header
    assert "HttpOnly" in cookie_header

    sessions = db.query(RefreshSession).filter(RefreshSession.user_id == user.id).all()
    assert len(sessions) == 1
    # Only the hash is stored, never the raw token.
    assert sessions[0].token_hash != response.cookies.get("vidhaan_refresh")


# ---------------------------------------------------------------------------
# Refresh rotation and revocation
# ---------------------------------------------------------------------------


def test_refresh_rotates_the_cookie_and_invalidates_the_old_token(db_client, db):
    user = User(
        email="rotate@example.com",
        password_hash=hash_password("CorrectPassword1"),
        role="user",
    )
    db.add(user)
    db.commit()

    signin = db_client.post(
        "/api/auth/signin",
        json={"email": "rotate@example.com", "password": "CorrectPassword1"},
    )
    old_cookie = signin.cookies.get("vidhaan_refresh")
    assert old_cookie

    first_refresh = db_client.post("/api/auth/refresh")
    assert first_refresh.status_code == 200
    new_cookie = first_refresh.cookies.get("vidhaan_refresh")
    assert new_cookie and new_cookie != old_cookie

    # The old refresh token is single use.
    replay = db_client.post(
        "/api/auth/refresh", cookies={"vidhaan_refresh": old_cookie}
    )
    assert replay.status_code == 401


def test_logout_revokes_the_refresh_session(db_client, db):
    user = User(
        email="logout@example.com",
        password_hash=hash_password("CorrectPassword1"),
        role="user",
    )
    db.add(user)
    db.commit()

    db_client.post(
        "/api/auth/signin",
        json={"email": "logout@example.com", "password": "CorrectPassword1"},
    )
    assert db.query(RefreshSession).filter(RefreshSession.user_id == user.id).count() == 1

    logout = db_client.post("/api/auth/logout")
    assert logout.status_code == 200

    db.expire_all()
    session = db.query(RefreshSession).filter(RefreshSession.user_id == user.id).first()
    assert session.revoked_at is not None

    assert db_client.post("/api/auth/refresh").status_code == 401


def test_bumping_token_version_revokes_access_tokens(db_client, db, auth_headers):
    user, headers = auth_headers

    assert db_client.get("/api/auth/me", headers=headers).status_code == 200

    user.token_version = int(user.token_version or 0) + 1
    db.commit()

    response = db_client.get("/api/auth/me", headers=headers)
    assert response.status_code == 401
    assert "revoked" in response.json()["detail"].lower()


# ---------------------------------------------------------------------------
# OAuth one time code exchange
# ---------------------------------------------------------------------------


def test_oauth_code_is_single_use(db_client, db):
    user = User(email="oauth@example.com", password_hash=None, role="user")
    db.add(user)
    db.commit()
    db.refresh(user)

    raw_code = new_one_time_code()
    db.add(
        OAuthCode(
            code_hash=hash_one_time_code(raw_code),
            user_id=user.id,
            expires_at=datetime.datetime.utcnow() + datetime.timedelta(seconds=120),
        )
    )
    db.commit()

    first = db_client.post("/api/auth/oauth/exchange", json={"code": raw_code})
    assert first.status_code == 200
    assert first.json()["access_token"]

    second = db_client.post("/api/auth/oauth/exchange", json={"code": raw_code})
    assert second.status_code == 400


def test_oauth_code_expiry_is_enforced(db_client, db):
    user = User(email="expired@example.com", password_hash=None, role="user")
    db.add(user)
    db.commit()
    db.refresh(user)

    raw_code = new_one_time_code()
    db.add(
        OAuthCode(
            code_hash=hash_one_time_code(raw_code),
            user_id=user.id,
            expires_at=datetime.datetime.utcnow() - datetime.timedelta(seconds=1),
        )
    )
    db.commit()

    response = db_client.post("/api/auth/oauth/exchange", json={"code": raw_code})
    assert response.status_code == 400


# ---------------------------------------------------------------------------
# Rate limiting
# ---------------------------------------------------------------------------


def test_hourly_rate_limit_is_enforced(db_client, db):
    """``rate_limit_rph`` was editable in the admin UI but never enforced."""
    user = User(
        email="limited@example.com",
        password_hash=hash_password("CorrectPassword1"),
        role="user",
        rate_limit_rpm=1000,
        rate_limit_rph=2,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    from app.security import create_access_token

    token = create_access_token(str(user.id), int(user.token_version or 0))
    headers = {"Authorization": f"Bearer {token}"}

    payload = {
        "messages": [{"role": "user", "content": "What is Section 138?"}],
        "augmented_mode": False,
    }

    first = db_client.post("/api/chat", json=payload, headers=headers)
    assert first.status_code == 200

    second = db_client.post("/api/chat", json=payload, headers=headers)
    assert second.status_code == 200

    third = db_client.post("/api/chat", json=payload, headers=headers)
    assert third.status_code == 429
    assert "hourly" in third.json()["detail"].lower()


def test_minute_rate_limit_is_enforced(db_client, db):
    user = User(
        email="rpm@example.com",
        password_hash=hash_password("CorrectPassword1"),
        role="user",
        rate_limit_rpm=1,
        rate_limit_rph=1000,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    from app.security import create_access_token

    token = create_access_token(str(user.id), int(user.token_version or 0))
    headers = {"Authorization": f"Bearer {token}"}
    payload = {
        "messages": [{"role": "user", "content": "Explain Article 21"}],
        "augmented_mode": False,
    }

    assert db_client.post("/api/chat", json=payload, headers=headers).status_code == 200
    limited = db_client.post("/api/chat", json=payload, headers=headers)
    assert limited.status_code == 429
    assert "rate limit" in limited.json()["detail"].lower()


# ---------------------------------------------------------------------------
# Thread listing
# ---------------------------------------------------------------------------


def test_list_threads_only_returns_the_callers_threads(db_client, db, auth_headers):
    from app.db import ChatThread

    user, headers = auth_headers
    other = User(email="other@example.com", password_hash=None, role="user")
    db.add(other)
    db.commit()

    db.add(ChatThread(user_id=user.id, title="Mine"))
    db.add(ChatThread(user_id=other.id, title="Theirs"))
    db.commit()

    response = db_client.get("/api/threads", headers=headers)
    assert response.status_code == 200
    titles = [thread["title"] for thread in response.json()]
    assert titles == ["Mine"]
