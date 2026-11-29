"""Shared SQLAlchemy declarative Base and UTC DateTime TypeDecorator."""

from datetime import datetime

from sqlalchemy import DateTime, TypeDecorator

from backend.app.database.supabase_client import Base
from backend.app.utils.datetime_utils import as_utc_datetime


class FlexibleUTCDateTime(TypeDecorator):
    """Stores UTC datetimes natively while accepting ISO strings or datetime objects."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        """Normalize incoming Python datetimes or ISO strings to UTC before writing to PostgreSQL."""
        if value is None or value == "":
            return None
        return as_utc_datetime(value)

    def process_result_value(self, value, dialect):
        """Ensure timestamps read back from PostgreSQL are timezone-aware UTC datetimes."""
        if value is None or value == "":
            return None
        if isinstance(value, (datetime, str)):
            return as_utc_datetime(value)
        return value


__all__ = ["Base", "FlexibleUTCDateTime"]
