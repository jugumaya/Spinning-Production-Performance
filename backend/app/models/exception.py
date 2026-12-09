"""SQLAlchemy ORM model for rule-detected production performance exceptions."""

# Datetime and nullable attribute type annotations
from datetime import datetime
from typing import Optional

# SQLAlchemy column types and table index helpers
from sqlalchemy import Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

# Shared declarative Base and UTC timestamp TypeDecorator
from backend.app.models.base import Base, FlexibleUTCDateTime


class DBPerformanceException(Base):
    """Stores detected KPI anomalies (target deficits, excessive wastage, or downtime breaches) and triage state."""

    __tablename__ = "performance_exceptions"
    # Indexes supporting exception queue triage by status/severity, machine filtering, and record joins
    __table_args__ = (
        Index("idx_exceptions_status_sev", "status", "severity"),  # Fast filtering in Exception Tracker queues
        Index("idx_exceptions_machine", "machine_id"),  # Fast machine-level anomaly lookups
        Index("idx_exceptions_record", "record_id"),  # Links alerts cleanly back to `production_records`
    )
    id: Mapped[str] = mapped_column(String(100), primary_key=True)  # Unique exception alert identifier (EXC-...)
    record_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Source `production_records.id`
    category: Mapped[str] = mapped_column(String(50), nullable=False)  # Exception group (Target Achievement, Wastage, Downtime, etc.)
    severity: Mapped[str] = mapped_column(String(20), nullable=False)  # Critical vs Warning classification
    title: Mapped[str] = mapped_column(String(200), nullable=False)  # Short headline rendered in alert cards and notifications
    description: Mapped[str] = mapped_column(Text, nullable=False)  # Detailed threshold comparison explanation
    log_date: Mapped[str] = mapped_column(String(20), nullable=False)  # YYYY-MM-DD date from the offending production log
    stage_name: Mapped[str] = mapped_column(String(50), nullable=False)  # Spinning stage where anomaly occurred
    machine_id: Mapped[str] = mapped_column(String(50), nullable=False)  # Machine identifier flagged for review
    shift_name: Mapped[str] = mapped_column(String(50), nullable=False)  # Shift label (Shift A/B/C)
    production_order_id: Mapped[str] = mapped_column(String(50), nullable=False)  # Linked ERP order ID
    triggering_rule: Mapped[str] = mapped_column(String(50), nullable=False)  # Identifier of the threshold rule that fired
    metric_name: Mapped[str] = mapped_column(String(50), nullable=False)  # KPI field tested (e.g. target_achievement_pct, wastage_pct)
    threshold_value: Mapped[str] = mapped_column(String(50), nullable=False)  # Configured limit value at evaluation time
    actual_value: Mapped[str] = mapped_column(String(50), nullable=False)  # Measured KPI value that breached the threshold
    status: Mapped[Optional[str]] = mapped_column(String(50), default="New Alert", nullable=True)  # Triage status (New Alert, Under Investigation, Resolved)
    created_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)  # UTC timestamp when alert was generated
    updated_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)  # UTC timestamp of latest triage update
    assigned_to: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Investigator assigned to root-cause analysis
    resolved_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)  # UTC timestamp when closed/resolved
    resolved_by: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # User who marked the exception resolved
    resolution_summary: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Corrective action summary recorded on closure
    review_notes_json: Mapped[Optional[str]] = mapped_column(Text, default="[]", nullable=True)  # JSON array of chronological ExceptionReviewNote entries
