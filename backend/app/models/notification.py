"""SQLAlchemy ORM model for in-app operational notifications."""

# Datetime and nullable attribute type annotations
from datetime import datetime
from typing import Optional

# SQLAlchemy column types and index support
from sqlalchemy import Boolean, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

# Shared declarative Base and UTC timestamp converter
from backend.app.models.base import Base, FlexibleUTCDateTime


class DBAppNotification(Base):
    """In-app operational alerts for critical production exceptions and threshold approval workflows."""

    __tablename__ = "app_notifications"
    # Composite index accelerating unread badge count and recent alert feeds in NotificationModal
    __table_args__ = (Index("idx_notifications_read", "read_status", "created_at"),)
    id: Mapped[str] = mapped_column(String(100), primary_key=True)  # Unique notification identifier (NTF-...)
    category: Mapped[str] = mapped_column(String(50), nullable=False)  # Notification topic (e.g. CRITICAL_EXCEPTION, THRESHOLD_APPROVAL)
    severity: Mapped[str] = mapped_column(String(20), nullable=False)  # Urgency level (critical, warning, info)
    title: Mapped[str] = mapped_column(String(255), nullable=False)  # Short headline shown in the bell popover
    description: Mapped[str] = mapped_column(Text, nullable=False)  # Detailed message describing why the alert fired
    related_record_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Linked exception, batch, or approval ticket ID
    related_module: Mapped[Optional[str]] = mapped_column(String(50), default="exceptions", nullable=True)  # Target UI tab for deep-link navigation
    created_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)  # UTC timestamp when notification was dispatched
    read_status: Mapped[Optional[str]] = mapped_column(String(20), default="unread", nullable=True)  # unread / read state
    recipient_role: Mapped[Optional[str]] = mapped_column(String(100), default="Production Managers", nullable=True)  # Intended operational audience label
    acknowledged: Mapped[Optional[bool]] = mapped_column(Boolean, default=False, nullable=True)  # True once explicitly acknowledged by staff
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)  # UTC timestamp of acknowledgment
    acknowledged_by: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # Name of user who acknowledged the alert
    metadata_json: Mapped[Optional[str]] = mapped_column(Text, default="{}", nullable=True)  # Extra JSON context (machine ID, dispatch channel, etc.)
