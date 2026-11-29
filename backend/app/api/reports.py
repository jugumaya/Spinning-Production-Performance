"""Report preview, downloadable PDF/XLSX/CSV export, and KPI summary CSV routes.

Architectural Role (API Layer — Reports):
- Serves `/api/reports/preview/{report_type}`, `/api/reports/export/{report_type}`,
  and `/api/reports/csv`.
- Enforces RBAC (`require_audit_reader` for audit reports, `require_production_manager_or_admin`
  for general report exports) and delegates aggregation, rendering, and audit logging
  to `backend.app.services.report_service`.
"""

from datetime import date
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from backend.app.core.dependencies import (
    get_current_user,
    get_db,
    require_audit_reader,
    require_production_manager_or_admin,
)
from backend.app.models import DBUser
from backend.app.services import report_service
from backend.app.utils.upload_storage import sanitize_download_filename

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
    - Database Interaction: Queries scoped `production_records`, `import_batches`, `performance_exceptions`, `maintenance_incidents`, or `system_audit_logs`
    - Response: `200 OK` `{ report_type, title, summary, rows, columns, applied_filters, generated_at }`
    - Error Responses: `400`/`422` (invalid report type or date range), `401 Unauthorized`, `403 Forbidden` (operator previewing `audit_tracker`)
    """
    if report_type == "audit_tracker":
        require_audit_reader(current_user)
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
    - Error Responses: `401 Unauthorized`, `403 Forbidden` (operator), `422 Unprocessable Entity` (conflicting/invalid date or report type)
    """
    if from_date is not None and start_date is not None and from_date != start_date:
        raise HTTPException(status_code=422, detail="Conflicting from_date and start_date values")
    if to_date is not None and end_date is not None and to_date != end_date:
        raise HTTPException(status_code=422, detail="Conflicting to_date and end_date values")
    from_date = start_date or from_date
    to_date = end_date or to_date
    if report_type == "audit_tracker":
        require_audit_reader(current_user)
    else:
        require_production_manager_or_admin(current_user)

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
    safe_filename = sanitize_download_filename(filename, fallback=f"{report_type}.{export_format}")
    return Response(
        content=payload,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}"'},
    )


@router.get("/csv")
def export_reports_csv(
    batch_id: Optional[str] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: Session = Depends(get_db),
):
    """Download High-Level Plant KPI Summary CSV.

    - Endpoint: `GET /api/reports/csv` (`get_current_user`)
    - Request Source: Direct summary export clients / `test_api.py`
    - Parameters: Query `batch_id`, `start_date`, `end_date`
    - Router / Service: `reports.py:export_reports_csv()` -> `report_service.build_summary_csv_export()`
    - Database Interaction: Queries KPI-eligible `production_records` via `resolve_dataset_scope()`
    - Response: `200 OK` `text/csv` attachment (`EuroBangla_KPI_Summary.csv`)
    - Error Responses: `401 Unauthorized`, `422 Unprocessable Entity` (invalid date range)
    """
    csv_text = report_service.build_summary_csv_export(
        db,
        batch_id=batch_id,
        start_date=start_date,
        end_date=end_date,
    )
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="EuroBangla_KPI_Summary.csv"'},
    )
