"""SQLAlchemy ORM model for rule-detected production performance exceptions."""

from datetime import datetime
from typing import Optional

from sqlalchemy import String, Text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base, FlexibleUTCDateTime


class DBPerformanceException(Base):
    """Stores detected KPI anomalies (target deficits, excessive wastage, or downtime breaches) and triage state."""

    __tablename__ = "performance_exceptions"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    record_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    category: Mapped[str] = mapped_column(String(50), nullable=False)
    severity: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    log_date: Mapped[str] = mapped_column(String(20), nullable=False)
    stage_name: Mapped[str] = mapped_column(String(50), nullable=False)
    machine_id: Mapped[str] = mapped_column(String(50), nullable=False)
    shift_name: Mapped[str] = mapped_column(String(50), nullable=False)
    production_order_id: Mapped[str] = mapped_column(String(50), nullable=False)
    triggering_rule: Mapped[str] = mapped_column(String(50), nullable=False)
    metric_name: Mapped[str] = mapped_column(String(50), nullable=False)
    threshold_value: Mapped[str] = mapped_column(String(50), nullable=False)
    actual_value: Mapped[str] = mapped_column(String(50), nullable=False)
    status: Mapped[Optional[str]] = mapped_column(String(50), default="New Alert", nullable=True)
    created_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)
    assigned_to: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)
    resolved_by: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    resolution_summary: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    review_notes_json: Mapped[Optional[str]] = mapped_column(Text, default="[]", nullable=True)
