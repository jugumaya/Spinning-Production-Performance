"""SQLAlchemy ORM model for spinning floor production records and computed KPIs."""

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base, FlexibleUTCDateTime


class DBProductionRecord(Base):
    """Stores validated and quarantined spinning floor production log rows, KPIs, and soft-delete flags."""

    __tablename__ = "production_records"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    import_batch_id: Mapped[Optional[str]] = mapped_column(String(100), default="BATCH-INITIAL-01", nullable=True)
    row_index: Mapped[int] = mapped_column(Integer, nullable=False)
    production_order_id: Mapped[str] = mapped_column(String(50), nullable=False)
    log_date: Mapped[str] = mapped_column(String(20), nullable=False)
    stage_name: Mapped[str] = mapped_column(String(50), nullable=False)
    machine_id: Mapped[str] = mapped_column(String(50), nullable=False)
    shift_name: Mapped[str] = mapped_column(String(50), nullable=False)
    output_qty_kg: Mapped[float] = mapped_column(Float, nullable=False)
    target_qty_kg: Mapped[float] = mapped_column(Float, nullable=False)
    input_qty_kg: Mapped[float] = mapped_column(Float, nullable=False)
    downtime_mins: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)
    batch_no: Mapped[Optional[str]] = mapped_column(String(50), default="BATCH-STD", nullable=True)
    operator_name: Mapped[Optional[str]] = mapped_column(String(100), default="Unassigned", nullable=True)
    yarn_count: Mapped[Optional[str]] = mapped_column(String(50), default="30s Ne Combed", nullable=True)
    target_achievement_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    wastage_qty_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    wastage_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    efficiency_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    is_valid: Mapped[Optional[bool]] = mapped_column(Boolean, default=True, nullable=True)
    validation_errors_json: Mapped[Optional[str]] = mapped_column(Text, default="[]", nullable=True)
    raw_record_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    manually_edited: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)
    edit_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_deleted: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)
    deleted_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)
    deleted_by: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    deletion_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
