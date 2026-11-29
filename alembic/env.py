"""Alembic migration environment binding SQLAlchemy Base.metadata to Settings.DATABASE_URL.

Architectural Role (Database Migration Layer):
- Ensures Alembic tracks every ORM model in `backend/app/models/`.
- Reuses `backend/app/core/config.py:settings` so migrations work identically against
  local PostgreSQL or Supabase PgBouncer connection poolers (`prepare_threshold=None`).
- Supports both online migrations (`alembic upgrade head`) and offline SQL script generation.
"""

import logging
import os
from logging.config import fileConfig

from alembic import context
from sqlalchemy import engine_from_config, pool

from backend.app.core.config import settings
from backend.app.database.supabase_client import Base

# Import all ORM models so Base.metadata includes every authoritative table
from backend.app.models import (  # noqa: F401
    DBAppNotification,
    DBAuditEvent,
    DBConfigRule,
    DBImportBatch,
    DBMaintenanceIncident,
    DBPerformanceException,
    DBProductionRecord,
    DBThresholdApprovalRequest,
    DBUser,
    DBValidationError,
    FlexibleUTCDateTime,
)

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

alembic_env_logger = logging.getLogger("alembic.env")
database_url = settings.require_database_url()
alembic_env_logger.info(
    "Targeting Supabase PostgreSQL database via %s (supabase_pooler=%s).",
    settings.DB_CONFIG_SOURCE,
    settings.IS_SUPABASE_POOLER,
)

# Escape '%' characters because ConfigParser treats '%' as interpolation syntax.
config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Emit SQL migration scripts without opening a live PostgreSQL database connection."""
    url = config.get_main_option("sqlalchemy.url")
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


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()

