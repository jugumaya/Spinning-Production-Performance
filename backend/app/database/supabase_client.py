"""SQLAlchemy 2.x database engine and session factory for Supabase PostgreSQL.

Architectural Role (Data Access / Persistence Layer):
- Configures the shared SQLAlchemy Engine (`engine`) and `SessionLocal` factory using
  the Psycopg 3 driver (`postgresql+psycopg://`).
- Consumed by `core/dependencies.py:get_db()` to give every FastAPI route/controller
  an isolated request-scoped database session, and by `bootstrap_service.py` at startup.
"""

import os
from typing import Any, Dict

from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker

from backend.app.core.config import settings

# Declarative base class inherited by all ORM table models in `backend/app/models/`.
Base = declarative_base()


def build_postgres_engine(database_url: str):
    """Create a pooled SQLAlchemy engine tuned for Supabase PostgreSQL / PgBouncer."""
    connect_args: Dict[str, Any] = {}
    # Disable server-side prepared statement caching (`prepare_threshold=None`) when connecting
    # through Supabase PgBouncer transaction poolers, which do not preserve prepared statements across connections.
    if settings.IS_SUPABASE_POOLER or os.getenv("DB_DISABLE_PREPARED_STATEMENTS", "true").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }:
        connect_args["prepare_threshold"] = None

    # `pool_pre_ping=True` tests pooled sockets before handing them to a request, preventing stale EOF errors.
    # `pool_recycle` periodically refreshes long-lived connections before Supabase/cloud idle timeouts drop them.
    return create_engine(
        database_url,
        connect_args=connect_args,
        pool_pre_ping=True,
        pool_recycle=int(os.getenv("DB_POOL_RECYCLE", "300")),
        pool_size=int(os.getenv("DB_POOL_SIZE", "5")),
        max_overflow=int(os.getenv("DB_MAX_OVERFLOW", "10")),
    )


# Lazily initialized only when a valid DATABASE_URL is configured so CLI/tests can inspect settings first.
engine = build_postgres_engine(settings.DATABASE_URL) if settings.DATABASE_URL else None
# `SessionLocal` disables autocommit/autoflush so routes explicitly control transaction boundaries via `db.commit()`.
SessionLocal = (
    sessionmaker(autocommit=False, autoflush=False, bind=engine)
    if engine is not None
    else None
)


def get_active_engine():
    """Return the active SQLAlchemy engine or raise a descriptive configuration error."""
    if engine is None:
        settings.require_database_url()
    return engine


def check_database_connection() -> bool:
    """Executes a lightweight `SELECT 1` connectivity check against Supabase PostgreSQL (used by `/api/health`)."""
    active_engine = get_active_engine()
    with active_engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return True
