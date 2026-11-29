"""Service layer package re-exporting core validation and KPI aggregation entrypoints."""

from backend.app.services.validation_service import evaluate_raw_records
from backend.app.services.kpi_service import compute_aggregates_from_records

__all__ = ["evaluate_raw_records", "compute_aggregates_from_records"]
