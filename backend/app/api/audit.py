"""Append-only system audit log query endpoints with HTTP 403 mutation-immutability gates.

Architectural Role (API Layer — Audit):
- Serves `/api/audit-events` queries and appends client-side operational audit entries.
- Extracts originating client IP from FastAPI `Request` headers/socket before calling
  `audit_service.append_audit_event`, and rejects `PUT`/`PATCH`/`DELETE` with HTTP 403.
"""

from datetime import date
from typing import Any, Dict, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from backend.app.core.dependencies import get_current_user, get_db, require_audit_reader
from backend.app.models import DBUser
from backend.app.services import audit_service

router = APIRouter(
    prefix="/api/audit-events",
    tags=["Audit"],
    dependencies=[Depends(get_current_user)],
)


def _extract_client_ip(request: Request) -> str:
    """Resolve originating client IP from proxy headers (`x-forwarded-for`, `x-real-ip`) or peer socket."""
    forwarded_for = (request.headers.get("x-forwarded-for") or "").strip()
    if forwarded_for:
        first_hop = forwarded_for.split(",", 1)[0].strip()
        if first_hop:
            return first_hop[:50]
    real_ip = (request.headers.get("x-real-ip") or "").strip()
    if real_ip:
        return real_ip[:50]
    if request.client and request.client.host:
        return str(request.client.host)[:50]
    return "127.0.0.1"


@router.get("")
def get_audit_events(
    category: Optional[str] = Query("all"),
    status_filter: Optional[str] = Query("all", alias="status"),
    user_id: Optional[str] = Query("all"),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    _authorized_audit_reader: bool = Depends(require_audit_reader),
    db: Session = Depends(get_db),
):
    """Query Immutable System Audit Ledger.

    - Endpoint: `GET /api/audit-events` (`require_audit_reader`)
    - Request Source: `frontend/src/App.tsx` (`fetchData`, `handleSimulateFailedLogin`) -> `AuditTrackerView`
    - Parameters: Query `category`, `status`, `user_id`, `start_date`, `end_date`
    - Router / Service: `audit.py:get_audit_events()` -> `audit_service.list_audit_events()`
    - Database Interaction: Reads `system_audit_logs` ordered newest-first
    - Response: `200 OK` `{ total, immutability_guarantee, events: AuditEvent[] }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden` (operator role), `422 Unprocessable Entity` (invalid date range)
    """
    return audit_service.list_audit_events(
        db,
        category=category,
        status_filter=status_filter,
        user_id=user_id,
        start_date=start_date,
        end_date=end_date,
    )


@router.post("")
def create_audit_event(
    request: Request,
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Append Server-Attributed Audit Event.

    - Endpoint: `POST /api/audit-events` (`get_current_user`)
    - Request Source: Client audit submissions / `test_api.py`
    - Parameters / Payload: JSON `{ category?, action?, details?, targetResource?, status?, previous_value?, new_value?, action_result?, related_batch_id?, metadata? }`
    - Router / Service: `audit.py:create_audit_event()` -> `audit_service.append_audit_event()`
    - Database Interaction: Verifies optional `related_batch_id` in `import_batches`; inserts row into `system_audit_logs`
    - Response: `200 OK` `{ success: true, event: { id, timestamp, ip_address, ipAddress } }`
    - Error Responses: `401 Unauthorized`, `404 Not Found` (unknown `related_batch_id`), `422 Unprocessable Entity`
    """
    client_ip = _extract_client_ip(request)
    return audit_service.append_audit_event(db, payload, current_user, client_ip)


@router.delete("/{id}")
@router.put("/{id}")
@router.patch("/{id}")
def block_audit_mutation(id: str):
    """Block Modification or Deletion of Audit Entries (Permanent Immutability Gate).

    - Endpoint: `DELETE /api/audit-events/{id}`, `PUT /api/audit-events/{id}`, `PATCH /api/audit-events/{id}` (`get_current_user`)
    - Request Source: Any client or test attempting ledger tampering (`test_api.py`)
    - Parameters: Path `id`
    - Router / Service: `audit.py:block_audit_mutation()`
    - Database Interaction: None (aborts before touching `system_audit_logs`)
    - Response / Error Responses: Always raises `403 Forbidden` (`AUDIT_IMMUTABILITY_ENFORCED`)
    """
    _ = id
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="HTTP 403 AUDIT_IMMUTABILITY_ENFORCED: Audit records are permanently immutable and cannot be updated or deleted by any user or administrator (Audit Accountability & Traceability Mandate).",
    )
