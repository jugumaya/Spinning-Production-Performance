"""Dashboard & Performance Analysis API routes (/api/summary and /api/records).

Architectural Role (API Layer — Dashboard & Analytics):
- Enforces `get_current_user` authentication, validates query parameters, and
  delegates dataset scoping, KPI gating, and record serialization to `dashboard_service`.
"""

# Date query filter typing
from datetime import date
from typing import Optional

# FastAPI routing and DB session dependency helpers
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

# Enforce verified user session on all dashboard endpoints
from backend.app.core.dependencies import get_current_user, get_db
# Domain service executing batch scoping, KPI aggregation, and record serialization
from backend.app.services import dashboard_service

# Protect both `/api/summary` and `/api/records` behind Supabase JWT verification
router = APIRouter(
    tags=["Dashboard & Performance Analytics"],
    dependencies=[Depends(get_current_user)],
)

#This file provides the /api/summary endpoint for dashboard data.

@router.get("/api/summary")
def get_summary(
    batch_id: Optional[str] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: Session = Depends(get_db),
):
    """Fetch Scoped Plant KPI Aggregates & Exception Counters.

    - Endpoint: `GET /api/summary` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`fetchData`) feeding `DashboardView`, `PerformanceAnalysisView`, `ActiveDatasetBar`
    - Parameters: Query `batch_id` (`__NONE__`, `ALL`, or specific batch), `start_date`, `end_date` (`YYYY-MM-DD`)
    - Router / Service: `dashboard.py:get_summary()` -> `dashboard_service.get_summary_data()` -> `kpi_service.compute_aggregates_from_records()`
    - Database Interaction: Reads `threshold_rules`, `import_batches`, `production_records`, and `performance_exceptions`
    - Response: `200 OK` `{ aggregates, shifts, stages, machines, dates, eligible_for_kpi, kpi_blocked, blocking_errors_count, batch_status, active_batch_id, dataset_scope_mode }`
    - Error Responses: `401 Unauthorized` (invalid JWT), `422 Unprocessable Entity` (invalid date format or `start_date > end_date`)
    """
    # Compute stage/shift/machine rollups and release-gate state for the active or requested dataset scope
    return dashboard_service.get_summary_data(
        db,
        batch_id=batch_id,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/api/records")
def get_records(
    batch_id: Optional[str] = Query(None),
    include_deleted: bool = Query(False),
    include_unvalidated: bool = Query(False),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: Session = Depends(get_db),
):
    """Fetch Scoped Production Floor Log Rows.

    - Endpoint: `GET /api/records` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`fetchData`) feeding `DashboardView`, `PerformanceAnalysisView`, `ProductionPerformanceTrends`, and `DataValidationView` (`include_unvalidated=true`)
    - Parameters: Query `batch_id`, `include_deleted`, `include_unvalidated`, `start_date`, `end_date`
    - Router / Service: `dashboard.py:get_records()` -> `dashboard_service.get_records_data()`
    - Database Interaction: Queries `production_records` and `import_batches` under `resolve_dataset_scope()`
    - Response: `200 OK` `{ total, records: ProductionRecord[], active_batch_id, dataset_scope_mode }`
    - Error Responses: `401 Unauthorized` (invalid JWT), `422 Unprocessable Entity` (invalid date range)
    """
    # Fetch production rows filtered by batch scope, date window, soft-delete visibility, and validation gate
    return dashboard_service.get_records_data(
        db,
        batch_id=batch_id,
        include_deleted=include_deleted,
        include_unvalidated=include_unvalidated,
        start_date=start_date,
        end_date=end_date,
    )
