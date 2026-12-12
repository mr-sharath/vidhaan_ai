"""Application configuration.

Security posture for this module:

* There is **no default JWT secret**.  A forgeable fallback is a full
  authentication bypass, so the secret must be supplied explicitly.
* In ``production`` the process refuses to start when ``JWT_SECRET`` is
  missing, too short, or a well-known placeholder value.
* In ``development`` a random *ephemeral* secret is generated per process so
  that locally issued tokens still work but can never be forged by someone who
  read this repository.
"""

import hashlib
import os
import secrets
from typing import List, Optional

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Explicitly load the backend .env file (if present).
load_dotenv(dotenv_path=os.path.join(BASE_DIR, ".env"))

# Values that must never be used as a production signing key.  These either
# shipped in this public repository or are the classic "change me" placeholders.
KNOWN_WEAK_SECRETS = {
    "vidhaan_ai_sovereign_secret_key_2026",
    "change_me_to_a_long_random_secret",
    "changeme",
    "secret",
    "jwt-secret",
    "your-secret-key",
    "supersecret",
}

# The historical seeded admin account.  It is referenced only so that the
# leaked credential can be invalidated on upgrade - it is never used to
# authenticate anybody.  Only a SHA-256 digest of the published password is
# stored so the credential itself does not live in this repository.
LEGACY_ADMIN_EMAIL = "admin@vidhaanai.online"
LEGACY_ADMIN_PASSWORD_SHA256 = (
    "768b34d2627339d1d853f36e458c9a368af559184b1b80bf0806649827347ec1"
)

# Ephemeral development secret.  Generated once per process so that tokens
# survive a single run but are useless to an attacker.
_EPHEMERAL_JWT_SECRET = secrets.token_urlsafe(48)


def _split_origins(raw: Optional[str]) -> List[str]:
    """Split a comma separated origin list into a clean list of origins."""
    if not raw:
        return []
    origins: List[str] = []
    for item in raw.split(","):
        candidate = item.strip().rstrip("/")
        if candidate and candidate not in origins:
            origins.append(candidate)
    return origins


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=os.path.join(BASE_DIR, ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # --- Core service -------------------------------------------------
    ENVIRONMENT: str = "development"  # development | production
    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/postgres"
    GROQ_API_KEY: str = "gsk_your_groq_api_key_here"
    GEMINI_API_KEY: str = "your_gemini_api_key_here"
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_MODEL: str = "openai/gpt-oss-120b"
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    # --- Auth / JWT ----------------------------------------------------
    # Intentionally empty: there is no safe default value for a signing key.
    JWT_SECRET: str = ""
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_TTL_MINUTES: int = 60
    JWT_REFRESH_TOKEN_TTL_DAYS: int = 7

    # Admin provisioning happens exclusively from the environment.  When
    # ADMIN_PASSWORD is set, the admin account password is (re)set to it on
    # every boot, which makes rotation a deploy-time action.
    ADMIN_EMAIL: str = ""
    ADMIN_PASSWORD: str = ""

    # --- Frontend / OAuth ---------------------------------------------
    FRONTEND_URL: str = "http://localhost:3000"
    # Comma separated list of *exact* origins allowed for OAuth redirects and
    # credentialed CORS requests.  Wildcards are intentionally not supported.
    ALLOWED_REDIRECT_ORIGINS: str = ""
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = ""  # e.g. https://vidhaan-ai.onrender.com/api/auth/google/callback

    # --- Storage -------------------------------------------------------
    UPLOAD_DIR: str = os.path.join(BASE_DIR, "uploads")
    MAX_UPLOAD_BYTES: int = 5 * 1024 * 1024
    STORAGE_BACKEND: str = "local"  # local | s3 (AWS S3 or any S3-compatible API such as R2)
    S3_BUCKET: str = ""
    S3_REGION: str = "auto"
    S3_ENDPOINT_URL: str = ""
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""
    S3_PRESIGNED_URL_TTL_SECONDS: int = 300

    # --- Database migrations -------------------------------------------
    RUN_MIGRATIONS_ON_STARTUP: bool = True

    # ------------------------------------------------------------------
    # Derived helpers
    # ------------------------------------------------------------------
    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() == "production"

    @property
    def allowed_origins(self) -> List[str]:
        """Exact browser origins that may talk to this API with credentials."""
        defaults = [
            self.FRONTEND_URL,
            "https://vidhaanai.online",
            "https://www.vidhaanai.online",
            "https://vidhaanai.com",
            "https://www.vidhaanai.com",
            "https://vidhaan.vercel.app",
        ]
        origins: List[str] = []
        for origin in defaults + _split_origins(self.ALLOWED_REDIRECT_ORIGINS):
            cleaned = (origin or "").strip().rstrip("/")
            if cleaned and cleaned not in origins:
                origins.append(cleaned)
        return origins

    @property
    def jwt_secret_is_configured(self) -> bool:
        return bool(self.JWT_SECRET and self.JWT_SECRET.strip())

    @property
    def jwt_secret_is_weak(self) -> bool:
        secret = (self.JWT_SECRET or "").strip()
        if not secret:
            return True
        if secret.lower() in KNOWN_WEAK_SECRETS:
            return True
        if len(secret) < 32:
            return True
        return False

    @property
    def effective_jwt_secret(self) -> str:
        """The signing key actually used by the application.

        Production: only an explicitly configured, strong secret is accepted.
        Development: falls back to a random per-process secret.
        """
        if self.jwt_secret_is_configured:
            return self.JWT_SECRET.strip()
        if self.is_production:
            # validate_runtime_settings() should already have stopped startup.
            raise RuntimeError("JWT_SECRET must be configured in production")
        return _EPHEMERAL_JWT_SECRET

    @property
    def admin_email(self) -> str:
        return (self.ADMIN_EMAIL or "").strip().lower()

    @property
    def admin_password(self) -> str:
        return self.ADMIN_PASSWORD or ""

    @property
    def admin_password_is_weak(self) -> bool:
        password = self.admin_password
        if not password:
            return True
        # Reject the published default credential without keeping it in the
        # repository - only its SHA-256 digest is stored.
        if (
            hashlib.sha256(password.encode("utf-8")).hexdigest()
            == LEGACY_ADMIN_PASSWORD_SHA256
        ):
            return True
        if len(password) < 12:
            return True
        return False

    @property
    def storage_backend(self) -> str:
        return (self.STORAGE_BACKEND or "local").strip().lower()


settings = Settings()


def validate_runtime_settings() -> None:
    """Fail fast on unsafe production configuration.

    Raises ``RuntimeError`` with an actionable message.  Called during
    application startup.
    """
    problems: List[str] = []

    if settings.is_production:
        if not settings.jwt_secret_is_configured:
            problems.append(
                "JWT_SECRET is not set. Generate one with "
                "`python -c \"import secrets; print(secrets.token_urlsafe(48))\"`."
            )
        elif settings.jwt_secret_is_weak:
            problems.append(
                "JWT_SECRET is missing, too short (<32 chars), or a known placeholder value."
            )

        if not settings.admin_password:
            problems.append(
                "ADMIN_PASSWORD is not set. The admin account will not be provisioned "
                "and the historical default credential has been revoked."
            )
        elif settings.admin_password_is_weak:
            problems.append(
                "ADMIN_PASSWORD is shorter than 12 characters or still uses the "
                "published default value."
            )

        if settings.storage_backend not in ("local", "s3"):
            problems.append("STORAGE_BACKEND must be either 'local' or 's3'.")

        if settings.storage_backend == "s3":
            missing = [
                name
                for name in ("S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY")
                if not getattr(settings, name, "")
            ]
            if missing:
                problems.append(
                    "S3 storage is enabled but these settings are missing: "
                    + ", ".join(missing)
                )

    if problems:
        raise RuntimeError(
            "Unsafe production configuration:\n- " + "\n- ".join(problems)
        )
