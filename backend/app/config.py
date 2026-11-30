import ssl
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import certifi
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _make_ssl_context() -> ssl.SSLContext:
    """Create a strict TLS context using certifi's up-to-date CA bundle."""
    return ssl.create_default_context(cafile=certifi.where())


def normalize_asyncpg_url(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Convert standard postgres:// / postgresql:// URLs (e.g. Neon) for SQLAlchemy + asyncpg."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]

    parts = urlsplit(url)
    query_pairs = parse_qsl(parts.query, keep_blank_values=True)
    connect_args: dict[str, Any] = {}
    kept_pairs: list[tuple[str, str]] = []
    for key, val in query_pairs:
        lower_key = key.lower()
        if lower_key == "sslmode":
            if val.lower() in {"require", "verify-ca", "verify-full"}:
                connect_args["ssl"] = _make_ssl_context()
        elif lower_key == "channel_binding":
            continue
        else:
            kept_pairs.append((key, val))

    if "neon.tech" in parts.netloc.lower() and "ssl" not in connect_args:
        connect_args["ssl"] = _make_ssl_context()

    cleaned_url = urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(kept_pairs), parts.fragment)
    )
    return cleaned_url, connect_args


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env."""

    host: str = "127.0.0.1"
    port: int = 8000
    database_url: str = "postgresql+asyncpg://hookline:hookline@localhost:5433/hookline"
    neon_database_url: str = Field(default="", repr=False)
    test_database_url: str = "postgresql+asyncpg://hookline:hookline@localhost:5433/hookline_test"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    allowed_hosts: str = "localhost,127.0.0.1"
    max_body_bytes: int = 64 * 1024
    max_import_bytes: int = 1024 * 1024
    rate_limit_read: int = 600
    rate_limit_write: int = 120
    rate_limit_resolve: int = 10
    rate_limit_auth: int = 20
    enable_docs: bool = False
    enable_test_routes: bool = False
    youtube_api_key: str = Field(default="", repr=False)
    google_client_id: str = ""
    admin_password: str = Field(default="", repr=False)
    auth_secret_key: str = Field(
        default="hookline-dev-secret-change-in-production",
        repr=False,
    )
    auth_cookie_secure: bool = False

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def effective_database_url(self) -> str:
        """Use NEON_DATABASE_URL when configured, otherwise fall back to DATABASE_URL."""
        return self.neon_database_url.strip() or self.database_url

    @property
    def cors_origins_list(self) -> list[str]:
        """Split comma-separated CORS origins into a clean list."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def allowed_hosts_set(self) -> set[str]:
        """Return normalized allowed Host header values."""
        return {host.strip().lower() for host in self.allowed_hosts.split(",") if host.strip()}

    @property
    def rate_limits(self) -> dict[str, int]:
        """Return per-minute rate limit buckets."""
        return {
            "read": self.rate_limit_read,
            "write": self.rate_limit_write,
            "resolve": self.rate_limit_resolve,
            "auth": self.rate_limit_auth,
        }


settings = Settings()
