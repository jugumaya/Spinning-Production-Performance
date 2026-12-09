"""Admin-only user & two-role RBAC governance API router (`/api/users`)."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from backend.app.core.dependencies import get_current_user, get_db, require_admin
from backend.app.models import DBUser
from backend.app.schemas.user import UserCreateSchema, UserUpdateSchema
from backend.app.services.user_service import (
    create_authorized_user,
    delete_authorized_user,
    list_managed_users,
    update_authorized_user,
)

router = APIRouter(
    prefix="/api/users",
    tags=["User Management (Admin Only)"],
)


@router.get("")
def list_users(
    current_user: DBUser = Depends(get_current_user),
    _: bool = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """List all manually authorized application users (`admin` and `production_manager`)."""
    _ = current_user
    return list_managed_users(db)


@router.post("", status_code=201)
def create_user(
    payload: UserCreateSchema,
    current_user: DBUser = Depends(get_current_user),
    _: bool = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Authorize an existing Supabase Auth account with `'admin'` or `'production_manager'` role."""
    return create_authorized_user(db, payload, current_user)


@router.patch("/{user_id}")
@router.put("/{user_id}")
def update_user(
    user_id: str,
    payload: UserUpdateSchema,
    current_user: DBUser = Depends(get_current_user),
    _: bool = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Update a user's RBAC role, active state, or profile metadata (Admin only)."""
    return update_authorized_user(db, user_id, payload, current_user)


@router.delete("/{user_id}")
def delete_user(
    user_id: str,
    current_user: DBUser = Depends(get_current_user),
    _: bool = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Revoke and delete a managed user account (Admin only; cannot delete self)."""
    return delete_authorized_user(db, user_id, current_user)
