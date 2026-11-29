"""Shared production state, dataset scoping, validation recomputation, and serialization helpers.

Architectural Role (Service Layer — Domain State Synchronization):
- Centralizes database query filters, batch lifecycle helpers, record/error serialization,
  quarantine log synchronization, exception upsert/auto-close logic, and maintenance sync
  so higher-level workflow services (`dashboard_service`, `data_import_service`,
  `validation_workflow_service`, `threshold_service`, `report_service`) stay non-circular
  and strictly aligned on identical business state.
"""

import json
import math
import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional, Tuple, cast

import pandas as pd
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from backend.app.models import (
    DBAuditEvent,
    DBConfigRule,
    DBImportBatch,
    DBMaintenanceIncident,
    DBPerformanceException,
    DBProductionRecord,
    DBValidationError,
)
from backend.app.schemas import (
    ConfigurableRulesSchema,
    ScopedThresholdRuleSchema,
    StageWastageThresholdSchema,
)
from backend.app.services.validation_service import evaluate_raw_records, resolve_effective_thresholds
from backend.app.utils.constants import DEFAULT_STAGE_WASTAGE_DICT, format_shift_label
from backend.app.utils.dataset_scope import resolve_dataset_scope
from backend.app.utils.datetime_utils import as_utc_datetime, utc_now
from backend.app.utils.upload_storage import _find_original_upload_file


def _safe_json_loads(raw: Any, fallback: Any):
    """Parse a JSON string and verify it matches the expected container type, returning fallback on error."""
    if not raw or not isinstance(raw, str):
        return fallback
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, type(fallback)) else fallback
    except Exception:
        return fallback


def get_current_rules(db: Session) -> ConfigurableRulesSchema:
    """Load the 'default' threshold_rules row from PostgreSQL and hydrate a ConfigurableRulesSchema with safe defaults."""
    db_rule = db.query(DBConfigRule).filter_by(id="default").first()
    stage_wastage_thresholds = db_rule.stage_wastage_thresholds if db_rule is not None else None
    stage_wst = (
        _safe_json_loads(str(stage_wastage_thresholds), DEFAULT_STAGE_WASTAGE_DICT)
        if stage_wastage_thresholds is not None and str(stage_wastage_thresholds) != ""
        else DEFAULT_STAGE_WASTAGE_DICT
    )
    selected_scope = _safe_json_loads(getattr(db_rule, "selected_scope_json", None), {}) if db_rule else {}
    raw_scoped = _safe_json_loads(getattr(db_rule, "scoped_rules_json", None), {}) if db_rule else {}
    scoped_rules_parsed: Dict[str, ScopedThresholdRuleSchema] = {}
    for k, v in raw_scoped.items():
        if isinstance(v, dict):
            try:
                scoped_rules_parsed[str(k)] = ScopedThresholdRuleSchema(**v)
            except Exception:
                continue

    raw_stages = selected_scope.get("stages")
    if isinstance(raw_stages, list):
        stage_set = {str(s).strip() for s in raw_stages if str(s).strip() in DEFAULT_STAGE_WASTAGE_DICT}
        selected_stages = [s for s in DEFAULT_STAGE_WASTAGE_DICT if s in stage_set]
    else:
        selected_stages = []

    raw_single_stage = str(selected_scope.get("stage_name") or "").strip()
    if not selected_stages:
        selected_stages = [
            raw_single_stage if raw_single_stage in DEFAULT_STAGE_WASTAGE_DICT else "Ring Spinning"
        ]
    selected_stage = selected_stages[0]

    raw_shifts = selected_scope.get("shifts")
    selected_shifts = (
        [str(s) for s in raw_shifts if s in {"Shift A", "Shift B", "Shift C"}]
        if isinstance(raw_shifts, list)
        else ["Shift A", "Shift B", "Shift C"]
    )
    raw_machines = selected_scope.get("machines")
    selected_machines = [str(m) for m in raw_machines if str(m).strip()] if isinstance(raw_machines, list) else []

    return ConfigurableRulesSchema(
        min_target_achievement_critical=float(cast(float, db_rule.min_target_achievement_critical)) if db_rule and db_rule.min_target_achievement_critical is not None else 75.0,
        min_target_achievement_warning=float(cast(float, db_rule.min_target_achievement_warning)) if db_rule and db_rule.min_target_achievement_warning is not None else 85.0,
        max_downtime_warning_mins=int(cast(int, db_rule.max_downtime_warning_mins)) if db_rule and db_rule.max_downtime_warning_mins is not None else 45,
        max_downtime_critical_mins=int(cast(int, db_rule.max_downtime_critical_mins)) if db_rule and db_rule.max_downtime_critical_mins is not None else 75,
        stage_wastage_thresholds={k: StageWastageThresholdSchema(**v) for k, v in stage_wst.items()},
        selected_stage=selected_stage,
        selected_stages=selected_stages,
        selected_shifts=selected_shifts,
        selected_machines=selected_machines,
        scoped_rules=scoped_rules_parsed,
        flag_negative_wastage=bool(db_rule.flag_negative_wastage) if db_rule and db_rule.flag_negative_wastage is not None else True,
        enforce_unique_shift_machine_stage=bool(db_rule.enforce_unique_shift_machine_stage) if db_rule and db_rule.enforce_unique_shift_machine_stage is not None else True,
    )


def _production_records_filter():
    """Exclude QA sandbox batches (BATCH-TEST-*) from normal production queries while keeping legacy unbatched rows."""
    return or_(
        DBProductionRecord.import_batch_id.is_(None),
        ~DBProductionRecord.import_batch_id.like("BATCH-TEST-%"),
    )


def _active_records_filter(include_sandbox: bool = False):
    """Filter out soft-deleted records and optionally exclude QA sandbox rows."""
    active_filter = or_(
        DBProductionRecord.is_deleted == False,
        DBProductionRecord.is_deleted.is_(None),
    )
    if include_sandbox:
        return active_filter
    return and_(active_filter, _production_records_filter())


def _kpi_eligible_batch_ids(db: Session):
    """Return a query of batch IDs that are fully validated before their records enter shared analytics."""
    return db.query(DBImportBatch.id).filter(
        DBImportBatch.status == "validated",
        DBImportBatch.invalid_rows == 0,
        DBImportBatch.valid_rows > 0,
    )


def _kpi_eligible_record_filter(db: Session):
    """Keep legacy unbatched records eligible while blocking rows from unvalidated batches."""
    return or_(
        DBProductionRecord.import_batch_id.is_(None),
        DBProductionRecord.import_batch_id.in_(_kpi_eligible_batch_ids(db)),
    )


def _set_single_active_batch(db: Session, batch_id: Optional[str]) -> None:
    """Designate exactly one non-sandbox production batch as the Active Dataset."""
    if not batch_id or str(batch_id).startswith("BATCH-TEST-"):
        return
    (
        db.query(DBImportBatch)
        .filter(~DBImportBatch.id.like("BATCH-TEST-%"))
        .filter(DBImportBatch.id != batch_id)
        .update({"is_active_scope": False}, synchronize_session="fetch")
    )
    target = db.query(DBImportBatch).filter(DBImportBatch.id == batch_id).first()
    if target:
        target.is_active_scope = True


def _has_other_active_validated_batch(db: Session, exclude_batch_id: Optional[str] = None) -> bool:
    """Check whether another validated production batch currently holds valid analytics."""
    query = (
        db.query(DBImportBatch.id)
        .filter(~DBImportBatch.id.like("BATCH-TEST-%"))
        .filter(
            DBImportBatch.status == "validated",
            DBImportBatch.invalid_rows == 0,
            DBImportBatch.valid_rows > 0,
        )
    )
    if exclude_batch_id:
        query = query.filter(DBImportBatch.id != exclude_batch_id)
    return query.first() is not None


def _normalize_batch_status(
    raw_status: Optional[str],
    invalid_rows: int,
    valid_rows: int = 0,
    remediated_rows: int = 0,
    deleted_rows: int = 0,
) -> str:
    """Derive a consistent batch lifecycle status ('uploaded', 'validation_required', 'partially_validated', 'validated', 'failed', 'superseded')."""
    if raw_status == "failed":
        return "failed"
    if raw_status == "superseded":
        return "superseded"
    if raw_status == "uploaded":
        return "uploaded"
    if invalid_rows > 0:
        if raw_status == "partially_validated" or (remediated_rows > 0 or deleted_rows > 0) and (valid_rows > 0 or deleted_rows > 0):
            return "partially_validated"
        return "validation_required"
    if raw_status == "validation_required":
        return "validation_required"
    if raw_status == "partially_validated":
        return "partially_validated"
    return "validated"


def _batch_scope(batch_id: str) -> str:
    """Classify a batch as 'sandbox' (BATCH-TEST-*) or 'production'."""
    return "sandbox" if batch_id.startswith("BATCH-TEST-") else "production"


RAW_ERP_FIELDS = (
    "production_order_id",
    "log_date",
    "stage_name",
    "machine_id",
    "shift_name",
    "output_qty_kg",
    "target_qty_kg",
    "input_qty_kg",
    "downtime_mins",
    "batch_no",
    "operator_name",
    "yarn_count",
)


_INTERNAL_RAW_KEYS = {
    "_record_id",
    "_existing_batch_id",
    "_import_batch_id",
    "_source_row_index",
    "manually_edited",
    "edit_note",
}


def _json_safe_value(val: Any) -> Any:
    """Convert pandas/NumPy/datetime values into JSON-serializable Python primitives (turning NaN/Inf into None)."""
    if val is None:
        return None
    if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
        return None
    if isinstance(val, (pd.Timestamp, datetime, date)):
        return val.strftime("%Y-%m-%d")
    if isinstance(val, (str, int, float, bool)):
        return val
    try:
        if pd.isna(val):
            return None
    except Exception:
        pass
    return str(val)


def _extract_raw_erp_dict(row: Dict[str, Any]) -> Dict[str, Any]:
    """Extract only the 12 canonical ERP fields from a row dictionary for clean display and validation snapshots."""
    return {field: row.get(field) for field in RAW_ERP_FIELDS}


def _preserve_raw_record_dict(row: Dict[str, Any], column_mapping: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    """Build a JSON-safe snapshot of canonical ERP fields plus extra spreadsheet columns and column mapping."""
    preserved: Dict[str, Any] = {}
    for field in RAW_ERP_FIELDS:
        preserved[field] = _json_safe_value(row.get(field))
    for k, v in row.items():
        key_str = str(k)
        if key_str in _INTERNAL_RAW_KEYS or key_str == "_column_mapping":
            continue
        if key_str not in preserved:
            preserved[key_str] = _json_safe_value(v)
    existing_map = row.get("_column_mapping")
    effective_map = column_mapping if isinstance(column_mapping, dict) and column_mapping else (
        existing_map if isinstance(existing_map, dict) and existing_map else None
    )
    if effective_map:
        preserved["_column_mapping"] = {str(k): str(v) for k, v in effective_map.items()}
    return preserved


def _pending_replacement_batch_ids(db: Session) -> set:
    """Return batch IDs whose activation was deferred pending validation cleanup."""
    rows = (
        db.query(DBAuditEvent.related_batch_id)
        .filter(
            DBAuditEvent.action == "ACTIVE_DATASET_REPLACEMENT_DEFERRED",
            DBAuditEvent.action_result == "Pending Validation",
            DBAuditEvent.related_batch_id.isnot(None),
        )
        .all()
    )
    return {r[0] for r in rows if r and r[0]}


def _trunc_str(value: Any, max_len: int, default: str = "") -> str:
    """Coerce a required string value and truncate to max_len so PostgreSQL VARCHAR limits never overflow."""
    if value is None:
        text = default
    else:
        text = str(value).strip()
        if not text:
            text = default
    return text[:max_len]


def _trunc_opt_str(value: Any, max_len: int) -> Optional[str]:
    """Coerce an optional string value to None if blank, or truncate to max_len."""
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    return text[:max_len]


def sync_maintenance_from_production(db: Session) -> None:
    """Synchronize production-derived maintenance downtime incidents with active KPI-eligible production records."""
    rules = get_current_rules(db)
    active_kpi_records = (
        db.query(DBProductionRecord)
        .filter(_active_records_filter())
        .filter(_kpi_eligible_record_filter(db))
        .filter(DBProductionRecord.is_valid == True)
        .all()
    )
    desired_by_id: Dict[str, DBProductionRecord] = {}
    for rec in active_kpi_records:
        if int(cast(Optional[int], rec.downtime_mins) or 0) > 0:
            m_id = f"MAINT-PROD-{rec.id}"[:100]
            desired_by_id[m_id] = rec

    existing_prod_maint = (
        db.query(DBMaintenanceIncident)
        .filter(DBMaintenanceIncident.id.like("MAINT-PROD-%"))
        .all()
    )
    existing_by_id = {inc.id: inc for inc in existing_prod_maint}

    for inc_id, inc in existing_by_id.items():
        if inc_id not in desired_by_id:
            db.delete(inc)

    now_utc = utc_now()
    for m_id, rec in desired_by_id.items():
        dw_mins = int(cast(Optional[int], rec.downtime_mins) or 0)
        eff_thresholds = resolve_effective_thresholds(rules, rec.stage_name, rec.shift_name, rec.machine_id)
        is_unscheduled = dw_mins > int(eff_thresholds["max_downtime_warning_mins"] or 45)
        dw_type = "unscheduled" if is_unscheduled else "scheduled"
        reason_code = "MECH-STOP" if is_unscheduled else "PROC-STOP"
        reason_cat = "Mechanical" if is_unscheduled else "Operational / Cleaning"
        loss_kg = round(max(0.0, float(rec.target_qty_kg or 0.0) - float(rec.output_qty_kg or 0.0)), 2)
        desc = (
            f"Production log downtime recorded on {rec.machine_id} "
            f"({rec.stage_name}, {format_shift_label(rec.shift_name)}) for {rec.production_order_id}: {dw_mins} mins."
        )
        inc = existing_by_id.get(m_id)
        if inc is None:
            inc = DBMaintenanceIncident(
                id=m_id,
                created_at=now_utc,
                resolved_at=now_utc,
                technician_name="Shift Maintenance Log",
                corrective_action="Logged during production shift reconciliation",
                status="Resolved",
            )
            db.add(inc)
        inc.machine_id = _trunc_str(rec.machine_id, 50, "UNKNOWN")
        inc.stage_name = _trunc_str(rec.stage_name, 50, "Unknown Stage")
        inc.shift_name = _trunc_str(rec.shift_name, 50, "Unknown Shift")
        inc.log_date = _trunc_str(rec.log_date, 20, "1970-01-01")
        inc.duration_mins = dw_mins
        inc.downtime_type = _trunc_str(dw_type, 50, "scheduled")
        inc.reason_code = _trunc_str(reason_code, 50, "PROC-STOP")
        inc.reason_category = _trunc_str(reason_cat, 100, "Operational / Cleaning")
        inc.description = desc
        inc.production_order_id = _trunc_str(rec.production_order_id, 50, "")
        inc.estimated_output_loss_kg = loss_kg


def _apply_deferred_replacement_if_ready(
    db: Session,
    batch_id: Optional[str],
    actor_name: str = "Production Manager",
    actor_id: str = "USR-PM-01",
    user_role: str = "Production Manager",
) -> int:
    """When a deferred batch becomes fully valid, switch active scope to it without deleting prior datasets."""
    if not batch_id or str(batch_id).startswith("BATCH-TEST-"):
        return 0
    pending_replacement = (
        db.query(DBAuditEvent)
        .filter_by(
            related_batch_id=batch_id,
            action="ACTIVE_DATASET_REPLACEMENT_DEFERRED",
            action_result="Pending Validation",
        )
        .first()
    )
    if not pending_replacement:
        return 0

    batch_records = (
        db.query(DBProductionRecord)
        .filter(_active_records_filter())
        .filter(DBProductionRecord.import_batch_id == batch_id)
        .all()
    )
    if not batch_records or any(not r.is_valid for r in batch_records):
        return 0

    now_utc = utc_now()
    _set_single_active_batch(db, batch_id)
    pending_replacement.status = "SUCCESS"
    pending_replacement.action_result = "Activation Applied"
    db.add(DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=actor_id,
        user_name=actor_name,
        user_role=user_role,
        category="USER_OPERATION",
        action="ACTIVE_DATASET_SWITCHED",
        details=(
            f"Activated validated dataset {batch_id} ({len(batch_records)} record(s)). "
            "All previously uploaded datasets remain preserved in Supabase."
        ),
        target_resource=batch_id,
        status="SUCCESS",
        action_result="Active Dataset Switched",
        related_batch_id=batch_id,
    ))
    return len(batch_records)


def _record_to_raw_dict(r: DBProductionRecord) -> Dict[str, Any]:
    """Reconstruct a raw ERP row dictionary from persisted JSON (or fallback columns) for re-validation."""
    base: Dict[str, Any] = {}
    raw_record_json = getattr(r, "raw_record_json", None)
    if isinstance(raw_record_json, str) and raw_record_json:
        try:
            loaded = json.loads(raw_record_json)
            if isinstance(loaded, dict):
                base = dict(loaded)
        except Exception:
            base = {}
    if not base:
        base = {
            "production_order_id": r.production_order_id,
            "log_date": r.log_date,
            "stage_name": r.stage_name,
            "machine_id": r.machine_id,
            "shift_name": r.shift_name,
            "output_qty_kg": r.output_qty_kg,
            "target_qty_kg": r.target_qty_kg,
            "input_qty_kg": r.input_qty_kg,
            "downtime_mins": r.downtime_mins,
            "batch_no": r.batch_no,
            "operator_name": r.operator_name,
            "yarn_count": r.yarn_count,
        }
    return {
        **base,
        "manually_edited": bool(r.manually_edited),
        "edit_note": r.edit_note,
        "_record_id": r.id,
        "_existing_batch_id": r.import_batch_id,
        "_import_batch_id": r.import_batch_id,
        "_source_row_index": r.row_index,
    }


def _sync_scoped_exceptions(
    db: Session,
    evaluated_exceptions: List[Any],
    record_id_remap: Optional[Dict[str, str]] = None,
    scope_record_ids: Optional[List[str]] = None,
) -> Dict[Tuple[str, str], str]:
    """Upsert performance exceptions for the given record IDs and auto-resolve any previously open alerts that now pass."""
    id_remap = record_id_remap or {}
    scoped_record_ids = set(scope_record_ids or []) | {
        id_remap.get(ex.record_id, ex.record_id)
        for ex in evaluated_exceptions
    }
    if not scoped_record_ids:
        return {}

    existing_exceptions = (
        db.query(DBPerformanceException)
        .filter(DBPerformanceException.record_id.in_(scoped_record_ids))
        .all()
    )
    existing_by_key = {
        (ex.record_id, ex.triggering_rule): ex
        for ex in existing_exceptions
    }
    seen_keys = set()
    persisted_ids: Dict[Tuple[str, str], str] = {}
    now = utc_now()

    for ex in evaluated_exceptions:
        record_id = id_remap.get(ex.record_id, ex.record_id)
        key = (record_id, ex.triggering_rule)
        seen_keys.add(key)
        previous = existing_by_key.get(key)
        if previous is None:
            previous = DBPerformanceException(
                id=f"EX-{uuid.uuid4().hex.upper()}",
                record_id=record_id,
                status=ex.status,
                created_at=as_utc_datetime(ex.created_at) or now,
                review_notes_json="[]",
            )
            db.add(previous)
        elif getattr(previous, "status", None) == "Resolved":
            previous.status = ex.status
            previous.resolved_at = None
            previous.resolved_by = None
            previous.resolution_summary = None

        previous.category = _trunc_str(ex.category, 50, "PERFORMANCE_ACHIEVEMENT")
        previous.severity = _trunc_str(ex.severity, 20, "warning")
        previous.title = _trunc_str(ex.title, 200, "Performance Exception")
        previous.description = ex.description
        previous.log_date = _trunc_str(ex.log_date, 20, "1970-01-01")
        previous.stage_name = _trunc_str(ex.stage_name, 50, "Unknown Stage")
        previous.machine_id = _trunc_str(ex.machine_id, 50, "UNKNOWN")
        previous.shift_name = _trunc_str(ex.shift_name, 50, "Unknown Shift")
        previous.production_order_id = _trunc_str(ex.production_order_id, 50, "UNKNOWN")
        previous.triggering_rule = _trunc_str(ex.triggering_rule, 50, "RULE")
        previous.metric_name = _trunc_str(ex.metric_name, 50, "Metric")
        setattr(previous, "threshold_value", _trunc_str(ex.threshold_value, 50, ""))
        setattr(previous, "actual_value", _trunc_str(ex.actual_value, 50, ""))
        setattr(previous, "updated_at", as_utc_datetime(ex.updated_at))
        persisted_ids[key] = previous.id

    for key, previous in existing_by_key.items():
        if key not in seen_keys and previous.status != "Resolved":
            previous.status = "Resolved"
            previous.resolved_at = now
            previous.resolution_summary = "Automatically resolved after record revalidation."
            previous.updated_at = now

    return persisted_ids


VALIDATION_RULE_LABELS: Dict[str, str] = {
    "MISSING_FIELD": "Required ERP Field Completeness (Tier 1)",
    "INVALID_TYPE": "Numeric Data Type Integrity (Tier 1)",
    "INVALID_DATE": "ISO-8601 Calendar Date Format YYYY-MM-DD (Tier 1)",
    "INVALID_CATEGORY": "Allowed Spinning Stage / Shift / Yarn Spec (Tier 1)",
    "NEGATIVE_QTY": "Non-Negative Production Quantity >= 0 (Tier 2)",
    "INVALID_TARGET": "Positive Planned Target Quota > 0 kg (Tier 2)",
    "OUT_OF_RANGE": "Operational Shift Range & Achievement Bounds (Tier 2)",
    "INCONSISTENT_WASTAGE": "Physical Mass-Balance Output <= Input (Tier 2)",
    "DUPLICATE_RECORD": "Unique Composite Date-Machine-Shift-Stage Key (Tier 2)",
}


def _get_validation_rule_name(code: Optional[str], field: Optional[str] = None) -> str:
    """Return a human-readable validation rule title for a quarantine error code."""
    c = str(code or "").strip()
    if c in VALIDATION_RULE_LABELS:
        return VALIDATION_RULE_LABELS[c]
    return f"Validation Rule ({c or field or 'General'})"


def _sync_validation_quarantine_log(
    db: Session,
    records: List[DBProductionRecord],
    resolved_by: Optional[str] = None,
    resolution_action: Optional[str] = None,
    reopen_warnings: bool = False,
) -> None:
    """Persist and synchronize per-error rows in validation_quarantine_log with DBProductionRecord state."""
    rec_ids = [r.id for r in records if r.id]
    if not rec_ids:
        return

    existing_rows = (
        db.query(DBValidationError)
        .filter(DBValidationError.record_id.in_(rec_ids))
        .all()
    )
    existing_by_key: Dict[Tuple[str, str, str], DBValidationError] = {}
    for row in existing_rows:
        key = (str(row.record_id or ""), str(row.field_name or ""), str(row.error_code or ""))
        if key not in existing_by_key:
            existing_by_key[key] = row

    now = utc_now()
    actor = (resolved_by or "Production Manager")[:128]

    for rec in records:
        raw_dict = _record_to_raw_dict(rec)
        if getattr(rec, "is_deleted", False):
            for row in existing_rows:
                if row.record_id == rec.id and not row.is_resolved:
                    row.is_resolved = True
                    row.correction_status = "deleted"
                    row.resolved_by = (rec.deleted_by or actor)[:128]
                    row.resolved_at = rec.deleted_at or now
                    row.resolution_action = (resolution_action or "soft_deleted")[:64]
            continue

        try:
            err_list = json.loads(rec.validation_errors_json) if rec.validation_errors_json else []
        except Exception:
            err_list = []

        active_keys = set()
        for e in err_list:
            field_name = str(e.get("field") or "")[:64]
            error_code = str(e.get("code") or "")[:64]
            key = (str(rec.id), field_name, error_code)
            active_keys.add(key)

            severity = str(e.get("severity") or "critical")[:32]
            raw_val = e.get("original_value")
            if raw_val is None or raw_val == "":
                candidate = raw_dict.get(field_name)
                if candidate is not None and candidate != "":
                    raw_val = candidate
            observed_str = "" if raw_val is None else str(raw_val)
            guidance = str(e.get("expected_guidance") or "")
            msg = str(e.get("message") or "")

            existing = existing_by_key.get(key)
            if existing is None:
                new_row = DBValidationError(
                    id=f"VERR-{uuid.uuid4().hex[:12].upper()}",
                    record_id=rec.id,
                    import_batch_id=rec.import_batch_id,
                    row_index=rec.row_index,
                    production_order_id=str(rec.production_order_id or "")[:64],
                    machine_id=str(rec.machine_id or "")[:50],
                    field_name=field_name,
                    observed_value=observed_str,
                    original_value=observed_str,
                    corrected_value=None,
                    correction_status="warning" if severity == "warning" else "pending",
                    error_code=error_code,
                    error_message=msg,
                    expected_guidance=guidance,
                    severity=severity,
                    suggested_action=guidance,
                    is_resolved=False,
                    created_at=now,
                )
                db.add(new_row)
                existing_by_key[key] = new_row
            else:
                existing.import_batch_id = rec.import_batch_id
                existing.row_index = rec.row_index
                existing.production_order_id = str(rec.production_order_id or "")[:64]
                existing.machine_id = str(rec.machine_id or "")[:50]
                existing.observed_value = observed_str
                existing.error_message = msg
                existing.expected_guidance = guidance
                existing.suggested_action = guidance
                existing.severity = severity
                if existing.is_resolved and (severity != "warning" or reopen_warnings or existing.resolution_action != "warning_verified"):
                    existing.is_resolved = False
                    existing.resolved_by = None
                    existing.resolved_at = None
                    existing.resolution_action = None
                    existing.correction_status = "warning" if severity == "warning" else "pending"

        for key, existing in existing_by_key.items():
            if key[0] == rec.id and key not in active_keys and not existing.is_resolved:
                existing.is_resolved = True
                existing.correction_status = "manually_edited" if rec.manually_edited else "auto_fixed"
                existing.corrected_value = str(raw_dict.get(existing.field_name) or "")
                existing.resolved_by = actor
                existing.resolved_at = now
                existing.resolution_action = (resolution_action or "corrected_and_revalidated")[:64]


def _batch_to_dict(
    b: DBImportBatch,
    db: Optional[Session] = None,
    *,
    active_batch_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Serialize a DBImportBatch row with live active/deleted/error counts and KPI eligibility flag."""
    deleted_rows = 0
    remediated_rows = 0
    total_errors = 0
    critical_errors = 0
    warning_errors = 0
    resolved_active_id = active_batch_id
    if db is not None:
        if resolved_active_id is None:
            mode, active_ids = resolve_dataset_scope(db, None)
            resolved_active_id = active_ids[0] if mode == "active" and active_ids else None
        batch_recs = db.query(DBProductionRecord).filter_by(import_batch_id=b.id).all()
        deleted_rows = len([r for r in batch_recs if getattr(r, "is_deleted", False)])
        active_recs = [r for r in batch_recs if not getattr(r, "is_deleted", False)]
        remediated_rows = len([r for r in active_recs if getattr(r, "manually_edited", False)])
        for ar in active_recs:
            if ar.validation_errors_json:
                try:
                    row_errors = json.loads(ar.validation_errors_json)
                    total_errors += len(row_errors)
                    critical_errors += sum(1 for error in row_errors if error.get("severity") == "critical")
                    warning_errors += sum(1 for error in row_errors if error.get("severity") == "warning")
                except Exception:
                    pass
    norm_status = _normalize_batch_status(
        b.status,
        b.invalid_rows,
        valid_rows=b.valid_rows,
        remediated_rows=remediated_rows,
        deleted_rows=deleted_rows,
    )
    if norm_status == "failed":
        status_label = "Failed"
    elif norm_status == "uploaded":
        status_label = "Uploaded"
    elif norm_status == "validated":
        status_label = "Fully Validated"
    elif norm_status == "superseded":
        status_label = "Superseded"
    else:
        status_label = "Partially Validated"
    is_active = (
        bool(resolved_active_id and b.id == resolved_active_id)
        if resolved_active_id is not None
        else (False if db is not None else bool(getattr(b, "is_active_scope", False)))
    )
    return {
        "id": b.id,
        "filename": b.filename,
        "original_filename": b.filename,
        "upload_date": b.upload_date,
        "uploaded_by": b.uploaded_by,
        "uploaded_by_id": b.uploaded_by_id,
        "user_role": b.user_role,
        "total_rows": b.total_rows,
        "valid_rows": b.valid_rows,
        "invalid_rows": b.invalid_rows,
        "total_errors": total_errors,
        "critical_errors_count": critical_errors,
        "warning_errors_count": warning_errors,
        "deleted_rows": deleted_rows,
        "exceptions_detected": b.exceptions_detected,
        "status": norm_status,
        "status_label": status_label,
        "batch_scope": _batch_scope(b.id),
        "is_active_scope": is_active,
        "eligible_for_kpi": (
            _batch_scope(b.id) == "production"
            and norm_status == "validated"
            and b.invalid_rows == 0
            and critical_errors == 0
            and b.valid_rows > 0
        ),
        "original_file_preserved": _find_original_upload_file(b.id) is not None,
        "parent_batch_id": b.parent_batch_id,
        "version": b.version,
        "correction_cycle": b.correction_cycle,
        "is_corrected_batch": b.is_corrected_batch,
    }


def _record_failed_batch(
    db: Session,
    filename: str,
    uploaded_by: str,
    uploaded_by_id: str,
    user_role: str,
    reason: str,
    total_rows: int = 0,
    batch_prefix: str = "BATCH",
) -> str:
    """Persist a rejected upload as a 'failed' DBImportBatch and write a matching FILE_UPLOAD audit event."""
    now_utc = utc_now()
    failed_batch_id = f"{batch_prefix}-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    failed_batch = DBImportBatch(
        id=failed_batch_id,
        filename=_trunc_str(filename, 255, "uploaded_file.csv"),
        upload_date=now_utc,
        uploaded_by=_trunc_str(uploaded_by, 100, "Production Manager"),
        uploaded_by_id=_trunc_opt_str(uploaded_by_id, 50),
        user_role=_trunc_opt_str(user_role, 100),
        total_rows=total_rows,
        valid_rows=0,
        invalid_rows=total_rows,
        exceptions_detected=0,
        status="failed",
        parent_batch_id=None,
        version=1,
        correction_cycle=0,
        is_corrected_batch=False,
        is_active_scope=False,
    )
    failed_audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=_trunc_str(uploaded_by_id, 50, "USR-PM-01"),
        user_name=_trunc_str(uploaded_by, 100, "Production Manager"),
        user_role=_trunc_str(user_role, 100, "Production Manager"),
        category="FILE_UPLOAD",
        action="IMPORT_PRODUCTION_BATCH_FAILED",
        details=f"Rejected upload {filename}: {reason}",
        target_resource="Data Ingestion Gateway",
        status="FAILED",
        action_result="Rejected",
        related_batch_id=failed_batch_id,
    )
    db.add(failed_batch)
    db.flush()
    db.add(failed_audit)
    db.commit()
    return failed_batch_id


def _enrich_validation_error(
    raw_err: Dict[str, Any],
    rec: DBProductionRecord,
    batch_meta: Optional[DBImportBatch] = None,
    db_err: Optional[DBValidationError] = None,
) -> Dict[str, Any]:
    """Attach display metadata (1-based Excel row_number, rule title, batch info, resolution status) to a validation error."""
    e_copy = dict(raw_err)
    raw_rec = _extract_raw_erp_dict(_record_to_raw_dict(rec))
    field_name = str(e_copy.get("field") or "")
    code = str(e_copy.get("code") or "")
    severity = str(e_copy.get("severity") or "critical")

    orig_val = e_copy.get("original_value")
    if orig_val is None or str(orig_val).strip() == "":
        candidate = raw_rec.get(field_name)
        if candidate is not None and str(candidate).strip() != "":
            orig_val = str(candidate)

    e_copy["id"] = db_err.id if db_err else e_copy.get("id") or f"VE-{rec.id}-{field_name}-{code}"
    e_copy["row_index"] = rec.row_index
    e_copy["row_number"] = rec.row_index + 2
    e_copy["column_name"] = e_copy.get("column_name") or field_name
    e_copy["error_type"] = e_copy.get("error_type") or code
    e_copy["rule_name"] = e_copy.get("rule_name") or _get_validation_rule_name(code, field_name)
    e_copy["error_description"] = e_copy.get("error_description") or e_copy.get("message")
    e_copy["original_value"] = None if orig_val is None else str(orig_val)
    e_copy["invalid_value"] = (
        str(orig_val) if orig_val is not None and str(orig_val).strip() != "" else "(empty)"
    )
    e_copy["validation_status"] = "warning" if severity == "warning" else "invalid"
    e_copy["record_id"] = rec.id
    e_copy["import_batch_id"] = rec.import_batch_id
    e_copy["production_order_id"] = raw_rec.get("production_order_id") or rec.production_order_id
    e_copy["log_date"] = raw_rec.get("log_date") or rec.log_date
    e_copy["stage_name"] = raw_rec.get("stage_name") or rec.stage_name
    e_copy["machine_id"] = raw_rec.get("machine_id") or rec.machine_id
    e_copy["shift_name"] = raw_rec.get("shift_name") or rec.shift_name
    e_copy["batch_status"] = batch_meta.status if batch_meta else None
    e_copy["filename"] = batch_meta.filename if batch_meta else None
    e_copy["is_resolved"] = bool(db_err.is_resolved) if db_err else False
    e_copy["resolved"] = bool(db_err.is_resolved) if db_err else False
    if db_err and db_err.correction_status:
        e_copy["correction_status"] = db_err.correction_status
    return e_copy


def _collect_record_validation_errors(
    db: Session,
    records: List[DBProductionRecord],
    include_resolved: bool = False,
) -> List[Dict[str, Any]]:
    """Collect and enrich validation error entries across records, joining DBValidationError resolution state."""
    rec_ids = [r.id for r in records if r.id]
    batch_ids = {r.import_batch_id for r in records if r.import_batch_id}
    batches_by_id = (
        {
            b.id: b
            for b in db.query(DBImportBatch).filter(DBImportBatch.id.in_(batch_ids)).all()
        }
        if batch_ids else {}
    )
    db_errs_by_key: Dict[Tuple[str, str, str], DBValidationError] = {}
    if rec_ids:
        for row in db.query(DBValidationError).filter(DBValidationError.record_id.in_(rec_ids)).all():
            key = (str(row.record_id or ""), str(row.field_name or ""), str(row.error_code or ""))
            db_errs_by_key.setdefault(key, row)

    errors_out: List[Dict[str, Any]] = []
    for r in records:
        if not r.validation_errors_json:
            continue
        try:
            err_list = json.loads(r.validation_errors_json)
        except Exception:
            continue
        batch_meta = batches_by_id.get(r.import_batch_id) if r.import_batch_id else None
        for e in err_list:
            key = (str(r.id), str(e.get("field") or ""), str(e.get("code") or ""))
            db_err = db_errs_by_key.get(key)
            if (
                not include_resolved
                and db_err is not None
                and db_err.is_resolved
                and str(e.get("severity") or "") == "warning"
            ):
                continue
            errors_out.append(_enrich_validation_error(e, r, batch_meta=batch_meta, db_err=db_err))
    return errors_out


def _serialize_production_record(
    r: DBProductionRecord,
    eligible_batch_ids: Optional[set] = None,
) -> Dict[str, Any]:
    """Serialize a DBProductionRecord ORM row into the API JSON shape expected by the frontend."""
    raw_errs = json.loads(r.validation_errors_json) if r.validation_errors_json else []
    errs = [_enrich_validation_error(e, r) for e in raw_errs]
    kpi_eligible = bool(
        r.is_valid
        and not getattr(r, "is_deleted", False)
        and (
            eligible_batch_ids is None
            or not r.import_batch_id
            or r.import_batch_id in eligible_batch_ids
        )
    )
    return {
        "id": r.id,
        "import_batch_id": r.import_batch_id,
        "row_index": r.row_index,
        "production_order_id": r.production_order_id,
        "log_date": r.log_date,
        "stage_name": r.stage_name,
        "machine_id": r.machine_id,
        "shift_name": r.shift_name,
        "output_qty_kg": r.output_qty_kg,
        "target_qty_kg": r.target_qty_kg,
        "input_qty_kg": r.input_qty_kg,
        "downtime_mins": r.downtime_mins,
        "batch_no": r.batch_no,
        "operator_name": r.operator_name,
        "yarn_count": r.yarn_count,
        "target_achievement_pct": r.target_achievement_pct,
        "wastage_qty_kg": r.wastage_qty_kg,
        "wastage_pct": r.wastage_pct,
        "efficiency_pct": r.efficiency_pct,
        "is_valid": r.is_valid,
        "kpi_eligible": kpi_eligible,
        "validation_errors": errs,
        "raw_record": _extract_raw_erp_dict(_record_to_raw_dict(r)),
        "manually_edited": r.manually_edited,
        "edit_note": r.edit_note,
        "is_deleted": bool(getattr(r, "is_deleted", False)),
        "deleted_at": getattr(r, "deleted_at", None),
        "deleted_by": getattr(r, "deleted_by", None),
        "deletion_reason": getattr(r, "deletion_reason", None),
    }


def _recompute_records_and_exceptions(
    db: Session,
    sandbox_batch_id: Optional[str] = None,
    target_batch_id: Optional[str] = None,
) -> Tuple[List[DBProductionRecord], Dict[str, Any]]:
    """Re-run Tier 1/2 validation, KPI metrics, exception detection, batch status, and quarantine log sync."""
    rules = get_current_rules(db)
    effective_target_batch = sandbox_batch_id or target_batch_id

    record_query = (
        db.query(DBProductionRecord)
        .filter(_active_records_filter(include_sandbox=bool(sandbox_batch_id)))
    )
    if effective_target_batch:
        record_query = record_query.filter(DBProductionRecord.import_batch_id == effective_target_batch)

    all_records = (
        record_query
        .order_by(DBProductionRecord.row_index.asc())
        .all()
    )

    records_by_batch: Dict[Optional[str], List[DBProductionRecord]] = {}
    for rec in all_records:
        records_by_batch.setdefault(rec.import_batch_id, []).append(rec)

    combined_evaluated_records = []
    combined_evaluated_errors = []
    combined_evaluated_exceptions = []
    batch_ex_counts: Dict[str, int] = {}

    for bid, batch_recs in records_by_batch.items():
        raw_list = [_record_to_raw_dict(r) for r in batch_recs]
        evaluated = evaluate_raw_records(raw_list, rules, batch_id=bid)
        id_remap = {}
        for db_r, eval_r in zip(batch_recs, evaluated["records"]):
            id_remap[eval_r.id] = db_r.id
            db_r.production_order_id = _trunc_str(eval_r.production_order_id, 50, "UNKNOWN")
            db_r.log_date = _trunc_str(eval_r.log_date, 20, "1970-01-01")
            db_r.stage_name = _trunc_str(eval_r.stage_name, 50, "Unknown Stage")
            db_r.machine_id = _trunc_str(eval_r.machine_id, 50, "UNKNOWN")
            db_r.shift_name = _trunc_str(eval_r.shift_name, 50, "Unknown Shift")
            db_r.output_qty_kg = eval_r.output_qty_kg
            db_r.target_qty_kg = eval_r.target_qty_kg
            db_r.input_qty_kg = eval_r.input_qty_kg
            db_r.downtime_mins = eval_r.downtime_mins
            db_r.batch_no = _trunc_str(eval_r.batch_no, 50, "BATCH-STD")
            db_r.operator_name = _trunc_str(eval_r.operator_name, 100, "Unassigned")
            db_r.yarn_count = _trunc_str(eval_r.yarn_count, 50, "30s Ne Combed")
            db_r.target_achievement_pct = eval_r.target_achievement_pct
            db_r.wastage_qty_kg = eval_r.wastage_qty_kg
            db_r.wastage_pct = eval_r.wastage_pct
            db_r.efficiency_pct = eval_r.efficiency_pct
            db_r.is_valid = eval_r.is_valid
            serialized_errs = []
            for e in eval_r.validation_errors:
                d = e.dict() if hasattr(e, "dict") else e.model_dump()
                d["row_index"] = db_r.row_index
                d["record_id"] = db_r.id
                d["import_batch_id"] = db_r.import_batch_id
                serialized_errs.append(d)
            db_r.validation_errors_json = json.dumps(serialized_errs)

        _sync_scoped_exceptions(
            db,
            evaluated["exceptions"],
            record_id_remap=id_remap,
            scope_record_ids=[record.id for record in batch_recs],
        )
        if bid:
            batch_ex_counts[bid] = len(evaluated["exceptions"])
        combined_evaluated_records.extend(evaluated["records"])
        combined_evaluated_errors.extend(evaluated["errors"])
        combined_evaluated_exceptions.extend(evaluated["exceptions"])

    all_batch_rows_query = db.query(DBProductionRecord)
    if effective_target_batch:
        all_batch_rows_query = all_batch_rows_query.filter(DBProductionRecord.import_batch_id == effective_target_batch)
    else:
        all_batch_rows_query = all_batch_rows_query.filter(_production_records_filter())
    all_batch_rows = all_batch_rows_query.all()
    represented_batch_ids = {r.import_batch_id for r in all_batch_rows if r.import_batch_id}
    for bid in represented_batch_ids:
        b = db.query(DBImportBatch).filter_by(id=bid).first()
        if b and b.status not in ("failed", "uploaded", "superseded"):
            b_active = [r for r in all_records if r.import_batch_id == bid]
            b_deleted = [r for r in all_batch_rows if r.import_batch_id == bid and getattr(r, "is_deleted", False)]
            remediated_cnt = len([r for r in b_active if getattr(r, "manually_edited", False)])
            valid_cnt = len([r for r in b_active if r.is_valid])
            invalid_cnt = len(b_active) - valid_cnt
            b.total_rows = len(b_active)
            b.valid_rows = valid_cnt
            b.invalid_rows = invalid_cnt
            b.exceptions_detected = batch_ex_counts.get(bid, 0)
            if invalid_cnt == 0 and valid_cnt > 0:
                b.status = "validated"
            elif invalid_cnt == 0 and valid_cnt == 0 and len(b_deleted) > 0:
                b.status = "failed"
            elif (remediated_cnt > 0 or len(b_deleted) > 0) and (valid_cnt > 0 or len(b_deleted) > 0):
                b.status = "partially_validated"
            else:
                b.status = "validation_required"

    _sync_validation_quarantine_log(db, all_records)

    return all_records, {
        "records": combined_evaluated_records,
        "errors": combined_evaluated_errors,
        "exceptions": combined_evaluated_exceptions,
    }


def _sync_batch_counters_and_status(db: Session, batch_id: Optional[str]) -> Optional[DBImportBatch]:
    """Recalculate valid/invalid/exception counts and lifecycle status on a DBImportBatch row from active records."""
    if not batch_id:
        return None
    b = db.query(DBImportBatch).filter_by(id=batch_id).first()
    if not b or b.status in ("failed", "uploaded", "superseded"):
        return b

    all_batch_rows = db.query(DBProductionRecord).filter_by(import_batch_id=batch_id).all()
    b_active = [r for r in all_batch_rows if not getattr(r, "is_deleted", False)]
    b_deleted = [r for r in all_batch_rows if getattr(r, "is_deleted", False)]
    remediated_cnt = len([r for r in b_active if getattr(r, "manually_edited", False)])
    valid_cnt = len([r for r in b_active if r.is_valid])
    invalid_cnt = len(b_active) - valid_cnt

    active_ids = [r.id for r in b_active]
    ex_count = (
        db.query(DBPerformanceException)
        .filter(DBPerformanceException.record_id.in_(active_ids))
        .count()
        if active_ids else 0
    )

    b.total_rows = len(b_active)
    b.valid_rows = valid_cnt
    b.invalid_rows = invalid_cnt
    b.exceptions_detected = ex_count
    if invalid_cnt == 0 and valid_cnt > 0:
        b.status = "validated"
    elif invalid_cnt == 0 and valid_cnt == 0 and len(b_deleted) > 0:
        b.status = "failed"
    elif (remediated_cnt > 0 or len(b_deleted) > 0) and (valid_cnt > 0 or len(b_deleted) > 0):
        b.status = "partially_validated"
    else:
        b.status = "validation_required"
    return b
