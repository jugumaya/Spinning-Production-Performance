"""Authentication session serialization, RBAC permission projection, and login/logout audit logging.

Architectural Role (Service Layer — Auth Domain):
- Invoked by `api/auth.py` after Supabase JWT verification (`core/dependencies.py`).
- Translates `DBUser` roles (`admin`, `production_manager`) into server-authoritative permission
  flags and persists `USER_LOGIN` / `USER_LOGOUT` events to `DBAuditEvent`.
"""

# UUID and UTC clock utilities for audit log IDs and login timestamps
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

# FastAPI error responses and SQLAlchemy Session
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

# Authoritative role-checking helpers reading `DBUser.role`
from backend.app.core.dependencies import (
    APPROVED_ROLES,
    _has_admin_role,
    _has_privileged_role,
    _normalize_role_value,
)
from backend.app.models import DBAuditEvent, DBUser
from backend.app.utils.datetime_utils import utc_now


def build_user_session(user: DBUser) -> Dict[str, Any]:
    """Serialize a `DBUser` record and compute server-authoritative UI permission flags."""
    # Canonicalize role name and enforce strict two-role membership
    role = _normalize_role_value(user.role)
    if role not in APPROVED_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account role is not authorized (must be admin or production_manager).",
        )
    is_admin = _has_admin_role(user)
    is_privileged = _has_privileged_role(user)
    return {
        "userId": user.id,
        "supabaseUserId": user.supabase_user_id,
        "name": user.full_name,
        "email": user.email,
        "role": role,
        "roleTitle": user.role_title,
        "department": user.department,
        "avatarInitials": user.avatar_initials or "EB",
        "permissions": {
            "isAdmin": is_admin,  # Full system administration access
            "canManageUsers": is_admin,  # Admin-only user & role authorization
            "canConfigureThresholds": is_admin,  # Admin-only direct rule modification
            "canRequestThresholdChanges": is_privileged,  # Production Managers & Admins can propose rule edits
            "canUpdateExceptions": is_privileged,  # Can triage & resolve performance exceptions
            "canAssignInvestigations": is_privileged,  # Can assign investigators to alerts
            "canEditRecords": is_privileged,  # Can repair quarantined records in Validation Lab
            "canDeleteRecords": is_privileged,  # Can soft-delete/exclude bad records
            "canAccessAuditLogs": is_privileged,  # Production Managers & Admins can view immutable audit trail
            "canExportReports": is_privileged,  # Can download PDF/XLSX/CSV analytical exports
            "canDispatchAlerts": is_privileged,  # Can manage alert settings & acknowledgments
        },
    }


def get_session_info(current_user: Optional[DBUser]) -> Dict[str, Any]:
    """Return session authentication status and role permissions when a valid authorized JWT user exists."""
    if current_user:
        return {
            "authenticated": True,
            "active": True,
            "auth_mode": "Supabase Auth + FastAPI RBAC",
            "roles_available": ["admin", "production_manager"],
            "user": build_user_session(current_user),
        }
    return {
        "authenticated": False,
        "active": True,
        "auth_mode": "Supabase Auth + FastAPI RBAC",
        "roles_available": ["admin", "production_manager"],
    }


def sync_authenticated_session(
    db: Session,
    current_user: DBUser,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Update `last_login_at` after Supabase sign-in and optionally write a `USER_LOGIN` audit entry."""
    # Record login timestamp and project latest server-side RBAC profile
    body = payload or {}
    now_utc = utc_now()
    current_user.last_login_at = now_utc
    user_session = build_user_session(current_user)

    # Write USER_LOGIN audit event only when explicitly flagged (interactive login, not silent token refresh)
    if bool(body.get("recordLoginEvent", False)):
        ev = DBAuditEvent(
            id=f"AUD-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}",
            timestamp=now_utc,
            user_id=user_session["userId"],
            user_name=user_session["name"],
            user_role=user_session["roleTitle"],
            category="AUTH",
            action="USER_LOGIN",
            details=(
                f"User {user_session['name']} ({user_session['roleTitle']}) "
                "authenticated via Supabase Auth and authorized via FastAPI RBAC."
            ),
            target_resource="Supabase Auth + FastAPI RBAC",
            status="SUCCESS",
        )
        db.add(ev)

    db.commit()
    return {
        "success": True,
        "authenticated": True,
        "user": user_session,
    }


def record_logout_event(
    db: Session,
    current_user: DBUser,
) -> Dict[str, Any]:
    """Record a `USER_LOGOUT` audit trail entry when the user signs out of the client."""
    ev = DBAuditEvent(
        id=f"AUD-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}",
        timestamp=utc_now(),
        user_id=current_user.id,
        user_name=current_user.full_name,
        user_role=current_user.role_title,
        category="AUTH",
        action="USER_LOGOUT",
        details=f"User {current_user.full_name} logged out.",
        target_resource="Supabase Auth + FastAPI RBAC",
        status="SUCCESS",
    )
    db.add(ev)
    db.commit()
    return {"success": True}
