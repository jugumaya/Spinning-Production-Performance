"""SQLAlchemy ORM model for machine maintenance downtime incidents."""

from datetime import datetime
from typing import Optional

from sqlalchemy import Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base, FlexibleUTCDateTime


class DBMaintenanceIncident(Base):
    """Logs scheduled and unscheduled machine maintenance downtime, root-cause reason codes, and output loss."""

    __tablename__ = "maintenance_incidents"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    machine_id: Mapped[str] = mapped_column(String(50), nullable=False)
    stage_name: Mapped[str] = mapped_column(String(50), nullable=False)
    shift_name: Mapped[str] = mapped_column(String(50), nullable=False)
    log_date: Mapped[str] = mapped_column(String(20), nullable=False)
    duration_mins: Mapped[Optional[int]] = mapped_column(Integer, default=0, nullable=True)
    downtime_type: Mapped[Optional[str]] = mapped_column(String(50), default="unscheduled", nullable=True)
    reason_code: Mapped[str] = mapped_column(String(50), nullable=False)
    reason_category: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    corrective_action: Mapped[Optional[str]] = mapped_column(Text, default="", nullable=True)
    technician_name: Mapped[Optional[str]] = mapped_column(String(100), default="TBD", nullable=True)
    status: Mapped[Optional[str]] = mapped_column(String(50), default="Resolved", nullable=True)
    production_order_id: Mapped[Optional[str]] = mapped_column(String(50), default="", nullable=True)
    estimated_output_loss_kg: Mapped[Optional[float]] = mapped_column(Float, default=0.0, nullable=True)
    created_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)
