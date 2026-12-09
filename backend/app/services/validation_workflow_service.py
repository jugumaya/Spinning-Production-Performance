"""Validation Lab remediation, revalidation, issue verification, KPI release, and clean export workflows.

Architectural Role (Service Layer — Data Validation Workflows):
- Invoked by `api/validation.py`.
- Consolidates record editing, soft-deletion, batch revalidation, single-issue verification,
  KPI release gating, and clean CSV/XLSX export generation with full audit lineage.
"""

# Standard library CSV/IO streams, JSON, math safety, UUIDs, and date utilities
import csv
import io
import json
import math
import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

# Excel workbook builder, FastAPI errors, and SQLAlchemy session type
import openpyxl
from fastapi import HTTPException
from sqlalchemy.orm import Session

# Core ORM models mutated during validation remediation and export logging
from backend.app.models import (
    DBAuditEvent,
    DBImportBatch,
    DBPerformanceException,
    DBProductionRecord,
    DBUser,
    DBValidationError,
)
# Shared production state synchronization helpers and canonical ERP schema constants
from backend.app.services.production_service import (
    _INTERNAL_RAW_KEYS,
    RAW_ERP_FIELDS,
    _active_records_filter,
    _apply_deferred_replacement_if_ready,
    _batch_to_dict,
    _collect_record_validation_errors,
    _get_validation_rule_name,
    _kpi_eligible_record_filter,
    _normalize_batch_status,
    _preserve_raw_record_dict,
    _production_records_filter,
    _recompute_records_and_exceptions,
    _record_to_raw_dict,
    _serialize_production_record,
    _set_single_active_batch,
    _sync_batch_counters_and_status,
    _sync_validation_quarantine_log,
    _trunc_opt_str,
    _trunc_str,
    get_current_rules,
)
# Single-row validator, duplicate-key builder, and ERP column header resolver
from backend.app.services.validation_service import (
    build_composite_key,
    canonicalize_erp_column_name,
    validate_single_raw_record,
)
# Dataset scope helpers, formula neutralization, and upload storage
from backend.app.utils.dataset_scope import apply_record_batch_scope, resolve_dataset_scope
from backend.app.utils.date_range import validate_date_range
from backend.app.utils.datetime_utils import utc_now
from backend.app.utils.spreadsheet_parser import _inspect_upload_headers, sanitize_spreadsheet_cell
from backend.app.utils.upload_storage import _find_original_upload_file


def edit_production_record(
    db: Session,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Edit quarantined or active production record fields (production manager/admin only), re-validate, and record an audit diff."""
    row_idx = payload.get("row_index")
    record_id = payload.get("record_id")
    batch_id_filter = payload.get("batch_id")
    updated_fields = payload.get("updated_fields", {})
    audit_note = str(payload.get("audit_note") or "").strip()
    edited_by = current_user.full_name
    edited_by_id = current_user.id
    user_role = current_user.role_title

    # Require a locator (record_id or row_index) and mandatory correction justification before editing data.
    if row_idx is None and not record_id:
        raise HTTPException(status_code=400, detail="row_index or record_id is required")
    if not audit_note:
        raise HTTPException(status_code=400, detail="Correction justification / audit_note is required.")

    # Resolve the active record by stable record ID first, then fall back to row index + batch filter.
    rec = None
    if record_id:
        rec = (
            db.query(DBProductionRecord)
            .filter(DBProductionRecord.id == str(record_id))
            .filter(_active_records_filter())
            .first()
        )
    if not rec and row_idx is not None:
        q = (
            db.query(DBProductionRecord)
            .filter(DBProductionRecord.row_index == row_idx)
            .filter(_active_records_filter())
        )
        if batch_id_filter:
            q = q.filter(DBProductionRecord.import_batch_id == str(batch_id_filter))
        rec = q.first()

    if not rec:
        raise HTTPException(status_code=404, detail=f"Active record at row_index {row_idx} not found")

    # Apply field corrections to both canonical ERP fields and any mapped original source column headers.
    raw_dict = _record_to_raw_dict(rec)
    prev_values: Dict[str, Any] = {}
    actual_new_values: Dict[str, Any] = {}

    for field, val in updated_fields.items():
        if field in RAW_ERP_FIELDS:
            prev_val = raw_dict.get(field)
            try:
                if field in ["output_qty_kg", "target_qty_kg", "input_qty_kg"]:
                    if val in (None, ""):
                        parsed_val: Any = None
                    else:
                        parsed_num = float(val)
                        if math.isnan(parsed_num) or math.isinf(parsed_num):
                            raise ValueError("Non-finite float")
                        parsed_val = parsed_num
                elif field == "downtime_mins":
                    if val in (None, ""):
                        parsed_val = None
                    else:
                        parsed_num = float(val)
                        if math.isnan(parsed_num) or math.isinf(parsed_num):
                            raise ValueError("Non-finite float")
                        parsed_val = int(parsed_num)
                else:
                    parsed_val = str(val).strip() if val is not None else ""
            except (ValueError, TypeError):
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid value '{val}' supplied for numeric field '{field}'.",
                )

            if prev_val != parsed_val:
                prev_values[field] = prev_val
                actual_new_values[field] = parsed_val
            raw_dict[field] = parsed_val
            # Also update original aliased column keys so clean spreadsheet exports reflect the corrected cells.
            col_map = raw_dict.get("_column_mapping") if isinstance(raw_dict.get("_column_mapping"), dict) else {}
            for raw_k in list(raw_dict.keys()):
                if raw_k in _INTERNAL_RAW_KEYS or raw_k == "_column_mapping":
                    continue
                if col_map.get(raw_k) == field or canonicalize_erp_column_name(raw_k) == field:
                    raw_dict[raw_k] = parsed_val

    rec.raw_record_json = json.dumps(_preserve_raw_record_dict(raw_dict))
    rec.manually_edited = True
    rec.edit_note = audit_note
    raw_dict["manually_edited"] = True
    raw_dict["edit_note"] = audit_note

    # Recompute the target batch once so composite-key duplicates, KPIs, and exceptions stay synchronized.
    _recompute_records_and_exceptions(
        db,
        target_batch_id=rec.import_batch_id,
    )
    _sync_validation_quarantine_log(
        db,
        [rec],
        resolved_by=edited_by,
        resolution_action="corrected_and_revalidated",
        reopen_warnings=True,
    )
    serialized_errs = json.loads(rec.validation_errors_json or "[]")
    db.flush()
    batch_obj = _sync_batch_counters_and_status(db, rec.import_batch_id)
    _apply_deferred_replacement_if_ready(
        db,
        rec.import_batch_id,
        actor_name=edited_by,
        actor_id=edited_by_id,
        user_role=user_role,
    )

    now_utc = utc_now()
    validation_result_label = "Valid" if rec.is_valid else "Invalid (Errors Remaining)"
    changed_summary = ", ".join(actual_new_values.keys()) if actual_new_values else ", ".join(updated_fields.keys())
    audit_action = "RECORD_EDIT_CORRECTION"

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=edited_by_id,
        user_name=edited_by,
        user_role=user_role,
        category="USER_OPERATION",
        action=audit_action,
        details=(
            f"[Edit] Corrected {rec.production_order_id or rec.id} "
            f"(Row #{rec.row_index}, {rec.machine_id}, fields: {changed_summary}): {audit_note} "
            f"-> Result: {validation_result_label}"
        ),
        target_resource=f"{rec.production_order_id or rec.id} (Row #{rec.row_index})",
        status="SUCCESS" if rec.is_valid else "WARNING",
        previous_value=json.dumps(prev_values),
        new_value=json.dumps(actual_new_values or updated_fields),
        action_result=validation_result_label,
        related_batch_id=rec.import_batch_id,
        metadata_json=json.dumps({
            "batch_id": rec.import_batch_id,
            "parent_batch_id": batch_obj.parent_batch_id if batch_obj else None,
            "correction_version": batch_obj.version if batch_obj else 1,
            "record_id": rec.id,
            "row_index": rec.row_index,
            "production_order_id": rec.production_order_id,
            "machine_id": rec.machine_id,
            "stage_name": rec.stage_name,
            "shift_name": rec.shift_name,
            "fields_corrected": list((actual_new_values or updated_fields).keys()),
            "previous_values": prev_values,
            "corrected_values": actual_new_values or updated_fields,
            "correction_method": "Edit",
            "validation_result": validation_result_label,
            "audit_note": audit_note,
        }),
    )
    db.add(audit)
    db.commit()

    return {
        "success": True,
        "record": _serialize_production_record(rec),
        "is_valid": rec.is_valid,
        "remaining_record_errors": serialized_errs,
        "batch": _batch_to_dict(batch_obj, db) if batch_obj else None,
        "audit_event_id": audit.id,
        "message": "Record updated and re-validated against active rules." if rec.is_valid else "Record updated, but validation still reports blocking errors.",
    }


def soft_delete_record_by_index(
    db: Session,
    row_index: int,
    payload: Optional[Dict[str, Any]],
    deletion_reason: Optional[str],
    reason: Optional[str],
    batch_id: Optional[str],
    record_id: Optional[str],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Soft-delete a quarantined record by row index/record_id with a mandatory reason, preserving audit lineage."""
    body = payload or {}
    clean_reason = str(
        body.get("deletion_reason")
        or body.get("reason")
        or deletion_reason
        or reason
        or ""
    ).strip()
    if not clean_reason:
        raise HTTPException(
            status_code=400,
            detail="A deletion reason is required to soft-delete and exclude a quarantined record.",
        )

    actor_name = current_user.full_name
    actor_id = current_user.id
    actor_role = current_user.role_title
    target_record_id = body.get("record_id") or record_id
    target_batch_id = body.get("batch_id") or batch_id

    rec = None
    if target_record_id:
        rec = (
            db.query(DBProductionRecord)
            .filter(DBProductionRecord.id == str(target_record_id))
            .filter(_active_records_filter())
            .first()
        )
    if not rec:
        q = (
            db.query(DBProductionRecord)
            .filter(DBProductionRecord.row_index == row_index)
            .filter(_active_records_filter())
        )
        if target_batch_id:
            q = q.filter(DBProductionRecord.import_batch_id == str(target_batch_id))
        rec = q.first()

    if not rec:
        raise HTTPException(status_code=404, detail=f"Active record at row_index {row_index} not found")

    now_utc = utc_now()
    m_id = rec.machine_id
    po_id = rec.production_order_id
    rec_id = rec.id
    rec_batch_id = rec.import_batch_id
    snapshot_before = {
        "record_id": rec_id,
        "row_index": row_index,
        "production_order_id": po_id,
        "log_date": rec.log_date,
        "stage_name": rec.stage_name,
        "machine_id": m_id,
        "shift_name": rec.shift_name,
        "output_qty_kg": rec.output_qty_kg,
        "target_qty_kg": rec.target_qty_kg,
        "input_qty_kg": rec.input_qty_kg,
    }

    # Soft-deletion excludes corrupt/duplicate rows from KPI math and closes open alerts without losing DB audit trail.
    rec.is_deleted = True
    rec.is_valid = False
    rec.deleted_at = now_utc
    rec.deleted_by = actor_name
    rec.deletion_reason = clean_reason
    rec.manually_edited = True
    rec.edit_note = f"Soft-deleted: {clean_reason}"
    for exception in db.query(DBPerformanceException).filter(DBPerformanceException.record_id == rec.id).all():
        exception.status = "Resolved"
        exception.resolved_at = now_utc
        exception.resolved_by = actor_name
        exception.resolution_summary = f"Record soft-deleted: {clean_reason}"
        exception.updated_at = now_utc
    _sync_validation_quarantine_log(
        db,
        [rec],
        resolved_by=actor_name,
        resolution_action="soft_deleted",
    )
    db.flush()

    # Recompute peer rows in case removing this record clears a DUPLICATE_RECORD conflict on another row.
    _recompute_records_and_exceptions(
        db,
        target_batch_id=rec_batch_id,
    )
    batch_obj = _sync_batch_counters_and_status(db, rec_batch_id)
    _apply_deferred_replacement_if_ready(
        db,
        rec_batch_id,
        actor_name=actor_name,
        actor_id=actor_id,
        user_role=actor_role,
    )

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=actor_id,
        user_name=actor_name,
        user_role=actor_role,
        category="USER_OPERATION",
        action="RECORD_DELETION",
        details=(
            f"Soft-deleted quarantined record {po_id or rec_id} (Row #{row_index}, {m_id}) "
            f"from batch {rec_batch_id or 'active dataset'}. Reason: {clean_reason}"
        ),
        target_resource=f"{po_id or rec_id} (Row #{row_index})",
        status="SUCCESS",
        previous_value=json.dumps(snapshot_before),
        new_value="SOFT_DELETED (Excluded from KPIs & Clean Exports)",
        action_result="Soft-Deleted & Batch Recomputed",
        related_batch_id=rec_batch_id,
        metadata_json=json.dumps({
            "batch_id": rec_batch_id,
            "parent_batch_id": batch_obj.parent_batch_id if batch_obj else None,
            "correction_version": batch_obj.version if batch_obj else 1,
            "record_id": rec_id,
            "row_index": row_index,
            "production_order_id": po_id,
            "machine_id": m_id,
            "stage_name": rec.stage_name,
            "shift_name": rec.shift_name,
            "deletion_reason": clean_reason,
            "correction_method": "Delete",
            "validation_result": "Soft-Deleted",
            "audit_note": clean_reason,
        }),
    )
    db.add(audit)
    db.commit()
    return {
        "success": True,
        "soft_deleted": True,
        "row_index": row_index,
        "deletion_reason": clean_reason,
        "batch": _batch_to_dict(batch_obj, db) if batch_obj else None,
        "audit_event_id": audit.id,
        "message": f"Row #{row_index} soft-deleted and excluded from KPI calculations.",
    }


def get_validation_errors_data(
    db: Session,
    batch_id: Optional[str] = None,
    include_resolved: bool = False,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Dict[str, Any]:
    """List enriched Tier 1 and Tier 2 validation errors/warnings for records within the active or selected batch."""
    validate_date_range(start_date, end_date)
    mode, _ = resolve_dataset_scope(db, batch_id)
    if mode == "none":
        return {"total": 0, "errors": []}

    query = db.query(DBProductionRecord).filter(
        _active_records_filter()
    ).filter(
        DBProductionRecord.validation_errors_json.isnot(None),
        DBProductionRecord.validation_errors_json != "",
        DBProductionRecord.validation_errors_json != "[]",
    )
    query = apply_record_batch_scope(query, db, batch_id)
    if start_date:
        query = query.filter(DBProductionRecord.log_date >= start_date.isoformat())
    if end_date:
        query = query.filter(DBProductionRecord.log_date <= end_date.isoformat())
    records = query.order_by(DBProductionRecord.row_index.asc()).all()
    errors = _collect_record_validation_errors(db, records, include_resolved=include_resolved)
    return {"total": len(errors), "errors": errors}


def revalidate_batch_records(
    db: Session,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Re-run Tier 1/2 validation across active or batch-scoped records and report error resolution deltas."""
    batch_id = payload.get("batch_id")
    edited_by = current_user.full_name
    edited_by_id = current_user.id
    user_role = current_user.role_title

    # Snapshot pre-revalidation error keys so the UI can report resolved vs newly discovered issues.
    pre_query = db.query(DBProductionRecord).filter(_active_records_filter())
    if batch_id:
        pre_query = pre_query.filter_by(import_batch_id=batch_id)
    pre_records = pre_query.all()

    prev_err_keys = set()
    for r in pre_records:
        for e in json.loads(r.validation_errors_json or "[]"):
            prev_err_keys.add((r.row_index, e.get("field"), e.get("code")))

    all_records, _evaluated = _recompute_records_and_exceptions(
        db,
        target_batch_id=batch_id,
    )
    _apply_deferred_replacement_if_ready(
        db,
        batch_id,
        actor_name=edited_by,
        actor_id=edited_by_id,
        user_role=user_role,
    )

    scoped_records = [r for r in all_records if (not batch_id or r.import_batch_id == batch_id)]
    post_err_keys = set()
    for r in scoped_records:
        for e in json.loads(r.validation_errors_json or "[]"):
            post_err_keys.add((r.row_index, e.get("field"), e.get("code")))

    # Calculate before/after error delta counts across the validated dataset.
    resolved_errors = len(prev_err_keys - post_err_keys)
    remaining_errors = len(post_err_keys)
    newly_detected_errors = len(post_err_keys - prev_err_keys)
    valid_records_cnt = len([r for r in scoped_records if r.is_valid])
    invalid_records_cnt = len(scoped_records) - valid_records_cnt
    total_records_cnt = len(scoped_records)
    valid_percentage = round(valid_records_cnt / total_records_cnt * 100, 2) if total_records_cnt else 0.0
    error_percentage = round(invalid_records_cnt / total_records_cnt * 100, 2) if total_records_cnt else 0.0

    remediated_cnt = len([r for r in scoped_records if r.manually_edited])
    if batch_id:
        deleted_cnt = (
            db.query(DBProductionRecord)
            .filter(DBProductionRecord.import_batch_id == batch_id, DBProductionRecord.is_deleted == True)
            .count()
        )
    else:
        deleted_cnt = (
            db.query(DBProductionRecord)
            .filter(DBProductionRecord.is_deleted == True)
            .filter(_production_records_filter())
            .count()
        )

    batch_status = _normalize_batch_status(
        "validated" if invalid_records_cnt == 0 and valid_records_cnt > 0 else "validation_required",
        invalid_records_cnt,
        valid_rows=valid_records_cnt,
        remediated_rows=remediated_cnt,
        deleted_rows=deleted_cnt,
    )
    batch_obj = db.query(DBImportBatch).filter_by(id=batch_id).first() if batch_id else None
    if batch_obj:
        batch_status = _batch_to_dict(batch_obj, db)["status"]

    now_utc = utc_now()
    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=edited_by_id,
        user_name=edited_by,
        user_role=user_role,
        category="USER_OPERATION",
        action="BATCH_REVALIDATION",
        details=(
            f"Revalidated {len(scoped_records)} active record(s)"
            + (f" for batch {batch_id}" if batch_id else "")
            + f": {valid_records_cnt} valid, {invalid_records_cnt} invalid, {deleted_cnt} soft-deleted "
            f"(resolved={resolved_errors}, remaining={remaining_errors}, newly_detected={newly_detected_errors})."
        ),
        target_resource=batch_id or "Active Production Dataset",
        status="SUCCESS" if invalid_records_cnt == 0 and valid_records_cnt > 0 else "WARNING",
        action_result="Validated & Eligible for KPIs" if (invalid_records_cnt == 0 and valid_records_cnt > 0) else "Validation Errors Remaining",
        related_batch_id=batch_id,
        metadata_json=json.dumps({
            "batch_id": batch_id,
            "parent_batch_id": batch_obj.parent_batch_id if batch_obj else None,
            "correction_version": batch_obj.version if batch_obj else 1,
            "resolved_errors": resolved_errors,
            "remaining_errors": remaining_errors,
            "newly_detected_errors": newly_detected_errors,
            "valid_records": valid_records_cnt,
            "invalid_records": invalid_records_cnt,
            "deleted_records": deleted_cnt,
            "batch_status": batch_status,
            "validation_result": "Passed (Eligible for KPI)" if (invalid_records_cnt == 0 and valid_records_cnt > 0) else "Blocked (Errors Remain)",
        }),
    )
    db.add(audit)
    db.commit()

    critical_errors_cnt = sum(
        1
        for r in scoped_records
        for e in json.loads(r.validation_errors_json or "[]")
        if e.get("severity") == "critical"
    )
    warning_errors_cnt = sum(
        1
        for r in scoped_records
        for e in json.loads(r.validation_errors_json or "[]")
        if e.get("severity") == "warning"
    )

    return {
        "success": True,
        "batch_id": batch_id,
        "resolved_errors": resolved_errors,
        "remaining_errors": remaining_errors,
        "critical_errors_count": critical_errors_cnt,
        "warning_errors_count": warning_errors_cnt,
        "newly_detected_errors": newly_detected_errors,
        "total_records": total_records_cnt,
        "valid_records": valid_records_cnt,
        "invalid_records": invalid_records_cnt,
        "valid_percentage": valid_percentage,
        "error_percentage": error_percentage,
        "deleted_records": deleted_cnt,
        "batch_status": batch_status,
        "eligible_for_kpi": invalid_records_cnt == 0 and valid_records_cnt > 0,
    }


def resolve_validation_issue(
    db: Session,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Mark a validation issue resolved only after verifying live DB state passes (or confirming a warning)."""
    record_id = payload.get("record_id")
    row_index = payload.get("row_index")
    batch_id_filter = payload.get("batch_id")
    field = str(payload.get("field") or "").strip()
    code = str(payload.get("code") or "").strip()
    resolution_note = str(payload.get("resolution_note") or "").strip()
    actor_name = current_user.full_name
    actor_id = current_user.id
    user_role = current_user.role_title

    if not field or not code:
        raise HTTPException(status_code=400, detail="Both 'field' and 'code' are required to resolve a validation issue.")
    if not record_id and row_index is None:
        raise HTTPException(status_code=400, detail="record_id or row_index is required.")

    rec = None
    if record_id:
        rec = db.query(DBProductionRecord).filter(DBProductionRecord.id == str(record_id)).first()
    if not rec and row_index is not None:
        q = db.query(DBProductionRecord).filter(DBProductionRecord.row_index == int(row_index))
        if batch_id_filter:
            q = q.filter(DBProductionRecord.import_batch_id == str(batch_id_filter))
        rec = q.first()

    if not rec:
        raise HTTPException(status_code=404, detail="Target production record not found.")

    if getattr(rec, "is_deleted", False):
        _sync_validation_quarantine_log(db, [rec], resolved_by=actor_name, resolution_action="soft_deleted")
        db.commit()
        return {
            "success": True,
            "resolved": True,
            "status": "soft_deleted",
            "message": f"Record Row #{rec.row_index} is soft-deleted; issue is already resolved.",
        }

    # Re-check composite uniqueness against earlier rows in the same batch before confirming issue resolution.
    rules = get_current_rules(db)
    raw_dict = _record_to_raw_dict(rec)
    comp_key, has_comp_key = build_composite_key(raw_dict)
    duplicate_conflict: Optional[Tuple[int, str]] = None
    if rules.enforce_unique_shift_machine_stage and has_comp_key:
        peer_query = (
            db.query(DBProductionRecord)
            .filter(_active_records_filter())
            .filter(DBProductionRecord.id != rec.id)
        )
        if rec.import_batch_id:
            peer_query = peer_query.filter(DBProductionRecord.import_batch_id == rec.import_batch_id)
        else:
            peer_query = peer_query.filter(DBProductionRecord.import_batch_id.is_(None))
        for peer in peer_query.order_by(DBProductionRecord.row_index.asc()).all():
            p_key, p_has = build_composite_key(_record_to_raw_dict(peer))
            if p_has and p_key == comp_key and peer.row_index < rec.row_index:
                duplicate_conflict = (peer.row_index, peer.production_order_id)
                break

    single_eval = validate_single_raw_record(
        raw_dict,
        idx=rec.row_index,
        rules=rules,
        batch_id=rec.import_batch_id,
        duplicate_conflict=duplicate_conflict,
        record_id=rec.id,
    )
    live_match = next(
        (e for e in single_eval["errors"] if e.field == field and e.code == code),
        None,
    )

    _sync_validation_quarantine_log(db, [rec], resolved_by=actor_name)
    db.flush()

    # Block manual resolution if the underlying critical validation failure still reproduces on live values.
    if live_match is not None and live_match.severity == "critical":
        db.commit()
        raise HTTPException(
            status_code=400,
            detail=(
                f"Cannot mark issue as resolved: '{field}' ({_get_validation_rule_name(code, field)}) "
                f"still fails validation ({live_match.message}). Edit/correct the field or soft-delete this record first."
            ),
        )

    db_err = (
        db.query(DBValidationError)
        .filter(
            DBValidationError.record_id == rec.id,
            DBValidationError.field_name == field[:64],
            DBValidationError.error_code == code[:64],
        )
        .first()
    )
    now_utc = utc_now()
    # Non-critical warnings may be acknowledged directly; critical issues require passing re-validation above.
    is_warning = live_match is not None and live_match.severity == "warning"
    action_code = "VALIDATION_WARNING_VERIFIED" if is_warning else "VALIDATION_ISSUE_RESOLVED"
    action_label = "warning_verified" if is_warning else "verified_resolved"

    if db_err:
        db_err.is_resolved = True
        db_err.correction_status = "warning_verified" if is_warning else "manually_edited"
        db_err.resolved_by = actor_name[:128]
        db_err.resolved_at = now_utc
        db_err.resolution_action = action_label
        if resolution_note:
            db_err.corrected_value = resolution_note

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=actor_id,
        user_name=actor_name,
        user_role=user_role,
        category="USER_OPERATION",
        action=action_code,
        details=(
            f"Verified and resolved {code} on {field} for {rec.production_order_id or rec.id} "
            f"(Row #{rec.row_index})"
            + (f": {resolution_note}" if resolution_note else ".")
        ),
        target_resource=f"{rec.production_order_id or rec.id} (Row #{rec.row_index})",
        status="SUCCESS",
        action_result="Warning Verified" if is_warning else "Resolved (Validation Passed)",
        related_batch_id=rec.import_batch_id,
        metadata_json=json.dumps({
            "record_id": rec.id,
            "row_index": rec.row_index,
            "field": field,
            "code": code,
            "resolution_note": resolution_note,
            "action_label": action_label,
        }),
    )
    db.add(audit)
    db.commit()

    return {
        "success": True,
        "resolved": True,
        "status": action_label,
        "audit_event_id": audit.id,
        "message": (
            f"Warning on '{field}' verified and marked resolved."
            if is_warning
            else f"Verified '{field}' now passes validation and marked issue resolved."
        ),
    }


def release_batch_to_kpi(
    db: Session,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Enforce zero-error KPI eligibility rules and release a validated batch to KPI Calculation & Analysis."""
    batch_id = payload.get("batch_id")
    released_by = current_user.full_name
    released_by_id = current_user.id
    user_role = current_user.role_title

    rec_query = db.query(DBProductionRecord).filter(_active_records_filter())
    if batch_id:
        rec_query = rec_query.filter_by(import_batch_id=batch_id)
    active_recs = rec_query.all()

    invalid_cnt = len([r for r in active_recs if not r.is_valid])
    valid_cnt = len([r for r in active_recs if r.is_valid])

    # Zero-error quality gate: refuse KPI promotion if any active record in the batch remains invalid.
    if valid_cnt == 0 or invalid_cnt > 0:
        raise HTTPException(
            status_code=400,
            detail=(
                f"KPI release blocked: {invalid_cnt} quarantined record(s) still contain blocking validation errors "
                f"(valid={valid_cnt}). Resolve and revalidate all records first."
            ),
        )

    batch_obj = db.query(DBImportBatch).filter_by(id=batch_id).first() if batch_id else None
    if batch_obj:
        batch_obj.status = "validated"
        batch_obj.valid_rows = valid_cnt
        batch_obj.invalid_rows = 0

    now_utc = utc_now()
    # Promote this batch to the active dashboard dataset and finalize any pending dataset replacement marker.
    if batch_id:
        _set_single_active_batch(db, str(batch_id))
    _apply_deferred_replacement_if_ready(
        db,
        batch_id,
        actor_name=released_by,
        actor_id=released_by_id,
        user_role=user_role,
    )

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=released_by_id,
        user_name=released_by,
        user_role=user_role,
        category="USER_OPERATION",
        action="BATCH_RELEASED_TO_KPI",
        details=(
            f"Released validated dataset ({valid_cnt} verified records"
            + (f", batch {batch_id}" if batch_id else "")
            + ") to KPI Calculation & Analysis."
        ),
        target_resource=batch_id or "Validated Production Dataset",
        status="SUCCESS",
        action_result="Released to KPI Calculation & Analysis",
        related_batch_id=batch_id,
        metadata_json=json.dumps({
            "batch_id": batch_id,
            "parent_batch_id": batch_obj.parent_batch_id if batch_obj else None,
            "correction_version": batch_obj.version if batch_obj else 1,
            "valid_records": valid_cnt,
            "validation_result": "Released to KPI",
        }),
    )
    db.add(audit)
    db.commit()

    return {
        "success": True,
        "batch_id": batch_id,
        "valid_records": valid_cnt,
        "eligible_for_kpi": True,
        "audit_event_id": audit.id,
    }


def _log_corrected_export_audit(
    db: Session,
    batch_id: Optional[str],
    row_count: int,
    fmt_label: str,
    filename: str,
    exported_by: str,
    exported_by_id: str,
    user_role: str,
) -> None:
    """Record a CORRECTED_FILE_EXPORT audit trail entry whenever clean CSV/XLSX data is exported."""
    now_utc = utc_now()
    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=_trunc_str(exported_by_id, 50, "USR-PM-01"),
        user_name=_trunc_str(exported_by, 100, "Production Manager"),
        user_role=_trunc_str(user_role, 100, "Production Manager"),
        category="USER_OPERATION",
        action="CORRECTED_FILE_EXPORT",
        details=(
            f"Exported {row_count} validated production record(s) to {fmt_label} ({filename})"
            + (f" for batch {batch_id}" if batch_id else "")
        ),
        target_resource=_trunc_str(filename, 100, "Export"),
        status="SUCCESS",
        action_result=_trunc_str(f"Exported {fmt_label} ({row_count} rows)", 100),
        related_batch_id=_trunc_opt_str(batch_id, 100),
        metadata_json=json.dumps({
            "batch_id": batch_id,
            "format": fmt_label,
            "exported_rows": row_count,
            "filename": filename,
        }),
    )
    db.add(audit)
    db.commit()


def _validated_export_records(
    db: Session,
    batch_id: Optional[str],
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> List[DBProductionRecord]:
    """Query strictly validated, non-deleted records for export, raising HTTP 409 if any critical errors remain."""
    # Verify that the targeted scope exists and contains zero un-remediated validation errors.
    validate_date_range(start_date, end_date)
    mode, resolved_ids = resolve_dataset_scope(db, batch_id)
    if mode == "none":
        raise HTTPException(status_code=409, detail="No active dataset is selected for export.")

    records = (
        db.query(DBProductionRecord)
        .filter(_active_records_filter())
        .order_by(DBProductionRecord.row_index.asc())
    )
    records = apply_record_batch_scope(records, db, batch_id)
    effective_bid = resolved_ids[0] if mode in {"single", "active"} and resolved_ids else None
    if mode in {"all", "legacy_unbatched"} or not effective_bid:
        records = records.filter(_kpi_eligible_record_filter(db))
    else:
        batch = db.query(DBImportBatch).filter_by(id=effective_bid).first()
        if batch and (
            batch.status != "validated"
            or int(batch.invalid_rows or 0) != 0
            or int(batch.valid_rows or 0) <= 0
        ):
            raise HTTPException(
                status_code=409,
                detail="The selected batch is not fully validated and is not eligible for production export.",
            )
    if start_date:
        records = records.filter(DBProductionRecord.log_date >= start_date.isoformat())
    if end_date:
        records = records.filter(DBProductionRecord.log_date <= end_date.isoformat())
    selected_records = records.all()
    if not selected_records:
        raise HTTPException(status_code=409, detail="No active records are available for this export.")
    if any(not record.is_valid for record in selected_records):
        raise HTTPException(
            status_code=409,
            detail="Resolve all critical validation errors before exporting the error-free report.",
        )
    return selected_records


def _export_columns(batch_id: Optional[str], records: List[DBProductionRecord]) -> List[str]:
    """Resolve exact output headers matching the original uploaded spreadsheet (or raw JSON fallback)."""
    # Prefer headers directly from the preserved uploaded source file so round-trip ERP re-imports work cleanly.
    original_file = _find_original_upload_file(batch_id) if batch_id else None
    if original_file and original_file.exists():
        try:
            columns, _ = _inspect_upload_headers(original_file.read_bytes(), original_file.suffix.lower())
            if columns:
                return columns
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Could not read the original ERP column structure: {exc}")

    # Fall back to the raw JSON keys captured during import if the original file is absent on disk.
    if records and records[0].raw_record_json:
        raw_record = json.loads(records[0].raw_record_json)
        if isinstance(raw_record, dict):
            base_cols = [field for field in RAW_ERP_FIELDS if field in raw_record]
            extra_cols = [
                k
                for k in raw_record.keys()
                if k not in RAW_ERP_FIELDS
                and not str(k).startswith("_")
                and k not in {"manually_edited", "edit_note"}
            ]
            return base_cols + extra_cols
    return list(RAW_ERP_FIELDS)


def _raw_export_values(record: DBProductionRecord, columns: List[str]) -> List[Any]:
    """Order corrected and untouched cell values to match the resolved export column list."""
    raw_record = json.loads(record.raw_record_json) if record.raw_record_json else {}
    if not isinstance(raw_record, dict):
        raw_record = {}
    col_map = raw_record.get("_column_mapping") if isinstance(raw_record.get("_column_mapping"), dict) else {}
    out: List[Any] = []
    for column in columns:
        col_key = str(column)
        canon = col_map.get(col_key) or col_map.get(col_key.strip()) or canonicalize_erp_column_name(col_key)
        if canon and canon in RAW_ERP_FIELDS:
            if canon in raw_record and raw_record.get(canon) is not None:
                out.append(raw_record.get(canon))
            elif col_key in raw_record and raw_record.get(col_key) is not None:
                out.append(raw_record.get(col_key))
            else:
                out.append(getattr(record, canon, None))
        else:
            if col_key in raw_record:
                out.append(raw_record.get(col_key))
            else:
                trimmed = col_key.strip()
                out.append(raw_record.get(trimmed))
    return out


def export_clean_xlsx_bytes(
    db: Session,
    current_user: DBUser,
    batch_id: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Tuple[bytes, str]:
    """Build strictly validated/corrected non-deleted records as an .xlsx workbook and log audit event."""
    records = _validated_export_records(db, batch_id, start_date, end_date)
    columns = _export_columns(batch_id, records)

    # Neutralize Excel formula prefixes (`=`, `+`, `-`, `@`) on every header and cell during serialization.
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Validated_Production_Data"
    ws.append([sanitize_spreadsheet_cell(col) for col in columns])
    for r in records:
        ws.append([sanitize_spreadsheet_cell(val) for val in _raw_export_values(r, columns)])

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    date_stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    fname = f"EuroBangla_Validated_Production_{batch_id or date_stamp}.xlsx"
    _log_corrected_export_audit(
        db,
        batch_id,
        len(records),
        "XLSX",
        fname,
        current_user.full_name,
        current_user.id,
        current_user.role_title,
    )
    return buf.getvalue(), fname


def export_clean_csv_text(
    db: Session,
    current_user: DBUser,
    batch_id: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Tuple[str, str]:
    """Build strictly validated, non-deleted production records as clean CSV text and log audit event."""
    records = _validated_export_records(db, batch_id, start_date, end_date)
    columns = _export_columns(batch_id, records)
    output = io.StringIO()
    writer = csv.writer(output)
    # Apply CSV formula-injection escaping on headers and rows to protect Excel desktop users.
    writer.writerow([sanitize_spreadsheet_cell(col) for col in columns])
    for r in records:
        writer.writerow([sanitize_spreadsheet_cell(val) for val in _raw_export_values(r, columns)])
    fname = f"EuroBangla_Clean_Production_{batch_id or 'Export'}.csv"
    _log_corrected_export_audit(
        db,
        batch_id,
        len(records),
        "CSV",
        fname,
        current_user.full_name,
        current_user.id,
        current_user.role_title,
    )
    return output.getvalue(), fname
