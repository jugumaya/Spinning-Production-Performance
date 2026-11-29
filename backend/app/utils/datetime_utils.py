"""Timezone-aware UTC datetime helpers shared across ORM columns, routes, and services."""

from datetime import datetime, timezone
from typing import Any, Optional


def utc_now() -> datetime:
    """Return the current timezone-aware UTC datetime."""
    return datetime.now(timezone.utc)


def as_utc_datetime(value: Any) -> Optional[datetime]:
    """Convert an ISO-8601 string or datetime into a timezone-aware UTC datetime."""
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        # Treat naive datetimes as UTC so PostgreSQL TIMESTAMPTZ comparisons remain consistent.
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        # Normalize trailing 'Z' suffix for Python `fromisoformat()` compatibility across versions.
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        parsed = datetime.fromisoformat(raw)
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc)
    raise TypeError(f"Unsupported timestamp type: {type(value).__name__}")


def iso_timestamp(value: Any) -> Optional[str]:
    """Serialize a datetime or ISO string to a canonical UTC ISO-8601 string."""
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        dt = value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
        return dt.isoformat()
    return str(value)
