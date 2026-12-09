"""FastAPI authentication, database session, and RBAC authorization dependencies.

Architectural Role (Cross-Cutting Dependency Injection Layer):
- `get_db()`: Opens a request-scoped SQLAlchemy session (`SessionLocal`) and guarantees cleanup.
- `get_current_user()`: Extracts the Supabase `Authorization: Bearer <jwt>` header sent by
  `frontend/src/utils/api.ts:apiFetch()`, verifies it cryptographically via `core/security.py`,
  and resolves an active, manually authorized `DBUser` row in PostgreSQL (`users` table)
  with role `'admin'` or `'production_manager'` (no auto-provisioning).
- `require_admin()` / `require_production_manager_or_admin()` / `require_audit_reader()`: Enforce
  server-side Role-Based Access Control (RBAC) using authoritative database roles—never client claims.
"""

# Typing helpers for FastAPI dependencies and JWT claim dictionaries
from typing import Any, Dict, Generator, Optional

# FastAPI dependency injection, Authorization header reader, and HTTP 401/403 exceptions
from fastapi import Depends, Header, HTTPException, status
# Case-insensitive SQL function helper and unique constraint race handler
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

# Runtime environment checks (DATABASE_URL presence)
from backend.app.core.config import settings
# Cryptographic Supabase JWT verification helper
from backend.app.core.security import verify_supabase_jwt
# Request-scoped SQLAlchemy session factory connected to Supabase PostgreSQL
from backend.app.database.supabase_client import SessionLocal
# Authoritative application RBAC user table
from backend.app.models.user import DBUser

# Strictly approved canonical RBAC roles.
APPROVED_ROLES = {"admin", "production_manager"}

# Role authorized for full application administration, user/role governance, and threshold configuration.
ADMIN_ROLES = {"admin"}

# Roles allowed to manage production performance, exceptions, validations, reports, and audit reads.
PRIVILEGED_ROLES = {"admin", "production_manager"}


def _normalize_role_value(raw_role: Optional[str]) -> str:
    """Normalize a stored role label into its canonical lowercase identifier."""
    return str(raw_role or "").strip().lower().replace("-", "_").replace(" ", "_")


def get_db() -> Generator[Session, None, None]:
    """Provide a request-scoped SQLAlchemy session and ensure it closes cleanly after the request."""
    # Ensure database configuration exists before opening a session
    if SessionLocal is None:
        settings.require_database_url()
    db = SessionLocal()
    try:
        # Yield session to the FastAPI route handler / downstream service
        yield db
    finally:
        # Always return connection to the SQLAlchemy pool after response completes or errors
        db.close()


def _validate_authorized_db_user(user: Optional[DBUser]) -> DBUser:
    """Ensure a matched PostgreSQL user row is active and holds an approved RBAC role."""
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Your Supabase Auth account is not authorized to access this system. "
                "Please contact an Admin to register your account with an Admin or Production Manager role."
            ),
        )
    if not bool(user.is_active):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been deactivated. Please contact an Admin to restore access.",
        )
    if _normalize_role_value(user.role) not in APPROVED_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account does not hold an authorized role (Admin or Production Manager).",
        )
    return user


def _resolve_authorized_supabase_user(db: Session, claims: Dict[str, Any]) -> DBUser:
    """Map verified Supabase Auth JWT claims to a manually authorized active `users` row (no auto-provisioning)."""
    sub = str(claims.get("sub") or "").strip()
    if not sub:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token is missing subject claim.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 1. Exact lookup by verified Supabase Auth user UUID (`sub`).
    user = db.query(DBUser).filter(DBUser.supabase_user_id == sub).first()
    if user is not None:
        return _validate_authorized_db_user(user)

    email = str(claims.get("email") or "").strip().lower()
    user_meta = claims.get("user_metadata") if isinstance(claims.get("user_metadata"), dict) else {}
    email_verified_claim = claims.get("email_verified")
    if email_verified_claim is None:
        email_verified_claim = user_meta.get("email_verified")

    # 2. Bind `supabase_user_id` on first sign-in ONLY to a pre-existing Admin-authorized `users` row matching verified email.
    if email and email_verified_claim is not False:
        existing_by_email = db.query(DBUser).filter(func.lower(DBUser.email) == email).first()
        if existing_by_email is not None:
            # Never hijack an account already bound to a different Supabase user ID.
            if existing_by_email.supabase_user_id and existing_by_email.supabase_user_id != sub:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="This account email is linked to a different Supabase authentication identity.",
                )
            authorized_user = _validate_authorized_db_user(existing_by_email)
            authorized_user.supabase_user_id = sub
            try:
                db.commit()
                db.refresh(authorized_user)
            except IntegrityError:
                db.rollback()
                existing = db.query(DBUser).filter(DBUser.supabase_user_id == sub).first()
                return _validate_authorized_db_user(existing)
            return authorized_user

    # 3. Strictly deny unrecognized Supabase Auth accounts — never auto-provision new rows.
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=(
            "Your Supabase Auth account is not authorized to access this system. "
            "Please contact an Admin to register your account with an Admin or Production Manager role."
        ),
    )


def get_optional_current_user(
    authorization: Optional[str] = Header(None, alias="Authorization"),
    db: Session = Depends(get_db),
) -> Optional[DBUser]:
    """Extract and verify a Bearer JWT if present; raise 403 if JWT is valid but user is not authorized."""
    # Missing Authorization header -> anonymous request
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    # Reject non-Bearer schemes cleanly
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None

    # Verify cryptographic signature, expiration, audience, and issuer of the Supabase JWT
    token = parts[1].strip()
    claims = verify_supabase_jwt(token)
    if not claims:
        return None

    # Enforce strict manual PostgreSQL authorization (raises HTTP 403 if not authorized or inactive)
    return _resolve_authorized_supabase_user(db, claims)


def get_current_user(
    current_user: Optional[DBUser] = Depends(get_optional_current_user),
) -> DBUser:
    """FastAPI dependency enforcing an authenticated, active, authorized user (raises HTTP 401/403 otherwise)."""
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
    """RBAC guard restricting administrative, user-governance, and threshold-configuration endpoints to Admins."""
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
