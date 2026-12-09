"""Global and scoped KPI threshold configuration and approval request routes.

Architectural Role (API Layer — Rules & Thresholds):
- Serves `/api/rules`, `/api/rules/machines`, and `/api/threshold-requests*`.
- Enforces RBAC and delegates configuration updates, exception recalculation, and
  approval workflows to `backend.app.services.threshold_service`.
"""

# Typing helpers for optional query filters and rule payloads
from typing import Any, Dict, List, Optional

# FastAPI routing and DB session dependency
from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy.orm import Session

# Auth & RBAC guards (`require_admin` for rule writes/approvals; `require_production_manager_or_admin` for request submission)
from backend.app.core.dependencies import (
    get_current_user,
    get_db,
    require_admin,
    require_production_manager_or_admin,
)
from backend.app.models import DBUser
from backend.app.services import threshold_service

# Authenticated router hosting `/api/rules*` and `/api/threshold-requests*`
router = APIRouter(
    tags=["Rules & Thresholds"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/api/rules")
def get_rules(db: Session = Depends(get_db)):
    """Retrieve Global Defaults & Scoped KPI Threshold Overrides.

    - Endpoint: `GET /api/rules` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`fetchData`) -> `RulesConfigView`
    - Parameters / Payload: None
    - Router / Service: `threshold.py:get_rules()` -> `threshold_service.get_rules_payload()`
    - Database Interaction: Reads `threshold_rules` (`id='default'`)
    - Response: `200 OK` serialized `ConfigurableRulesSchema` + `last_modified_at`, `last_modified_by`
    - Error Responses: `401 Unauthorized`
    """
    return threshold_service.get_rules_payload(db)


@router.get("/api/rules/machines")
def get_stage_machines(
    stage_name: Optional[str] = Query(None),
    stage_names: Optional[List[str]] = Query(None),
    batch_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """List Known Machines for Selected Spinning Stage(s) & Batch Scope.

    - Endpoint: `GET /api/rules/machines` (`get_current_user`)
    - Request Source: `frontend/src/components/RulesConfigView.tsx` (`stageSelectionKey` effect)
    - Parameters: Query `stage_name`, `stage_names[]`, `batch_id`
    - Router / Service: `threshold.py:get_stage_machines()` -> `threshold_service.get_stage_machines_data()`
    - Database Interaction: Aggregates machine IDs from `production_records`, `threshold_rules`, and `DEFAULT_STAGE_MACHINES`
    - Response: `200 OK` `{ stage_name, stage_names, machines, machines_by_stage }`
    - Error Responses: `400 Bad Request` (unknown stage), `401 Unauthorized`
    """
    return threshold_service.get_stage_machines_data(
        db,
        stage_name=stage_name,
        stage_names=stage_names,
        batch_id=batch_id,
    )


@router.put("/api/rules")
def update_rules(
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Update Global or Scoped Threshold Rules & Recalculate Exceptions.

    - Endpoint: `PUT /api/rules` (`require_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleSaveRules`) triggered by `RulesConfigView`
    - Parameters / Payload: JSON global KPI bounds, `stage_wastage_thresholds`, `selected_stages`/`shifts`/`machines`, `scoped_rules`, or reset flags
    - Router / Service: `threshold.py:update_rules()` -> `threshold_service.update_rules_config()`
    - Database Interaction: Updates `threshold_rules`, rebuilds `performance_exceptions`, and writes `system_audit_logs`
    - Response: `200 OK` `{ success: true, rules, recalculated_exceptions_count }`
    - Error Responses: `400 Bad Request` (invalid scope), `401 Unauthorized`, `403 Forbidden` (non-admin), `422 Unprocessable Entity`
    """
    # Admin-only write: update threshold limits, recompute active exceptions, and log audit diff
    _ = authorized
    return threshold_service.update_rules_config(db, payload, current_user)


@router.get("/api/threshold-requests")
def get_threshold_requests(db: Session = Depends(get_db)):
    """List Production Manager-Submitted Threshold Modification Requests.

    - Endpoint: `GET /api/threshold-requests` (`get_current_user`)
    - Request Source: API clients / `test_api.py` (notifications payload also mirrors these rows)
    - Parameters / Payload: None
    - Router / Service: `threshold.py:get_threshold_requests()` -> `threshold_service.list_threshold_requests()`
    - Database Interaction: Queries `threshold_approval_requests` ordered by `submitted_at` descending
    - Response: `200 OK` `{ total, requests }`
    - Error Responses: `401 Unauthorized`
    """
    # Return chronological list of pending and reviewed threshold calibration tickets
    return threshold_service.list_threshold_requests(db)


@router.post("/api/threshold-requests")
def submit_threshold_request(
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Submit Pending Threshold Calibration Proposal for Admin Review.

    - Endpoint: `POST /api/threshold-requests` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleSubmitThresholdRequest`) from `RulesConfigView`
    - Parameters / Payload: JSON `{ parameter_name, stage_or_scope, previous_value, proposed_value, justification }`
    - Router / Service: `threshold.py:submit_threshold_request()` -> `threshold_service.submit_threshold_request()`
    - Database Interaction: Inserts row into `threshold_approval_requests`, creates admin `app_notifications`, and logs `system_audit_logs`
    - Response: `200 OK` `{ success: true, request }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden`, `422 Unprocessable Entity`
    """
    # Manager/Admin creates a pending approval ticket and alerts Admins
    _ = authorized
    return threshold_service.submit_threshold_request(db, payload, current_user)


@router.patch("/api/threshold-requests/{id}")
@router.put("/api/threshold-requests/{id}")
def review_threshold_request(
    id: str,
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Approve or Reject Threshold Change Request.

    - Endpoint: `PATCH /api/threshold-requests/{id}` and `PUT /api/threshold-requests/{id}` (`require_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleReviewThresholdRequest`) from `NotificationModal`
    - Parameters / Payload: Path `id`; JSON `{ status: 'approved' | 'rejected', review_notes? }`
    - Router / Service: `threshold.py:review_threshold_request()` -> `threshold_service.review_threshold_request()`
    - Database Interaction: Updates `threshold_approval_requests`, applies approved change to `threshold_rules`, recalculates `performance_exceptions`, notifies Production Manager, and logs `system_audit_logs`
    - Response: `200 OK` `{ success: true, request }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden` (non-admin), `404 Not Found`, `422 Unprocessable Entity`
    """
    # Admin-only decision applying approved threshold changes immediately to live rule evaluation
    _ = authorized
    return threshold_service.review_threshold_request(db, id, payload, current_user)
