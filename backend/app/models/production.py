"""SQLAlchemy ORM model for spinning floor production records and computed KPIs."""

# Datetime and nullable typing helpers
from datetime import datetime
from typing import Optional

# SQLAlchemy scalar column types and index builder
from sqlalchemy import Boolean, Float, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

# Shared declarative Base and UTC timestamp converter
from backend.app.models.base import Base, FlexibleUTCDateTime

#This file defines the production record model and its database fields.

class DBProductionRecord(Base):
    """Stores validated and quarantined spinning floor production log rows, KPIs, and soft-delete flags."""

    __tablename__ = "production_records"
    # Composite indexes optimizing batch-scoped reads, stage/shift filtering, and active record queries
    __table_args__ = (
        Index("idx_prod_rec_batch", "import_batch_id"),  # Fast active dataset scoping
        Index("idx_prod_rec_stage_shift_date", "stage_name", "shift_name", "log_date"),  # Fast stage/shift analytics queries
        Index("idx_prod_rec_machine", "machine_id"),  # Fast machine comparison grouping
        Index("idx_prod_rec_validity", "is_valid", "is_deleted"),  # Separates valid KPI rows from quarantined/deleted rows
    )
    id: Mapped[str] = mapped_column(String(100), primary_key=True)  # Unique production record identifier (REC-...)
    import_batch_id: Mapped[Optional[str]] = mapped_column(String(100), default="BATCH-INITIAL-01", nullable=True)  # Originating batch ID
    row_index: Mapped[int] = mapped_column(Integer, nullable=False)  # 1-based row position inside the uploaded ERP file
    production_order_id: Mapped[str] = mapped_column(String(50), nullable=False)  # ERP work/production order code
    log_date: Mapped[str] = mapped_column(String(20), nullable=False)  # Production log date in ISO YYYY-MM-DD format
    stage_name: Mapped[str] = mapped_column(String(50), nullable=False)  # Canonical spinning stage (Blow Room through Winding)
    machine_id: Mapped[str] = mapped_column(String(50), nullable=False)  # Spinning machine identifier (e.g. BR-01, RF-08)
    shift_name: Mapped[str] = mapped_column(String(50), nullable=False)  # Standardized shift label (Shift A/B/C or full label)
    output_qty_kg: Mapped[float] = mapped_column(Float, nullable=False)  # Actual yarn/sliver/roving output produced (kg)
    target_qty_kg: Mapped[float] = mapped_column(Float, nullable=False)  # Planned shift output target (kg)
    input_qty_kg: Mapped[float] = mapped_column(Float, nullable=False)  # Raw material fed into the stage (kg)
    downtime_mins: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)  # Unplanned machine stoppage duration (minutes)
    batch_no: Mapped[Optional[str]] = mapped_column(String(50), default="BATCH-STD", nullable=True)  # Cotton/yarn lot identifier
    operator_name: Mapped[Optional[str]] = mapped_column(String(100), default="Unassigned", nullable=True)  # Assigned floor operator name
    yarn_count: Mapped[Optional[str]] = mapped_column(String(50), default="30s Ne Combed", nullable=True)  # Yarn count specification (e.g. 30s Ne Combed)
    target_achievement_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)  # Computed KPI: (output / target) * 100
    wastage_qty_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)  # Computed KPI: input_qty_kg - output_qty_kg
    wastage_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)  # Computed KPI: (wastage / input) * 100
    efficiency_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)  # Computed KPI accounting for utilization/conversion
    is_valid: Mapped[Optional[bool]] = mapped_column(Boolean, default=True, nullable=True)  # True when row passed Tier-2 business rules
    validation_errors_json: Mapped[Optional[str]] = mapped_column(Text, default="[]", nullable=True)  # JSON list of field validation errors
    raw_record_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Preserved JSON snapshot of original unvalidated cells
    manually_edited: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)  # True if repaired via Validation Lab inline edit
    edit_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Reason note provided during manual record correction
    is_deleted: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)  # Soft-delete flag hiding excluded rows from KPIs
    deleted_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)  # UTC timestamp of soft-deletion
    deleted_by: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # User who excluded/deleted the row
    deletion_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Audit justification for excluding the record
