"""SQLAlchemy ORM models for ERP upload batches and field-level validation quarantine rows."""

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base, FlexibleUTCDateTime


class DBImportBatch(Base):
    """Tracks each Excel/CSV upload batch, schema verification metadata, row counts, and active dataset scope."""

    __tablename__ = "import_batches"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    upload_date: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)
    uploaded_by: Mapped[str] = mapped_column(String(100), nullable=False)
    uploaded_by_id: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    user_role: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    total_rows: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)
    valid_rows: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)
    invalid_rows: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)
    exceptions_detected: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)
    status: Mapped[Optional[str]] = mapped_column(String(50), default="completed", nullable=True)
    parent_batch_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    version: Mapped[Optional[int]] = mapped_column(Integer, default=1, nullable=True)
    correction_cycle: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)
    is_corrected_batch: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)
    original_columns_json: Mapped[Optional[str]] = mapped_column(Text, default="[]", nullable=True)
    column_mapping_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)
    format_verified: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)
    format_verification_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)
    warning_rows: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)
    passed_rows: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)
    is_active_scope: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)


class DBValidationError(Base):
    """Quarantine log of field-level validation errors discovered during ingestion and their inline corrections."""

    __tablename__ = "validation_quarantine_log"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    record_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    import_batch_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    row_index: Mapped[int] = mapped_column(Integer, nullable=False)
    production_order_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    machine_id: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    field_name: Mapped[str] = mapped_column(String(64), nullable=False)
    observed_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    original_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    corrected_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    correction_status: Mapped[Optional[str]] = mapped_column(String(32), default="pending", nullable=True)
    error_code: Mapped[str] = mapped_column(String(64), nullable=False)
    error_message: Mapped[str] = mapped_column(Text, nullable=False)
    expected_guidance: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    severity: Mapped[Optional[str]] = mapped_column(String(32), default="critical", nullable=True)
    suggested_action: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_resolved: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)
    resolved_by: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)
    resolution_action: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)
