"""Database layer package re-exporting Supabase PostgreSQL engine and session primitives."""

from backend.app.database.supabase_client import (
    Base,
    SessionLocal,
    build_postgres_engine,
    check_database_connection,
    engine,
    get_active_engine,
)

__all__ = [
    "Base",
    "build_postgres_engine",
    "engine",
    "SessionLocal",
    "get_active_engine",
    "check_database_connection",
]
