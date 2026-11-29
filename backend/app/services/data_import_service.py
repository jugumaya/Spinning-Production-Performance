"""Data Import staging, validation ingestion, batch lifecycle, activation, deletion, and benchmark reset service.

Architectural Role (Service Layer — Data Import & Batch Lifecycle):
- Invoked by `api/data_import.py`.
- Preserves raw uploaded files on disk via `utils/upload_storage.py`, parses spreadsheets via
  `utils/spreadsheet_parser.py`, executes Tier 1/2 validation (`services/validation_service.py`),
  and manages batch scope activation, deletion, resumption, and benchmark resets in PostgreSQL.
"""

import csv
import io
import json
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, Optional, Tuple

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.models import (
    DBAppNotification,
    DBAuditEvent,
    DBImportBatch,
    DBMaintenanceIncident,
    DBPerformanceException,
    DBProductionRecord,
    DBUser,
    DBValidationError,
)
from backend.app.services.kpi_service import compute_aggregates_from_records
from backend.app.services.production_service import (
    _batch_to_dict,
    _collect_record_validation_errors,
    _extract_raw_erp_dict,
    _get_validation_rule_name,
    _has_other_active_validated_batch,
    _preserve_raw_record_dict,
    _record_failed_batch,
    _serialize_production_record,
    _set_single_active_batch,
    _sync_scoped_exceptions,
    _sync_validation_quarantine_log,
    _trunc_opt_str,
    _trunc_str,
    get_current_rules,
    sync_maintenance_from_production,
)
from backend.app.services.validation_service import (
    EXPECTED_EXPORT_COLUMNS,
    OPTIONAL_EXPORT_FIELDS,
    REQUIRED_EXPORT_FIELDS,
    apply_column_mapping_to_records,
    canonicalize_erp_record,
    evaluate_raw_records,
    validate_file_headers,
)
from backend.app.utils.constants import INITIAL_RAW_BENCHMARK, VALIDATION_TEST_SAMPLE_RECORDS
from backend.app.utils.dataset_scope import resolve_dataset_scope
from backend.app.utils.date_range import validate_date_range
from backend.app.utils.datetime_utils import as_utc_datetime, utc_now
from backend.app.utils.spreadsheet_parser import (
    _clean_dataframe_records,
    _inspect_upload_headers,
    _read_upload_dataframe,
)
from backend.app.utils.upload_storage import (
    ALLOWED_UPLOAD_EXTENSIONS,
    MAX_UPLOAD_SIZE_BYTES,
    _find_original_upload_file,
    _save_original_upload_file,
)


def get_import_specification() -> Dict[str, Any]:
    """Authoritative ERP export schema directly reflecting backend Pydantic & validation rules."""
    return {
        "supported_formats": ["csv", "xls", "xlsx"],
        "max_file_size_mb": 20,
        "max_file_size_bytes": MAX_UPLOAD_SIZE_BYTES,
        "required_fields": REQUIRED_EXPORT_FIELDS,
        "optional_fields": OPTIONAL_EXPORT_FIELDS,
        "expected_columns_in_order": EXPECTED_EXPORT_COLUMNS,
        "column_order_required": False,
        "additional_columns_allowed": True,
        "header_match_ignores_case_and_surrounding_whitespace": True,
        "xlsx_expected_erp_data_sheet_count": 1,
        "xlsx_allows_ancillary_worksheets": True,
        "validation_rules": [
            "Missing required columns (Tier 1 structural header verification)",
            "ERP headers match case-insensitively after trimming surrounding whitespace; additional columns and column reordering are allowed",
            "Missing required cell values (production_order_id, log_date, stage_name, machine_id, shift_name, output_qty_kg, target_qty_kg, input_qty_kg)",
            "Incorrect date formats (log_date must strictly follow YYYY-MM-DD)",
            "Invalid data types (output_qty_kg, target_qty_kg, input_qty_kg, downtime_mins must be numeric)",
            "Machine IDs must not be empty or placeholder values; supplied downtime_mins must be a whole number",
            "Non-positive planned target (target_qty_kg > 0) and negative quantities (output_qty_kg >= 0, input_qty_kg >= 0)",
            "Optional downtime_mins must be non-negative when supplied",
            "Stage Name must be Blow Room, Carding, Drawing, Simplex, Ring Spinning, or Winding; Shift Name must be Shift A (Morning Shift), Shift B (Evening Shift), or Shift C (Night Shift) (ERP codes: Shift A, Shift B, Shift C)",
            "Duplicate records (unique composite key: log_date + machine_id + shift_name + stage_name)",
            "Physical mass-balance verification (output_qty_kg <= input_qty_kg when flag_negative_wastage is enabled)",
        ],
    }


def build_import_template_csv() -> str:
    """Generate a header-only CSV template aligned with ERP required/optional columns."""
    output = io.StringIO()
    writer = csv.writer(output)
    headers = [f["field"] for f in REQUIRED_EXPORT_FIELDS] + [f["field"] for f in OPTIONAL_EXPORT_FIELDS]
    writer.writerow(headers)
    return output.getvalue()


def stage_uploaded_file_bytes(
    db: Session,
    current_user: DBUser,
    raw_filename: Optional[str],
    contents: bytes,
) -> Dict[str, Any]:
    """Step 1 of Data Import: Stage and parse .csv/.xls/.xlsx (<=20 MB) without touching active KPIs."""
    filename = (raw_filename or "").strip() or "uploaded_file.csv"
    uploaded_by = current_user.full_name
    uploaded_by_id = current_user.id
    user_role = current_user.role_title
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""

    if ext not in ALLOWED_UPLOAD_EXTENSIONS:
        _record_failed_batch(
            db, filename, uploaded_by, uploaded_by_id, user_role,
            f"Unsupported file format '{ext or 'unknown'}'. Allowed formats: .csv, .xls, .xlsx",
        )
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext or 'unknown'}'. Only .csv, .xls, and .xlsx files are allowed.",
        )

    file_size_bytes = len(contents)

    if file_size_bytes == 0:
        _record_failed_batch(
            db, filename, uploaded_by, uploaded_by_id, user_role,
            "Uploaded file is empty (0 bytes).",
        )
        raise HTTPException(status_code=400, detail="Uploaded file is empty (0 bytes).")

    if file_size_bytes > MAX_UPLOAD_SIZE_BYTES:
        _record_failed_batch(
            db, filename, uploaded_by, uploaded_by_id, user_role,
            "File exceeds maximum 20 MB limit.",
        )
        raise HTTPException(
            status_code=400,
            detail="File exceeds the 20 MB maximum size limit.",
        )

    try:
        df = _read_upload_dataframe(contents, ext)
    except ImportError as e:
        _record_failed_batch(
            db, filename, uploaded_by, uploaded_by_id, user_role,
            f"Excel parser dependency error for {ext} file: {str(e)}",
        )
        raise HTTPException(status_code=500, detail=f"Excel parser dependency error for {ext}: {str(e)}")
    except Exception as e:
        _record_failed_batch(
            db, filename, uploaded_by, uploaded_by_id, user_role,
            f"Corrupted or unreadable {ext} file: {str(e)}",
        )
        raise HTTPException(status_code=400, detail=f"Failed to parse {ext} file: {str(e)}")

    if df.empty or len(df.index) == 0:
        _record_failed_batch(
            db, filename, uploaded_by, uploaded_by_id, user_role,
            "File contains headers only or 0 production rows.",
        )
        raise HTTPException(status_code=400, detail="The uploaded file contains 0 production records.")

    found_columns, raw_records = _clean_dataframe_records(df)
    _ = found_columns
    if not raw_records:
        _record_failed_batch(
            db, filename, uploaded_by, uploaded_by_id, user_role,
            "File contains headers or blank formatted rows only (0 non-empty production records).",
        )
        raise HTTPException(status_code=400, detail="The uploaded file contains 0 production records.")

    _, format_report = _inspect_upload_headers(contents, ext)

    staged_batch_id = f"BATCH-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    now_utc = utc_now()
    _save_original_upload_file(staged_batch_id, filename, contents)

    staged_batch = DBImportBatch(
        id=staged_batch_id,
        filename=_trunc_str(filename, 255, "uploaded_file.csv"),
        upload_date=now_utc,
        uploaded_by=_trunc_str(uploaded_by, 100, "Production Manager"),
        uploaded_by_id=_trunc_opt_str(uploaded_by_id, 50),
        user_role=_trunc_opt_str(user_role, 100),
        total_rows=len(raw_records),
        valid_rows=0,
        invalid_rows=0,
        exceptions_detected=0,
        status="uploaded",
        parent_batch_id=None,
        version=1,
        correction_cycle=0,
        is_corrected_batch=False,
        is_active_scope=False,
    )
    staged_audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=_trunc_str(uploaded_by_id, 50, "USR-PM-01"),
        user_name=_trunc_str(uploaded_by, 100, "Production Manager"),
        user_role=_trunc_str(user_role, 100, "Production Manager"),
        category="FILE_UPLOAD",
        action="FILE_UPLOAD_STAGED",
        details=f"Staged original ERP export {filename} ({len(raw_records)} rows, {file_size_bytes} bytes) awaiting structural validation.",
        target_resource=_trunc_str(staged_batch_id, 100),
        status="SUCCESS",
        action_result="Staged (Awaiting Structural Validation)",
        related_batch_id=staged_batch_id,
    )
    db.add(staged_batch)
    db.flush()
    db.add(staged_audit)
    db.commit()

    return {
        "success": True,
        "staged": True,
        "staged_batch_id": staged_batch_id,
        "filename": filename,
        "file_size_bytes": file_size_bytes,
        "total_rows": len(raw_records),
        "found_columns": format_report["found_columns"],
        "missing_columns": format_report["missing_columns"],
        "format_report": format_report,
        "preview_rows": raw_records[:5],
        "records": raw_records,
    }


def process_upload_records(
    db: Session,
    current_user: DBUser,
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    """Run Tier 1 & Tier 2 validation on staged records and commit active or quarantined rows transactionally."""
    filename = payload.get("filename", "Imported_Production_File.csv")
    raw_records = payload.get("records", [])
    append_mode = bool(payload.get("append", False))
    uploaded_by = current_user.full_name
    uploaded_by_id = current_user.id
    user_role = current_user.role_title
    parent_batch_id = payload.get("parent_batch_id")
    version = int(payload.get("version", 1))
    correction_cycle = int(payload.get("correction_cycle", 0))
    is_corrected = bool(payload.get("is_corrected_batch", False))
    file_columns = payload.get("file_columns")
    column_mapping = payload.get("column_mapping")
    if not isinstance(column_mapping, dict):
        column_mapping = None
    staged_batch_id = payload.get("staged_batch_id")
    batch_id_prefix = payload.get("batch_id_prefix", "BATCH")
    can_promote_to_production = (current_user.role or "").strip().lower() in {
        "admin",
        "production_manager",
    }

    if not can_promote_to_production and not staged_batch_id:
        raise HTTPException(
            status_code=403,
            detail="Only a staged import can be validated by this account. Production promotion requires a Production Manager or Admin.",
        )

    if parent_batch_id and not db.query(DBImportBatch.id).filter_by(id=parent_batch_id).first():
        raise HTTPException(status_code=404, detail="Parent import batch not found")

    if not raw_records:
        failed_batch_id = _record_failed_batch(
            db, filename, uploaded_by, uploaded_by_id, user_role,
            "payload contained 0 production records.",
            batch_prefix=batch_id_prefix,
        )
        raise HTTPException(
            status_code=400,
            detail=f"No production records provided in upload payload (Batch {failed_batch_id} logged as Failed).",
        )

    if staged_batch_id:
        staged_batch = db.query(DBImportBatch).filter_by(id=staged_batch_id).first()
        original_file = _find_original_upload_file(staged_batch_id)
        if not staged_batch or staged_batch.status != "uploaded" or not original_file:
            raise HTTPException(status_code=409, detail="The staged source file is unavailable or no longer eligible for validation.")
        try:
            source_columns, source_report = _inspect_upload_headers(
                original_file.read_bytes(), original_file.suffix.lower(), column_mapping=column_mapping
            )
        except Exception:
            raise HTTPException(status_code=422, detail="The staged source file could not be re-read for ERP format verification.")
        if not source_report["is_erp_format_match"]:
            raise HTTPException(
                status_code=422,
                detail={
                    "message": "ERP export format mismatch. Correct the original file and upload it again.",
                    "format_report": source_report,
                },
            )
        normalized_supplied_cols = [
            str(c).strip()
            for c in (file_columns or [])
            if str(c).strip() and not str(c).strip().startswith("Unnamed:")
        ]
        normalized_source_cols = [str(c).strip() for c in source_columns if str(c).strip()]
        if not normalized_supplied_cols or (
            normalized_supplied_cols != normalized_source_cols
            and [str(c).strip() for c in (file_columns or []) if str(c).strip()] != normalized_source_cols
        ):
            raise HTTPException(
                status_code=422,
                detail="Uploaded record headers do not match the preserved source file headers.",
            )

    inferred_columns = list(file_columns) if isinstance(file_columns, list) and len(file_columns) > 0 else list(raw_records[0].keys())
    header_check = validate_file_headers(inferred_columns, column_mapping=column_mapping)
    if not header_check["is_erp_format_match"]:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "ERP export format mismatch. Add the missing required ERP columns and remove duplicate ERP headers before processing.",
                "format_report": header_check,
            },
        )
    missing_columns = header_check["missing_columns"]

    rules = get_current_rules(db)

    existing_staged_batch = None
    if staged_batch_id:
        existing_staged_batch = db.query(DBImportBatch).filter(DBImportBatch.id == staged_batch_id).first()

    upload_ts = utc_now()
    staged_status = getattr(existing_staged_batch, "status", None)
    if existing_staged_batch is not None and staged_status == "uploaded":
        new_batch_id = existing_staged_batch.id
        batch = existing_staged_batch
    else:
        new_batch_id = f"{batch_id_prefix}-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
        batch = DBImportBatch(
            id=new_batch_id,
            filename=_trunc_str(filename, 255, "Imported_Production_File.csv"),
            upload_date=upload_ts,
            uploaded_by=_trunc_str(uploaded_by, 100, "Production Manager"),
            uploaded_by_id=_trunc_opt_str(uploaded_by_id, 50),
            user_role=_trunc_opt_str(user_role, 100),
            total_rows=len(raw_records),
            valid_rows=0,
            invalid_rows=0,
            exceptions_detected=0,
            status="uploaded",
            parent_batch_id=_trunc_opt_str(parent_batch_id, 100),
            version=version,
            correction_cycle=correction_cycle,
            is_corrected_batch=is_corrected,
            is_active_scope=False,
        )
        db.add(batch)
        db.flush()

    is_sandbox_batch = new_batch_id.startswith("BATCH-TEST-")

    mapped_raw_records = apply_column_mapping_to_records(raw_records, column_mapping) if column_mapping else raw_records
    new_batch_records = []
    for row_index, row in enumerate(mapped_raw_records, start=1):
        if not isinstance(row, dict):
            raise HTTPException(status_code=422, detail=f"Record {row_index} must be an object.")
        new_row = canonicalize_erp_record(dict(row))
        new_row["_record_id"] = f"REC-{new_batch_id}-{row_index:04d}"
        new_row["_source_row_index"] = row_index - 1
        if column_mapping:
            new_row["_column_mapping"] = column_mapping
        new_batch_records.append(new_row)

    # Evaluate staged records once under Tier 1/2 rules before resolving replacement/activation scope.
    batch_evaluated = evaluate_raw_records(new_batch_records, rules, batch_id=new_batch_id)
    batch_valid_cnt = len([r for r in batch_evaluated["records"] if r.is_valid])
    batch_invalid_cnt = len(batch_evaluated["records"]) - batch_valid_cnt
    batch_validation_errors_count = len(batch_evaluated["errors"])

    has_existing_active_validated = _has_other_active_validated_batch(db, exclude_batch_id=new_batch_id)
    replacement_pending_validation = (
        not is_sandbox_batch
        and has_existing_active_validated
        and (batch_invalid_cnt > 0 or not can_promote_to_production)
    )
    if not is_sandbox_batch and not replacement_pending_validation:
        _set_single_active_batch(db, new_batch_id)

    records_to_persist = batch_evaluated["records"]
    new_record_ids = [record.id for record in records_to_persist]
    new_record_id_set = set(new_record_ids)

    for offset, r in enumerate(records_to_persist):
        source_batch_id = new_batch_id
        r.import_batch_id = source_batch_id

        serialized_row_errs = []
        for e in r.validation_errors:
            d = e.dict() if hasattr(e, "dict") else e.model_dump()
            d["row_index"] = r.row_index
            d["row_number"] = r.row_index + 2
            d["validation_status"] = "warning" if e.severity == "warning" else "invalid"
            d["record_id"] = r.id
            d["import_batch_id"] = source_batch_id
            serialized_row_errs.append(d)

        record_values = {
            "import_batch_id": source_batch_id,
            "row_index": r.row_index,
            "production_order_id": _trunc_str(r.production_order_id, 50, "UNKNOWN"),
            "log_date": _trunc_str(r.log_date, 20, "1970-01-01"),
            "stage_name": _trunc_str(r.stage_name, 50, "Unknown Stage"),
            "machine_id": _trunc_str(r.machine_id, 50, "UNKNOWN"),
            "shift_name": _trunc_str(r.shift_name, 50, "Unknown Shift"),
            "output_qty_kg": r.output_qty_kg,
            "target_qty_kg": r.target_qty_kg,
            "input_qty_kg": r.input_qty_kg,
            "downtime_mins": r.downtime_mins,
            "batch_no": _trunc_str(r.batch_no, 50, "BATCH-STD"),
            "operator_name": _trunc_str(r.operator_name, 100, "Unassigned"),
            "yarn_count": _trunc_str(r.yarn_count, 50, "30s Ne Combed"),
            "target_achievement_pct": r.target_achievement_pct,
            "wastage_qty_kg": r.wastage_qty_kg,
            "wastage_pct": r.wastage_pct,
            "efficiency_pct": r.efficiency_pct,
            "is_valid": r.is_valid,
            "validation_errors_json": json.dumps(serialized_row_errs),
            "raw_record_json": json.dumps(_preserve_raw_record_dict(new_batch_records[offset], column_mapping=column_mapping)),
            "manually_edited": r.manually_edited,
            "edit_note": r.edit_note,
        }
        db.add(DBProductionRecord(id=r.id, is_deleted=False, **record_values))

    db.flush()

    persisted_new_records = (
        db.query(DBProductionRecord)
        .filter(DBProductionRecord.id.in_(new_record_ids))
        .all()
        if new_record_ids else []
    )
    _sync_validation_quarantine_log(db, persisted_new_records, resolved_by=uploaded_by)

    evaluated_record_ids = new_record_ids
    evaluated_batch_exceptions = [
        exception for exception in batch_evaluated["exceptions"]
        if exception.record_id in new_record_id_set
    ]
    existing_exception_keys = {
        (exception.record_id, exception.triggering_rule)
        for exception in (
            db.query(DBPerformanceException)
            .filter(DBPerformanceException.record_id.in_(evaluated_record_ids))
            .all()
            if evaluated_record_ids else []
        )
    }
    persisted_exception_ids = _sync_scoped_exceptions(
        db,
        evaluated_batch_exceptions,
        scope_record_ids=evaluated_record_ids,
    )
    if not is_sandbox_batch and can_promote_to_production:
        for ex in evaluated_batch_exceptions:
            key = (ex.record_id, ex.triggering_rule)
            if key in existing_exception_keys:
                continue
            notif = DBAppNotification(
                id=f"NOTIF-EX-{uuid.uuid4().hex[:6].upper()}",
                category="PRODUCTION_EXCEPTION",
                severity=ex.severity,
                title=f"{'CRITICAL ALERT' if ex.severity == 'critical' else 'WARNING'}: {ex.title}",
                description=ex.description,
                related_record_id=persisted_exception_ids.get(key),
                related_module="exceptions",
                created_at=utc_now(),
                read_status="unread",
                recipient_role="Production Managers",
                acknowledged=False,
                metadata_json=json.dumps({
                    "machine_id": ex.machine_id,
                    "stage_name": ex.stage_name,
                    "shift_name": ex.shift_name,
                    "actual_value": ex.actual_value,
                    "threshold_value": ex.threshold_value,
                }),
            )
            db.add(notif)

    batch_status = "validated" if (batch_invalid_cnt == 0 and len(missing_columns) == 0) else "validation_required"
    if not can_promote_to_production and batch_invalid_cnt == 0:
        batch_status = "validation_required"

    batch.total_rows = len(raw_records)
    batch.valid_rows = batch_valid_cnt
    batch.invalid_rows = batch_invalid_cnt
    batch.exceptions_detected = len(batch_evaluated["exceptions"])
    batch.status = batch_status
    batch.parent_batch_id = _trunc_opt_str(parent_batch_id, 100)
    batch.version = version
    batch.correction_cycle = correction_cycle
    batch.is_corrected_batch = is_corrected

    db.flush()

    audit_action = "LINKED_BATCH_REUPLOAD" if is_corrected else "IMPORT_PRODUCTION_BATCH"
    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=upload_ts,
        user_id=_trunc_str(uploaded_by_id, 50, "USR-PM-01"),
        user_name=_trunc_str(uploaded_by, 100, "Production Manager"),
        user_role=_trunc_str(user_role, 100, "Production Manager"),
        category="FILE_UPLOAD",
        action=audit_action,
        details=(
            f"Validated {filename} ({'sandbox' if is_sandbox_batch else ('append' if append_mode else 'replace')}): "
            f"{batch_valid_cnt} valid, {batch_invalid_cnt} quarantined, "
            f"{len(batch_evaluated['exceptions'])} exceptions detected"
            + (f" | Parent batch: {parent_batch_id} (v{version}, cycle {correction_cycle})" if parent_batch_id else "")
            + (f" | Missing columns: {', '.join(missing_columns)}" if missing_columns else "")
        ),
        target_resource=new_batch_id,
        status="SUCCESS" if batch_status == "validated" else "WARNING",
        action_result="Validated" if batch_status == "validated" else "Validation Required",
        related_batch_id=new_batch_id,
    )
    db.add(audit)
    if replacement_pending_validation:
        db.add(DBAuditEvent(
            id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
            timestamp=upload_ts,
            user_id=uploaded_by_id,
            user_name=uploaded_by,
            user_role=user_role,
            category="USER_OPERATION",
            action="ACTIVE_DATASET_REPLACEMENT_DEFERRED",
            details=(
                f"Deferred replacement of the active dataset for batch {new_batch_id} "
                "until all records pass validation. Existing active records remain available."
            ),
            target_resource=new_batch_id,
            status="WARNING",
            action_result="Pending Validation",
            related_batch_id=new_batch_id,
        ))
    db.flush()
    if not is_sandbox_batch:
        sync_maintenance_from_production(db)
    db.commit()

    agg = compute_aggregates_from_records(batch_evaluated["records"])
    return {
        "success": True,
        "batch": _batch_to_dict(batch, db),
        "missing_columns": missing_columns,
        "processedSummary": {
            "totalRows": len(raw_records),
            "validRecords": batch_valid_cnt,
            "invalidRecords": batch_invalid_cnt,
            "validPercentage": round(batch_valid_cnt / len(raw_records) * 100, 2) if raw_records else 0.0,
            "errorPercentage": round(batch_invalid_cnt / len(raw_records) * 100, 2) if raw_records else 0.0,
            "validationErrorsCount": batch_validation_errors_count,
            "exceptionsCount": len(batch_evaluated["exceptions"]),
            "aggregates": agg["aggregates"],
        },
        "records": [r.dict() if hasattr(r, "dict") else r.model_dump() for r in batch_evaluated["records"]],
        "errors": [
            {
                **(e.model_dump() if hasattr(e, "model_dump") else e.dict()),
                "row_number": e.row_index + 2,
                "column_name": e.column_name or e.field,
                "error_type": e.error_type or e.code,
                "rule_name": _get_validation_rule_name(e.code, e.field),
                "error_description": e.error_description or e.message,
                "invalid_value": e.original_value if e.original_value not in (None, "") else "(empty)",
                "validation_status": "warning" if e.severity == "warning" else "invalid",
            }
            for e in batch_evaluated["errors"]
        ],
        "exceptions": [e.dict() if hasattr(e, "dict") else e.model_dump() for e in batch_evaluated["exceptions"]],
        "aggregates": agg["aggregates"],
    }


def execute_import_test_action(
    db: Session,
    current_user: DBUser,
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    """Execute one of the three backend QA sandbox testing options, isolated via BATCH-TEST-* prefix."""
    if not settings.ENABLE_QA_IMPORT_TESTS:
        raise HTTPException(status_code=404, detail="QA import test actions are disabled.")

    action = str(payload.get("action", "")).strip().lower()

    if action == "sample_run":
        return process_upload_records(db, current_user, {
            "filename": "EuroBangla_Clean_Production_Benchmark.csv",
            "records": INITIAL_RAW_BENCHMARK,
            "file_columns": list(INITIAL_RAW_BENCHMARK[0].keys()),
            "append": False,
            "batch_id_prefix": "BATCH-TEST",
        })

    if action == "test_errors":
        return process_upload_records(db, current_user, {
            "filename": "EuroBangla_Validation_Test_Sample.csv",
            "records": VALIDATION_TEST_SAMPLE_RECORDS,
            "file_columns": list(VALIDATION_TEST_SAMPLE_RECORDS[0].keys()),
            "append": False,
            "batch_id_prefix": "BATCH-TEST",
        })

    if action == "failed_upload":
        return process_upload_records(db, current_user, {
            "filename": "Corrupted_Spinning_Batch_Error.csv",
            "records": [],
            "append": False,
            "batch_id_prefix": "BATCH-TEST",
        })

    raise HTTPException(status_code=400, detail="Unsupported test action. Expected 'sample_run', 'test_errors', or 'failed_upload'.")


def list_imports(
    db: Session,
    include_sandbox: bool = False,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> list[Dict[str, Any]]:
    """List import batch history ordered newest-first, hiding QA sandbox batches unless requested or enabled."""
    validate_date_range(start_date, end_date)
    query = db.query(DBImportBatch)
    if not include_sandbox and not settings.ENABLE_QA_IMPORT_TESTS:
        query = query.filter(~DBImportBatch.id.like("BATCH-TEST-%"))
    query = query.order_by(DBImportBatch.upload_date.desc())
    if start_date:
        query = query.filter(DBImportBatch.upload_date >= datetime.combine(start_date, time.min, tzinfo=timezone.utc))
    if end_date:
        query = query.filter(DBImportBatch.upload_date < datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=timezone.utc))
    batches = query.all()
    mode, active_ids = resolve_dataset_scope(db, None)
    active_bid = active_ids[0] if mode == "active" and active_ids else None
    return [_batch_to_dict(b, db, active_batch_id=active_bid) for b in batches]


def get_original_batch_file(db: Session, batch_id: str) -> Tuple[bytes, str, str]:
    """Read the untouched original CSV/Excel file preserved on disk when the batch was staged."""
    b = db.query(DBImportBatch).filter_by(id=batch_id).first()
    if not b:
        raise HTTPException(status_code=404, detail=f"Import batch '{batch_id}' not found")
    file_path = _find_original_upload_file(batch_id)
    if not file_path or not file_path.exists():
        raise HTTPException(status_code=404, detail=f"Original raw file for batch '{batch_id}' was not uploaded from disk.")
    media_type = (
        "application/vnd.ms-excel"
        if file_path.suffix.lower() == ".xls"
        else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        if file_path.suffix.lower() == ".xlsx"
        else "text/csv"
    )
    return file_path.read_bytes(), media_type, str(b.filename)


def activate_dataset(db: Session, batch_id: str, current_user: DBUser) -> Dict[str, Any]:
    """Switch the shared Active Dataset pointer to an already-uploaded production batch and log an audit event."""
    b = db.query(DBImportBatch).filter_by(id=batch_id).first()
    if not b:
        raise HTTPException(status_code=404, detail=f"Import batch '{batch_id}' not found.")
    if batch_id.startswith("BATCH-TEST-"):
        raise HTTPException(status_code=400, detail="QA sandbox batches cannot be activated as production datasets.")
    if b.status == "failed":
        raise HTTPException(status_code=409, detail="Failed uploads cannot be activated as an active dataset.")
    if b.status == "uploaded":
        raise HTTPException(status_code=409, detail="Staged file must be validated before it can be activated.")

    _set_single_active_batch(db, batch_id)
    now_utc = utc_now()
    db.add(DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=current_user.id,
        user_name=current_user.full_name,
        user_role=current_user.role_title,
        category="USER_OPERATION",
        action="ACTIVE_DATASET_SWITCHED",
        details=f"Switched active production dataset context to {b.filename} ({batch_id}).",
        target_resource=batch_id,
        status="SUCCESS",
        action_result="Active Dataset Switched",
        related_batch_id=batch_id,
    ))
    db.commit()
    return {
        "success": True,
        "active_batch_id": batch_id,
        "batch": _batch_to_dict(b, db, active_batch_id=batch_id),
    }


def deactivate_active_dataset(db: Session, current_user: DBUser) -> Dict[str, Any]:
    """Clear the active dataset flag on all production batches so dashboards show a clean empty state without deleting data."""
    (
        db.query(DBImportBatch)
        .filter(~DBImportBatch.id.like("BATCH-TEST-%"))
        .update({"is_active_scope": False}, synchronize_session="fetch")
    )
    now_utc = utc_now()
    db.add(DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=current_user.id,
        user_name=current_user.full_name,
        user_role=current_user.role_title,
        category="USER_OPERATION",
        action="ACTIVE_DATASET_DEACTIVATED",
        details="Cleared active dataset selection; views switched to empty dataset context.",
        target_resource="Dataset Context",
        status="SUCCESS",
        action_result="Cleared Active Dataset",
    ))
    db.commit()
    return {"success": True, "active_batch_id": None}


def delete_dataset_batch(db: Session, batch_id: str, current_user: DBUser) -> Dict[str, Any]:
    """Permanently delete a batch, its records, exceptions, quarantine errors, derived maintenance logs, and stored file."""
    b = db.query(DBImportBatch).filter_by(id=batch_id).first()
    if not b:
        raise HTTPException(status_code=404, detail=f"Import batch '{batch_id}' not found.")

    filename = b.filename
    _, active_ids = resolve_dataset_scope(db, None)
    was_active = bool(active_ids and active_ids[0] == batch_id) or bool(getattr(b, "is_active_scope", False))

    # Keep prior system_audit_logs.related_batch_id intact (no FK constraint) so
    # Supabase's append-only immutability trigger is never violated on batch deletion.
    rec_ids = [
        row[0]
        for row in db.query(DBProductionRecord.id)
        .filter(DBProductionRecord.import_batch_id == batch_id)
        .all()
    ]
    if rec_ids:
        db.query(DBValidationError).filter(
            or_(
                DBValidationError.import_batch_id == batch_id,
                DBValidationError.record_id.in_(rec_ids),
            )
        ).delete(synchronize_session="fetch")
        db.query(DBPerformanceException).filter(
            DBPerformanceException.record_id.in_(rec_ids)
        ).delete(synchronize_session="fetch")
        maint_ids = [f"MAINT-PROD-{rid}"[:100] for rid in rec_ids]
        db.query(DBMaintenanceIncident).filter(
            DBMaintenanceIncident.id.in_(maint_ids)
        ).delete(synchronize_session="fetch")
        db.query(DBProductionRecord).filter(
            DBProductionRecord.import_batch_id == batch_id
        ).delete(synchronize_session="fetch")
    else:
        db.query(DBValidationError).filter(
            DBValidationError.import_batch_id == batch_id
        ).delete(synchronize_session="fetch")

    orig_file = _find_original_upload_file(batch_id)
    if orig_file and orig_file.exists():
        try:
            orig_file.unlink()
        except OSError:
            pass

    db.delete(b)
    db.flush()

    next_active_id: Optional[str] = None
    if was_active:
        next_batch = (
            db.query(DBImportBatch)
            .filter(~DBImportBatch.id.like("BATCH-TEST-%"))
            .filter(
                DBImportBatch.status == "validated",
                DBImportBatch.invalid_rows == 0,
                DBImportBatch.valid_rows > 0,
            )
            .order_by(DBImportBatch.upload_date.desc())
            .first()
        )
        if next_batch:
            _set_single_active_batch(db, next_batch.id)
            next_active_id = next_batch.id
        else:
            db.add(DBAuditEvent(
                id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
                timestamp=utc_now(),
                user_id=current_user.id,
                user_name=current_user.full_name,
                user_role=current_user.role_title,
                category="USER_OPERATION",
                action="ACTIVE_DATASET_DEACTIVATED",
                details="No remaining validated datasets after deletion; active context cleared.",
                target_resource="Dataset Context",
                status="SUCCESS",
                action_result="Cleared Active Dataset",
            ))

    db.add(DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=utc_now(),
        user_id=current_user.id,
        user_name=current_user.full_name,
        user_role=current_user.role_title,
        category="USER_OPERATION",
        action="DATASET_DELETED",
        details=f"Deleted dataset {filename} ({batch_id}) and its isolated records ({len(rec_ids)} rows).",
        target_resource=batch_id,
        status="SUCCESS",
        action_result="Dataset Removed",
        related_batch_id=None,
    ))
    db.commit()
    return {
        "success": True,
        "deleted_batch_id": batch_id,
        "next_active_batch_id": next_active_id,
    }


def get_staged_import_data(db: Session, batch_id: str) -> Dict[str, Any]:
    """Reload parsed records and header diagnostics from disk for an 'uploaded' batch so validation can resume."""
    batch = db.query(DBImportBatch).filter_by(id=batch_id).first()
    if not batch:
        raise HTTPException(status_code=404, detail=f"Import batch '{batch_id}' not found")
    if batch.status != "uploaded":
        raise HTTPException(status_code=409, detail="Only staged batches can be resumed.")
    original_file = _find_original_upload_file(batch_id)
    if not original_file or not original_file.exists():
        raise HTTPException(status_code=404, detail="The preserved source file for this staged batch is unavailable.")

    contents = original_file.read_bytes()
    try:
        dataframe = _read_upload_dataframe(contents, original_file.suffix.lower())
        _, format_report = _inspect_upload_headers(contents, original_file.suffix.lower())
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"The preserved source file could not be read: {exc}")
    if dataframe.empty:
        raise HTTPException(status_code=422, detail="The preserved source file contains no production records.")
    found_columns, records = _clean_dataframe_records(dataframe)
    normalized_found = [str(c).strip() for c in found_columns if str(c).strip() and not str(c).strip().startswith("Unnamed:")]
    normalized_expected = [str(c).strip() for c in format_report.get("found_columns", []) if str(c).strip()]
    if len(normalized_found) < len(normalized_expected):
        raise HTTPException(status_code=422, detail="The preserved source headers could not be read consistently.")

    return {
        "success": True,
        "staged": True,
        "staged_batch_id": batch_id,
        "filename": batch.filename,
        "file_size_bytes": len(contents),
        "total_rows": len(records),
        "found_columns": format_report["found_columns"],
        "format_report": format_report,
        "preview_rows": records[:5],
        "records": records,
    }


def get_import_batch_details(db: Session, batch_id: str) -> Dict[str, Any]:
    """Return full inspection details for one batch: active rows, soft-deleted rows, errors, and batch audit history."""
    b = db.query(DBImportBatch).filter_by(id=batch_id).first()
    if not b:
        raise HTTPException(status_code=404, detail=f"Import batch '{batch_id}' not found")

    all_batch_records = db.query(DBProductionRecord).filter_by(import_batch_id=batch_id).order_by(DBProductionRecord.row_index.asc()).all()
    batch_records = [r for r in all_batch_records if not getattr(r, "is_deleted", False)]
    deleted_records = [r for r in all_batch_records if getattr(r, "is_deleted", False)]

    batch_errors = _collect_record_validation_errors(db, batch_records)

    batch_ids_to_check = [batch_id]
    if b.parent_batch_id:
        batch_ids_to_check.append(b.parent_batch_id)
    batch_audits = (
        db.query(DBAuditEvent)
        .filter(DBAuditEvent.related_batch_id.in_(batch_ids_to_check))
        .order_by(DBAuditEvent.timestamp.desc())
        .all()
    )

    return {
        "batch": _batch_to_dict(b, db),
        "active_records_count": len(batch_records),
        "deleted_records_count": len(deleted_records),
        "batch_records": [_serialize_production_record(r) for r in batch_records],
        "deleted_records": [_serialize_production_record(r) for r in deleted_records],
        "validation_errors": batch_errors,
        "audit_events": [
            {
                "id": a.id,
                "timestamp": a.timestamp,
                "userId": a.user_id,
                "userName": a.user_name,
                "userRole": a.user_role,
                "category": a.category,
                "action": a.action,
                "details": a.details,
                "targetResource": a.target_resource,
                "status": a.status,
                "previous_value": a.previous_value,
                "new_value": a.new_value,
                "action_result": a.action_result,
                "related_batch_id": a.related_batch_id,
                "metadata": json.loads(a.metadata_json) if a.metadata_json else {},
            }
            for a in batch_audits
        ],
    }


def reset_sample_benchmark(db: Session) -> Dict[str, Any]:
    """Reset production tables to the bundled benchmark sample dataset when ENABLE_DEMO_RESET is enabled."""
    if not settings.ENABLE_DEMO_RESET:
        raise HTTPException(status_code=404, detail="Demo reset is disabled.")
    db.query(DBValidationError).delete()
    db.query(DBProductionRecord).delete()
    db.query(DBPerformanceException).delete()
    db.commit()

    rules = get_current_rules(db)
    evaluated = evaluate_raw_records(INITIAL_RAW_BENCHMARK, rules, batch_id="BATCH-INITIAL-01")
    valid_count = len([r for r in evaluated["records"] if r.is_valid])

    init_batch = db.query(DBImportBatch).filter_by(id="BATCH-INITIAL-01").first()
    if init_batch is None:
        init_batch = DBImportBatch(
            id="BATCH-INITIAL-01",
            filename="benchmark-sample",
            upload_date=utc_now(),
            uploaded_by="Demo Data",
            uploaded_by_id="USR-DEMO",
            user_role="Demo",
        )
        db.add(init_batch)
    init_batch.upload_date = utc_now()
    init_batch.uploaded_by = "Demo Data"
    init_batch.uploaded_by_id = "USR-DEMO"
    init_batch.user_role = "Demo"
    init_batch.total_rows = len(evaluated["records"])
    init_batch.valid_rows = valid_count
    init_batch.invalid_rows = len(evaluated["records"]) - valid_count
    init_batch.exceptions_detected = len(evaluated["exceptions"])
    init_batch.status = "validated" if valid_count == len(evaluated["records"]) else "validation_required"
    init_batch.version = 1
    init_batch.correction_cycle = 0
    init_batch.is_corrected_batch = False
    db.flush()

    for idx, r in enumerate(evaluated["records"]):
        rec = DBProductionRecord(
            id=r.id,
            import_batch_id="BATCH-INITIAL-01",
            row_index=r.row_index,
            production_order_id=_trunc_str(r.production_order_id, 50, "UNKNOWN"),
            log_date=_trunc_str(r.log_date, 20, "1970-01-01"),
            stage_name=_trunc_str(r.stage_name, 50, "Unknown Stage"),
            machine_id=_trunc_str(r.machine_id, 50, "UNKNOWN"),
            shift_name=_trunc_str(r.shift_name, 50, "Unknown Shift"),
            output_qty_kg=r.output_qty_kg,
            target_qty_kg=r.target_qty_kg,
            input_qty_kg=r.input_qty_kg,
            downtime_mins=r.downtime_mins,
            batch_no=_trunc_str(r.batch_no, 50, "BATCH-STD"),
            operator_name=_trunc_str(r.operator_name, 100, "Unassigned"),
            yarn_count=_trunc_str(r.yarn_count, 50, "30s Ne Combed"),
            target_achievement_pct=r.target_achievement_pct,
            wastage_qty_kg=r.wastage_qty_kg,
            wastage_pct=r.wastage_pct,
            efficiency_pct=r.efficiency_pct,
            is_valid=r.is_valid,
            validation_errors_json=json.dumps([
                e.dict() if hasattr(e, "dict") else e.model_dump() for e in r.validation_errors
            ]),
            raw_record_json=json.dumps(_extract_raw_erp_dict(INITIAL_RAW_BENCHMARK[idx])),
            is_deleted=False,
        )
        db.add(rec)

    db.flush()

    for ex in evaluated["exceptions"]:
        d_ex = DBPerformanceException(
            id=ex.id,
            record_id=ex.record_id,
            category=_trunc_str(ex.category, 50, "PERFORMANCE_ACHIEVEMENT"),
            severity=_trunc_str(ex.severity, 20, "warning"),
            title=_trunc_str(ex.title, 200, "Performance Exception"),
            description=ex.description,
            log_date=_trunc_str(ex.log_date, 20, "1970-01-01"),
            stage_name=_trunc_str(ex.stage_name, 50, "Unknown Stage"),
            machine_id=_trunc_str(ex.machine_id, 50, "UNKNOWN"),
            shift_name=_trunc_str(ex.shift_name, 50, "Unknown Shift"),
            production_order_id=_trunc_str(ex.production_order_id, 50, "UNKNOWN"),
            triggering_rule=_trunc_str(ex.triggering_rule, 50, "RULE"),
            metric_name=_trunc_str(ex.metric_name, 50, "Metric"),
            threshold_value=_trunc_str(ex.threshold_value, 50, ""),
            actual_value=_trunc_str(ex.actual_value, 50, ""),
            status=_trunc_str(ex.status, 50, "New Alert"),
            created_at=as_utc_datetime(ex.created_at) or utc_now(),
            updated_at=as_utc_datetime(ex.updated_at) or utc_now(),
        )
        db.add(d_ex)

    db.flush()
    sync_maintenance_from_production(db)
    db.commit()
    return {"success": True, "message": "Benchmark dataset restored successfully"}
