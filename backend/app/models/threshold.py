"""SQLAlchemy ORM models for global/scoped threshold configurations and approval requests."""

# Datetime and nullable typing helpers
from datetime import datetime
from typing import Optional

# SQLAlchemy scalar column types
from sqlalchemy import Boolean, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

# Shared declarative Base and UTC timestamp converter
from backend.app.models.base import Base, FlexibleUTCDateTime


class DBConfigRule(Base):
    """Stores global & scoped threshold limits plus persisted notification settings."""

    __tablename__ = "threshold_rules"
    id: Mapped[str] = mapped_column(String(50), primary_key=True, default="default")  # Singleton rule config row ID ('default')
    min_target_achievement_critical: Mapped[Optional[float]] = mapped_column(Float, default=75.0, nullable=True)  # Critical floor (%) for target achievement
    min_target_achievement_warning: Mapped[Optional[float]] = mapped_column(Float, default=85.0, nullable=True)  # Warning floor (%) for target achievement
    max_downtime_warning_mins: Mapped[Optional[int]] = mapped_column(Integer, default=45, nullable=True)  # Warning limit (mins) for machine stoppage
    max_downtime_critical_mins: Mapped[Optional[int]] = mapped_column(Integer, default=75, nullable=True)  # Critical limit (mins) for machine stoppage
    stage_wastage_thresholds: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)  # JSON map of per-stage wastage warning/critical %
    selected_scope_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)  # Last UI scope selection (stages/shifts/machines)
    scoped_rules_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)  # JSON dictionary of stage/shift/machine override rules
    notification_settings_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)  # Persisted alert dispatch channels and recipients
    flag_negative_wastage: Mapped[Optional[bool]] = mapped_column(Boolean, default=True, nullable=True)  # Enables flagging physical anomaly output > input
    enforce_unique_shift_machine_stage: Mapped[Optional[bool]] = mapped_column(Boolean, default=True, nullable=True)  # Rejects duplicate stage+machine+shift+date logs
    last_modified_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)  # UTC timestamp of most recent governance edit
    last_modified_by: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Admin who last saved configuration changes


class DBThresholdApprovalRequest(Base):
    """Production Manager-submitted requests proposing changes to KPI thresholds pending Admin review."""

    __tablename__ = "threshold_approval_requests"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)  # Unique approval ticket ID (REQ-...)
    submitted_by: Mapped[str] = mapped_column(String(100), nullable=False)  # Name of requesting Production Manager
    user_role: Mapped[str] = mapped_column(String(100), nullable=False)  # Role of requester at submission time
    user_id: Mapped[str] = mapped_column(String(50), nullable=False)  # User ID referencing `users.id`
    submitted_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)  # UTC timestamp when ticket was created
    parameter_name: Mapped[str] = mapped_column(String(100), nullable=False)  # Rule parameter being modified (e.g. wastage_critical_pct)
    stage_or_scope: Mapped[str] = mapped_column(String(100), nullable=False)  # Target scope label (e.g. Global or Ring Spinning)
    previous_value: Mapped[float] = mapped_column(Float, nullable=False)  # Active threshold value prior to proposal
    proposed_value: Mapped[float] = mapped_column(Float, nullable=False)  # Requested new threshold value
    justification: Mapped[str] = mapped_column(Text, nullable=False)  # Operational rationale required for Admin review
    status: Mapped[Optional[str]] = mapped_column(String(50), default="pending", nullable=True)  # pending / approved / rejected
    reviewed_by: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Admin who approved or rejected the ticket
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)  # UTC timestamp of Admin decision
    review_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # Optional decision notes recorded by Admin
