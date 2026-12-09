"""Dashboard & Performance Analytics service layer.

Architectural Role (Service Layer — Dashboard & KPI Retrieval):
- Invoked by `api/dashboard.py` (`/api/summary` and `/api/records`).
- Applies `dataset_scope.py` filtering, enforces the KPI Release Gate for unvalidated
  batches, delegates vectorized ratio-of-sums math to `kpi_service`, and joins active
  exception counters.
"""

from datetime import date
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from backend.app.models import DBImportBatch, DBPerformanceException, DBProductionRecord
from backend.app.services.kpi_service import compute_aggregates_from_records
from backend.app.services.production_service import (
    _active_records_filter,
    _batch_to_dict,
    _kpi_eligible_batch_ids,
    _kpi_eligible_record_filter,
    _production_records_filter,
    _record_to_raw_dict,
    _serialize_production_record,
    get_current_rules,
)
from backend.app.services.validation_service import evaluate_raw_records
from backend.app.utils.dataset_scope import apply_record_batch_scope, resolve_dataset_scope
from backend.app.utils.date_range import validate_date_range


def get_summary_data(
    db: Session,
    batch_id: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Dict[str, Any]:
    """Return KPI aggregates, exception counters, and KPI-gating status for the active or requested dataset scope."""
# Validate optional date bounds before running aggregate queries
    validate_date_range(start_date, end_date)
    # Load current threshold rules so dynamic exception/validation evaluation matches UI rules
    rules = get_current_rules(db)
    mode, resolved_ids = resolve_dataset_scope(db, batch_id)

    def _empty_summary_payload(
        *,
        blocked: bool,
        status_val: str,
        active_bid: Optional[str],
        total_cnt: int = 0,
        valid_cnt: int = 0,
        invalid_cnt: int = 0,
        blocking_cnt: int = 0,
    ) -> Dict[str, Any]:
        res = compute_aggregates_from_records([])
        res["aggregates"]["total_records"] = total_cnt
        res["aggregates"]["valid_records_count"] = valid_cnt
        res["aggregates"]["invalid_records_count"] = invalid_cnt
        res["aggregates"]["active_exceptions_count"] = 0
        res["aggregates"]["critical_exceptions_count"] = 0
        res["aggregates"]["total_exceptions_count"] = 0
        res["aggregates"]["total_critical_count"] = 0
        res["aggregates"]["total_warning_count"] = 0
        res["aggregates"]["active_critical_count"] = 0
        res["aggregates"]["active_warning_count"] = 0
        res["aggregates"]["resolved_exceptions_count"] = 0
        res["eligible_for_kpi"] = False
        res["kpi_blocked"] = blocked
        res["blocking_errors_count"] = blocking_cnt
        res["batch_status"] = status_val
        res["active_batch_id"] = active_bid
        res["dataset_scope_mode"] = mode
        return res

    # Short-circuit with explicit empty KPI structure when no active dataset is selected
    if mode == "none":
        return _empty_summary_payload(blocked=False, status_val="empty", active_bid=None)

    # Fetch non-deleted production rows within resolved dataset scope and optional date window
    rec_query = db.query(DBProductionRecord).filter(_active_records_filter())
    rec_query = apply_record_batch_scope(rec_query, db, batch_id)
    # In combined 'ALL' mode, include only KPI-released batches (never unvalidated/quarantined batches)
    if mode == "all":
        rec_query = rec_query.filter(_kpi_eligible_record_filter(db))
    if start_date:
        rec_query = rec_query.filter(DBProductionRecord.log_date >= start_date.isoformat())
    if end_date:
        rec_query = rec_query.filter(DBProductionRecord.log_date <= end_date.isoformat())
    db_records = rec_query.order_by(DBProductionRecord.row_index.asc()).all()

    # Re-evaluate validation status per batch to ensure duplicate-key rules and KPI gates are strictly accurate
    effective_bid = resolved_ids[0] if mode in {"single", "active"} and resolved_ids else None
    records_by_batch: Dict[Optional[str], List[DBProductionRecord]] = {}
    for rec in db_records:
        records_by_batch.setdefault(rec.import_batch_id, []).append(rec)

    evaluated_records = []
    evaluated_errors = []
    for bid, batch_recs in records_by_batch.items():
        batch_raw = [_record_to_raw_dict(r) for r in batch_recs]
        batch_eval = evaluate_raw_records(batch_raw, rules, batch_id=bid)
        evaluated_records.extend(batch_eval["records"])
        evaluated_errors.extend(batch_eval["errors"])

    invalid_records_cnt = len([r for r in evaluated_records if not r.is_valid])
    valid_records_cnt = len(evaluated_records) - invalid_records_cnt
    blocking_errors_cnt = len([e for e in evaluated_errors if e.severity == "critical"])

    # Enforce KPI Release Gate: single-batch mode blocks KPI display if any critical validation error remains
    if effective_bid:
        batch_obj = db.query(DBImportBatch).filter_by(id=effective_bid).first()
        batch_dict = _batch_to_dict(batch_obj, db, active_batch_id=effective_bid) if batch_obj else None
        is_eligible = (
            invalid_records_cnt == 0
            and blocking_errors_cnt == 0
            and bool(batch_dict and batch_dict.get("eligible_for_kpi"))
        )
        if not is_eligible:
            return _empty_summary_payload(
                blocked=True,
                status_val=batch_dict["status"] if batch_dict else "validation_required",
                active_bid=effective_bid,
                total_cnt=len(db_records),
                valid_cnt=valid_records_cnt,
                invalid_cnt=invalid_records_cnt,
                blocking_cnt=blocking_errors_cnt,
            )

    # Compute Pandas vectorized plant, stage, shift, machine, and daily trend rollups
    agg_result = compute_aggregates_from_records(evaluated_records)

    # Count unresolved/resolved performance exceptions linked to the currently visible records
    active_record_ids = {r.id for r in db_records}
    db_exceptions = (
        db.query(DBPerformanceException)
        .filter(DBPerformanceException.record_id.in_(active_record_ids))
        .all()
        if active_record_ids else []
    )
    total_ex = len(db_exceptions)
    total_crit = len([e for e in db_exceptions if e.severity == "critical"])
    total_warn = len([e for e in db_exceptions if e.severity == "warning"])
    active_ex = len([e for e in db_exceptions if e.status != "Resolved"])
    crit_ex = len([e for e in db_exceptions if e.severity == "critical" and e.status != "Resolved"])
    warn_ex = len([e for e in db_exceptions if e.severity == "warning" and e.status != "Resolved"])
    resolved_ex = len([e for e in db_exceptions if e.status == "Resolved"])

    # Attach live exception counts and active scope metadata onto the summary response
    agg_result["aggregates"]["active_exceptions_count"] = active_ex
    agg_result["aggregates"]["critical_exceptions_count"] = crit_ex
    agg_result["aggregates"]["total_exceptions_count"] = total_ex
    agg_result["aggregates"]["total_critical_count"] = total_crit
    agg_result["aggregates"]["total_warning_count"] = total_warn
    agg_result["aggregates"]["active_critical_count"] = crit_ex
    agg_result["aggregates"]["active_warning_count"] = warn_ex
    agg_result["aggregates"]["resolved_exceptions_count"] = resolved_ex
    agg_result["eligible_for_kpi"] = True
    agg_result["kpi_blocked"] = False
    agg_result["blocking_errors_count"] = blocking_errors_cnt
    agg_result["batch_status"] = "validated" if effective_bid else ("all_combined" if mode == "all" else "active")
    agg_result["active_batch_id"] = effective_bid or ("ALL" if mode == "all" else None)
    agg_result["dataset_scope_mode"] = mode

    return agg_result


def get_records_data(
    db: Session,
    batch_id: Optional[str] = None,
    include_deleted: bool = False,
    include_unvalidated: bool = False,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Dict[str, Any]:
    """Return scoped production records, filtering out deleted and unvalidated rows unless explicitly requested."""
    validate_date_range(start_date, end_date)
    mode, resolved_ids = resolve_dataset_scope(db, batch_id)
    if mode == "none":
        return {"total": 0, "records": [], "active_batch_id": None, "dataset_scope_mode": "none"}

    query = db.query(DBProductionRecord)
    if not include_deleted:
        query = query.filter(_active_records_filter())
        if not include_unvalidated and mode in {"all", "active"} and (not batch_id or batch_id == "ALL"):
            query = query.filter(_kpi_eligible_record_filter(db))
    else:
        query = query.filter(_production_records_filter())

    query = apply_record_batch_scope(query, db, batch_id)
    if start_date:
        query = query.filter(DBProductionRecord.log_date >= start_date.isoformat())
    if end_date:
        query = query.filter(DBProductionRecord.log_date <= end_date.isoformat())
    db_records = query.order_by(DBProductionRecord.row_index.asc()).all()
    eligible_batch_ids = {row[0] for row in _kpi_eligible_batch_ids(db).all()}
    records_out = [_serialize_production_record(r, eligible_batch_ids=eligible_batch_ids) for r in db_records]
    active_bid = resolved_ids[0] if mode in {"single", "active"} and resolved_ids else ("ALL" if mode == "all" else None)
    return {
        "total": len(records_out),
        "records": records_out,
        "active_batch_id": active_bid,
        "dataset_scope_mode": mode,
    }
