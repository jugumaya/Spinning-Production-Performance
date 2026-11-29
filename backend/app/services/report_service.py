"""Dynamic report aggregation and multi-format export engine (CSV, XLSX, and PDF).

Architectural Role (Domain & Presentation-Rendering Service Layer):
- Called by `api/reports.py` (`/api/reports/preview/{type}`, `/api/reports/export/{type}`, `/api/reports/csv`).
- Queries scoped `DBProductionRecord`, `DBImportBatch`, `DBPerformanceException`, `DBMaintenanceIncident`,
  and `DBAuditEvent` rows from PostgreSQL, builds structured KPI/summary datasets, and renders them into
  JSON previews or downloadable CSV, formatted Excel (`openpyxl`), and pure-Python vector PDF payloads.
"""
import csv
import io
import json
import uuid
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional, Sequence, Tuple

import openpyxl
from fastapi import HTTPException
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from backend.app.models import (
    DBAuditEvent,
    DBImportBatch,
    DBMaintenanceIncident,
    DBPerformanceException,
    DBProductionRecord,
    DBUser,
)
from backend.app.services.kpi_service import _is_valid_machine_id
from backend.app.services.production_service import (
    _active_records_filter,
    _kpi_eligible_record_filter,
)
from backend.app.utils.constants import format_shift_label
from backend.app.utils.dataset_scope import apply_record_batch_scope, resolve_dataset_scope
from backend.app.utils.date_range import validate_date_range
from backend.app.utils.datetime_utils import iso_timestamp, utc_now
from backend.app.utils.spreadsheet_parser import sanitize_spreadsheet_cell

REPORT_TITLES: Dict[str, str] = {
    "production": "Production Summary Report",
    "machine_performance": "Machine Performance Report",
    "shift_performance": "Shift Performance Report",
    "wastage_analysis": "Wastage Analysis Report",
    "efficiency": "Efficiency Report",
    "downtime": "Downtime Report",
    "target_vs_actual": "KPI Performance Analysis",
    "validation": "Validation Summary Report",
    "exception_analytics": "Exception Summary Report",
    "audit_tracker": "Audit Tracker Report",
}


def _safe_pct(numerator: float, denominator: float) -> Optional[float]:
    """Safely compute a rounded percentage, returning None when the denominator is zero or negative."""
    if denominator <= 0:
        return None
    return round((numerator / denominator) * 100.0, 2)


def _bucket_label(log_date: str, granularity: str) -> str:
    """Group ISO YYYY-MM-DD dates into daily, ISO-weekly, monthly, or yearly period labels."""
    if not log_date:
        return "Unknown"
    try:
        dt = date.fromisoformat(str(log_date)[:10])
    except ValueError:
        return str(log_date)
    if granularity == "weekly":
        iso_year, iso_week, _ = dt.isocalendar()
        return f"{iso_year}-W{iso_week:02d}"
    if granularity == "monthly":
        return f"{dt.year}-{dt.month:02d}"
    if granularity == "yearly":
        return f"{dt.year}"
    return dt.isoformat()


def _serialize_record(record: DBProductionRecord) -> Dict[str, Any]:
    """Serialize a `DBProductionRecord` into a flat report dictionary with computed spinning yield."""
    errors = json.loads(record.validation_errors_json) if record.validation_errors_json else []
    input_qty = float(record.input_qty_kg or 0.0)
    output_qty = float(record.output_qty_kg or 0.0)
    yield_pct = _safe_pct(output_qty, input_qty) if record.is_valid else None
    return {
        "id": record.id,
        "import_batch_id": record.import_batch_id,
        "row_index": record.row_index,
        "production_order_id": record.production_order_id,
        "log_date": record.log_date,
        "stage_name": record.stage_name,
        "machine_id": record.machine_id,
        "shift_name": record.shift_name,
        "output_qty_kg": output_qty,
        "target_qty_kg": float(record.target_qty_kg or 0.0),
        "input_qty_kg": input_qty,
        "downtime_mins": int(record.downtime_mins or 0),
        "batch_no": record.batch_no,
        "operator_name": record.operator_name,
        "yarn_count": record.yarn_count,
        "target_achievement_pct": record.target_achievement_pct,
        "wastage_qty_kg": record.wastage_qty_kg,
        "wastage_pct": record.wastage_pct,
        "spinning_yield_pct": yield_pct,
        "efficiency_pct": record.efficiency_pct,
        "is_valid": bool(record.is_valid),
        "validation_errors": errors,
        "manually_edited": bool(record.manually_edited),
        "edit_note": record.edit_note,
    }


def _serialize_exception(ex: DBPerformanceException) -> Dict[str, Any]:
    """Serialize a `DBPerformanceException` row along with its JSON review notes timeline."""
    notes = json.loads(ex.review_notes_json) if ex.review_notes_json else []
    return {
        "id": ex.id,
        "record_id": ex.record_id,
        "category": ex.category,
        "severity": ex.severity,
        "title": ex.title,
        "description": ex.description,
        "log_date": ex.log_date,
        "stage_name": ex.stage_name,
        "machine_id": ex.machine_id,
        "shift_name": ex.shift_name,
        "production_order_id": ex.production_order_id,
        "triggering_rule": ex.triggering_rule,
        "metric_name": ex.metric_name,
        "threshold_value": ex.threshold_value,
        "actual_value": ex.actual_value,
        "status": ex.status,
        "created_at": iso_timestamp(ex.created_at),
        "updated_at": iso_timestamp(ex.updated_at),
        "assigned_to": ex.assigned_to,
        "resolved_at": iso_timestamp(ex.resolved_at),
        "resolved_by": ex.resolved_by,
        "resolution_summary": ex.resolution_summary,
        "review_notes": notes,
    }


def _normalize_stage_filters(
    stage_name: Optional[str],
    stage_names: Optional[Sequence[str]],
) -> Tuple[List[str], bool]:
    """Merge single and multi-stage query params, returning `(stages, is_explicitly_empty)`."""
    raw_items: List[str] = []
    if stage_names:
        for entry in stage_names:
            if entry is not None:
                raw_items.extend(part.strip() for part in str(entry).split(","))
    if stage_name:
        raw_items.extend(part.strip() for part in str(stage_name).split(","))

    if any(item == "__NONE__" for item in raw_items):
        return ["__NONE__"], True

    seen = set()
    cleaned: List[str] = []
    for item in raw_items:
        if not item or item.lower() == "all" or item in seen:
            continue
        seen.add(item)
        cleaned.append(item)
    return cleaned, False


def build_report_data(
    db: Session,
    report_type: str,
    from_date: Optional[date],
    to_date: Optional[date],
    granularity: str = "daily",
    *,
    selected_date: Optional[date] = None,
    stage_name: Optional[str] = None,
    stage_names: Optional[Sequence[str]] = None,
    shift_name: Optional[str] = None,
    search: Optional[str] = None,
    batch_id: Optional[str] = None,
    report_title: Optional[str] = None,
) -> Dict[str, Any]:
    """Build the unified filtered report payload (aggregates, breakdowns, validation, exceptions, and audits)."""
    canonical_title = REPORT_TITLES.get(report_type, "Spinning Production Report")
    cleaned_override = " ".join(str(report_title or "").split()).strip()
    title = cleaned_override[:100] if cleaned_override else canonical_title
    selected_stages, stage_filter_empty = _normalize_stage_filters(stage_name, stage_names)

    search_term = (search or "").strip().lower()
    is_sandbox = bool(batch_id and batch_id.startswith("BATCH-TEST-"))
    scope_mode, resolved_ids = resolve_dataset_scope(db, batch_id, include_sandbox=is_sandbox)
    active_batch_id = (
        resolved_ids[0]
        if scope_mode in {"single", "active"} and resolved_ids
        else ("ALL" if scope_mode == "all" else None)
    )
    active_batch_obj = (
        db.query(DBImportBatch).filter(DBImportBatch.id == active_batch_id).first()
        if active_batch_id and active_batch_id != "ALL"
        else None
    )

    # Query active production records; restrict non-validation reports to fully validated KPI-eligible batches.
    base_rec_query = db.query(DBProductionRecord).filter(
        or_(DBProductionRecord.is_deleted == False, DBProductionRecord.is_deleted.is_(None))
    )
    if not is_sandbox:
        base_rec_query = base_rec_query.filter(
            or_(
                DBProductionRecord.import_batch_id.is_(None),
                ~DBProductionRecord.import_batch_id.like("BATCH-TEST-%"),
            )
        )
    base_rec_query = apply_record_batch_scope(base_rec_query, db, batch_id, include_sandbox=is_sandbox)
    if report_type != "validation":
        eligible_batches = db.query(DBImportBatch.id).filter(
            DBImportBatch.status == "validated",
            DBImportBatch.invalid_rows == 0,
            DBImportBatch.valid_rows > 0,
        )
        base_rec_query = base_rec_query.filter(
            or_(
                DBProductionRecord.import_batch_id.is_(None),
                DBProductionRecord.import_batch_id.in_(eligible_batches),
            )
        )

    if from_date:
        base_rec_query = base_rec_query.filter(DBProductionRecord.log_date >= from_date.isoformat())
    if to_date:
        base_rec_query = base_rec_query.filter(DBProductionRecord.log_date <= to_date.isoformat())
    if selected_date:
        base_rec_query = base_rec_query.filter(DBProductionRecord.log_date == selected_date.isoformat())
    if selected_stages:
        base_rec_query = base_rec_query.filter(DBProductionRecord.stage_name.in_(selected_stages))
    if shift_name and shift_name != "all":
        base_rec_query = base_rec_query.filter(DBProductionRecord.shift_name == shift_name)

    db_records = base_rec_query.order_by(DBProductionRecord.log_date.asc(), DBProductionRecord.row_index.asc()).all()
    if search_term:
        db_records = [
            r
            for r in db_records
            if search_term in " ".join(
                str(v or "")
                for v in (
                    r.production_order_id,
                    r.machine_id,
                    r.stage_name,
                    r.shift_name,
                    r.operator_name,
                    r.batch_no,
                    r.yarn_count,
                    r.log_date,
                )
            ).lower()
        ]

    serialized_records = [_serialize_record(r) for r in db_records]
    valid_records = [r for r in serialized_records if r["is_valid"]]

    # Aggregate global totals first so percentages are derived via ratio-of-sums across valid records.
    total_output = round(sum(r["output_qty_kg"] for r in valid_records), 2)
    total_target = round(sum(r["target_qty_kg"] for r in valid_records), 2)
    total_input = round(sum(r["input_qty_kg"] for r in valid_records), 2)
    total_wastage = round(total_input - total_output, 2)
    total_downtime = int(sum(r["downtime_mins"] for r in valid_records))
    unique_machines = len({r["machine_id"] for r in valid_records if r["machine_id"]})

    aggregates: Dict[str, Any] = {
        "total_records": len(serialized_records),
        "eligible_records": len(valid_records),
        "valid_records_count": len(valid_records),
        "invalid_records_count": len(serialized_records) - len(valid_records),
        "machines": unique_machines,
        "output_kg": total_output,
        "target_kg": total_target,
        "variance_kg": round(total_output - total_target, 2),
        "input_kg": total_input,
        "wastage_kg": total_wastage,
        "downtime_mins": total_downtime,
        "target_achievement_pct": _safe_pct(total_output, total_target),
        "wastage_pct": _safe_pct(total_wastage, total_input),
        "spinning_yield_pct": _safe_pct(total_output, total_input),
    }

    def _aggregate_group(group_rows: List[Dict[str, Any]], key_label: str, key_value: str) -> Dict[str, Any]:
        out_kg = round(sum(r["output_qty_kg"] for r in group_rows), 2)
        tgt_kg = round(sum(r["target_qty_kg"] for r in group_rows), 2)
        inp_kg = round(sum(r["input_qty_kg"] for r in group_rows), 2)
        wst_kg = round(inp_kg - out_kg, 2)
        dwn_m = int(sum(r["downtime_mins"] for r in group_rows))
        stages = sorted({str(r.get("stage_name") or "").strip() for r in group_rows if str(r.get("stage_name") or "").strip()})
        return {
            key_label: key_value,
            "stage_name": ", ".join(stages) if stages else "-",
            "record_count": len(group_rows),
            "output_kg": out_kg,
            "target_kg": tgt_kg,
            "variance_kg": round(out_kg - tgt_kg, 2),
            "input_kg": inp_kg,
            "wastage_kg": wst_kg,
            "downtime_mins": dwn_m,
            "target_achievement_pct": _safe_pct(out_kg, tgt_kg),
            "wastage_pct": _safe_pct(wst_kg, inp_kg),
            "spinning_yield_pct": _safe_pct(out_kg, inp_kg),
        }

    stages_map: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    machines_map: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    shifts_map: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    buckets_map: Dict[str, List[Dict[str, Any]]] = defaultdict(list)

    for rec in valid_records:
        stages_map[rec["stage_name"]].append(rec)
        machines_map[rec["machine_id"]].append(rec)
        shifts_map[rec["shift_name"]].append(rec)
        buckets_map[_bucket_label(rec["log_date"], granularity)].append(rec)

    stage_performance = [_aggregate_group(rows, "Stage Name", stg) for stg, rows in sorted(stages_map.items())]
    machine_performance = [_aggregate_group(rows, "Machine Id", mid) for mid, rows in sorted(machines_map.items())]
    shift_performance = [_aggregate_group(rows, "Shift Name", shf) for shf, rows in sorted(shifts_map.items())]
    period_performance = [_aggregate_group(rows, "Period", bucket) for bucket, rows in sorted(buckets_map.items())]

    if scope_mode == "none":
        active_eligible_rec_ids = []
    else:
        elig_query = db.query(DBProductionRecord.id).filter(
            and_(
                or_(DBProductionRecord.is_deleted == False, DBProductionRecord.is_deleted.is_(None)),
                or_(
                    DBProductionRecord.import_batch_id.is_(None),
                    DBProductionRecord.import_batch_id.in_(
                        db.query(DBImportBatch.id).filter(
                            DBImportBatch.status == "validated",
                            DBImportBatch.invalid_rows == 0,
                            DBImportBatch.valid_rows > 0,
                        )
                    ),
                ),
            )
        )
        if not is_sandbox:
            elig_query = elig_query.filter(
                or_(
                    DBProductionRecord.import_batch_id.is_(None),
                    ~DBProductionRecord.import_batch_id.like("BATCH-TEST-%"),
                )
            )
        elig_query = apply_record_batch_scope(elig_query, db, batch_id, include_sandbox=is_sandbox)
        active_eligible_rec_ids = [row[0] for row in elig_query.all()]

    ex_query = (
        db.query(DBPerformanceException).filter(DBPerformanceException.record_id.in_(active_eligible_rec_ids))
        if active_eligible_rec_ids
        else db.query(DBPerformanceException).filter(DBPerformanceException.id == "__NONE__")
    )
    if from_date:
        ex_query = ex_query.filter(DBPerformanceException.log_date >= from_date.isoformat())
    if to_date:
        ex_query = ex_query.filter(DBPerformanceException.log_date <= to_date.isoformat())
    if selected_date:
        ex_query = ex_query.filter(DBPerformanceException.log_date == selected_date.isoformat())
    if selected_stages:
        ex_query = ex_query.filter(DBPerformanceException.stage_name.in_(selected_stages))
    if shift_name and shift_name != "all":
        ex_query = ex_query.filter(DBPerformanceException.shift_name == shift_name)
    db_exceptions = ex_query.order_by(DBPerformanceException.log_date.desc()).all()
    if search_term:
        db_exceptions = [
            e
            for e in db_exceptions
            if search_term in " ".join(
                str(v or "")
                for v in (e.id, e.title, e.category, e.machine_id, e.stage_name, e.shift_name, e.production_order_id, e.status)
            ).lower()
        ]
    serialized_exceptions = [_serialize_exception(e) for e in db_exceptions]

    open_ex_by_machine: Dict[str, int] = defaultdict(int)
    for ex in serialized_exceptions:
        if ex["status"] != "Resolved" and ex.get("machine_id"):
            open_ex_by_machine[ex["machine_id"]] += 1
    for m_row in machine_performance:
        m_row["active_exceptions"] = open_ex_by_machine.get(m_row["Machine Id"], 0)

    active_maint_ids = [f"MAINT-PROD-{rid}"[:100] for rid in active_eligible_rec_ids]
    maint_query = db.query(DBMaintenanceIncident)
    if scope_mode == "none":
        maint_query = maint_query.filter(DBMaintenanceIncident.id == "__NONE__")
    elif active_maint_ids:
        maint_query = maint_query.filter(
            or_(
                ~DBMaintenanceIncident.id.like("MAINT-PROD-%"),
                DBMaintenanceIncident.id.in_(active_maint_ids),
            )
        )
    else:
        maint_query = maint_query.filter(~DBMaintenanceIncident.id.like("MAINT-PROD-%"))
    if from_date:
        maint_query = maint_query.filter(DBMaintenanceIncident.log_date >= from_date.isoformat())
    if to_date:
        maint_query = maint_query.filter(DBMaintenanceIncident.log_date <= to_date.isoformat())
    if selected_date:
        maint_query = maint_query.filter(DBMaintenanceIncident.log_date == selected_date.isoformat())
    if selected_stages:
        maint_query = maint_query.filter(DBMaintenanceIncident.stage_name.in_(selected_stages))
    if shift_name and shift_name != "all":
        maint_query = maint_query.filter(DBMaintenanceIncident.shift_name == shift_name)
    maint_rows = maint_query.order_by(DBMaintenanceIncident.log_date.desc()).all()
    maintenance_incidents = [
        {
            "date": m.log_date,
            "machine_id": m.machine_id,
            "stage_name": m.stage_name,
            "shift_name": m.shift_name,
            "reason": f"{m.reason_code} - {m.reason_category}",
            "status": m.status,
            "duration_mins": int(m.duration_mins or 0),
        }
        for m in maint_rows
    ]

    # Validation summary & error breakdown
    val_error_groups: Dict[Tuple[str, str, str], Dict[str, Any]] = {}
    manually_edited_count = 0
    for rec in serialized_records:
        if rec.get("manually_edited"):
            manually_edited_count += 1
        for err in rec.get("validation_errors") or []:
            if err.get("is_resolved") or err.get("resolved"):
                continue
            code = str(err.get("code") or "VALIDATION_ERROR")
            field = str(err.get("field") or "-")
            severity = str(err.get("severity") or "critical").upper()
            key = (code, field, severity)
            if key not in val_error_groups:
                val_error_groups[key] = {
                    "code": code,
                    "field": field,
                    "severity": severity,
                    "count": 0,
                    "sample_message": str(err.get("message") or ""),
                }
            val_error_groups[key]["count"] += 1

    validation_error_breakdown = sorted(
        val_error_groups.values(), key=lambda x: (-x["count"], x["code"])
    )
    validation_summary = {
        "total_records": len(serialized_records),
        "valid_records": len(valid_records),
        "flagged_records": len(serialized_records) - len(valid_records),
        "pass_rate_pct": _safe_pct(len(valid_records), len(serialized_records)),
        "manually_edited_count": manually_edited_count,
        "unresolved_issues_count": sum(item["count"] for item in validation_error_breakdown),
    }

    # Exception category breakdown
    ex_cat_groups: Dict[str, Dict[str, Any]] = {}
    for ex in serialized_exceptions:
        cat = str(ex.get("category") or "General")
        if cat not in ex_cat_groups:
            ex_cat_groups[cat] = {
                "category": cat,
                "total": 0,
                "critical": 0,
                "warning": 0,
                "open": 0,
                "resolved": 0,
            }
        entry = ex_cat_groups[cat]
        entry["total"] += 1
        if ex.get("severity") == "critical":
            entry["critical"] += 1
        else:
            entry["warning"] += 1
        if ex.get("status") == "Resolved":
            entry["resolved"] += 1
        else:
            entry["open"] += 1

    exception_category_breakdown = sorted(
        ex_cat_groups.values(), key=lambda x: (-x["total"], x["category"])
    )
    exception_summary = {
        "total_exceptions": len(serialized_exceptions),
        "critical_count": sum(1 for e in serialized_exceptions if e.get("severity") == "critical"),
        "warning_count": sum(1 for e in serialized_exceptions if e.get("severity") != "critical"),
        "open_count": sum(1 for e in serialized_exceptions if e.get("status") != "Resolved"),
        "resolved_count": sum(1 for e in serialized_exceptions if e.get("status") == "Resolved"),
    }

    audit_events: List[Dict[str, Any]] = []
    if report_type == "audit_tracker":
        audit_query = db.query(DBAuditEvent).order_by(DBAuditEvent.timestamp.desc())
        if from_date:
            audit_query = audit_query.filter(
                DBAuditEvent.timestamp >= datetime.combine(from_date, time.min, tzinfo=timezone.utc)
            )
        if to_date:
            audit_query = audit_query.filter(
                DBAuditEvent.timestamp < datetime.combine(to_date + timedelta(days=1), time.min, tzinfo=timezone.utc)
            )
        for ev in audit_query.all():
            audit_events.append(
                {
                    "id": ev.id,
                    "timestamp": iso_timestamp(ev.timestamp),
                    "user_name": ev.user_name,
                    "user_role": ev.user_role,
                    "category": ev.category,
                    "action": ev.action,
                    "target_resource": ev.target_resource or "",
                    "status": ev.status,
                    "details": ev.details,
                }
            )

    return {
        "report_type": report_type,
        "title": title,
        "granularity": granularity,
        "active_batch_id": active_batch_id,
        "dataset_scope_mode": scope_mode,
        "dataset_filename": (
            getattr(active_batch_obj, "original_filename", None) or active_batch_obj.filename
            if active_batch_obj
            else ("All Validated Datasets Combined" if scope_mode == "all" else None)
        ),
        "from_date": from_date.isoformat() if from_date else None,
        "to_date": to_date.isoformat() if to_date else None,
        "selected_date": selected_date.isoformat() if selected_date else None,
        "filters": {
            "stage_name": (
                "None Selected"
                if stage_filter_empty
                else (", ".join(selected_stages) if selected_stages else "all")
            ),
            "stage_names": [] if stage_filter_empty else selected_stages,
            "shift_name": shift_name or "all",
            "search": search or "",
        },
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "aggregates": aggregates,
        "records": serialized_records,
        "exceptions": serialized_exceptions,
        "stage_performance": stage_performance,
        "machine_performance": machine_performance,
        "shift_performance": shift_performance,
        "period_performance": period_performance,
        "maintenance_incidents": maintenance_incidents,
        "validation_summary": validation_summary,
        "validation_error_breakdown": validation_error_breakdown,
        "exception_summary": exception_summary,
        "exception_category_breakdown": exception_category_breakdown,
        "audit_events": audit_events,
    }


def _select_export_table(report: Dict[str, Any]) -> Tuple[List[str], List[List[Any]]]:
    """Select the primary `(headers, rows)` table corresponding to each report type for CSV/XLSX/PDF export."""
    report_type = report.get("report_type", "production")
    if report_type == "machine_performance":
        rows = report.get("machine_performance", [])
        headers = [
            "Machine Id",
            "Stage",
            "Records",
            "Output (kg)",
            "Target (kg)",
            "Input (kg)",
            "Wastage (kg)",
            "Ach %",
            "Wastage %",
            "Yield %",
            "Downtime (mins)",
            "Active Exceptions",
        ]
        return headers, [
            [
                r["Machine Id"],
                r.get("stage_name", "-"),
                r["record_count"],
                r["output_kg"],
                r["target_kg"],
                r["input_kg"],
                r["wastage_kg"],
                r["target_achievement_pct"],
                r["wastage_pct"],
                r["spinning_yield_pct"],
                r["downtime_mins"],
                r.get("active_exceptions", 0),
            ]
            for r in rows
        ]
    if report_type == "shift_performance":
        rows = report.get("shift_performance", [])
        headers = ["Shift Name", "Records", "Output (kg)", "Target (kg)", "Input (kg)", "Wastage (kg)", "Ach %", "Wastage %", "Yield %", "Downtime (mins)"]
        return headers, [
            [format_shift_label(r["Shift Name"]), r["record_count"], r["output_kg"], r["target_kg"], r["input_kg"], r["wastage_kg"], r["target_achievement_pct"], r["wastage_pct"], r["spinning_yield_pct"], r["downtime_mins"]]
            for r in rows
        ]
    if report_type == "wastage_analysis":
        rows = report.get("stage_performance", [])
        headers = ["Stage Name", "Records", "Input (kg)", "Output (kg)", "Wastage (kg)", "Wastage %", "Yield %"]
        return headers, [
            [r["Stage Name"], r["record_count"], r["input_kg"], r["output_kg"], r["wastage_kg"], r["wastage_pct"], r["spinning_yield_pct"]]
            for r in rows
        ]
    if report_type in {"efficiency", "target_vs_actual"}:
        rows = report.get("period_performance", [])
        headers = ["Period", "Records", "Output (kg)", "Target (kg)", "Variance (kg)", "Input (kg)", "Wastage (kg)", "Ach %", "Wastage %", "Yield %", "Downtime (mins)"]
        return headers, [
            [
                r["Period"],
                r["record_count"],
                r["output_kg"],
                r["target_kg"],
                r.get("variance_kg", round(r["output_kg"] - r["target_kg"], 2)),
                r["input_kg"],
                r["wastage_kg"],
                r["target_achievement_pct"],
                r["wastage_pct"],
                r["spinning_yield_pct"],
                r["downtime_mins"],
            ]
            for r in rows
        ]
    if report_type == "downtime":
        rows = report.get("maintenance_incidents", [])
        headers = ["Date", "Machine", "Stage", "Shift", "Reason", "Status", "Duration (mins)"]
        return headers, [
            [r["date"], r["machine_id"], r["stage_name"], format_shift_label(r["shift_name"]), r["reason"], r["status"], r["duration_mins"]]
            for r in rows
        ]
    if report_type == "validation":
        rows = report.get("records", [])
        headers = ["Order ID", "Date", "Machine", "Stage", "Shift", "Output (kg)", "Target (kg)", "Status", "Issues Count", "Validation Issues"]
        formatted_rows: List[List[Any]] = []
        for r in rows:
            unresolved = [
                e for e in (r.get("validation_errors") or [])
                if not e.get("is_resolved") and not e.get("resolved")
            ]
            issue_text = "; ".join(str(e.get("message") or e.get("code") or "") for e in unresolved) if unresolved else "Passed all checks"
            formatted_rows.append([
                r["production_order_id"],
                r["log_date"],
                r["machine_id"],
                r["stage_name"],
                format_shift_label(r["shift_name"]),
                r["output_qty_kg"],
                r["target_qty_kg"],
                "VALID" if r["is_valid"] else "FLAGGED",
                len(unresolved),
                issue_text,
            ])
        return headers, formatted_rows
    if report_type == "exception_analytics":
        rows = report.get("exceptions", [])
        headers = ["Exception ID", "Date", "Severity", "Category", "Machine", "Stage", "Shift", "Metric", "Actual", "Threshold", "Status"]
        return headers, [
            [r["id"], r["log_date"], r["severity"], r["category"], r["machine_id"], r["stage_name"], format_shift_label(r["shift_name"]), r["metric_name"], r["actual_value"], r["threshold_value"], r["status"]]
            for r in rows
        ]
    if report_type == "audit_tracker":
        rows = report.get("audit_events", [])
        headers = ["Audit ID", "Timestamp", "User", "Role", "Category", "Action", "Resource", "Status", "Details"]
        return headers, [
            [r["id"], r["timestamp"], r["user_name"], r["user_role"], r["category"], r["action"], r["target_resource"], r["status"], r["details"]]
            for r in rows
        ]

    rows = report.get("records", [])
    headers = ["Order ID", "Date", "Stage", "Machine", "Shift", "Output (kg)", "Target (kg)", "Input (kg)", "Downtime (mins)", "Ach %", "Wastage %", "Yield %", "Status"]
    return headers, [
        [
            r["production_order_id"],
            r["log_date"],
            r["stage_name"],
            r["machine_id"],
            format_shift_label(r["shift_name"]),
            r["output_qty_kg"],
            r["target_qty_kg"],
            r["input_qty_kg"],
            r["downtime_mins"],
            r["target_achievement_pct"],
            r["wastage_pct"],
            r["spinning_yield_pct"],
            "VALID" if r["is_valid"] else "FLAGGED",
        ]
        for r in rows
    ]


# ==============================================================================
# Corporate Blue-and-White Pure-Python Vector PDF Engine (Landscape Letter)
# ==============================================================================

_PDF_CHAR_WIDTHS_1000: Dict[str, int] = {
    " ": 278, "!": 278, '"': 355, "#": 556, "$": 556, "%": 889, "&": 667, "'": 191,
    "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278,
    "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556,
    "8": 556, "9": 556, ":": 278, ";": 278, "<": 584, "=": 584, ">": 584, "?": 556,
    "@": 1015, "A": 667, "B": 667, "C": 722, "D": 722, "E": 667, "F": 611, "G": 778,
    "H": 722, "I": 278, "J": 500, "K": 667, "L": 556, "M": 833, "N": 722, "O": 778,
    "P": 667, "Q": 778, "R": 722, "S": 667, "T": 611, "U": 722, "V": 667, "W": 944,
    "X": 667, "Y": 667, "Z": 611, "[": 278, "\\": 278, "]": 278, "^": 469, "_": 556,
    "`": 333, "a": 556, "b": 556, "c": 500, "d": 556, "e": 556, "f": 278, "g": 556,
    "h": 556, "i": 222, "j": 222, "k": 500, "l": 222, "m": 833, "n": 556, "o": 556,
    "p": 556, "q": 556, "r": 333, "s": 500, "t": 278, "u": 556, "v": 500, "w": 722,
    "x": 500, "y": 500, "z": 500, "{": 334, "|": 260, "}": 334, "~": 584,
}


def _sanitize_ascii(text: Any) -> str:
    """Replace Unicode punctuation with Latin-1 safe equivalents for standard PDF Type1 Helvetica fonts."""
    raw = str(text if text is not None else "")
    replacements = {
        "\u2014": "-",
        "\u2013": "-",
        "\u2022": "|",
        "\u00b7": "|",
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2265": ">=",
        "\u2264": "<=",
    }
    for src, dst in replacements.items():
        raw = raw.replace(src, dst)
    return raw.encode("latin-1", errors="replace").decode("latin-1")


def _escape_pdf_text(text: str) -> str:
    """Escape backslashes and parentheses inside PDF text-drawing string literals."""
    clean = _sanitize_ascii(text)
    return clean.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _measure_text(text: str, font_size: float, bold: bool = False) -> float:
    """Estimate rendered text width in PDF points using Helvetica character width metrics."""
    clean = _sanitize_ascii(text)
    scale = 1.07 if bold else 1.0
    total_units = sum(_PDF_CHAR_WIDTHS_1000.get(ch, 556) for ch in clean)
    return (total_units / 1000.0) * font_size * scale


def _wrap_text(
    text: Any,
    max_width: float,
    font_size: float,
    bold: bool = False,
    max_lines: int = 2,
) -> List[str]:
    """Word-wrap text to fit `max_width` within `max_lines`, adding an ellipsis if truncated."""
    clean = " ".join(_sanitize_ascii(text).split())
    if not clean:
        return ["-"]
    if _measure_text(clean, font_size, bold) <= max_width:
        return [clean]

    words = clean.split(" ")
    lines: List[str] = []
    current = ""

    def _fit_single_word(word: str) -> Tuple[str, str]:
        acc = ""
        for idx, ch in enumerate(word):
            candidate = acc + ch
            if _measure_text(candidate, font_size, bold) <= max_width:
                acc = candidate
            else:
                if not acc:
                    return word[:1], word[1:]
                return acc, word[idx:]
        return word, ""

    for word in words:
        trial = f"{current} {word}".strip() if current else word
        if _measure_text(trial, font_size, bold) <= max_width:
            current = trial
            continue

        if current:
            lines.append(current)
            current = ""
            if len(lines) >= max_lines:
                break

        if _measure_text(word, font_size, bold) <= max_width:
            current = word
        else:
            head, tail = _fit_single_word(word)
            lines.append(head)
            while tail and len(lines) < max_lines:
                head, tail = _fit_single_word(tail)
                if tail and len(lines) == max_lines - 1:
                    current = head + tail
                    break
                if tail:
                    lines.append(head)
                else:
                    current = head
            if len(lines) >= max_lines:
                current = ""
                break

    if current and len(lines) < max_lines:
        lines.append(current)

    if not lines:
        lines = [clean]

    # Ensure last line strictly fits inside max_width (with ellipsis if truncated)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
    last = lines[-1]
    had_more = len(" ".join(lines)) < len(clean)
    if had_more or _measure_text(last, font_size, bold) > max_width:
        target = last
        if had_more and not target.endswith("..."):
            target = target + "..."
        while len(target) > 3 and _measure_text(target, font_size, bold) > max_width:
            target = target[:-4] + "..." if target.endswith("...") else target[:-1] + "..."
        lines[-1] = target

    return lines


def _fmt_num(val: Any, suffix: str = "") -> str:
    if val is None or val == "":
        return "N/A"
    if isinstance(val, (int, float)):
        formatted = f"{val:,.2f}" if isinstance(val, float) and not val.is_integer() else f"{int(val):,}"
        if formatted.endswith(".00"):
            formatted = formatted[:-3]
        return f"{formatted}{suffix}"
    return f"{val}{suffix}"


class _BlueWhitePdfDocument:
    """Pure-Python multi-page Blue-and-White vector PDF generator (US Letter Landscape)."""

    PAGE_W = 792.0
    PAGE_H = 612.0
    MARGIN_L = 28.0
    MARGIN_R = 28.0
    CONTENT_W = 736.0
    BOTTOM_Y = 44.0

    # Blue-and-White Corporate Palette (RGB 0..1)
    NAVY = (0.043, 0.145, 0.271)        # #0B2545
    BLUE_DARK = (0.118, 0.251, 0.686)   # #1E40AF
    BLUE_ROYAL = (0.145, 0.388, 0.922)  # #2563EB
    BLUE_SKY = (0.576, 0.773, 0.992)    # #93C5FD
    BLUE_TINT = (0.937, 0.965, 1.000)   # #EFF6FF
    BLUE_ALT = (0.973, 0.984, 1.000)    # #F8FBFF
    BLUE_BORDER = (0.749, 0.859, 0.996) # #BFDBFE
    SLATE_BORDER = (0.820, 0.859, 0.910)# #D1DBE8
    TEXT_DARK = (0.059, 0.090, 0.165)   # #0F172A
    TEXT_MUTED = (0.392, 0.455, 0.545)  # #64748B
    WHITE = (1.0, 1.0, 1.0)
    EMERALD = (0.016, 0.471, 0.341)     # #047857
    ROSE = (0.745, 0.071, 0.235)        # #BE123C
    AMBER = (0.706, 0.325, 0.035)       # #B45309

    def __init__(self, title: str, dataset_label: str, scope_summary: str, generated_label: str) -> None:
        self.title = _sanitize_ascii(title)
        self.dataset_label = _sanitize_ascii(dataset_label)
        self.scope_summary = _sanitize_ascii(scope_summary)
        self.generated_label = _sanitize_ascii(generated_label)
        self.pages: List[List[str]] = []
        self.y = self.PAGE_H
        self._start_first_page()

    def _cmd(self, s: str) -> None:
        self.pages[-1].append(s)

    def _rect(self, x: float, y_bottom: float, w: float, h: float, fill: Optional[Tuple[float, float, float]] = None, stroke: Optional[Tuple[float, float, float]] = None, line_width: float = 0.6) -> None:
        cmds: List[str] = []
        if fill and stroke:
            cmds.append(f"{fill[0]:.3f} {fill[1]:.3f} {fill[2]:.3f} rg")
            cmds.append(f"{stroke[0]:.3f} {stroke[1]:.3f} {stroke[2]:.3f} RG {line_width:.2f} w")
            cmds.append(f"{x:.2f} {y_bottom:.2f} {w:.2f} {h:.2f} re B")
        elif fill:
            cmds.append(f"{fill[0]:.3f} {fill[1]:.3f} {fill[2]:.3f} rg")
            cmds.append(f"{x:.2f} {y_bottom:.2f} {w:.2f} {h:.2f} re f")
        elif stroke:
            cmds.append(f"{stroke[0]:.3f} {stroke[1]:.3f} {stroke[2]:.3f} RG {line_width:.2f} w")
            cmds.append(f"{x:.2f} {y_bottom:.2f} {w:.2f} {h:.2f} re S")
        self._cmd(" ".join(cmds))

    def _line(self, x1: float, y1: float, x2: float, y2: float, color: Tuple[float, float, float], width: float = 0.6) -> None:
        self._cmd(f"{color[0]:.3f} {color[1]:.3f} {color[2]:.3f} RG {width:.2f} w {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S")

    def _text(self, x: float, y_base: float, text: str, size: float = 9.0, bold: bool = False, color: Tuple[float, float, float] = TEXT_DARK, align: str = "left", col_width: float = 0.0) -> None:
        clean = _sanitize_ascii(text)
        tx = x
        if align == "right" and col_width > 0:
            tw = _measure_text(clean, size, bold)
            tx = x + max(0.0, col_width - tw)
        elif align == "center" and col_width > 0:
            tw = _measure_text(clean, size, bold)
            tx = x + max(0.0, (col_width - tw) / 2.0)
        font_ref = "/F2" if bold else "/F1"
        escaped = _escape_pdf_text(clean)
        self._cmd(
            f"BT {color[0]:.3f} {color[1]:.3f} {color[2]:.3f} rg {font_ref} {size:.1f} Tf 1 0 0 1 {tx:.2f} {y_base:.2f} Tm ({escaped}) Tj ET"
        )

    def _start_first_page(self) -> None:
        self.pages.append([])
        # White canvas background
        self._rect(0, 0, self.PAGE_W, self.PAGE_H, fill=self.WHITE)
        # Top corporate navy header banner
        banner_h = 64.0
        banner_y = self.PAGE_H - 18.0 - banner_h
        self._rect(self.MARGIN_L, banner_y, self.CONTENT_W, banner_h, fill=self.NAVY)
        self._rect(self.MARGIN_L, banner_y, self.CONTENT_W, 3.5, fill=self.BLUE_ROYAL)

        # Eyebrow + Main Dynamic Title
        self._text(
            self.MARGIN_L + 14.0,
            banner_y + banner_h - 19.0,
            "EUROBANGLA IT  |  SPINNING PRODUCTION PERFORMANCE ANALYTICS",
            size=7.5,
            bold=True,
            color=self.BLUE_SKY,
        )
        title_lines = _wrap_text(self.title, 500.0, 17.0, bold=True, max_lines=1)
        self._text(
            self.MARGIN_L + 14.0,
            banner_y + 20.0,
            title_lines[0],
            size=17.0,
            bold=True,
            color=self.WHITE,
        )

        # Right-side metadata inside banner
        self._text(
            self.MARGIN_L + self.CONTENT_W - 210.0,
            banner_y + banner_h - 19.0,
            "REF: EBIT-REP-2026",
            size=8.0,
            bold=True,
            color=self.BLUE_SKY,
            align="right",
            col_width=196.0,
        )
        self._text(
            self.MARGIN_L + self.CONTENT_W - 210.0,
            banner_y + 22.0,
            f"Generated: {self.generated_label}",
            size=8.0,
            bold=False,
            color=self.WHITE,
            align="right",
            col_width=196.0,
        )

        # Ice-blue metadata bar directly under banner
        scope_h = 24.0
        scope_y = banner_y - scope_h - 4.0
        self._rect(self.MARGIN_L, scope_y, self.CONTENT_W, scope_h, fill=self.BLUE_TINT, stroke=self.BLUE_BORDER, line_width=0.6)
        meta_text = f"Dataset: {self.dataset_label}   |   {self.scope_summary}"
        meta_lines = _wrap_text(meta_text, self.CONTENT_W - 20.0, 8.0, bold=False, max_lines=1)
        self._text(self.MARGIN_L + 10.0, scope_y + 8.5, meta_lines[0], size=8.0, bold=True, color=self.BLUE_DARK)
        self.y = scope_y - 12.0

    def _start_continuation_page(self) -> None:
        self.pages.append([])
        self._rect(0, 0, self.PAGE_W, self.PAGE_H, fill=self.WHITE)
        bar_y = self.PAGE_H - 40.0
        self._rect(self.MARGIN_L, bar_y, self.CONTENT_W, 22.0, fill=self.NAVY)
        self._rect(self.MARGIN_L, bar_y, self.CONTENT_W, 2.5, fill=self.BLUE_ROYAL)
        self._text(self.MARGIN_L + 10.0, bar_y + 7.5, self.title, size=9.5, bold=True, color=self.WHITE)
        self._text(
            self.MARGIN_L + self.CONTENT_W - 290.0,
            bar_y + 7.5,
            f"Dataset: {self.dataset_label}",
            size=8.0,
            bold=False,
            color=self.BLUE_SKY,
            align="right",
            col_width=280.0,
        )
        self.y = bar_y - 14.0

    def ensure_space(self, needed_h: float) -> bool:
        if self.y - needed_h < self.BOTTOM_Y:
            self._start_continuation_page()
            return True
        return False

    def draw_kpi_cards(self, cards: List[Tuple[str, str, str]]) -> None:
        if not cards:
            return
        self.ensure_space(58.0)
        count = len(cards)
        gap = 8.0
        card_w = (self.CONTENT_W - gap * (count - 1)) / count
        card_h = 50.0
        card_y = self.y - card_h

        for idx, (label, value, subtext) in enumerate(cards):
            cx = self.MARGIN_L + idx * (card_w + gap)
            self._rect(cx, card_y, card_w, card_h, fill=self.WHITE, stroke=self.BLUE_BORDER, line_width=0.7)
            # Top blue stripe & soft header tint
            self._rect(cx, card_y + card_h - 15.0, card_w, 15.0, fill=self.BLUE_TINT)
            self._rect(cx, card_y + card_h - 2.5, card_w, 2.5, fill=self.BLUE_ROYAL)

            lbl_line = _wrap_text(label.upper(), card_w - 12.0, 6.8, bold=True, max_lines=1)[0]
            self._text(cx + 6.0, card_y + card_h - 11.5, lbl_line, size=6.8, bold=True, color=self.BLUE_DARK)

            val_line = _wrap_text(value, card_w - 12.0, 12.0, bold=True, max_lines=1)[0]
            self._text(cx + 6.0, card_y + 17.0, val_line, size=12.0, bold=True, color=self.NAVY)

            sub_line = _wrap_text(subtext, card_w - 12.0, 6.8, bold=False, max_lines=1)[0]
            self._text(cx + 6.0, card_y + 6.0, sub_line, size=6.8, bold=False, color=self.TEXT_MUTED)

        self.y = card_y - 12.0

    def draw_section_header(self, heading: str, right_note: str = "") -> None:
        self.ensure_space(46.0)
        h = 18.0
        hy = self.y - h
        # Left royal blue accent pill
        self._rect(self.MARGIN_L, hy + 2.0, 3.5, 13.0, fill=self.BLUE_ROYAL)
        self._text(self.MARGIN_L + 9.0, hy + 5.0, heading, size=10.0, bold=True, color=self.NAVY)
        if right_note:
            note_line = _wrap_text(right_note, 250.0, 7.5, bold=False, max_lines=1)[0]
            self._text(
                self.MARGIN_L + self.CONTENT_W - 250.0,
                hy + 5.0,
                note_line,
                size=7.5,
                bold=False,
                color=self.TEXT_MUTED,
                align="right",
                col_width=250.0,
            )
        self._line(self.MARGIN_L, hy, self.MARGIN_L + self.CONTENT_W, hy, self.BLUE_BORDER, width=0.8)
        self.y = hy - 7.0

    def draw_table(
        self,
        headers: List[str],
        rows: List[List[Any]],
        col_widths: List[float],
        alignments: Optional[List[str]] = None,
        empty_message: str = "No records matched the active dataset and filter criteria.",
    ) -> None:
        if alignments is None:
            alignments = ["left"] * len(headers)

        header_h = 21.0
        font_size = 7.3
        line_h = 9.5
        pad_x = 4.5

        def _draw_header_row() -> None:
            nonlocal_y = self.y - header_h
            self._rect(self.MARGIN_L, nonlocal_y, self.CONTENT_W, header_h, fill=self.BLUE_DARK)
            cx = self.MARGIN_L
            for h_text, w, align in zip(headers, col_widths, alignments):
                h_lines = _wrap_text(h_text, max(10.0, w - 2 * pad_x), 7.2, bold=True, max_lines=2)
                if len(h_lines) == 1:
                    self._text(cx + pad_x, nonlocal_y + 7.0, h_lines[0], size=7.2, bold=True, color=self.WHITE, align=align, col_width=max(8.0, w - 2 * pad_x))
                else:
                    self._text(cx + pad_x, nonlocal_y + 11.5, h_lines[0], size=6.6, bold=True, color=self.WHITE, align=align, col_width=max(8.0, w - 2 * pad_x))
                    self._text(cx + pad_x, nonlocal_y + 3.5, h_lines[1], size=6.6, bold=True, color=self.WHITE, align=align, col_width=max(8.0, w - 2 * pad_x))
                cx += w
            self.y = nonlocal_y

        self.ensure_space(header_h + 24.0)
        _draw_header_row()

        if not rows:
            empty_h = 26.0
            ey = self.y - empty_h
            self._rect(self.MARGIN_L, ey, self.CONTENT_W, empty_h, fill=self.BLUE_ALT, stroke=self.SLATE_BORDER, line_width=0.5)
            self._text(self.MARGIN_L, ey + 9.5, empty_message, size=8.0, bold=False, color=self.TEXT_MUTED, align="center", col_width=self.CONTENT_W)
            self.y = ey - 10.0
            return

        for row_idx, row in enumerate(rows):
            wrapped_cells: List[List[str]] = []
            max_cell_lines = 1
            for val, w in zip(row, col_widths):
                txt = "N/A" if val is None or val == "" else str(val)
                lines = _wrap_text(txt, max(10.0, w - 2 * pad_x), font_size, bold=False, max_lines=2)
                wrapped_cells.append(lines)
                if len(lines) > max_cell_lines:
                    max_cell_lines = len(lines)

            row_h = 8.0 + max_cell_lines * line_h
            if self.y - row_h < self.BOTTOM_Y:
                self._start_continuation_page()
                _draw_header_row()

            ry = self.y - row_h
            bg = self.WHITE if row_idx % 2 == 0 else self.BLUE_ALT
            self._rect(self.MARGIN_L, ry, self.CONTENT_W, row_h, fill=bg)
            self._line(self.MARGIN_L, ry, self.MARGIN_L + self.CONTENT_W, ry, self.SLATE_BORDER, width=0.45)

            cx = self.MARGIN_L
            for cell_lines, w, align in zip(wrapped_cells, col_widths, alignments):
                raw_val = " ".join(cell_lines).strip()
                upper_val = raw_val.upper()
                color = self.TEXT_DARK
                is_bold = False
                if upper_val in {"VALID", "RESOLVED", "SUCCESS", "ON TARGET"}:
                    color = self.EMERALD
                    is_bold = True
                elif upper_val in {"FLAGGED", "CRITICAL", "FAILED", "DENIED"}:
                    color = self.ROSE
                    is_bold = True
                elif upper_val in {"WARNING", "OPEN", "IN PROGRESS", "UNDER REVIEW"}:
                    color = self.AMBER
                    is_bold = True

                top_baseline = ry + row_h - 11.0
                for li, line_str in enumerate(cell_lines):
                    self._text(
                        cx + pad_x,
                        top_baseline - li * line_h,
                        line_str,
                        size=font_size,
                        bold=is_bold,
                        color=color,
                        align=align,
                        col_width=max(8.0, w - 2 * pad_x),
                    )
                cx += w

            # Vertical light separators for clean table grid
            cx = self.MARGIN_L
            self._line(cx, ry, cx, ry + row_h, self.BLUE_BORDER, width=0.5)
            for w in col_widths[:-1]:
                cx += w
                self._line(cx, ry, cx, ry + row_h, (0.90, 0.93, 0.97), width=0.35)
            self._line(self.MARGIN_L + self.CONTENT_W, ry, self.MARGIN_L + self.CONTENT_W, ry + row_h, self.BLUE_BORDER, width=0.5)

            self.y = ry

        self.y -= 10.0

    def to_bytes(self) -> bytes:
        """Assemble PDF 1.4 objects, Type1 Helvetica fonts, page streams, and byte-offset xref table."""
        total_pages = len(self.pages)
        for idx, page_cmds in enumerate(self.pages, start=1):
            footer_y = 26.0
            # Add page footer cleanly directly into page_cmds
            page_cmds.append(f"{self.BLUE_BORDER[0]:.3f} {self.BLUE_BORDER[1]:.3f} {self.BLUE_BORDER[2]:.3f} RG 0.60 w {self.MARGIN_L:.2f} {footer_y + 10:.2f} m {self.MARGIN_L + self.CONTENT_W:.2f} {footer_y + 10:.2f} l S")
            left_footer = _escape_pdf_text(f"EuroBangla IT Spinning Production Monitor  |  {self.title}")
            right_footer = _escape_pdf_text(f"Page {idx} of {total_pages}")
            page_cmds.append(f"BT {self.TEXT_MUTED[0]:.3f} {self.TEXT_MUTED[1]:.3f} {self.TEXT_MUTED[2]:.3f} rg /F1 7.5 Tf 1 0 0 1 {self.MARGIN_L:.2f} {footer_y:.2f} Tm ({left_footer}) Tj ET")
            rw = _measure_text(f"Page {idx} of {total_pages}", 7.5, False)
            rx = self.MARGIN_L + self.CONTENT_W - rw
            page_cmds.append(f"BT {self.BLUE_DARK[0]:.3f} {self.BLUE_DARK[1]:.3f} {self.BLUE_DARK[2]:.3f} rg /F2 7.5 Tf 1 0 0 1 {rx:.2f} {footer_y:.2f} Tm ({right_footer}) Tj ET")

        objects: List[bytes] = []
        # 1: Catalog, 2: Pages, 3: Helvetica (/F1), 4: Helvetica-Bold (/F2)
        objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")

        page_ids: List[int] = []
        next_id = 5
        content_entries: List[Tuple[int, int, bytes]] = []

        for page_cmds in self.pages:
            page_id = next_id
            content_id = next_id + 1
            next_id += 2
            page_ids.append(page_id)
            stream_bytes = "\n".join(page_cmds).encode("latin-1", errors="replace")
            content_entries.append((page_id, content_id, stream_bytes))

        kids = " ".join(f"{pid} 0 R" for pid in page_ids)
        objects.append(f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>\nendobj\n".encode("ascii"))
        objects.append(
            b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n"
        )
        objects.append(
            b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n"
        )

        # Document Info dictionary
        info_id = next_id
        escaped_title = _escape_pdf_text(self.title)
        info_obj = (
            f"{info_id} 0 obj\n"
            f"<< /Title ({escaped_title}) /Author (EuroBangla IT) /Subject ({escaped_title}) >>\n"
            f"endobj\n"
        ).encode("latin-1", errors="replace")

        for page_id, content_id, stream_bytes in content_entries:
            objects.append(
                f"{page_id} 0 obj\n"
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {int(self.PAGE_W)} {int(self.PAGE_H)}] "
                f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_id} 0 R >>\n"
                f"endobj\n".encode("ascii")
            )
            objects.append(
                f"{content_id} 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
                + stream_bytes
                + b"\nendstream\nendobj\n"
            )

        objects.append(info_obj)

        # Emit PDF header and track byte offsets for the cross-reference (xref) table.
        out = bytearray(b"%PDF-1.4\n")
        offsets: List[int] = [0]
        for obj in objects:
            offsets.append(len(out))
            out.extend(obj)

        xref_pos = len(out)
        out.extend(f"xref\n0 {len(offsets)}\n".encode("ascii"))
        out.extend(b"0000000000 65535 f \n")
        for offset in offsets[1:]:
            out.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
        out.extend(
            f"trailer\n<< /Size {len(offsets)} /Root 1 0 R /Info {info_id} 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
        )
        return bytes(out)


def _render_styled_pdf(report: Dict[str, Any]) -> bytes:
    """Assemble KPI summary cards and multi-page tables for the requested report type into a PDF buffer."""
    report_type = report.get("report_type", "production")
    title = report.get("title") or REPORT_TITLES.get(report_type, "Spinning Production Report")
    agg = report.get("aggregates", {})
    dataset_label = report.get("dataset_filename") or report.get("active_batch_id") or "No Active Dataset Selected"
    from_d = report.get("from_date") or "All"
    to_d = report.get("to_date") or "All"
    filters = report.get("filters") or {}
    stage_f = filters.get("stage_name", "all")
    shift_f_raw = filters.get("shift_name", "all")
    shift_f = "all" if str(shift_f_raw).lower() == "all" else format_shift_label(shift_f_raw)
    gran = str(report.get("granularity", "daily")).capitalize()
    scope_summary = f"Period: {from_d} to {to_d} ({gran})  |  Stage: {stage_f}  |  Shift: {shift_f}"
    gen_raw = str(report.get("generated_at") or "")
    gen_label = gen_raw[:16].replace("T", " ") + " UTC" if len(gen_raw) >= 16 else gen_raw

    doc = _BlueWhitePdfDocument(title, str(dataset_label), scope_summary, gen_label)

    stages = report.get("stage_performance", [])
    machines = report.get("machine_performance", [])
    shifts = report.get("shift_performance", [])
    periods = report.get("period_performance", [])
    records = report.get("records", [])
    exceptions = report.get("exceptions", [])
    maint = report.get("maintenance_incidents", [])
    val_sum = report.get("validation_summary", {})
    val_errs = report.get("validation_error_breakdown", [])
    ex_sum = report.get("exception_summary", {})
    ex_cats = report.get("exception_category_breakdown", [])
    audits = report.get("audit_events", [])

    if report_type == "production":
        doc.draw_kpi_cards([
            ("Total Output", _fmt_num(agg.get("output_kg"), " kg"), f"Target: {_fmt_num(agg.get('target_kg'), ' kg')}"),
            ("Total Fiber Input", _fmt_num(agg.get("input_kg"), " kg"), f"Net Loss: {_fmt_num(agg.get('wastage_kg'), ' kg')}"),
            ("Target Achievement", _fmt_num(agg.get("target_achievement_pct"), "%"), f"Variance: {_fmt_num(agg.get('variance_kg'), ' kg')}"),
            ("Spinning Yield", _fmt_num(agg.get("spinning_yield_pct"), "%"), f"Wastage: {_fmt_num(agg.get('wastage_pct'), '%')}"),
            ("Valid Logs & Downtime", f"{agg.get('valid_records_count', 0)}/{agg.get('total_records', 0)}", f"{agg.get('downtime_mins', 0)} mins | {agg.get('machines', 0)} machines"),
        ])
        doc.draw_section_header("1. Stage-Wise Material Balance & Output Summary", f"{len(stages)} stages")
        doc.draw_table(
            ["Stage Name", "Logs", "Input (kg)", "Output (kg)", "Target (kg)", "Wastage (kg)", "Ach %", "Wastage %", "Yield %", "Downtime (m)"],
            [
                [
                    s["Stage Name"], s["record_count"], _fmt_num(s["input_kg"]), _fmt_num(s["output_kg"]),
                    _fmt_num(s["target_kg"]), _fmt_num(s["wastage_kg"]), _fmt_num(s["target_achievement_pct"], "%"),
                    _fmt_num(s["wastage_pct"], "%"), _fmt_num(s["spinning_yield_pct"], "%"), f"{s['downtime_mins']}m",
                ]
                for s in stages
            ],
            [116, 44, 74, 74, 74, 74, 68, 70, 68, 74],
            ["left", "right", "right", "right", "right", "right", "right", "right", "right", "right"],
        )
        doc.draw_section_header("2. Production Records Detail Log", f"{len(records)} records")
        doc.draw_table(
            ["Order ID", "Date", "Stage", "Machine", "Shift", "Output", "Target", "Input", "Dwn", "Ach %", "Wst %", "Yield %", "Status"],
            [
                [
                    r["production_order_id"], r["log_date"], r["stage_name"], r["machine_id"], format_shift_label(r["shift_name"]),
                    _fmt_num(r["output_qty_kg"]), _fmt_num(r["target_qty_kg"]), _fmt_num(r["input_qty_kg"]),
                    f"{r['downtime_mins']}m", _fmt_num(r["target_achievement_pct"], "%"),
                    _fmt_num(r["wastage_pct"], "%"), _fmt_num(r["spinning_yield_pct"], "%"),
                    "VALID" if r["is_valid"] else "FLAGGED",
                ]
                for r in records
            ],
            [68, 58, 72, 48, 72, 50, 50, 50, 46, 52, 52, 54, 64],
            ["left", "left", "left", "left", "left", "right", "right", "right", "right", "right", "right", "right", "center"],
        )

    elif report_type in {"target_vs_actual", "efficiency"}:
        avg_dwn = round(agg.get("downtime_mins", 0) / agg["valid_records_count"], 1) if agg.get("valid_records_count") else 0
        doc.draw_kpi_cards([
            ("Target Achievement", _fmt_num(agg.get("target_achievement_pct"), "%"), f"Output: {_fmt_num(agg.get('output_kg'), ' kg')}"),
            ("Target Variance", _fmt_num(agg.get("variance_kg"), " kg"), f"Target: {_fmt_num(agg.get('target_kg'), ' kg')}"),
            ("Spinning Yield", _fmt_num(agg.get("spinning_yield_pct"), "%"), f"Input: {_fmt_num(agg.get('input_kg'), ' kg')}"),
            ("Fiber Wastage", _fmt_num(agg.get("wastage_pct"), "%"), f"Net Loss: {_fmt_num(agg.get('wastage_kg'), ' kg')}"),
            ("Stoppage / Downtime", f"{agg.get('downtime_mins', 0)} mins", f"Avg {avg_dwn} mins/log"),
        ])
        doc.draw_section_header("1. Stage-Wise KPI Performance Matrix", f"{len(stages)} spinning stages")
        doc.draw_table(
            ["Stage Name", "Logs", "Output (kg)", "Target (kg)", "Variance (kg)", "Ach %", "Wastage %", "Yield %", "Downtime (m)"],
            [
                [
                    s["Stage Name"], s["record_count"], _fmt_num(s["output_kg"]), _fmt_num(s["target_kg"]),
                    _fmt_num(s.get("variance_kg")), _fmt_num(s["target_achievement_pct"], "%"),
                    _fmt_num(s["wastage_pct"], "%"), _fmt_num(s["spinning_yield_pct"], "%"), f"{s['downtime_mins']}m",
                ]
                for s in stages
            ],
            [130, 48, 82, 82, 82, 76, 78, 78, 80],
            ["left", "right", "right", "right", "right", "right", "right", "right", "right"],
        )
        doc.draw_section_header("2. Shift-Wise KPI Comparison", f"{len(shifts)} shifts")
        doc.draw_table(
            ["Shift Name", "Logs", "Output (kg)", "Target (kg)", "Variance (kg)", "Ach %", "Wastage %", "Yield %", "Downtime (m)"],
            [
                [
                    format_shift_label(s["Shift Name"]), s["record_count"], _fmt_num(s["output_kg"]), _fmt_num(s["target_kg"]),
                    _fmt_num(s.get("variance_kg")), _fmt_num(s["target_achievement_pct"], "%"),
                    _fmt_num(s["wastage_pct"], "%"), _fmt_num(s["spinning_yield_pct"], "%"), f"{s['downtime_mins']}m",
                ]
                for s in shifts
            ],
            [130, 48, 82, 82, 82, 76, 78, 78, 80],
            ["left", "right", "right", "right", "right", "right", "right", "right", "right"],
        )
        doc.draw_section_header("3. Period Target vs Actual Performance Breakdown", f"{len(periods)} {gran.lower()} buckets")
        doc.draw_table(
            ["Period", "Logs", "Output (kg)", "Target (kg)", "Variance (kg)", "Input (kg)", "Wastage (kg)", "Ach %", "Wst %", "Yield %", "Downtime"],
            [
                [
                    p["Period"], p["record_count"], _fmt_num(p["output_kg"]), _fmt_num(p["target_kg"]),
                    _fmt_num(p.get("variance_kg")), _fmt_num(p["input_kg"]), _fmt_num(p["wastage_kg"]),
                    _fmt_num(p["target_achievement_pct"], "%"), _fmt_num(p["wastage_pct"], "%"),
                    _fmt_num(p["spinning_yield_pct"], "%"), f"{p['downtime_mins']}m",
                ]
                for p in periods
            ],
            [78, 44, 68, 68, 68, 68, 68, 66, 66, 68, 74],
            ["left", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right"],
        )

    elif report_type == "machine_performance":
        top_m = max(machines, key=lambda m: m.get("output_kg", 0)) if machines else None
        top_dwn = max(machines, key=lambda m: m.get("downtime_mins", 0)) if machines else None
        total_active_ex = sum(int(m.get("active_exceptions", 0)) for m in machines)
        doc.draw_kpi_cards([
            ("Active Machines", str(len(machines)), f"{agg.get('valid_records_count', 0)} machine logs"),
            ("Top Output Machine", top_m["Machine Id"] if top_m else "N/A", f"{_fmt_num(top_m['output_kg'], ' kg')}" if top_m else "No data"),
            ("Fleet Achievement", _fmt_num(agg.get("target_achievement_pct"), "%"), f"Yield: {_fmt_num(agg.get('spinning_yield_pct'), '%')}"),
            ("Total Machine Downtime", f"{agg.get('downtime_mins', 0)} mins", f"Peak: {top_dwn['Machine Id']} ({top_dwn['downtime_mins']}m)" if top_dwn else "No stoppage"),
            ("Maintenance & Exceptions", f"{len(maint)} incidents", f"{total_active_ex} active exceptions"),
        ])
        doc.draw_section_header("1. Individual Machine Performance & Stoppage Analysis", f"{len(machines)} machines")
        doc.draw_table(
            ["Machine", "Stage", "Logs", "Output (kg)", "Target (kg)", "Input (kg)", "Wastage", "Ach %", "Wst %", "Yield %", "Downtime", "Alerts"],
            [
                [
                    m["Machine Id"], m.get("stage_name", "-"), m["record_count"], _fmt_num(m["output_kg"]),
                    _fmt_num(m["target_kg"]), _fmt_num(m["input_kg"]), _fmt_num(m["wastage_kg"]),
                    _fmt_num(m["target_achievement_pct"], "%"), _fmt_num(m["wastage_pct"], "%"),
                    _fmt_num(m["spinning_yield_pct"], "%"), f"{m['downtime_mins']}m", m.get("active_exceptions", 0),
                ]
                for m in machines
            ],
            [56, 86, 40, 62, 62, 62, 58, 58, 56, 58, 66, 72],
            ["left", "left", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right"],
        )
        if maint:
            doc.draw_section_header("2. Machine Maintenance & Stoppage Incidents", f"{len(maint)} incidents")
            doc.draw_table(
                ["Date", "Machine", "Stage", "Shift", "Reason", "Status", "Duration (mins)"],
                [[m["date"], m["machine_id"], m["stage_name"], format_shift_label(m["shift_name"]), m["reason"], m["status"], f"{m['duration_mins']}m"] for m in maint],
                [76, 68, 98, 86, 232, 92, 84],
                ["left", "left", "left", "left", "left", "center", "right"],
            )

    elif report_type == "validation":
        doc.draw_kpi_cards([
            ("Evaluated Records", str(val_sum.get("total_records", 0)), "Total rows inspected"),
            ("Valid Approved", str(val_sum.get("valid_records", 0)), "Passed integrity checks"),
            ("Flagged / Quarantined", str(val_sum.get("flagged_records", 0)), f"{val_sum.get('unresolved_issues_count', 0)} open issue(s)"),
            ("Validation Pass Rate", _fmt_num(val_sum.get("pass_rate_pct"), "%"), "Batch quality ratio"),
            ("Manually Corrected", str(val_sum.get("manually_edited_count", 0)), "Edited in Validation Lab"),
        ])
        doc.draw_section_header("1. Validation Rule Violations Summary", f"{len(val_errs)} rule categories")
        doc.draw_table(
            ["Error Code", "Field", "Severity", "Affected Rows", "Diagnostic Summary"],
            [
                [e["code"], e["field"], e["severity"], e["count"], e["sample_message"]]
                for e in val_errs
            ],
            [140, 96, 74, 84, 342],
            ["left", "left", "center", "right", "left"],
            empty_message="Zero unresolved validation rule violations found across the active dataset.",
        )
        doc.draw_section_header("2. Production Record Validation Audit", f"{len(records)} evaluated records")
        val_headers, val_rows = _select_export_table(report)
        doc.draw_table(
            ["Order ID", "Date", "Machine", "Stage", "Shift", "Output (kg)", "Target (kg)", "Status", "Issues", "Validation Issues"],
            val_rows,
            [72, 58, 50, 74, 74, 58, 58, 58, 42, 192],
            ["left", "left", "left", "left", "left", "right", "right", "center", "right", "left"],
        )

    elif report_type == "exception_analytics":
        doc.draw_kpi_cards([
            ("Total Exceptions", str(ex_sum.get("total_exceptions", 0)), "Threshold breaches detected"),
            ("Critical Severity", str(ex_sum.get("critical_count", 0)), "Immediate action required"),
            ("Warning Severity", str(ex_sum.get("warning_count", 0)), "Monitor & review"),
            ("Open / Under Review", str(ex_sum.get("open_count", 0)), "Pending resolution"),
            ("Resolved Exceptions", str(ex_sum.get("resolved_count", 0)), "Closed & documented"),
        ])
        doc.draw_section_header("1. Exception Category & Severity Breakdown", f"{len(ex_cats)} categories")
        doc.draw_table(
            ["Exception Category", "Total Incidents", "Critical", "Warning", "Open / Active", "Resolved"],
            [[c["category"], c["total"], c["critical"], c["warning"], c["open"], c["resolved"]] for c in ex_cats],
            [256, 96, 96, 96, 96, 96],
            ["left", "right", "right", "right", "right", "right"],
            empty_message="No operational performance exceptions detected in the current scope.",
        )
        doc.draw_section_header("2. Operational Exceptions & Resolution Log", f"{len(exceptions)} incidents")
        doc.draw_table(
            ["Exception ID", "Date", "Severity", "Category", "Machine", "Stage", "Shift", "Metric", "Actual", "Threshold", "Status"],
            [
                [
                    e["id"], e["log_date"], str(e["severity"]).upper(), e["category"], e["machine_id"],
                    e["stage_name"], format_shift_label(e["shift_name"]), e["metric_name"], e["actual_value"], e["threshold_value"], e["status"],
                ]
                for e in exceptions
            ],
            [68, 58, 56, 84, 50, 70, 74, 84, 58, 60, 74],
            ["left", "left", "center", "left", "left", "left", "left", "left", "right", "right", "center"],
            empty_message="No operational performance exceptions matched the active filters.",
        )

    elif report_type == "shift_performance":
        doc.draw_kpi_cards([
            ("Shifts Evaluated", str(len(shifts)), f"{agg.get('valid_records_count', 0)} valid logs"),
            ("Total Output", _fmt_num(agg.get("output_kg"), " kg"), f"Target: {_fmt_num(agg.get('target_kg'), ' kg')}"),
            ("Overall Achievement", _fmt_num(agg.get("target_achievement_pct"), "%"), f"Variance: {_fmt_num(agg.get('variance_kg'), ' kg')}"),
            ("Spinning Yield", _fmt_num(agg.get("spinning_yield_pct"), "%"), f"Wastage: {_fmt_num(agg.get('wastage_pct'), '%')}"),
            ("Total Shift Downtime", f"{agg.get('downtime_mins', 0)} mins", f"{agg.get('machines', 0)} active machines"),
        ])
        doc.draw_section_header("1. Shift-Wise Production & Efficiency Comparison", f"{len(shifts)} shifts")
        _, rows = _select_export_table(report)
        doc.draw_table(
            ["Shift Name", "Records", "Output (kg)", "Target (kg)", "Input (kg)", "Wastage (kg)", "Ach %", "Wastage %", "Yield %", "Downtime (m)"],
            rows,
            [116, 56, 70, 70, 70, 70, 68, 70, 68, 78],
            ["left", "right", "right", "right", "right", "right", "right", "right", "right", "right"],
        )

    elif report_type == "wastage_analysis":
        doc.draw_kpi_cards([
            ("Total Fiber Input", _fmt_num(agg.get("input_kg"), " kg"), "Processed material"),
            ("Total Output", _fmt_num(agg.get("output_kg"), " kg"), "Usable spun output"),
            ("Net Fiber Wastage", _fmt_num(agg.get("wastage_kg"), " kg"), "Input minus output"),
            ("Overall Wastage Rate", _fmt_num(agg.get("wastage_pct"), "%"), "Net loss percentage"),
            ("Spinning Yield", _fmt_num(agg.get("spinning_yield_pct"), "%"), f"{len(stages)} stages evaluated"),
        ])
        doc.draw_section_header("1. Stage-Wise Fiber Wastage & Yield Analysis", f"{len(stages)} stages")
        _, rows = _select_export_table(report)
        doc.draw_table(
            ["Stage Name", "Records", "Input (kg)", "Output (kg)", "Wastage (kg)", "Wastage %", "Yield %"],
            rows,
            [160, 76, 100, 100, 100, 100, 100],
            ["left", "right", "right", "right", "right", "right", "right"],
        )

    elif report_type == "downtime":
        total_maint_mins = sum(int(m.get("duration_mins", 0)) for m in maint)
        top_m = max(machines, key=lambda m: m.get("downtime_mins", 0)) if machines else None
        doc.draw_kpi_cards([
            ("Production Downtime", f"{agg.get('downtime_mins', 0)} mins", f"Across {agg.get('machines', 0)} machines"),
            ("Maintenance Incidents", str(len(maint)), f"Logged stoppage: {total_maint_mins} mins"),
            ("Top Stoppage Machine", top_m["Machine Id"] if top_m else "N/A", f"{top_m['downtime_mins']} mins" if top_m else "No data"),
            ("Valid Logs Affected", str(agg.get("valid_records_count", 0)), f"Output: {_fmt_num(agg.get('output_kg'), ' kg')}"),
        ])
        doc.draw_section_header("1. Recorded Maintenance & Downtime Incidents", f"{len(maint)} incidents")
        _, rows = _select_export_table(report)
        doc.draw_table(
            ["Date", "Machine", "Stage", "Shift", "Reason", "Status", "Duration (mins)"],
            rows,
            [76, 68, 98, 86, 232, 92, 84],
            ["left", "left", "left", "left", "left", "center", "right"],
        )

    elif report_type == "audit_tracker":
        success_cnt = sum(1 for e in audits if str(e.get("status", "")).upper() == "SUCCESS")
        failed_cnt = len(audits) - success_cnt
        unique_users = len({e.get("user_name") for e in audits if e.get("user_name")})
        doc.draw_kpi_cards([
            ("Total Audit Events", str(len(audits)), "Immutable governance trail"),
            ("Successful Operations", str(success_cnt), "Verified actions"),
            ("Rejected / Failed", str(failed_cnt), "Flagged security/import events"),
            ("Active Operators / Users", str(unique_users), "Distinct actors recorded"),
        ])
        doc.draw_section_header("1. System Audit Trail & Activity Log", f"{len(audits)} events")
        _, rows = _select_export_table(report)
        doc.draw_table(
            ["Audit ID", "Timestamp", "User", "Role", "Category", "Action", "Resource", "Status", "Details"],
            rows,
            [62, 86, 78, 66, 68, 86, 72, 52, 166],
            ["left", "left", "left", "left", "left", "left", "left", "center", "left"],
            empty_message="No audit events matched the selected period.",
        )

    else:
        headers, rows = _select_export_table(report)
        col_w = round(doc.CONTENT_W / max(1, len(headers)), 2)
        doc.draw_section_header("Report Details", f"{len(rows)} rows")
        doc.draw_table(headers, rows, [col_w] * len(headers))

    return doc.to_bytes()


def render_report(
    report: Dict[str, Any],
    export_format: Literal["pdf", "xlsx", "csv"],
) -> Tuple[bytes, str]:
    """Serialize a built report dictionary to downloadable CSV, XLSX, or PDF bytes with MIME type."""
    headers, rows = _select_export_table(report)

    if export_format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([sanitize_spreadsheet_cell(h) for h in headers])
        for row in rows:
            writer.writerow([sanitize_spreadsheet_cell(val) for val in row])
        return buf.getvalue().encode("utf-8"), "text/csv"

    if export_format == "xlsx":
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Report"
        ws.append([sanitize_spreadsheet_cell(h) for h in headers])
        for row in rows:
            ws.append([sanitize_spreadsheet_cell(val) for val in row])
        buf = io.BytesIO()
        wb.save(buf)
        return (
            buf.getvalue(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

    return _render_styled_pdf(report), "application/pdf"


def build_filtered_report(
    db: Session,
    report_type: str,
    from_date: Optional[date],
    to_date: Optional[date],
    granularity: str,
    selected_date: Optional[date],
    stage_name: Optional[str],
    stage_names: Optional[List[str]],
    shift_name: Optional[str],
    search: Optional[str],
    batch_id: Optional[str] = None,
    report_title: Optional[str] = None,
) -> Dict[str, Any]:
    """Validate report type and date range before building the requested report dataset."""
    if report_type not in REPORT_TITLES:
        raise HTTPException(status_code=404, detail="Unknown report type")
    validate_date_range(from_date, to_date)
    return build_report_data(
        db,
        report_type,
        from_date,
        to_date,
        granularity,
        selected_date=selected_date,
        stage_name=stage_name,
        stage_names=stage_names,
        shift_name=shift_name,
        search=search,
        batch_id=batch_id,
        report_title=report_title,
    )


def export_report_file(
    db: Session,
    current_user: DBUser,
    report_type: str,
    export_format: Literal["pdf", "xlsx", "csv"],
    batch_id: Optional[str],
    from_date: Optional[date],
    to_date: Optional[date],
    granularity: str,
    selected_date: Optional[date],
    stage_name: Optional[str],
    stage_names: Optional[List[str]],
    shift_name: Optional[str],
    search: Optional[str],
    report_title: Optional[str],
) -> Tuple[bytes, str, str]:
    """Build and render a report binary and record the export event in `system_audit_logs`."""
    report = build_filtered_report(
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
    payload, media_type = render_report(report, export_format)
    start = from_date.isoformat() if from_date else "all"
    end = to_date.isoformat() if to_date else "dates"
    filename = f"{report_type}_{start}_{end}.{export_format}"
    resolved_title = report.get("title") or REPORT_TITLES.get(report_type, report_type)
    db.add(
        DBAuditEvent(
            id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
            timestamp=utc_now(),
            user_id=current_user.id,
            user_name=current_user.full_name,
            user_role=current_user.role_title,
            category="USER_OPERATION",
            action="REPORT_EXPORTED",
            details=f"Generated and downloaded {resolved_title} ({export_format.upper()}) as {filename}.",
            target_resource=filename,
            status="SUCCESS",
            action_result=f"Exported {export_format.upper()}",
            related_batch_id=report.get("active_batch_id") if report.get("active_batch_id") not in (None, "ALL") else None,
            metadata_json=json.dumps({
                "report_type": report_type,
                "format": export_format,
                "batch_id": report.get("active_batch_id"),
                "from_date": from_date.isoformat() if from_date else None,
                "to_date": to_date.isoformat() if to_date else None,
                "granularity": granularity,
                "filename": filename,
            }),
        )
    )
    db.commit()
    return payload, media_type, filename


def build_summary_csv_export(
    db: Session,
    batch_id: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> str:
    """Build a high-level plant KPI summary CSV string computed via ratio-of-sums over KPI-eligible records."""
    validate_date_range(start_date, end_date)
    is_sandbox = bool(batch_id and batch_id.startswith("BATCH-TEST-"))
    mode, _ = resolve_dataset_scope(db, batch_id, include_sandbox=is_sandbox)
    if mode == "none":
        records = []
    else:
        record_query = db.query(DBProductionRecord).filter(_active_records_filter(include_sandbox=is_sandbox))
        record_query = apply_record_batch_scope(record_query, db, batch_id, include_sandbox=is_sandbox)
        record_query = record_query.filter(_kpi_eligible_record_filter(db))
        if start_date:
            record_query = record_query.filter(DBProductionRecord.log_date >= start_date.isoformat())
        if end_date:
            record_query = record_query.filter(DBProductionRecord.log_date <= end_date.isoformat())
        records = record_query.all()

    valid = [r for r in records if r.is_valid and not getattr(r, "is_deleted", False)]
    tot_out = sum(r.output_qty_kg for r in valid)
    tot_tgt = sum(r.target_qty_kg for r in valid)
    tot_inp = sum(r.input_qty_kg for r in valid)
    tot_dwn = sum(r.downtime_mins for r in valid)
    avg_ach = round((tot_out / tot_tgt) * 100.0, 2) if tot_tgt > 0 else None
    net_wst = round(tot_inp - tot_out, 2)
    avg_wst = round((net_wst / tot_inp) * 100.0, 2) if tot_inp > 0 else None
    spin_yld = round((tot_out / tot_inp) * 100.0, 2) if tot_inp > 0 else None
    unique_machines = len({str(r.machine_id).strip() for r in valid if _is_valid_machine_id(r.machine_id)})

    active_record_ids = [record.id for record in records]
    db_exceptions = (
        db.query(DBPerformanceException)
        .filter(DBPerformanceException.record_id.in_(active_record_ids))
        .all()
        if active_record_ids
        else []
    )
    ex_count = len([e for e in db_exceptions if e.status != "Resolved"])
    crit_ex_count = len([e for e in db_exceptions if e.severity == "critical" and e.status != "Resolved"])

    lines = [
        "# EuroBangla IT Spinning Production Report",
        f"# Exported: {datetime.now(timezone.utc).isoformat()}",
        "",
        "Metric,Value",
        f"Total Output (kg),{tot_out}",
        f"Total Target (kg),{tot_tgt}",
        f"Target Achievement (%),{avg_ach if avg_ach is not None else 'No Data Available'}",
        f"Total Input (kg),{tot_inp}",
        f"Net Fiber Wastage (kg),{net_wst}",
        f"Fiber Wastage (%),{avg_wst if avg_wst is not None else 'No Data Available'}",
        f"Spinning Yield (%),{spin_yld if spin_yld is not None else 'No Data Available'}",
        f"Total Downtime (mins),{tot_dwn}",
        f"Active Machines,{unique_machines}",
        f"Valid Production Logs,{len(valid)}",
        f"Quarantined Records,{len(records) - len(valid)}",
        f"Active Exceptions,{ex_count}",
        f"Critical Exceptions,{crit_ex_count}",
    ]
    return "\n".join(lines)
