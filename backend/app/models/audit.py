"""SQLAlchemy ORM model for the immutable system audit ledger."""

# Python datetime and optional field typing for ORM mapped columns
from datetime import datetime
from typing import Optional

# SQLAlchemy column types and index definitions
from sqlalchemy import Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

# Shared declarative Base and timezone-aware UTC timestamp type decorator
from backend.app.models.base import Base, FlexibleUTCDateTime


class DBAuditEvent(Base):
    """Immutable audit trail recording authentication events, data imports, edits, rules changes, and exports."""

    __tablename__ = "system_audit_logs"
    # Composite indexes supporting fast timeline sorting, actor lookup, and category filtering
    __table_args__ = (
        Index("idx_audit_logs_timestamp", "timestamp"),  # Speeds up chronological DESC audit queries
        Index("idx_audit_logs_user", "user_id"),  # Speeds up filtering audit entries by actor ID
        Index("idx_audit_logs_category", "category"),  # Speeds up tab/module category filters
    )
    id: Mapped[str] = mapped_column(String(100), primary_key=True)  # Unique audit event identifier (e.g. AUD-...)
    timestamp: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)  # Exact UTC event timestamp
    user_id: Mapped[str] = mapped_column(String(50), nullable=False)  # Acting user ID from `users.id` (or 'SYSTEM')
    user_name: Mapped[str] = mapped_column(String(100), nullable=False)  # Actor full name snapshot at event time
    user_role: Mapped[str] = mapped_column(String(100), nullable=False)  # Canonical RBAC role snapshot at event time
    category: Mapped[str] = mapped_column(String(50), nullable=False)  # Domain category (AUTHENTICATION, DATA_IMPORT, etc.)
    action: Mapped[str] = mapped_column(String(100), nullable=False)  # Specific action code (e.g. USER_LOGIN, IMPORT_PRODUCTION_BATCH)
    details: Mapped[str] = mapped_column(Text, nullable=False)  # Human-readable narrative describing the event
    target_resource: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Affected entity/batch/rule ID if applicable
    status: Mapped[Optional[str]] = mapped_column(String(50), default="SUCCESS", nullable=True)  # Outcome status (SUCCESS / DENIED / FAILED)
    previous_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Serialized before-state for edits and threshold updates
    new_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Serialized after-state for edits and threshold updates
    action_result: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Concise outcome code or summary label
    related_batch_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Linked import batch ID for dataset-scoped actions
    metadata_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)  # Extensible JSON payload with extra context
