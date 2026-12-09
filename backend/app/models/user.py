"""SQLAlchemy ORM model for application RBAC user profiles linked to Supabase Auth."""

# Datetime and optional attribute typing
from datetime import datetime
from typing import Optional

# SQLAlchemy constraints, indexes, and column types
from sqlalchemy import Boolean, CheckConstraint, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

# Shared declarative Base and UTC timestamp TypeDecorator
from backend.app.models.base import Base, FlexibleUTCDateTime


class DBUser(Base):
    """Application RBAC user profile table linked to Supabase Auth via `supabase_user_id`."""

    __tablename__ = "users"
    # Database-level guardrails ensuring only approved RBAC roles and unique Supabase auth links exist
    __table_args__ = (
        CheckConstraint(
            "role IN ('admin', 'production_manager')",
            name="chk_users_role_allowed",
        ),  # Mirrors core/dependencies.py:APPROVED_ROLES
        Index("uq_users_supabase_user_id", "supabase_user_id", unique=True),  # 1-to-1 link with Supabase Auth user UUID
    )
    id: Mapped[str] = mapped_column(String(50), primary_key=True)  # Application user ID (e.g. USR-ADMIN-01)
    supabase_user_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)  # Supabase Auth `sub` UUID linked to authorized user
    username: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)  # Unique short handle shown in logs/profiles
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)  # Unique corporate email matching Supabase Auth
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)  # Human-readable display name for UI headers and audit logs
    role: Mapped[str] = mapped_column(String(30), nullable=False)  # Authoritative RBAC role ('admin' or 'production_manager')
    role_title: Mapped[str] = mapped_column(String(150), nullable=False)  # Descriptive job title displayed in profile badges
    department: Mapped[str] = mapped_column(String(150), nullable=False)  # Operational department (Spinning Operations / IT / QA)
    avatar_initials: Mapped[str] = mapped_column(String(10), nullable=False)  # Two-letter initials rendered in header avatar
    # Nullable for Supabase-authenticated users; None aligns with SQL seeds and Alembic 0001_initial_migration.
    password_hash: Mapped[Optional[str]] = mapped_column(Text, nullable=True, default=None)
    is_active: Mapped[Optional[bool]] = mapped_column(Boolean, default=True, nullable=True)  # Soft-disable flag blocking login when False
    created_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)  # UTC account provisioning timestamp
    last_login_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)  # UTC timestamp updated upon verified sign-in
