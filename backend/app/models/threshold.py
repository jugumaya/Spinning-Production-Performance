"""SQLAlchemy ORM models for global/scoped threshold configurations and approval requests."""

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base, FlexibleUTCDateTime


class DBConfigRule(Base):
    """Stores global & scoped threshold limits plus persisted notification settings."""

    __tablename__ = "threshold_rules"
    id: Mapped[str] = mapped_column(String(50), primary_key=True, default="default")
    min_target_achievement_critical: Mapped[Optional[float]] = mapped_column(Float, default=75.0, nullable=True)
    min_target_achievement_warning: Mapped[Optional[float]] = mapped_column(Float, default=85.0, nullable=True)
    max_downtime_warning_mins: Mapped[Optional[int]] = mapped_column(Integer, default=45, nullable=True)
    max_downtime_critical_mins: Mapped[Optional[int]] = mapped_column(Integer, default=75, nullable=True)
    stage_wastage_thresholds: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)
    selected_scope_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)
    scoped_rules_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)
    notification_settings_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)
    flag_negative_wastage: Mapped[Optional[bool]] = mapped_column(Boolean, default=True, nullable=True)
    enforce_unique_shift_machine_stage: Mapped[Optional[bool]] = mapped_column(Boolean, default=True, nullable=True)
    last_modified_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)
    last_modified_by: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)


class DBThresholdApprovalRequest(Base):
    """Production Manager-submitted requests proposing changes to KPI thresholds pending Admin review."""

    __tablename__ = "threshold_approval_requests"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    submitted_by: Mapped[str] = mapped_column(String(100), nullable=False)
    user_role: Mapped[str] = mapped_column(String(100), nullable=False)
    user_id: Mapped[str] = mapped_column(String(50), nullable=False)
    submitted_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)
    parameter_name: Mapped[str] = mapped_column(String(100), nullable=False)
    stage_or_scope: Mapped[str] = mapped_column(String(100), nullable=False)
    previous_value: Mapped[float] = mapped_column(Float, nullable=False)
    proposed_value: Mapped[float] = mapped_column(Float, nullable=False)
    justification: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[Optional[str]] = mapped_column(String(50), default="pending", nullable=True)
    reviewed_by: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)
    review_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
