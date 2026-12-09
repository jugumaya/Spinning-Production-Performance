"""Report preview and downloadable PDF/XLSX/CSV export routes.

Architectural Role (API Layer — Reports):
- Serves `/api/reports/preview/{report_type}` and `/api/reports/export/{report_type}`.
- Enforces RBAC (`require_audit_reader` for audit reports, `require_production_manager_or_admin`
  for general report exports) and delegates aggregation, rendering, and audit logging
  to `backend.app.services.report_service`.
"""

# Date parsing and Literal format constraints
from datetime import date
from typing import Literal

# FastAPI routing, HTTP errors, and raw file download responses
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

# Auth & RBAC guards (`require_audit_reader` protects audit exports; `require_production_manager_or_admin` protects operational exports)
from backend.app.core.dependencies import (
    get_current_user,
    get_db,
    require_audit_reader,
    require_production_manager_or_admin,
)
from backend.app.models import DBUser
from backend.app.services import report_service
# Filename sanitizer preventing path traversal / header injection in Content-Disposition
from backend.app.utils.upload_storage import sanitize_download_filename

# Mount reporting routes under `/api/reports` requiring an active user session
router = APIRouter(
    prefix="/api/reports",
    tags=["Reports"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/preview/{report_type}")
def preview_report(
    report_type: str,
    batch_id: str | None = Query(None),
    from_date: date | None = Query(None),
    to_date: date | None = Query(None),
    selected_date: date | None = Query(None),
    granularity: Literal["daily", "weekly", "monthly", "yearly"] = Query("daily"),
    stage_name: str | None = Query(None),
    stage_names: list[str] | None = Query(None),
    shift_name: str | None = Query(None),
    search: str | None = Query(None, max_length=200),
    report_title: str | None = Query(None, max_length=120),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
) -> dict:
    """Preview Filtered Analytical Report Data in JSON.

    - Endpoint: `GET /api/reports/preview/{report_type}` (`get_current_user`; `require_audit_reader` when `report_type == 'audit_tracker'`)
    - Request Source: `frontend/src/components/ReportsView.tsx`
    - Parameters: Path `report_type` (10 supported types); Query `batch_id`, `from_date`, `to_date`, `selected_date`, `granularity`, `stage_name`, `stage_names[]`, `shift_name`, `search`, `report_title`
    - Router / Service: `reports.py:preview_report()` -> `report_service.build_filtered_report()`
    - Database Interaction: Queries scoped `production_records`, `import_batches`, `performance_exceptions`, or `system_audit_logs`
    - Response: `200 OK` `{ report_type, title, summary, rows, columns, applied_filters, generated_at }`
    - Error Responses: `400`/`422` (invalid report type or date range), `401 Unauthorized`, `403 Forbidden`
    """
    # Enforce elevated audit-reader privilege before previewing audit ledger records
    if report_type == "audit_tracker":
        require_audit_reader(current_user)
    # Build filtered analytical tables and KPI summaries for UI preview
    return report_service.build_filtered_report(
        db,
        report_type,
        from_date,
        to_date,
        granularity,
        selected_date,
        stage_name,
        stage_names,
        shift_name,
        search,
        batch_id=batch_id,
        report_title=report_title,
    )


@router.get("/export/{report_type}")
def export_report(
    report_type: str,
    export_format: Literal["pdf", "xlsx", "csv"] = Query(..., alias="format"),
    batch_id: str | None = Query(None),
    from_date: date | None = Query(None),
    to_date: date | None = Query(None),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    granularity: Literal["daily", "weekly", "monthly", "yearly"] = Query("daily"),
    selected_date: date | None = Query(None),
    stage_name: str | None = Query(None),
    stage_names: list[str] | None = Query(None),
    shift_name: str | None = Query(None),
    search: str | None = Query(None, max_length=200),
    report_title: str | None = Query(None, max_length=120),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
) -> Response:
    """Download Filtered Report in PDF, Multi-Sheet Excel (.xlsx), or CSV Format.

    - Endpoint: `GET /api/reports/export/{report_type}` (`require_production_manager_or_admin` or `require_audit_reader`)
    - Request Source: `frontend/src/components/ReportsView.tsx` (`handleDownloadReport`)
    - Parameters: Path `report_type`; Query `format` (`pdf | xlsx | csv`) + all preview filter parameters
    - Router / Service: `reports.py:export_report()` -> `report_service.export_report_file()` -> `render_report()`
    - Database Interaction: Aggregates filtered dataset rows and writes `REPORT_EXPORTED` audit log to `system_audit_logs`
    - Response: `200 OK` binary attachment with formula-sanitized CSV/XLSX cells and sanitized `Content-Disposition` filename
    - Error Responses: `401 Unauthorized`, `403 Forbidden`, `422 Unprocessable Entity` (conflicting/invalid date or report type)
    """
    # Reject contradictory date query aliases (`from_date` vs `start_date`, `to_date` vs `end_date`)
    if from_date is not None and start_date is not None and from_date != start_date:
        raise HTTPException(status_code=422, detail="Conflicting from_date and start_date values")
    if to_date is not None and end_date is not None and to_date != end_date:
        raise HTTPException(status_code=422, detail="Conflicting to_date and end_date values")
    from_date = start_date or from_date
    to_date = end_date or to_date
    # Apply strict RBAC: audit exports require audit_reader; other report downloads require manager/admin
    if report_type == "audit_tracker":
        require_audit_reader(current_user)
    else:
        require_production_manager_or_admin(current_user)

    # Render requested PDF/XLSX/CSV artifact and append REPORT_EXPORTED audit log entry
    payload, media_type, filename = report_service.export_report_file(
        db=db,
        current_user=current_user,
        report_type=report_type,
        export_format=export_format,
        batch_id=batch_id,
        from_date=from_date,
        to_date=to_date,
        granularity=granularity,
        selected_date=selected_date,
        stage_name=stage_name,
        stage_names=stage_names,
        shift_name=shift_name,
        search=search,
        report_title=report_title,
    )
    # Sanitize download filename to guard against CR/LF header injection
    safe_filename = sanitize_download_filename(filename, fallback=f"{report_type}.{export_format}")
    return Response(
        content=payload,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}"'},
    )
