"""Alembic migration environment binding SQLAlchemy Base.metadata to Settings.DATABASE_URL.

Architectural Role (Database Migration Layer):
- Ensures Alembic tracks every ORM model in `backend/app/models/`.
- Reuses `backend/app/core/config.py:settings` so migrations work identically against
  local PostgreSQL or Supabase PgBouncer connection poolers (`prepare_threshold=None`).
- Supports both online migrations (`alembic upgrade head`) and offline SQL script generation.
"""

# Standard library logging and environment flags
import logging
import os
from logging.config import fileConfig

# Alembic runtime context and SQLAlchemy engine/NullPool factories
from alembic import context
from sqlalchemy import engine_from_config, pool

# Shared runtime settings and declarative SQLAlchemy metadata base
from backend.app.core.config import settings
from backend.app.database.supabase_client import Base

# Import all ORM models so Base.metadata includes every authoritative table
from backend.app.models import (  # noqa: F401
    DBAppNotification,
    DBAuditEvent,
    DBConfigRule,
    DBImportBatch,
    DBPerformanceException,
    DBProductionRecord,
    DBThresholdApprovalRequest,
    DBUser,
    DBValidationError,
    FlexibleUTCDateTime,
)

# Active Alembic configuration loaded from `alembic.ini`
config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Expose authoritative metadata so `alembic revision --autogenerate` and `upgrade head` see all tables.
alembic_env_logger = logging.getLogger("alembic.env")
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Emit PostgreSQL SQL migration scripts without opening a live database connection."""
    url = settings.DATABASE_URL or "postgresql+psycopg://localhost/postgres"
    # Escape '%' characters required by Python ConfigParser interpolation in URL-encoded passwords.
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        compare_type=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Execute migrations directly against Supabase PostgreSQL using NullPool and optional PgBouncer settings."""
    database_url = settings.require_database_url()
    alembic_env_logger.info(
        "Targeting Supabase PostgreSQL database via %s (supabase_pooler=%s).",
        settings.DB_CONFIG_SOURCE,
        settings.IS_SUPABASE_POOLER,
    )
    # Escape '%' in DB passwords before injecting into ConfigParser.
    config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
    configuration = config.get_section(config.config_ini_section, {})
    configuration["sqlalchemy.url"] = database_url

    # Disable psycopg3 prepared statements when connected through Supabase PgBouncer transaction pooling.
    connect_args = {}
    if settings.IS_SUPABASE_POOLER or os.getenv("DB_DISABLE_PREPARED_STATEMENTS", "true").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }:
        connect_args["prepare_threshold"] = None

    # Short-lived migration CLI invocations use NullPool so connections close cleanly upon exit.
    connectable = engine_from_config(
        configuration,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
        connect_args=connect_args,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
        )

        with context.begin_transaction():
            context.run_migrations()


# Dispatch offline SQL emit vs live transactional migration execution.
if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
