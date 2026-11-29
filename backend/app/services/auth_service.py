"""Authentication session serialization, RBAC permission projection, and login/logout audit logging.

Architectural Role (Service Layer — Auth Domain):
- Invoked by `api/auth.py` after Supabase JWT verification (`core/dependencies.py`).
- Translates `DBUser` roles into server-authoritative permission flags and persists
  `USER_LOGIN`, `USER_LOGOUT`, and simulated `LOGIN_FAILURE` events to `DBAuditEvent`.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from backend.app.core.dependencies import _has_admin_role, _has_privileged_role
from backend.app.models import DBAuditEvent, DBUser
from backend.app.utils.datetime_utils import utc_now


def build_user_session(user: DBUser) -> Dict[str, Any]:
    """Serialize a `DBUser` record and compute server-authoritative UI permission flags."""
    role = (user.role or "operator").strip().lower().replace("-", "_").replace(" ", "_")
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
            "isAdmin": is_admin,
            "canConfigureThresholds": is_admin,
            "canRequestThresholdChanges": is_privileged,
            "canUpdateExceptions": is_privileged,
            "canAssignInvestigations": is_privileged,
            "canEditRecords": is_privileged,
            "canDeleteRecords": is_privileged,
            "canAccessAuditLogs": is_privileged,
            "canExportReports": is_privileged,
            "canDispatchAlerts": is_privileged,
        },
    }


def get_session_info(current_user: Optional[DBUser]) -> Dict[str, Any]:
    """Return session authentication status and role permissions when a valid JWT user exists."""
    if current_user:
        return {
            "authenticated": True,
            "active": True,
            "auth_mode": "Supabase Auth + FastAPI RBAC",
            "roles_available": ["admin", "operator", "production_manager"],
            "user": build_user_session(current_user),
        }
    return {
        "authenticated": False,
        "active": True,
        "auth_mode": "Supabase Auth + FastAPI RBAC",
        "roles_available": ["admin", "operator", "production_manager"],
    }


def sync_authenticated_session(
    db: Session,
    current_user: DBUser,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Update `last_login_at` after Supabase sign-in and optionally write a `USER_LOGIN` audit entry."""
    body = payload or {}
    now_utc = utc_now()
    current_user.last_login_at = now_utc
    user_session = build_user_session(current_user)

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


def record_logout_event(db: Session, current_user: DBUser) -> Dict[str, Any]:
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


def simulate_login_failure(
    db: Session,
    current_user: DBUser,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Persist a synthetic `LOGIN_FAILURE` audit event for QA/security demonstration."""
    body = payload or {}
    ev = DBAuditEvent(
        id=f"AUD-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}",
        timestamp=utc_now(),
        user_id="USR-UNKNOWN",
        user_name=str(body.get("userName") or "Unrecognized Auth Principal")[:100],
        user_role="Unauthorized External User",
        category="AUTH",
        action="LOGIN_FAILURE",
        details=f"Simulated authentication failure triggered by {current_user.full_name}.",
        target_resource="Supabase Auth + FastAPI RBAC",
        status="FAILED",
    )
    db.add(ev)
    db.commit()
    return {"success": False, "message": "Simulated authentication failure logged."}
