"""Data Validation Lab query, remediation, issue verification, KPI release, and clean export routes.

Architectural Role (API Layer — Data Validation Workflows):
- Enforces RBAC guards (`get_current_user` / `require_production_manager_or_admin`) and
  delegates all remediation, revalidation, release, and export logic to
  `backend.app.services.validation_workflow_service`.
"""

from datetime import date
from typing import Any, Dict, Optional

from fastapi import APIRouter, Body, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from backend.app.core.dependencies import get_current_user, get_db, require_production_manager_or_admin
from backend.app.models import DBUser
from backend.app.services import validation_workflow_service
from backend.app.utils.upload_storage import sanitize_download_filename

router = APIRouter(
    tags=["Data Validation"],
    dependencies=[Depends(get_current_user)],
)


@router.put("/api/records/edit")
def edit_record(
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Edit Quarantined or Active Production Row & Revalidate.

    - Endpoint: `PUT /api/records/edit` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleEditRecord`) invoked by `DataValidationView` inline Fix / Edit modal
    - Parameters / Payload: JSON `{ row_index?, record_id?, batch_id?, audit_note, updates: { ...field changes } }`
    - Router / Service: `validation.py:edit_record()` -> `validation_workflow_service.edit_production_record()`
    - Database Interaction: Updates `production_records`, syncs `validation_quarantine_log` & `import_batches`, recomputes `performance_exceptions`, and inserts diff into `system_audit_logs`
    - Response: `200 OK` `{ success: true, record, errors, batch_summary }`
    - Error Responses: `400 Bad Request` (missing audit note), `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `422 Unprocessable Entity`
    """
    _ = authorized
    return validation_workflow_service.edit_production_record(db, payload, current_user)


@router.delete("/api/records/by-index/{row_index}")
def delete_record_by_index(
    row_index: int,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    deletion_reason: Optional[str] = Query(None),
    reason: Optional[str] = Query(None),
    batch_id: Optional[str] = Query(None),
    record_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Soft-Delete Quarantined Record with Mandatory Audit Reason.

    - Endpoint: `DELETE /api/records/by-index/{row_index}` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleDeleteRecord`) triggered from `DataValidationView`
    - Parameters / Payload: Path `row_index`; Query/Body `deletion_reason` (or `reason`), `batch_id`, `record_id`
    - Router / Service: `validation.py:delete_record_by_index()` -> `validation_workflow_service.soft_delete_record_by_index()`
    - Database Interaction: Sets `production_records.is_deleted=True`, marks quarantine log resolved, recalculates batch counters/exceptions, and appends `system_audit_logs`
    - Response: `200 OK` `{ success: true, record_id, batch_summary }`
    - Error Responses: `400 Bad Request` (missing deletion reason), `401 Unauthorized`, `403 Forbidden`, `404 Not Found`
    """
    _ = authorized
    return validation_workflow_service.soft_delete_record_by_index(
        db=db,
        row_index=row_index,
        payload=payload,
        deletion_reason=deletion_reason,
        reason=reason,
        batch_id=batch_id,
        record_id=record_id,
        current_user=current_user,
    )


@router.get("/api/validation-errors")
def get_validation_errors(
    batch_id: Optional[str] = Query(None),
    include_resolved: bool = Query(False),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: Session = Depends(get_db),
):
    """List Enriched Tier 1 & Tier 2 Validation Errors and Warnings.

    - Endpoint: `GET /api/validation-errors` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`fetchData`) -> `DataValidationView`
    - Parameters: Query `batch_id`, `include_resolved`, `start_date`, `end_date`
    - Router / Service: `validation.py:get_validation_errors()` -> `validation_workflow_service.get_validation_errors_data()`
    - Database Interaction: Reads `production_records`, `validation_quarantine_log`, and `import_batches`
    - Response: `200 OK` `{ total, errors, quarantine_log, batch_summary }`
    - Error Responses: `401 Unauthorized`, `422 Unprocessable Entity` (invalid date range)
    """
    return validation_workflow_service.get_validation_errors_data(
        db,
        batch_id=batch_id,
        include_resolved=include_resolved,
        start_date=start_date,
        end_date=end_date,
    )


@router.post("/api/validation/revalidate")
def revalidate_batch_records(
    payload: Dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Re-Run Tier 1 & Tier 2 Validation Across Scoped Batch Records.

    - Endpoint: `POST /api/validation/revalidate` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/components/DataValidationView.tsx` (`handleRevalidate`)
    - Parameters / Payload: JSON `{ batch_id?: string }`
    - Router / Service: `validation.py:revalidate_batch_records()` -> `validation_workflow_service.revalidate_batch_records()`
    - Database Interaction: Recomputes `production_records`, updates `validation_quarantine_log`, `import_batches`, `performance_exceptions`, and logs `VALIDATION_REVALIDATED`
    - Response: `200 OK` `{ success: true, batch_summary, resolved_count, remaining_errors }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden`, `404 Not Found`
    """
    _ = authorized
    return validation_workflow_service.revalidate_batch_records(db, payload, current_user)


@router.post("/api/validation/resolve-issue")
def resolve_validation_issue(
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Mark Quarantine Issue Resolved After Verifying Live DB State.

    - Endpoint: `POST /api/validation/resolve-issue` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleResolveValidationIssue`) from `DataValidationView`
    - Parameters / Payload: JSON `{ error_id?, batch_id?, row_index, field_name, action_note? }`
    - Router / Service: `validation.py:resolve_validation_issue()` -> `validation_workflow_service.resolve_validation_issue()`
    - Database Interaction: Verifies live `production_records` passes rule (or warning confirmed), updates `validation_quarantine_log`, and logs `VALIDATION_ISSUE_RESOLVED`
    - Response: `200 OK` `{ success: true, resolved_issue, batch_summary }`
    - Error Responses: `400 Bad Request` (row still invalid), `401 Unauthorized`, `403 Forbidden`, `404 Not Found`
    """
    _ = authorized
    return validation_workflow_service.resolve_validation_issue(db, payload, current_user)


@router.post("/api/validation/release-kpi")
def release_batch_to_kpi(
    payload: Dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Enforce Zero-Critical-Error KPI Release Gate & Activate Batch.

    - Endpoint: `POST /api/validation/release-kpi` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/components/DataValidationView.tsx` (`handleReleaseToKpi`)
    - Parameters / Payload: JSON `{ batch_id?: string }`
    - Router / Service: `validation.py:release_batch_to_kpi()` -> `validation_workflow_service.release_batch_to_kpi()`
    - Database Interaction: Blocks if unresolved critical errors remain (`400`); otherwise marks `import_batches.status='validated'`, sets `is_active_scope=True`, recalculates exceptions, and logs `BATCH_RELEASED_TO_KPI`
    - Response: `200 OK` `{ success: true, eligible_for_kpi: true, batch }`
    - Error Responses: `400 Bad Request` (blocking critical errors), `401 Unauthorized`, `403 Forbidden`, `404 Not Found`
    """
    _ = authorized
    return validation_workflow_service.release_batch_to_kpi(db, payload, current_user)


@router.get("/api/validation/export-xlsx")
def export_clean_xlsx(
    batch_id: Optional[str] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Export Validated Production Rows as Excel (.xlsx).

    - Endpoint: `GET /api/validation/export-xlsx` (`get_current_user`)
    - Request Source: `frontend/src/components/DataValidationView.tsx` (`handleDownloadCleanXlsx`)
    - Parameters: Query `batch_id`, `start_date`, `end_date`
    - Router / Service: `validation.py:export_clean_xlsx()` -> `validation_workflow_service.export_clean_xlsx_bytes()`
    - Database Interaction: Queries valid non-deleted `production_records`, writes audit event `CLEAN_XLSX_EXPORTED`
    - Response: `200 OK` formula-sanitized `.xlsx` attachment with sanitized `Content-Disposition`
    - Error Responses: `400 Bad Request` (no clean rows), `401 Unauthorized`, `422 Unprocessable Entity`
    """
    xlsx_bytes, fname = validation_workflow_service.export_clean_xlsx_bytes(
        db,
        current_user,
        batch_id=batch_id,
        start_date=start_date,
        end_date=end_date,
    )
    safe_fname = sanitize_download_filename(fname, fallback="EuroBangla_Validated_Production.xlsx")
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_fname}"'},
    )


@router.post("/api/export/clean-csv")
def export_clean_csv(
    batch_id: Optional[str] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Export Validated Production Rows as Clean CSV.

    - Endpoint: `POST /api/export/clean-csv` (`get_current_user`)
    - Request Source: `frontend/src/components/DataValidationView.tsx` / `test_api.py`
    - Parameters: Query `batch_id`, `start_date`, `end_date`
    - Router / Service: `validation.py:export_clean_csv()` -> `validation_workflow_service.export_clean_csv_text()`
    - Database Interaction: Queries valid non-deleted `production_records`, writes audit event `CLEAN_CSV_EXPORTED`
    - Response: `200 OK` formula-sanitized `text/csv` attachment with sanitized `Content-Disposition`
    - Error Responses: `400 Bad Request` (no clean rows), `401 Unauthorized`, `422 Unprocessable Entity`
    """
    csv_text, fname = validation_workflow_service.export_clean_csv_text(
        db,
        current_user,
        batch_id=batch_id,
        start_date=start_date,
        end_date=end_date,
    )
    safe_fname = sanitize_download_filename(fname, fallback="EuroBangla_Clean_Production.csv")
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{safe_fname}"'},
    )


@router.get("/api/export-clean")
def export_clean_csv_get(
    batch_id: Optional[str] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """GET Convenience Alias for Clean CSV Export.

    - Endpoint: `GET /api/export-clean` (`get_current_user`)
    - Request Source: `frontend/src/components/DataValidationView.tsx` (`handleDownloadCleanCsv`)
    - Delegates directly to `export_clean_csv(...)` with identical scoping and sanitization.
    """
    return export_clean_csv(
        batch_id=batch_id,
        start_date=start_date,
        end_date=end_date,
        db=db,
        current_user=current_user,
    )
