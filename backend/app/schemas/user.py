"""Pydantic v2 DTO schemas for Admin-managed user authorization and two-role RBAC governance."""

from typing import Literal, Optional

from pydantic import BaseModel, Field

AllowedRoleLiteral = Literal["admin", "production_manager"]


class UserCreateSchema(BaseModel):
    """Payload to manually authorize a Supabase Auth user in PostgreSQL (`admin` or `production_manager`)."""

    email: str = Field(..., min_length=3, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=150)
    role: AllowedRoleLiteral
    supabase_user_id: Optional[str] = Field(default=None, max_length=64)
    username: Optional[str] = Field(default=None, max_length=100)
    role_title: Optional[str] = Field(default=None, max_length=150)
    department: Optional[str] = Field(default=None, max_length=150)
    is_active: bool = True


class UserUpdateSchema(BaseModel):
    """Payload for an Admin to update an authorized user's role, active state, or profile metadata."""

    full_name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    role: Optional[AllowedRoleLiteral] = None
    role_title: Optional[str] = Field(default=None, max_length=150)
    department: Optional[str] = Field(default=None, max_length=150)
    supabase_user_id: Optional[str] = Field(default=None, max_length=64)
    is_active: Optional[bool] = None
