"""SQLAlchemy ORM models for ERP upload batches and field-level validation quarantine rows."""

# Python datetime and optional type hints for nullable ORM attributes
from datetime import datetime
from typing import Optional

# SQLAlchemy column types and index constructs
from sqlalchemy import Boolean, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

# Shared declarative Base and UTC datetime converter
from backend.app.models.base import Base, FlexibleUTCDateTime


class DBImportBatch(Base):
    """Tracks each Excel/CSV upload batch, schema verification metadata, row counts, and active dataset scope."""

    __tablename__ = "import_batches"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)  # Unique batch identifier (e.g. BATCH-..., BATCH-TEST-...)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)  # Original spreadsheet/CSV filename uploaded by user
    upload_date: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)  # UTC timestamp when upload occurred
    uploaded_by: Mapped[str] = mapped_column(String(100), nullable=False)  # Display name of uploading user
    uploaded_by_id: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)  # FK-style reference to `users.id`
    user_role: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Role of the uploader at ingestion time
    total_rows: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)  # Total parsed rows in uploaded file
    valid_rows: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)  # Rows passing Tier-2 validation without errors
    invalid_rows: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)  # Rows currently quarantined due to critical defects
    exceptions_detected: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)  # Performance exceptions triggered by valid rows
    status: Mapped[Optional[str]] = mapped_column(String(50), default="completed", nullable=True)  # Workflow state (uploaded, validated, validation_required, etc.)
    parent_batch_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Source batch ID if this batch was derived via correction cycle
    version: Mapped[Optional[int]] = mapped_column(Integer, default=1, nullable=True)  # Monotonic batch revision number
    correction_cycle: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)  # Count of inline/re-upload correction passes
    is_corrected_batch: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)  # True when generated after quarantine edits
    original_columns_json: Mapped[Optional[str]] = mapped_column(Text, default="[]", nullable=True)  # JSON array preserving exact uploaded header order
    column_mapping_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)  # JSON map of source header -> canonical ERP field
    format_verified: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)  # True once Tier-1 header inspection passes
    format_verification_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)  # Serialized Tier-1 header verification report
    warning_rows: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)  # Rows containing non-blocking soft warnings
    passed_rows: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)  # Rows passing all checks cleanly
    is_active_scope: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)  # Marks the sole default dataset powering live KPIs


class DBValidationError(Base):
    """Quarantine log of field-level validation errors discovered during ingestion and their inline corrections."""

    __tablename__ = "validation_quarantine_log"
    # Index on import_batch_id accelerates loading quarantined errors inside the Validation Lab
    __table_args__ = (Index("idx_validation_batch", "import_batch_id"),)
    id: Mapped[str] = mapped_column(String(100), primary_key=True)  # Unique validation error entry ID
    record_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Linked `production_records.id` if persisted
    import_batch_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Parent `import_batches.id`
    row_index: Mapped[int] = mapped_column(Integer, nullable=False)  # 1-based spreadsheet data row index
    production_order_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)  # Order ID context for user-friendly triage
    machine_id: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)  # Machine ID context for quick filtering
    field_name: Mapped[str] = mapped_column(String(64), nullable=False)  # Canonical ERP column that failed validation
    observed_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Invalid raw value found in the file
    original_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Preserved initial cell value before any edits
    corrected_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Operator/manager-entered replacement value
    correction_status: Mapped[Optional[str]] = mapped_column(String(32), default="pending", nullable=True)  # pending / manually_edited / resolved / excluded
    error_code: Mapped[str] = mapped_column(String(64), nullable=False)  # Machine-readable rule code (e.g. NEGATIVE_QTY, INVALID_DATE)
    error_message: Mapped[str] = mapped_column(Text, nullable=False)  # Clear explanation shown in the Validation Lab table
    expected_guidance: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Formatting hint telling users what valid input looks like
    severity: Mapped[Optional[str]] = mapped_column(String(32), default="critical", nullable=True)  # critical (blocking) vs warning (informational)
    suggested_action: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Remediation action hint surfaced in UI tooltips
    is_resolved: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)  # True once repaired, re-validated, or deleted
    resolved_by: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)  # User who resolved the validation issue
    resolved_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)  # UTC timestamp of resolution
    resolution_action: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)  # Action taken (e.g. inline_edit, soft_delete, re_import)
    created_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)  # UTC timestamp when quarantine entry was created
