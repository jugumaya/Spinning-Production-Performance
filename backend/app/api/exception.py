"""Operational exception listing, review lifecycle transitions, and bulk status update routes.

Architectural Role (API Layer — Exceptions):
- Enforces `get_current_user` and `require_production_manager_or_admin` RBAC guards and
  delegates exception retrieval and workflow state transitions to `exception_service`.
"""

# Date range filter and typing utilities
from datetime import date
from typing import Any, Dict, Optional

# FastAPI routing, body/query params, and SQLAlchemy session injection
from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy.orm import Session

# Auth & RBAC guards restricting exception triage writes to Production Managers and Admins
from backend.app.core.dependencies import get_current_user, get_db, require_production_manager_or_admin
from backend.app.models import DBUser
from backend.app.services import exception_service

# Exception routes under `/api/exceptions` requiring a valid Supabase JWT
router = APIRouter(
    prefix="/api/exceptions",
    tags=["Exceptions"],
    dependencies=[Depends(get_current_user)],
)


@router.get("")
def get_exceptions(
    batch_id: Optional[str] = Query(None),
    severity: Optional[str] = Query("all"),
    status_filter: Optional[str] = Query("all", alias="status"),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: Session = Depends(get_db),
):
    """List Scoped Performance Exceptions.

    - Endpoint: `GET /api/exceptions` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`fetchData`) -> `ExceptionTrackerView` & `DashboardView`
    - Parameters: Query `batch_id`, `severity`, `status`, `start_date`, `end_date`
    - Router / Service: `exception.py:get_exceptions()` -> `exception_service.list_exceptions()`
    - Database Interaction: Queries `performance_exceptions` joined by active non-deleted `production_records`
    - Response: `200 OK` `{ total, exceptions: PerformanceException[] }`
    - Error Responses: `401 Unauthorized`, `422 Unprocessable Entity` (invalid date range)
    """
    # Query rule-detected anomalies scoped to the active/selected batch and optional filters
    return exception_service.list_exceptions(
        db,
        batch_id=batch_id,
        severity=severity,
        status_filter=status_filter,
        start_date=start_date,
        end_date=end_date,
    )


@router.patch("/{id}")
@router.put("/{id}")
def update_exception(
    id: str,
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Update Single Exception Status, Assignee & Investigation Note.

    - Endpoint: `PATCH /api/exceptions/{id}` and `PUT /api/exceptions/{id}` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleUpdateExceptionStatus`, `handleAssignException`) via `ExceptionDetailModal` / `ExceptionTrackerView`
    - Parameters / Payload: Path `id`; JSON `{ status?, note?, assigned_to? }`
    - Router / Service: `exception.py:update_exception()` -> `exception_service.update_single_exception()`
    - Database Interaction: Updates `performance_exceptions` (`status`, `review_notes_json`, `assigned_to`, `resolved_*`) and appends `system_audit_logs`
    - Response: `200 OK` `{ success: true, status, updated_at }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `422 Unprocessable Entity` (invalid status)
    """
    _ = authorized
    # Transition exception status, append reviewer note, and log action
    return exception_service.update_single_exception(db, id, payload, current_user)


@router.post("/bulk-status")
def bulk_update_exceptions(
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Bulk-Transition Multiple Exceptions.

    - Endpoint: `POST /api/exceptions/bulk-status` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleBulkUpdateExceptions`) triggered by `ExceptionTrackerView`
    - Parameters / Payload: JSON `{ exception_ids?: string[], status: string, note?: string }`
    - Router / Service: `exception.py:bulk_update_exceptions()` -> `exception_service.bulk_update_exceptions()`
    - Database Interaction: Updates selected `performance_exceptions` rows and inserts `EXCEPTION_BULK_STATUS_UPDATE` audit entry
    - Response: `200 OK` `{ success: true, updated_count }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden`, `422 Unprocessable Entity` (invalid status)
    """
    _ = authorized
    # Apply batch status update across selected exception alerts and log audit record
    return exception_service.bulk_update_exceptions(db, payload, current_user)
