"""Machine maintenance incident CRUD, stoppage classification, and MTTR summary routes.

Architectural Role (API Layer — Maintenance):
- Serves `/api/maintenance*` endpoints with RBAC checks and delegates downtime
  aggregation, MTTR computation, and ticket lifecycle CRUD to `maintenance_service`.
"""

from datetime import date as date_type
from typing import Any, Dict, Optional

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy.orm import Session

from backend.app.core.dependencies import get_current_user, get_db, require_production_manager_or_admin
from backend.app.models import DBUser
from backend.app.services import maintenance_service

router = APIRouter(
    prefix="/api/maintenance",
    tags=["Maintenance"],
    dependencies=[Depends(get_current_user)],
)


@router.get("")
def get_maintenance(
    batch_id: Optional[str] = Query(None),
    start_date: Optional[date_type] = Query(None),
    end_date: Optional[date_type] = Query(None),
    db: Session = Depends(get_db),
):
    """List Scoped Maintenance Incidents & MTTR Telemetry.

    - Endpoint: `GET /api/maintenance` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`fetchData`) -> `MaintenanceView`
    - Parameters: Query `batch_id`, `start_date`, `end_date` (`YYYY-MM-DD`)
    - Router / Service: `maintenance.py:get_maintenance()` -> `maintenance_service.list_maintenance_incidents()`
    - Database Interaction: Reads `maintenance_incidents` scoped against active `production_records` (`MAINT-PROD-*`) + manual tickets
    - Response: `200 OK` `{ total, incidents, summary: { total_incidents, total_downtime_mins, scheduled_downtime_mins, unscheduled_downtime_mins, mttr_mins, ... }, reasonCodes }`
    - Error Responses: `401 Unauthorized`, `422 Unprocessable Entity` (invalid date range)
    """
    return maintenance_service.list_maintenance_incidents(
        db,
        batch_id=batch_id,
        start_date=start_date,
        end_date=end_date,
    )


@router.post("")
def create_maintenance_incident(
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Create Machine Maintenance / Stoppage Incident.

    - Endpoint: `POST /api/maintenance` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleCreateMaintenanceIncident`) from `MaintenanceView`
    - Parameters / Payload: JSON `{ machine_id, stage_name, shift_name, log_date, duration_mins, downtime_type, reason_code, reason_category, description, corrective_action?, technician_name?, status?, production_order_id?, estimated_output_loss_kg? }`
    - Router / Service: `maintenance.py:create_maintenance_incident()` -> `maintenance_service.create_maintenance_incident()`
    - Database Interaction: Inserts row into `maintenance_incidents` and logs `Maintenance Incident Logged` into `system_audit_logs`
    - Response: `200 OK` `{ success: true, incident }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden` (operator), `422 Unprocessable Entity`
    """
    _ = authorized
    return maintenance_service.create_maintenance_incident(db, payload, current_user)


@router.patch("/{id}")
@router.put("/{id}")
def update_maintenance_incident(
    id: str,
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Update Existing Maintenance Ticket & Resolution Timestamp.

    - Endpoint: `PATCH /api/maintenance/{id}` and `PUT /api/maintenance/{id}` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleUpdateMaintenanceIncident`) from `MaintenanceView`
    - Parameters / Payload: Path `id`; JSON containing editable incident fields (`duration_mins` validated 0..1440)
    - Router / Service: `maintenance.py:update_maintenance_incident()` -> `maintenance_service.update_maintenance_incident()`
    - Database Interaction: Updates `maintenance_incidents` and appends `Maintenance Incident Updated` into `system_audit_logs`
    - Response: `200 OK` `{ success: true, incident }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `422 Unprocessable Entity`
    """
    _ = authorized
    return maintenance_service.update_maintenance_incident(db, id, payload, current_user)


@router.delete("/{id}")
def delete_maintenance_incident(
    id: str,
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Permanently Delete Maintenance Incident Record.

    - Endpoint: `DELETE /api/maintenance/{id}` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleDeleteMaintenanceIncident`) from `MaintenanceView`
    - Parameters: Path `id`
    - Router / Service: `maintenance.py:delete_maintenance_incident()` -> `maintenance_service.delete_maintenance_incident()`
    - Database Interaction: Deletes row from `maintenance_incidents` and logs `Maintenance Incident Deleted` into `system_audit_logs`
    - Response: `200 OK` `{ success: true }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden`, `404 Not Found`
    """
    _ = authorized
    return maintenance_service.delete_maintenance_incident(db, id, current_user)
