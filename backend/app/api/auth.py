"""Authentication session sync, RBAC profile retrieval, and audit logout API routes.

Architectural Role (API Layer — Auth Domain):
- Thin HTTP endpoints delegating session projection and audit logging to
  `backend.app.services.auth_service`.
"""

# Typing helpers for optional JSON request bodies
from typing import Any, Dict, Optional

# FastAPI routing and DB session dependencies
from fastapi import APIRouter, Body, Depends
from sqlalchemy.orm import Session

# Auth dependencies: optional JWT inspection vs mandatory user RBAC guard
from backend.app.core.dependencies import (
    get_current_user,
    get_db,
    get_optional_current_user,
)
from backend.app.models import DBUser
# Auth service computing permissions matrices and recording login/logout audit rows
from backend.app.services import auth_service

# Mount auth session/sync routes under `/api/auth`
router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.get("/session")
def get_session(current_user: Optional[DBUser] = Depends(get_optional_current_user)):
    """Inspect Optional Authentication Session.

    - Endpoint: `GET /api/auth/session` (Optional Supabase Bearer JWT)
    - Request Source: `frontend/src/App.tsx` (session verification) / API health diagnostics
    - Parameters / Payload: `Authorization: Bearer <jwt>` header (optional)
    - Router / Service: `auth.py:get_session()` -> `auth_service.get_session_info()`
    - Database Interaction: Reads pre-authorized `users` row when a valid JWT is present (no auto-provisioning)
    - Response: `200 OK` `{ authenticated, active, auth_mode, roles_available, user? }`
    - Error Responses: Returns `{ authenticated: false }` for anonymous callers; `403 Forbidden` when valid JWT is not manually authorized
    """
    # Return `{ authenticated: false }` for guests or full RBAC profile if authorized
    return auth_service.get_session_info(current_user)


@router.get("/me")
def get_current_profile(current_user: DBUser = Depends(get_current_user)):
    """Retrieve Current Authenticated RBAC User Profile.

    - Endpoint: `GET /api/auth/me` (`get_current_user`)
    - Request Source: Protected client profile checks / `test_api.py`
    - Parameters / Payload: `Authorization: Bearer <jwt>` header
    - Router / Service: `auth.py:get_current_profile()` -> `auth_service.build_user_session()`
    - Database Interaction: Resolves active pre-authorized `DBUser` profile from `users` table
    - Response: `200 OK` `{ authenticated: true, user: { userId, supabaseUserId, name, email, role, permissions } }`
    - Error Responses: `401 Unauthorized` when JWT is missing/invalid; `403 Forbidden` when account is not authorized or inactive
    """
    # Project DBUser role and UI permission matrix for the authenticated caller
    return {
        "authenticated": True,
        "user": auth_service.build_user_session(current_user),
    }


@router.post("/sync")
def sync_authenticated_session(
    payload: Optional[Dict[str, Any]] = Body(default=None),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Synchronize Supabase Sign-In with PostgreSQL RBAC & Audit Ledger.

    - Endpoint: `POST /api/auth/sync` (`get_current_user`)
    - Request Source: `frontend/src/components/LoginPage.tsx` (`handleLogin`)
    - Parameters / Payload: Optional JSON `{ recordLoginEvent?: boolean }`
    - Router / Service: `auth.py:sync_authenticated_session()` -> `auth_service.sync_authenticated_session()`
    - Database Interaction: Updates `users.last_login_at`; inserts `USER_LOGIN` into `system_audit_logs` if requested
    - Response: `200 OK` `{ success: true, authenticated: true, user }`
    - Error Responses: `401 Unauthorized` for missing/invalid Supabase JWT; `403 Forbidden` when account is not authorized or inactive
    """
    # Update last_login_at and optionally log USER_LOGIN
    return auth_service.sync_authenticated_session(db, current_user, payload=payload)


@router.post("/logout")
def logout(
    payload: Optional[Dict[str, Any]] = Body(default=None),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Record User Sign-Out in Immutable Audit Log.

    - Endpoint: `POST /api/auth/logout` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`handleLogout`)
    - Parameters / Payload: Optional JSON body (unused; actor derived from verified JWT `current_user`)
    - Router / Service: `auth.py:logout()` -> `auth_service.record_logout_event()`
    - Database Interaction: Appends `USER_LOGOUT` row to `system_audit_logs`
    - Response: `200 OK` `{ success: true }`
    - Error Responses: `401 Unauthorized` when JWT is missing/invalid
    """
    # Ignore any untrusted client identity fields; log out the verified JWT actor
    _ = payload
    return auth_service.record_logout_event(db, current_user)
