"""SQLAlchemy ORM model for in-app operational notifications."""

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base, FlexibleUTCDateTime


class DBAppNotification(Base):
    """In-app operational alerts for critical production exceptions and threshold approval workflows."""

    __tablename__ = "app_notifications"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    category: Mapped[str] = mapped_column(String(50), nullable=False)
    severity: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    related_record_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    related_module: Mapped[Optional[str]] = mapped_column(String(50), default="exceptions", nullable=True)
    created_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)
    read_status: Mapped[Optional[str]] = mapped_column(String(20), default="unread", nullable=True)
    recipient_role: Mapped[Optional[str]] = mapped_column(String(100), default="Production Managers", nullable=True)
    acknowledged: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)
    acknowledged_by: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    metadata_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)
