"""Centralized runtime configuration for the FastAPI + Supabase PostgreSQL backend.

Loads `.env` files non-destructively (shell/platform environment variables always
take precedence), supports both full PostgreSQL URIs (`DATABASE_URL` /
`SUPABASE_DB_URL`), libpq key-value connection strings, and discrete Supabase
parameter env vars (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`),
enforces SSL (`sslmode=require`) for remote hosts, detects Supabase PgBouncer
poolers, and constructs explicit CORS allowlists.
"""

# Stdlib logging, OS env lookup, and shell-style quoting parser for libpq DSN strings
import logging
import os
import shlex
# Pathlib for locating `.env` files cleanly across repo root, backend/, and CWD
from pathlib import Path
from typing import Dict, List, Optional
# URL parsing and escaping utilities for building safe PostgreSQL connection URIs
from urllib.parse import parse_qsl, quote, urlencode, urlparse, urlunparse

# Non-mutating `.env` parser so existing shell environment variables always take precedence
from dotenv import dotenv_values

# Project root and backend directory paths used to locate `.env` configuration files.
BASE_DIR = Path(__file__).resolve().parent.parent.parent.parent
BACKEND_DIR = BASE_DIR / "backend"


def _detect_env_encoding(path: Path) -> str:
    """Detect UTF-16 vs UTF-8 encoding so Windows-edited `.env` files load cleanly."""
    raw = path.read_bytes()[:64]
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")) or b"\x00" in raw:
        return "utf-16"
    return "utf-8-sig"


def _load_env_file(path: Path) -> bool:
    """Populate missing or blank environment variables from a `.env` file without overriding shell vars."""
    if not path.is_file():
        return False
    encoding = _detect_env_encoding(path)
    values = dotenv_values(path, encoding=encoding)
    for key, value in values.items():
        if value is None:
            continue
        # Strip any leftover UTF-8 BOM from key names before checking `os.environ`.
        clean_key = key.lstrip("\ufeff").strip()
        if not clean_key:
            continue
        existing = os.environ.get(clean_key)
        if existing is None or not existing.strip():
            os.environ[clean_key] = value
    return True


# Load root .env first, then backend/.env, then current working directory .env
ROOT_ENV_FILE = BASE_DIR / ".env"
BACKEND_ENV_FILE = BACKEND_DIR / ".env"
CWD_ENV_FILE = Path.cwd() / ".env"
_candidate_env_files: List[Path] = []
for _candidate in (ROOT_ENV_FILE, BACKEND_ENV_FILE, CWD_ENV_FILE):
    if _candidate not in _candidate_env_files:
        _candidate_env_files.append(_candidate)

ENV_FILES_LOADED: List[str] = [
    str(_path) for _path in _candidate_env_files if _load_env_file(_path)
]

logger = logging.getLogger("eurobangla.config")


def _clean_db_user(raw_user: str, host: str = "") -> str:
    """Sanitize accidental ',hostname' suffixes when copying Supabase pooler fields."""
    cleaned = raw_user.strip()
    if "," in cleaned:
        left, right = cleaned.split(",", 1)
        if not host or right.strip().lower() == host.strip().lower() or "." in right:
            cleaned = left.strip()
    return cleaned


def _parse_libpq_kv_dsn(raw_dsn: str) -> Optional[Dict[str, str]]:
    """Parse PostgreSQL libpq 'host=... port=... database=... user=...' strings."""
    text = raw_dsn.strip()
    if "://" in text or "=" not in text:
        return None
    try:
        tokens = shlex.split(text.replace("\n", " "))
    except ValueError:
        tokens = text.replace("\n", " ").split()
    kv: Dict[str, str] = {}
    for token in tokens:
        if "=" not in token:
            continue
        k, v = token.split("=", 1)
        kv[k.strip().lower()] = v.strip()
    if not any(k in kv for k in ("host", "hostaddr", "dbname", "database", "user")):
        return None
    return kv


def _build_pg_url(
    host: str,
    port: str = "5432",
    dbname: str = "postgres",
    user: str = "postgres",
    password: str = "",
    sslmode: Optional[str] = None,
) -> str:
    """Assemble a URL-encoded SQLAlchemy `postgresql+psycopg://` connection URI from discrete parameters."""
    clean_host = host.strip()
    clean_port = str(port or "5432").strip()
    clean_db = (dbname or "postgres").strip().lstrip("/")
    clean_user = _clean_db_user(user or "postgres", clean_host)
    clean_pass = password or ""

    if clean_pass == "[YOUR-SUPABASE-DB-PASSWORD]":
        logger.warning(
            "Database password still contains placeholder '[YOUR-SUPABASE-DB-PASSWORD]'. Set your real Supabase DB password in .env."
        )
    elif not clean_pass and clean_host not in {"localhost", "127.0.0.1", "::1"}:
        logger.warning(
            "DB host '%s' configured without DB_PASSWORD / password in environment.", clean_host
        )

    auth = quote(clean_user, safe=".")
    if clean_pass:
        auth = f"{auth}:{quote(clean_pass, safe='')}"
    base = f"postgresql+psycopg://{auth}@{clean_host}:{clean_port}/{quote(clean_db, safe='')}"
    if sslmode:
        return f"{base}?{urlencode({'sslmode': sslmode})}"
    return base


def _resolve_raw_database_config() -> tuple[Optional[str], str]:
    """Locate PostgreSQL connection info from full URL env vars or discrete DB_* / PG* env vars."""
    # Prefer full connection URI env vars first when populated and non-placeholder.
    direct = os.getenv("DATABASE_URL") or os.getenv("SUPABASE_DB_URL")
    if direct and direct.strip():
        if "[YOUR-SUPABASE-DB-PASSWORD]" in direct:
            logger.warning(
                "DATABASE_URL still contains placeholder '[YOUR-SUPABASE-DB-PASSWORD]'. Replace it with your actual Supabase DB password in .env."
            )
            return None, "placeholder_fallback"
        return direct.strip(), "DATABASE_URL"

    # Fall back to discrete host/port/db/user/password env vars (e.g., DB_HOST or libpq PGHOST).

    host = (
        os.getenv("DB_HOST")
        or os.getenv("PGHOST")
        or os.getenv("SUPABASE_DB_HOST")
        or os.getenv("host")
        or ""
    ).strip()
    if not host:
        return None, "unconfigured"

    port = (
        os.getenv("DB_PORT")
        or os.getenv("PGPORT")
        or os.getenv("SUPABASE_DB_PORT")
        or os.getenv("port")
        or "5432"
    ).strip()
    dbname = (
        os.getenv("DB_NAME")
        or os.getenv("PGDATABASE")
        or os.getenv("SUPABASE_DB_NAME")
        or os.getenv("database")
        or os.getenv("dbname")
        or "postgres"
    ).strip()
    user = (
        os.getenv("DB_USER")
        or os.getenv("PGUSER")
        or os.getenv("SUPABASE_DB_USER")
        or os.getenv("user")
        or "postgres"
    ).strip()
    password = (
        os.getenv("DB_PASSWORD")
        or os.getenv("PGPASSWORD")
        or os.getenv("SUPABASE_DB_PASSWORD")
        or os.getenv("password")
        or ""
    ).strip()
    if password == "[YOUR-SUPABASE-DB-PASSWORD]":
        logger.warning(
            "DB_PASSWORD still contains placeholder '[YOUR-SUPABASE-DB-PASSWORD]'. Replace it with your actual Supabase DB password in .env."
        )
        return None, "placeholder_fallback"
    sslmode = (os.getenv("DB_SSLMODE") or os.getenv("PGSSLMODE") or "").strip() or None
    return _build_pg_url(host=host, port=port, dbname=dbname, user=user, password=password, sslmode=sslmode), "DB_HOST"


def normalize_database_url(raw_url: Optional[str]) -> str:
    """Normalize PostgreSQL/Supabase URL or libpq DSN for SQLAlchemy 2.x + Psycopg 3 with SSL."""
    if not raw_url or not raw_url.strip():
        raise ValueError("DATABASE_URL is required and must point to Supabase PostgreSQL.")

    url = raw_url.strip()

    kv = _parse_libpq_kv_dsn(url)
    if kv is not None:
        url = _build_pg_url(
            host=kv.get("host") or kv.get("hostaddr") or "localhost",
            port=kv.get("port") or "5432",
            dbname=kv.get("dbname") or kv.get("database") or "postgres",
            user=kv.get("user") or "postgres",
            password=kv.get("password") or os.getenv("DB_PASSWORD") or os.getenv("SUPABASE_DB_PASSWORD") or "",
            sslmode=kv.get("sslmode"),
        )

    # Ensure SQLAlchemy loads the Psycopg 3 driver (`postgresql+psycopg://`).
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg://", 1)
    elif url.startswith("postgresql://") and "+psycopg" not in url:
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)

    if "[YOUR-SUPABASE-DB-PASSWORD]" in url:
        logger.warning(
            "DATABASE_URL still contains placeholder '[YOUR-SUPABASE-DB-PASSWORD]'. Replace it with your actual Supabase DB password in .env."
        )

    parsed = urlparse(url)
    if not parsed.scheme.startswith("postgresql"):
        raise ValueError(f"Unsupported database scheme '{parsed.scheme}'. Only Supabase PostgreSQL is supported.")

    host = (parsed.hostname or "").lower()
    is_local = host in {"localhost", "127.0.0.1", "::1"}
    query_params = dict(parse_qsl(parsed.query, keep_blank_values=True))

    # Strip accidental ',hostname' suffix from username in URL netloc if present
    if parsed.username and "," in parsed.username:
        cleaned_user = _clean_db_user(parsed.username, host)
        port_part = f":{parsed.port}" if parsed.port else ""
        pw_part = f":{parsed.password}" if parsed.password is not None else ""
        parsed = parsed._replace(netloc=f"{cleaned_user}{pw_part}@{parsed.hostname}{port_part}")

    # Enforce SSL for Supabase and remote PostgreSQL hosts unless explicitly specified
    if not is_local and "sslmode" not in query_params:
        query_params["sslmode"] = os.getenv("DB_SSLMODE", "require").strip() or "require"

    return urlunparse(parsed._replace(query=urlencode(query_params)))


def _parse_cors_origins() -> List[str]:
    """Build the allowed browser CORS origins list from local dev defaults and env overrides."""
    app_env = os.getenv("APP_ENV", "development").strip().lower()
    origins: List[str] = []
    if app_env != "production":
        origins.extend([
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ])
    raw_cors = os.getenv("CORS_ORIGINS", "")
    for item in raw_cors.split(","):
        cleaned = item.strip().rstrip("/")
        if cleaned and cleaned != "*" and cleaned not in origins:
            origins.append(cleaned)

    for env_key in ("FRONTEND_URL", "APP_URL"):
        val = os.getenv(env_key, "").strip().rstrip("/")
        if val and val.startswith(("http://", "https://")) and val not in origins:
            origins.append(val)
    return origins


class Settings:
    """Singleton configuration container holding runtime, database, Supabase Auth, CORS, and seed flags."""

    # Identity & server binding settings
    PROJECT_NAME: str = "EuroBangla IT - Spinning Production Performance Monitoring, Analysis & Exception Detection System"
    API_VERSION: str = "2.2.0"
    APP_ENV: str = os.getenv("APP_ENV", "development").strip().lower()
    FASTAPI_HOST: str = os.getenv("FASTAPI_HOST", "127.0.0.1")
    FASTAPI_PORT: int = int(os.getenv("PORT") or os.getenv("FASTAPI_PORT", "8000"))

    # Resolved SQLAlchemy database connection settings for Supabase PostgreSQL
    ENV_FILES_LOADED: List[str] = ENV_FILES_LOADED
    _raw_db_url, DB_CONFIG_SOURCE = _resolve_raw_database_config()
    DATABASE_URL: str = normalize_database_url(_raw_db_url) if _raw_db_url else ""
    IS_SUPABASE_POOLER: bool = "pooler.supabase.com" in DATABASE_URL.lower()

    @classmethod
    def require_database_url(cls) -> str:
        """Fail fast at startup or DB access if Supabase PostgreSQL credentials are missing or still placeholders."""
        if cls.DATABASE_URL:
            return cls.DATABASE_URL
        if not cls.ENV_FILES_LOADED:
            raise RuntimeError(
                f"Supabase PostgreSQL is not configured. No .env file found at '{ROOT_ENV_FILE}' or '{BACKEND_ENV_FILE}' "
                "and neither DATABASE_URL nor DB_HOST is set in the environment."
            )
        raise RuntimeError(
            f"Supabase PostgreSQL is not configured. Loaded {', '.join(cls.ENV_FILES_LOADED)}, "
            "but DATABASE_URL/SUPABASE_DB_URL and DB_HOST are blank or contain placeholders."
        )

    # Supabase Auth JWT & JWKS verification endpoints (reuses VITE_SUPABASE_URL if backend SUPABASE_URL omitted)
    SUPABASE_URL: str = (os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL") or "").strip().rstrip("/")
    SUPABASE_JWKS_URL: str = (
        os.getenv("SUPABASE_JWKS_URL", "").strip()
        or (f"{SUPABASE_URL}/auth/v1/.well-known/jwks.json" if SUPABASE_URL else "")
    )
    SUPABASE_JWT_ISSUER: str = (
        os.getenv("SUPABASE_JWT_ISSUER", "").strip()
        or (f"{SUPABASE_URL}/auth/v1" if SUPABASE_URL else "")
    )
    SUPABASE_JWT_SECRET: str = os.getenv("SUPABASE_JWT_SECRET", "").strip()
    SUPABASE_JWT_AUDIENCE: str = os.getenv("SUPABASE_JWT_AUDIENCE", "authenticated").strip() or "authenticated"
    SUPABASE_JWKS_CACHE_TTL_SECONDS: int = int(os.getenv("SUPABASE_JWKS_CACHE_TTL_SECONDS", "300"))

    # Allowed frontend browser origins and optional regex for hosted preview deployments
    CORS_ORIGINS: List[str] = _parse_cors_origins()
    CORS_ORIGIN_REGEX: Optional[str] = os.getenv("CORS_ORIGIN_REGEX", "").strip() or None


# Shared singleton imported across FastAPI routers, services, and DB initialization
settings = Settings()
