"""FastAPI authentication, database session, and RBAC authorization dependencies.

Architectural Role (Cross-Cutting Dependency Injection Layer):
- `get_db()`: Opens a request-scoped SQLAlchemy session (`SessionLocal`) and guarantees cleanup.
- `get_current_user()`: Extracts the Supabase `Authorization: Bearer <jwt>` header sent by
  `frontend/src/utils/api.ts:apiFetch()`, verifies it cryptographically via `core/security.py`,
  and resolves or auto-provisions the matching `DBUser` row in PostgreSQL (`users` table).
- `require_admin()` / `require_production_manager_or_admin()` / `require_audit_reader()`: Enforce
  server-side Role-Based Access Control (RBAC) using authoritative database roles—never client claims.
"""

import re
import uuid
from typing import Any, Dict, Generator, Optional

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.security import verify_supabase_jwt
from backend.app.database.supabase_client import SessionLocal
from backend.app.models.user import DBUser
from backend.app.utils.datetime_utils import utc_now

# Strictly approved canonical RBAC roles.
APPROVED_ROLES = {"admin", "operator", "production_manager"}

# Role authorized for full application administration, threshold configuration, and approvals.
ADMIN_ROLES = {"admin"}

# Roles allowed to manage production performance, exceptions, validations, maintenance, reports, and audit reads.
PRIVILEGED_ROLES = {"admin", "production_manager"}


def _normalize_role_value(raw_role: Optional[str]) -> str:
    """Normalize a stored role label into its canonical lowercase identifier."""
    normalized = str(raw_role or "").strip().lower().replace("-", "_").replace(" ", "_")
    return normalized


def get_db() -> Generator[Session, None, None]:
    """Provide a request-scoped SQLAlchemy session and ensure it closes cleanly after the request."""
    if SessionLocal is None:
        settings.require_database_url()
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _derive_avatar_initials(full_name: str, email: str) -> str:
    """Compute 2-letter avatar initials from the user's display name or email prefix."""
    parts = [p for p in re.split(r"\s+", full_name.strip()) if p]
    if len(parts) >= 2:
        return f"{parts[0][0]}{parts[-1][0]}".upper()[:10]
    if parts:
        return parts[0][:2].upper()
    return (email[:2] or "EB").upper()


def _unique_username_candidate(db: Session, base: str, sub: str) -> str:
    """Sanitize a preferred username and append a short UUID suffix if it already exists in `users`."""
    clean_base = re.sub(r"[^a-zA-Z0-9._-]+", "", base.lower()).strip("._-") or f"user_{sub[:8]}"
    candidate = clean_base[:80]
    if not db.query(DBUser.id).filter(func.lower(DBUser.username) == candidate.lower()).first():
        return candidate
    suffix = sub.replace("-", "")[:6].lower() or uuid.uuid4().hex[:6]
    return f"{clean_base[:72]}_{suffix}"[:100]


def _resolve_or_provision_supabase_user(db: Session, claims: Dict[str, Any]) -> Optional[DBUser]:
    """Map verified Supabase Auth JWT claims to an active `users` row, linking or provisioning on first login."""
    sub = str(claims.get("sub") or "").strip()
    if not sub:
        return None

    # 1. Exact lookup by verified Supabase Auth user UUID (`sub`).
    user = db.query(DBUser).filter(DBUser.supabase_user_id == sub).first()
    if user:
        return user if bool(user.is_active) else None

    email = str(claims.get("email") or "").strip().lower()
    user_meta = claims.get("user_metadata") if isinstance(claims.get("user_metadata"), dict) else {}
    app_meta = claims.get("app_metadata") if isinstance(claims.get("app_metadata"), dict) else {}
    email_verified_claim = claims.get("email_verified")
    if email_verified_claim is None:
        email_verified_claim = user_meta.get("email_verified")

    # 2. Link pre-seeded / pre-provisioned RBAC account by verified email without duplicating rows.
    if email and email_verified_claim is not False:
        existing_by_email = db.query(DBUser).filter(func.lower(DBUser.email) == email).first()
        if existing_by_email:
            # Never hijack an account already bound to a different Supabase user ID.
            if existing_by_email.supabase_user_id and existing_by_email.supabase_user_id != sub:
                return None
            existing_by_email.supabase_user_id = sub
            try:
                db.commit()
                db.refresh(existing_by_email)
            except IntegrityError:
                db.rollback()
                existing_by_email = db.query(DBUser).filter(DBUser.supabase_user_id == sub).first()
            return existing_by_email if (existing_by_email and bool(existing_by_email.is_active)) else None

    # 3. Auto-provision new verified Supabase user with strictly least-privilege 'operator' role.
    # Roles/permissions are NEVER derived from frontend payloads or client-mutable JWT metadata.
    display_name = str(
        user_meta.get("full_name")
        or user_meta.get("name")
        or (email.split("@", 1)[0].replace(".", " ").replace("_", " ").title() if email else "Spinning Operator")
    ).strip()[:150] or "Spinning Operator"
    safe_email = (email or f"{sub}@supabase.local")[:255]
    username = _unique_username_candidate(db, safe_email.split("@", 1)[0], sub)
    initials = _derive_avatar_initials(display_name, safe_email)

    _ = app_meta  # Explicitly ignored for privilege decisions; DB RBAC table is authoritative.

    new_user = DBUser(
        id=f"USR-{uuid.uuid4().hex[:8].upper()}",
        supabase_user_id=sub,
        username=username,
        email=safe_email,
        full_name=display_name,
        role="operator",
        role_title="Operator (Spinning Mill Operator)",
        department="Spinning Operations",
        avatar_initials=initials,
        password_hash=None,
        is_active=True,
        created_at=utc_now(),
    )
    db.add(new_user)
    try:
        db.commit()
        db.refresh(new_user)
        return new_user
    except IntegrityError:
        db.rollback()
        existing = db.query(DBUser).filter(DBUser.supabase_user_id == sub).first()
        if existing and bool(existing.is_active):
            return existing
        return None


def get_optional_current_user(
    authorization: Optional[str] = Header(None, alias="Authorization"),
    db: Session = Depends(get_db),
) -> Optional[DBUser]:
    """Extract and verify a Bearer JWT if present, returning None for anonymous or invalid tokens."""
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None

    token = parts[1].strip()
    claims = verify_supabase_jwt(token)
    if not claims:
        return None

    return _resolve_or_provision_supabase_user(db, claims)


def get_current_user(
    current_user: Optional[DBUser] = Depends(get_optional_current_user),
) -> DBUser:
    """FastAPI dependency enforcing an authenticated, active user (raises HTTP 401 otherwise)."""
    if current_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided or are invalid.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return current_user


def _has_admin_role(user: Optional[DBUser]) -> bool:
    """Return True if the active user holds the canonical Admin role."""
    if not user or not bool(user.is_active):
        return False
    return _normalize_role_value(getattr(user, "role", None)) in ADMIN_ROLES


def _has_privileged_role(user: Optional[DBUser]) -> bool:
    """Return True if the active user holds the Production Manager or Admin role."""
    if not user or not bool(user.is_active):
        return False
    return _normalize_role_value(getattr(user, "role", None)) in PRIVILEGED_ROLES


def require_admin(
    current_user: DBUser = Depends(get_current_user),
) -> bool:
    """RBAC guard restricting administrative and threshold-configuration endpoints to Admins (HTTP 403 otherwise)."""
    if _has_admin_role(current_user):
        return True
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="HTTP 403 FORBIDDEN: Administrative action restricted to Admins only.",
    )


def require_production_manager_or_admin(
    current_user: DBUser = Depends(get_current_user),
) -> bool:
    """RBAC guard allowing Production Managers and Admins (raises HTTP 403 otherwise)."""
    if _has_privileged_role(current_user):
        return True
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="HTTP 403 FORBIDDEN: Management action restricted to Production Managers and Admins only.",
    )


def require_audit_reader(
    current_user: DBUser = Depends(get_current_user),
) -> bool:
    """RBAC guard restricting audit log inspection to Production Managers and Admins (raises HTTP 403 otherwise)."""
    if _has_privileged_role(current_user):
        return True
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="HTTP 403 FORBIDDEN: Audit logs are restricted to authorized Production Managers and Admins.",
    )
