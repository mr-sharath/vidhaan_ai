"""Shared pytest fixtures for the Vidhaan AI backend.

Design notes
------------
* Unit tests (hashing, tokens, storage, CORS, routing, configuration) run
  without a database so they are fast and always green.
* Database backed tests need a real PostgreSQL instance (with the ``vector``
  extension).  They are skipped unless ``TEST_DATABASE_URL`` is set, e.g.::

      TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/vidhaan_test pytest

  CI supplies this through a ``pgvector/pgvector`` service container.
"""

import os
import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# Make sure the test process never picks up real credentials.
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault(
    "JWT_SECRET", "test-only-signing-secret-with-at-least-32-characters"
)
os.environ.setdefault("GROQ_API_KEY", "gsk_your_groq_api_key_here")
os.environ.setdefault("GEMINI_API_KEY", "your_gemini_api_key_here")
os.environ.setdefault("OPENROUTER_API_KEY", "")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")
os.environ.setdefault("UPLOAD_DIR", str(BACKEND_DIR / ".pytest_uploads"))

from app.config import settings  # noqa: E402
from app.db import get_db  # noqa: E402


@pytest.fixture(scope="session")
def test_database_url() -> str:
    url = os.getenv("TEST_DATABASE_URL", "").strip()
    if not url:
        pytest.skip("TEST_DATABASE_URL is not configured - skipping database test")
    return url


@pytest.fixture(scope="session")
def test_sessionmaker(test_database_url):
    """Create the schema once and return a session factory bound to it."""
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import sessionmaker

    engine = create_engine(test_database_url, future=True)
    with engine.connect() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        conn.commit()

    # The Alembic env module reads the URL from the application settings, so
    # point the settings at the test database as well.
    settings.DATABASE_URL = test_database_url

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("prepend_sys_path", str(BACKEND_DIR))
    cfg.set_main_option("sqlalchemy.url", test_database_url)
    command.upgrade(cfg, "head")

    maker = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    yield maker

    with engine.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
    engine.dispose()


@pytest.fixture()
def db(test_sessionmaker):
    """A database session with all tables truncated before the test."""
    from sqlalchemy import text

    session = test_sessionmaker()
    with session.begin():
        session.execute(
            text(
                "TRUNCATE TABLE refresh_sessions, oauth_codes, chat_messages, "
                "chat_threads, notebook_citations, custom_document_chunks, "
                "custom_documents, custom_knowledge_bases, users RESTART IDENTITY CASCADE"
            )
        )
    try:
        yield session
    finally:
        session.rollback()
        session.close()


@pytest.fixture(autouse=True)
def reset_rate_limiters():
    """Clear the in-memory rate limit buckets between tests."""
    from app import main as main_module

    main_module._rate_store.clear()
    main_module._user_rate_store.clear()
    yield
    main_module._rate_store.clear()
    main_module._user_rate_store.clear()


@pytest.fixture()
def client():
    """A TestClient that does *not* run the application lifespan.

    The lifespan would try to connect to a database, which the unit tests do
    not have.
    """
    from fastapi.testclient import TestClient

    from app.main import app

    return TestClient(app)


@pytest.fixture()
def db_client(test_sessionmaker, monkeypatch):
    """A TestClient whose ``get_db`` dependency points at the test database."""
    from fastapi.testclient import TestClient

    import app.db as db_module
    from app.main import app

    def override_get_db():
        session = test_sessionmaker()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = override_get_db
    # The rate limiting middleware opens its own session - point that at the
    # test database too.
    monkeypatch.setattr(db_module, "SessionLocal", test_sessionmaker)

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()


@pytest.fixture()
def auth_headers(db, test_sessionmaker):
    """Create a user and return ``(user, Authorization header dict)``."""
    from app.db import User
    from app.security import create_access_token

    user = User(
        email="tester@example.com",
        password_hash=None,
        role="user",
        is_admin=False,
        rate_limit_rpm=1000,
        rate_limit_rph=1000,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(str(user.id), int(user.token_version or 0))
    return user, {"Authorization": f"Bearer {token}"}
