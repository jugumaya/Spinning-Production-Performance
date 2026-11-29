"""SQLAlchemy ORM model for application RBAC user profiles linked to Supabase Auth."""

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, CheckConstraint, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base, FlexibleUTCDateTime


class DBUser(Base):
    """Application RBAC user profile table linked to Supabase Auth via `supabase_user_id`."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "role IN ('admin', 'operator', 'production_manager')",
            name="chk_users_role_allowed",
        ),
    )
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    supabase_user_id: Mapped[Optional[str]] = mapped_column(String(64), unique=True, nullable=True, index=True)
    username: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    role: Mapped[str] = mapped_column(String(30), nullable=False)
    role_title: Mapped[str] = mapped_column(String(150), nullable=False)
    department: Mapped[str] = mapped_column(String(150), nullable=False)
    avatar_initials: Mapped[str] = mapped_column(String(10), nullable=False)
    # Nullable for Supabase-authenticated users; None aligns with SQL seeds and Alembic 0001_initial_migration.
    password_hash: Mapped[Optional[str]] = mapped_column(Text, nullable=True, default=None)
    is_active: Mapped[Optional[bool]] = mapped_column(Boolean, default=True, nullable=True)
    created_at: Mapped[datetime] = mapped_column(FlexibleUTCDateTime, nullable=False)
    last_login_at: Mapped[Optional[datetime]] = mapped_column(FlexibleUTCDateTime, nullable=True)
