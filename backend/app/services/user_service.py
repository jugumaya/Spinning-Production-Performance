"""Admin-only user authorization, two-role RBAC assignment, and revocation service.

Architectural Role (Service Layer — User & Role Governance):
- Invoked exclusively by `api/users.py` (`require_admin` protected).
- Manages PostgreSQL `users` records mapped 1:1 to Supabase Auth (`supabase_user_id` / email)
  without storing passwords or allowing self-registration / auto-provisioning.
- Records immutable `USER_MANAGEMENT` entries in `system_audit_logs` on every change.
"""

import json
import re
import uuid
from typing import Any, Dict, Optional

from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.app.core.dependencies import APPROVED_ROLES, _normalize_role_value
from backend.app.models import DBAuditEvent, DBUser
from backend.app.schemas.user import UserCreateSchema, UserUpdateSchema
from backend.app.utils.datetime_utils import iso_timestamp, utc_now

_EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _default_role_title(role: str) -> str:
    """Return a clean default job title for a canonical RBAC role."""
    if role == "admin":
        return "Admin (Plant Operations Administrator)"
    return "Production Manager (Spinning Operations)"


def _default_department(role: str) -> str:
    """Return a clean default department label for a canonical RBAC role."""
    if role == "admin":
        return "Executive Plant Administration"
    return "Spinning Production Operations"


def _compute_initials(full_name: str) -> str:
    """Derive 1-2 uppercase avatar initials from a user's display name."""
    parts = [p for p in re.split(r"\s+", full_name.strip()) if p]
    if not parts:
        return "EB"
    if len(parts) == 1:
        return parts[0][:2].upper()
    return f"{parts[0][0]}{parts[-1][0]}".upper()[:10]


def _validate_optional_supabase_uuid(raw_id: Optional[str]) -> Optional[str]:
    """Validate and normalize an optional Supabase Auth UUID string."""
    cleaned = str(raw_id or "").strip()
    if not cleaned:
        return None
    try:
        return str(uuid.UUID(cleaned))
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="supabase_user_id must be a valid Supabase Auth UUID.",
        )


def _derive_unique_username(db: Session, email: str, requested: Optional[str] = None) -> str:
    """Generate a unique short username from explicit input or the email local-part."""
    base_raw = (requested or email.split("@", 1)[0] or "user").strip().lower()
    base = re.sub(r"[^a-z0-9._-]+", ".", base_raw).strip(".") or "user"
    base = base[:85]
    candidate = base
    suffix = 1
    while db.query(DBUser.id).filter(func.lower(DBUser.username) == candidate.lower()).first():
        candidate = f"{base[:80]}.{suffix}"
        suffix += 1
    return candidate[:100]


def serialize_managed_user(user: DBUser) -> Dict[str, Any]:
    """Serialize a `DBUser` row for Admin governance views (never includes password hashes)."""
    return {
        "id": user.id,
        "supabase_user_id": user.supabase_user_id,
        "username": user.username,
        "email": user.email,
        "full_name": user.full_name,
        "role": _normalize_role_value(user.role),
        "role_title": user.role_title,
        "department": user.department,
        "avatar_initials": user.avatar_initials or "EB",
        "is_active": bool(user.is_active),
        "created_at": iso_timestamp(user.created_at),
        "last_login_at": iso_timestamp(user.last_login_at),
    }


def list_managed_users(db: Session) -> Dict[str, Any]:
    """Return all authorized/managed system user accounts ordered newest first."""
    users = db.query(DBUser).order_by(DBUser.created_at.desc(), DBUser.id.asc()).all()
    items = [serialize_managed_user(u) for u in users]
    return {
        "total": len(items),
        "roles_available": sorted(APPROVED_ROLES),
        "users": items,
    }


def create_authorized_user(
    db: Session,
    payload: UserCreateSchema,
    admin_user: DBUser,
) -> Dict[str, Any]:
    """Authorize an existing Supabase Auth account with strictly `'admin'` or `'production_manager'` role."""
    email = payload.email.strip().lower()
    if not _EMAIL_PATTERN.match(email):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide a valid email address matching the Supabase Auth account.",
        )

    role = _normalize_role_value(payload.role)
    if role not in APPROVED_ROLES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Role must be strictly 'admin' or 'production_manager'.",
        )

    full_name = payload.full_name.strip()
    if not full_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="full_name is required.",
        )

    if db.query(DBUser.id).filter(func.lower(DBUser.email) == email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An authorized user record with email '{email}' already exists.",
        )

    supabase_uid = _validate_optional_supabase_uuid(payload.supabase_user_id)
    if supabase_uid and db.query(DBUser.id).filter(DBUser.supabase_user_id == supabase_uid).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This Supabase User ID is already assigned to another account.",
        )

    if payload.username and payload.username.strip():
        requested_username = payload.username.strip()
        if db.query(DBUser.id).filter(func.lower(DBUser.username) == requested_username.lower()).first():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Username '{requested_username}' is already taken.",
            )
        username = requested_username[:100]
    else:
        username = _derive_unique_username(db, email)

    role_title = (payload.role_title or "").strip()[:150] or _default_role_title(role)
    department = (payload.department or "").strip()[:150] or _default_department(role)
    now_utc = utc_now()

    new_user = DBUser(
        id=f"USR-{uuid.uuid4().hex[:8].upper()}",
        supabase_user_id=supabase_uid,
        username=username,
        email=email,
        full_name=full_name[:150],
        role=role,
        role_title=role_title,
        department=department,
        avatar_initials=_compute_initials(full_name),
        password_hash=None,
        is_active=bool(payload.is_active),
        created_at=now_utc,
        last_login_at=None,
    )
    db.add(new_user)

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=admin_user.id,
        user_name=admin_user.full_name,
        user_role=admin_user.role_title,
        category="USER_MANAGEMENT",
        action="USER_ACCESS_GRANTED",
        details=(
            f"Admin {admin_user.full_name} authorized {new_user.full_name} ({new_user.email}) "
            f"with role '{role}' (active={new_user.is_active})."
        ),
        target_resource=new_user.id,
        status="SUCCESS",
        new_value=json.dumps({
            "email": new_user.email,
            "role": new_user.role,
            "is_active": bool(new_user.is_active),
            "supabase_user_id": new_user.supabase_user_id,
        }),
        action_result="Authorized",
    )
    db.add(audit)
    db.commit()
    db.refresh(new_user)

    return {
        "success": True,
        "user": serialize_managed_user(new_user),
        "audit_event_id": audit.id,
    }


def update_authorized_user(
    db: Session,
    user_id: str,
    payload: UserUpdateSchema,
    admin_user: DBUser,
) -> Dict[str, Any]:
    """Update an authorized user's RBAC role, active flag, or profile metadata with self-lockout protection."""
    target_user = db.query(DBUser).filter(DBUser.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    previous_snapshot = {
        "full_name": target_user.full_name,
        "role": target_user.role,
        "role_title": target_user.role_title,
        "department": target_user.department,
        "supabase_user_id": target_user.supabase_user_id,
        "is_active": bool(target_user.is_active),
    }

    is_self = target_user.id == admin_user.id

    if payload.role is not None:
        next_role = _normalize_role_value(payload.role)
        if next_role not in APPROVED_ROLES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Role must be strictly 'admin' or 'production_manager'.",
            )
        if is_self and next_role != "admin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Admins cannot demote their own Admin role.",
            )
        old_role = _normalize_role_value(target_user.role)
        target_user.role = next_role
        if payload.role_title is None and old_role != next_role:
            target_user.role_title = _default_role_title(next_role)

    if payload.is_active is not None:
        if is_self and not bool(payload.is_active):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Admins cannot deactivate their own account.",
            )
        target_user.is_active = bool(payload.is_active)

    if payload.full_name is not None:
        cleaned_name = payload.full_name.strip()
        if not cleaned_name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="full_name cannot be blank.",
            )
        target_user.full_name = cleaned_name[:150]
        target_user.avatar_initials = _compute_initials(cleaned_name)

    if payload.role_title is not None and payload.role_title.strip():
        target_user.role_title = payload.role_title.strip()[:150]

    if payload.department is not None and payload.department.strip():
        target_user.department = payload.department.strip()[:150]

    if payload.supabase_user_id is not None:
        next_uid = _validate_optional_supabase_uuid(payload.supabase_user_id)
        if next_uid:
            conflict = (
                db.query(DBUser.id)
                .filter(DBUser.supabase_user_id == next_uid, DBUser.id != target_user.id)
                .first()
            )
            if conflict:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="This Supabase User ID is already assigned to another account.",
                )
        target_user.supabase_user_id = next_uid

    new_snapshot = {
        "full_name": target_user.full_name,
        "role": target_user.role,
        "role_title": target_user.role_title,
        "department": target_user.department,
        "supabase_user_id": target_user.supabase_user_id,
        "is_active": bool(target_user.is_active),
    }

    role_changed = previous_snapshot["role"] != new_snapshot["role"]
    status_changed = previous_snapshot["is_active"] != new_snapshot["is_active"]
    action = (
        "USER_ROLE_UPDATED"
        if role_changed
        else "USER_STATUS_UPDATED"
        if status_changed
        else "USER_PROFILE_UPDATED"
    )

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=utc_now(),
        user_id=admin_user.id,
        user_name=admin_user.full_name,
        user_role=admin_user.role_title,
        category="USER_MANAGEMENT",
        action=action,
        details=(
            f"Admin {admin_user.full_name} updated account {target_user.email} "
            f"(role={target_user.role}, active={bool(target_user.is_active)})."
        ),
        target_resource=target_user.id,
        status="SUCCESS",
        previous_value=json.dumps(previous_snapshot),
        new_value=json.dumps(new_snapshot),
        action_result="Updated",
    )
    db.add(audit)
    db.commit()
    db.refresh(target_user)

    return {
        "success": True,
        "user": serialize_managed_user(target_user),
        "audit_event_id": audit.id,
    }


def delete_authorized_user(
    db: Session,
    user_id: str,
    admin_user: DBUser,
) -> Dict[str, Any]:
    """Revoke and delete a user's authorization record (Admins cannot delete themselves)."""
    target_user = db.query(DBUser).filter(DBUser.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    if target_user.id == admin_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Admins cannot delete their own account.",
        )

    removed_snapshot = {
        "id": target_user.id,
        "email": target_user.email,
        "full_name": target_user.full_name,
        "role": target_user.role,
    }
    db.delete(target_user)

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=utc_now(),
        user_id=admin_user.id,
        user_name=admin_user.full_name,
        user_role=admin_user.role_title,
        category="USER_MANAGEMENT",
        action="USER_ACCESS_REVOKED",
        details=(
            f"Admin {admin_user.full_name} revoked system access for "
            f"{removed_snapshot['full_name']} ({removed_snapshot['email']}, role={removed_snapshot['role']})."
        ),
        target_resource=removed_snapshot["id"],
        status="SUCCESS",
        previous_value=json.dumps(removed_snapshot),
        new_value="REVOKED",
        action_result="Access Revoked",
    )
    db.add(audit)
    db.commit()

    return {
        "success": True,
        "deleted_user_id": removed_snapshot["id"],
        "audit_event_id": audit.id,
    }
