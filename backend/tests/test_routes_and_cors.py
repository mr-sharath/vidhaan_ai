"""Tests for the HTTP surface: routing, CORS allow-list and OAuth redirects."""

import pytest

from app.config import settings


# ---------------------------------------------------------------------------
# Routing
# ---------------------------------------------------------------------------


def _route_paths(app):
    return {getattr(route, "path", None) for route in app.routes}


def _methods_for(app, path):
    methods = set()
    for route in app.routes:
        if getattr(route, "path", None) == path:
            methods |= set(getattr(route, "methods", set()) or set())
    return methods


def test_list_threads_route_exists():
    """Regression test: ``GET /api/threads`` was missing its decorator.

    The frontend calls this endpoint to populate the sidebar.  Without the
    decorator FastAPI returned 405 Method Not Allowed.
    """
    from app.main import app

    assert "/api/threads" in _route_paths(app)
    assert "GET" in _methods_for(app, "/api/threads")
    assert "POST" in _methods_for(app, "/api/threads")


def test_thread_endpoint_requires_authentication(client):
    response = client.get("/api/threads")
    assert response.status_code == 401


def test_auth_endpoints_exist():
    from app.main import app

    paths = _route_paths(app)
    for expected in (
        "/api/auth/signup",
        "/api/auth/signin",
        "/api/auth/refresh",
        "/api/auth/logout",
        "/api/auth/oauth/exchange",
        "/api/auth/google/login",
        "/api/auth/google/callback",
    ):
        assert expected in paths, f"missing endpoint {expected}"


def test_oauth_exchange_is_a_post_endpoint():
    from app.main import app

    assert "POST" in _methods_for(app, "/api/auth/oauth/exchange")


# ---------------------------------------------------------------------------
# CORS
# ---------------------------------------------------------------------------


def test_cors_allows_a_configured_origin(client):
    response = client.get("/api/health", headers={"Origin": settings.FRONTEND_URL})
    assert response.headers.get("access-control-allow-origin") == settings.FRONTEND_URL


@pytest.mark.parametrize(
    "origin",
    [
        "https://evil.vercel.app",
        "https://attacker.v0.app",
        "https://vidhaanai.com.evil.test",
        "https://localhost:3001",
    ],
)
def test_cors_rejects_non_allow_listed_origins(client, origin):
    response = client.get("/api/health", headers={"Origin": origin})
    assert response.headers.get("access-control-allow-origin") is None


def test_cors_has_no_wildcard_origin_regex():
    """A regex allow-list previously matched *every* *.vercel.app host."""
    from app.main import app

    for middleware in app.user_middleware:
        options = getattr(middleware, "options", None)
        if options and "CORSMiddleware" in str(options.get("middleware", "")):
            assert not options.get("allow_origin_regex")
            assert "*" not in (options.get("allow_origins") or [])
            assert options.get("allow_credentials") is True


def test_cors_preflight_is_restricted_to_configured_origins(client):
    response = client.options(
        "/api/auth/signin",
        headers={
            "Origin": "https://evil.vercel.app",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert response.headers.get("access-control-allow-origin") is None


# ---------------------------------------------------------------------------
# OAuth redirect allow-list
# ---------------------------------------------------------------------------


def test_oauth_redirect_blocks_unknown_origins():
    from app.main import _validated_redirect_target

    target = _validated_redirect_target("https://evil.vercel.app/steal-session")
    assert "evil.vercel.app" not in target
    assert target.startswith(settings.FRONTEND_URL)


def test_oauth_redirect_blocks_lookalike_origins():
    from app.main import _validated_redirect_target

    for hostile in (
        "https://vidhaanai.com.evil.test/",
        "https://vidhaanai.com@evil.test/",
        "//evil.vercel.app/path",
        "javascript:alert(1)",
    ):
        target = _validated_redirect_target(hostile)
        assert "evil" not in target.lower()
        assert target.startswith(settings.FRONTEND_URL)


def test_oauth_redirect_accepts_allow_listed_origin():
    from app.main import _validated_redirect_target

    target = _validated_redirect_target("https://vidhaanai.online/welcome")
    assert target == "https://vidhaanai.online/welcome"


def test_oauth_redirect_accepts_relative_path():
    from app.main import _validated_redirect_target

    target = _validated_redirect_target("/workspace")
    assert target == settings.FRONTEND_URL.rstrip("/") + "/workspace"


def test_oauth_redirect_defaults_to_the_frontend():
    from app.main import _validated_redirect_target

    assert _validated_redirect_target(None).startswith(settings.FRONTEND_URL)


def test_oauth_callback_never_redirects_with_a_jwt():
    """The callback used to append ``?token=<JWT>`` to the redirect URL."""
    import inspect

    from app.main import google_callback

    source = inspect.getsource(google_callback)
    # The redirect must carry the one time code only.
    assert 'f"{redirect_to}{sep}code=' in source
    assert 'f"{redirect_to}{sep}token=' not in source
