"""Two-Tier ERP CSV/Excel validation and rule-based exception detection service.

Architectural Role (Domain / Service Layer):
- Pure business-logic module decoupled from HTTP routes and SQLAlchemy sessions.
- Invoked by `services/data_import_service.py`, `services/validation_workflow_service.py`,
  `services/production_service.py`, and `services/threshold_service.py`.
- Two-Tier Quality Gate:
  * Tier 1 (Structural): Verifies headers, mandatory columns, YYYY-MM-DD dates, stage/shift enums, and numbers.
  * Tier 2 (Operational): Checks non-negative output/input, positive target (> 0), composite duplicate keys,
    mass balance (output <= input), and evaluates KPI thresholds to generate `PerformanceExceptionSchema` alerts.
"""


#This file handles production data validation. The function validate_single_raw_record() checks individual records.
# Standard library math, regex, date/time handling, and typing utilities
import math
import re
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

# Shared schemas for configurable rules, production rows, quarantine errors, and exceptions
from backend.app.schemas import (
    ConfigurableRulesSchema,
    PerformanceExceptionSchema,
    ProductionRecordSchema,
    ValidationErrorSchema,
)
# Human-readable shift label formatter and invalid machine tokens
from backend.app.utils.constants import INVALID_MACHINE_TOKENS, format_shift_label
# Re-exported ERP column canonicalization and header verification helpers
from backend.app.utils.erp_headers import (
    ALL_KNOWN_COLUMNS,
    EXPECTED_EXPORT_COLUMNS,
    OPTIONAL_EXPORT_FIELDS,
    REQUIRED_EXPORT_FIELDS,
    canonicalize_erp_column_name,
    canonicalize_erp_record,
    validate_file_headers,
)

# Public surface preserved for callers importing header helpers directly from `validation_service`.
__all__ = [
    "ALL_KNOWN_COLUMNS",
    "EXPECTED_EXPORT_COLUMNS",
    "INVALID_MACHINE_TOKENS",
    "OPTIONAL_EXPORT_FIELDS",
    "REQUIRED_EXPORT_FIELDS",
    "VALID_SHIFTS",
    "VALID_STAGES",
    "apply_column_mapping_to_records",
    "build_composite_key",
    "build_scope_key",
    "canonicalize_erp_column_name",
    "canonicalize_erp_record",
    "evaluate_raw_records",
    "evaluate_record_exceptions",
    "resolve_effective_thresholds",
    "validate_file_headers",
    "validate_single_raw_record",
]

# Allowed canonical cotton spinning stages and 8-hour plant shifts
VALID_STAGES = {"Blow Room", "Carding", "Drawing", "Simplex", "Ring Spinning", "Winding"}
VALID_SHIFTS = {"Shift A", "Shift B", "Shift C"}

# Strict ISO-8601 calendar date shape enforced on `log_date`
_DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _is_missing_val(val: Any) -> bool:
    """Return True for None, NaN, empty strings, or common null sentinel text values."""
    if val is None:
        return True
    if isinstance(val, float) and math.isnan(val):
        return True
    s = str(val).strip()
    return s == "" or s.lower() in {"nan", "none", "null", "nat", "undefined"}


def _clean_str(val: Any, default: str = "") -> str:
    """Convert cell values to trimmed strings, formatting date/datetime objects as YYYY-MM-DD."""
    if _is_missing_val(val):
        return default
    if isinstance(val, (datetime, date)):
        return val.strftime("%Y-%m-%d")
    return str(val).strip()


def _is_valid_iso_date(date_str: str) -> bool:
    """Strictly verify YYYY-MM-DD format and calendar validity (e.g., reject Feb 30)."""
    if not _DATE_PATTERN.match(date_str):
        return False
    try:
        datetime.strptime(date_str, "%Y-%m-%d")
        return True
    except ValueError:
        return False


def _parse_float_field(val: Any) -> Tuple[Optional[float], str]:
    """Returns (parsed_float, status) where status is 'ok', 'missing', or 'invalid'."""
    if isinstance(val, bool):
        return None, "invalid"
    if _is_missing_val(val):
        return None, "missing"
    try:
        parsed = float(val)
        if math.isnan(parsed) or math.isinf(parsed):
            return None, "invalid"
        return parsed, "ok"
    except (ValueError, TypeError):
        return None, "invalid"


def apply_column_mapping_to_records(
    records: List[Dict[str, Any]],
    column_mapping: Optional[Dict[str, str]] = None
) -> List[Dict[str, Any]]:
    """Copy user-confirmed source->canonical column mappings onto each raw record dict."""
    if not column_mapping:
        return records
    mapped_rows: List[Dict[str, Any]] = []
    for row in records:
        copied = dict(row)
        for src_col, target_col in column_mapping.items():
            if target_col and target_col in ALL_KNOWN_COLUMNS and src_col in row:
                copied[target_col] = row[src_col]
        mapped_rows.append(copied)
    return mapped_rows


def _format_orig(val: Any) -> str:
    """Format raw cell values consistently for quarantine error inspection."""
    if _is_missing_val(val):
        return "(empty)"
    if isinstance(val, (datetime, date)):
        return val.strftime("%Y-%m-%d")
    return str(val).strip()


def build_composite_key(r: Dict[str, Any]) -> Tuple[str, bool]:
    """Construct `(log_date_machine_id_shift_name_stage_name, is_complete)` for duplicate detection."""
    l_date = _clean_str(r.get("log_date"))
    stg = _clean_str(r.get("stage_name"))
    m_id = _clean_str(r.get("machine_id"))
    shf = _clean_str(r.get("shift_name"))
    comp_key = f"{l_date}_{m_id}_{shf}_{stg}"
    return comp_key, bool(l_date and m_id and shf)


#This file handles production data validation. The function validate_single_raw_record() checks individual records.

def validate_single_raw_record(
    r: Dict[str, Any],
    idx: int,
    rules: ConfigurableRulesSchema,
    batch_id: Optional[str] = None,
    duplicate_conflict: Optional[Tuple[int, str]] = None,
    record_id: Optional[str] = None
) -> Dict[str, Any]:
    """Evaluates a single raw ERP record independently without altering other records."""
    row_errors: List[ValidationErrorSchema] = []
    row_exceptions: List[PerformanceExceptionSchema] = []

    # Extract primary identifying dimensions before running Tier 1 and Tier 2 validation gates.
    rec_id = record_id or r.get("_record_id") or f"REC-{idx+1:04d}"
    rec_batch_id = r.get("_existing_batch_id") or r.get("_import_batch_id") or r.get("import_batch_id") or batch_id

    p_id = _clean_str(r.get("production_order_id"))
    l_date = _clean_str(r.get("log_date"))
    stg = _clean_str(r.get("stage_name"))
    m_id = _clean_str(r.get("machine_id"))
    shf = _clean_str(r.get("shift_name"))

    # Local helper to stamp structured quarantine items with consistent row indexing and batch context.
    def make_err(
        field: str,
        code: str,
        message: str,
        original_value: Any,
        expected_guidance: str = "",
        severity: str = "critical"
    ) -> ValidationErrorSchema:
        return ValidationErrorSchema(
            row_index=idx,
            row_number=idx + 1,
            field=field,
            column_name=field,
            code=code,
            error_type=code,
            message=message,
            error_description=message,
            severity=severity,
            original_value=original_value if isinstance(original_value, str) and code == "INCONSISTENT_WASTAGE" else _format_orig(original_value),
            corrected_value=None,
            correction_status="warning" if severity == "warning" else "pending",
            expected_guidance=expected_guidance or f"Provide a valid {field}",
            record_id=rec_id,
            import_batch_id=rec_batch_id
        )

    # Tier 1: Core Mandatory Columns check (reject blanks, invalid enums, placeholders, or malformed dates)
    if not p_id:
        row_errors.append(make_err("production_order_id", "MISSING_FIELD", "Production Order ID is mandatory", r.get("production_order_id"), "Provide non-empty ERP Production Order ID"))
    if not l_date:
        row_errors.append(make_err("log_date", "MISSING_FIELD", "Log Date is mandatory", r.get("log_date"), "Use strict YYYY-MM-DD calendar date (e.g., 2026-10-26)"))
    elif not _is_valid_iso_date(l_date):
        row_errors.append(make_err("log_date", "INVALID_DATE", f"Log Date '{l_date}' must follow strict YYYY-MM-DD format", r.get("log_date"), "Use strict YYYY-MM-DD calendar date (e.g., 2026-10-26)"))
    if not stg:
        row_errors.append(make_err("stage_name", "MISSING_FIELD", "Stage Name is mandatory", r.get("stage_name"), "Select one of: Blow Room, Carding, Drawing, Simplex, Ring Spinning, Winding"))
    elif stg not in VALID_STAGES:
        row_errors.append(make_err("stage_name", "INVALID_CATEGORY", f"Unknown spinning stage '{stg}'. Expected one of: {', '.join(sorted(VALID_STAGES))}", r.get("stage_name"), "Select one of: Blow Room, Carding, Drawing, Simplex, Ring Spinning, Winding"))
    if not m_id or m_id.upper() in INVALID_MACHINE_TOKENS:
        row_errors.append(make_err("machine_id", "MISSING_FIELD", f"Machine ID is missing or invalid placeholder ('{m_id or 'blank'}')", r.get("machine_id"), "Enter valid spinning machine ID (e.g., BR-01, CD-02, RF-01)"))
    if not shf:
        row_errors.append(make_err("shift_name", "MISSING_FIELD", "Shift Name is mandatory", r.get("shift_name"), "Select Shift A (Morning Shift), Shift B (Evening Shift), or Shift C (Night Shift)"))
    elif shf not in VALID_SHIFTS:
        row_errors.append(make_err("shift_name", "INVALID_CATEGORY", f"Unknown shift '{shf}'. Expected Shift A (Morning Shift), Shift B (Evening Shift), or Shift C (Night Shift)", r.get("shift_name"), "Select Shift A (Morning Shift), Shift B (Evening Shift), or Shift C (Night Shift)"))

    # Composite Key Check: flag duplicate machine-shift-stage-date submissions when uniqueness rule is enabled.
    comp_key, has_comp_key = build_composite_key(r)
    if rules.enforce_unique_shift_machine_stage and has_comp_key and duplicate_conflict is not None:
        orig_idx, orig_po = duplicate_conflict
        row_errors.append(
            make_err(
                "machine_id",
                "DUPLICATE_RECORD",
                f"Duplicate machine record detected for {m_id} in {format_shift_label(shf)} ({l_date}) — conflicts with Row #{orig_idx + 1} ({orig_po or 'Unknown PO'})",
                r.get("machine_id"),
                "Verify machine/shift/date or soft-delete the duplicate row"
            )
        )

    # Parse quantities cleanly (handling None / NaN / invalid strings)
    out_parsed, out_status = _parse_float_field(r.get("output_qty_kg"))
    if out_status == "missing":
        out_qty = -1.0
        row_errors.append(make_err("output_qty_kg", "MISSING_FIELD", "Output quantity is mandatory", r.get("output_qty_kg"), "Enter numeric output weight in kg (>= 0)"))
    elif out_status == "invalid":
        out_qty = -1.0
        row_errors.append(make_err("output_qty_kg", "INVALID_TYPE", "Output quantity must be numeric", r.get("output_qty_kg"), "Enter numeric output weight in kg (>= 0)"))
    else:
        out_qty = out_parsed if out_parsed is not None else -1.0

    tgt_parsed, tgt_status = _parse_float_field(r.get("target_qty_kg"))
    if tgt_status == "missing":
        tgt_qty = -1.0
        row_errors.append(make_err("target_qty_kg", "MISSING_FIELD", "Target quantity is mandatory", r.get("target_qty_kg"), "Enter positive planned target (> 0 kg)"))
    elif tgt_status == "invalid":
        tgt_qty = -1.0
        row_errors.append(make_err("target_qty_kg", "INVALID_TYPE", "Target quantity must be numeric", r.get("target_qty_kg"), "Enter positive planned target (> 0 kg)"))
    else:
        tgt_qty = tgt_parsed if tgt_parsed is not None else -1.0

    inp_parsed, inp_status = _parse_float_field(r.get("input_qty_kg"))
    if inp_status == "missing":
        inp_qty = -1.0
        row_errors.append(make_err("input_qty_kg", "MISSING_FIELD", "Input quantity is mandatory", r.get("input_qty_kg"), "Enter numeric input weight in kg (>= 0)"))
    elif inp_status == "invalid":
        inp_qty = -1.0
        row_errors.append(make_err("input_qty_kg", "INVALID_TYPE", "Input quantity must be numeric", r.get("input_qty_kg"), "Enter numeric input weight in kg (>= 0)"))
    else:
        inp_qty = inp_parsed if inp_parsed is not None else -1.0

    # Downtime is optional in uploads (defaults to 0 mins), but when provided must fall within an 8-hour (480-min) shift.
    dw_parsed, dw_status = _parse_float_field(r.get("downtime_mins"))
    if dw_status == "missing":
        dw_mins = 0
    elif dw_status == "invalid":
        dw_mins = 0
        row_errors.append(make_err("downtime_mins", "INVALID_TYPE", "Downtime minutes must be numeric", r.get("downtime_mins"), "Enter integer downtime between 0 and 480 minutes"))
    else:
        dw_mins = int(dw_parsed if dw_parsed is not None else 0)
        if dw_mins < 0:
            row_errors.append(make_err("downtime_mins", "NEGATIVE_QTY", "Downtime minutes cannot be negative", r.get("downtime_mins"), "Enter non-negative downtime (0–480 mins)"))
        elif dw_mins > 480:
            row_errors.append(make_err("downtime_mins", "OUT_OF_RANGE", f"Downtime ({dw_mins} mins) exceeds 480 minutes per 8-hour shift", r.get("downtime_mins"), "Shift downtime must be between 0 and 480 minutes"))

    # Boundary checks on target, output, and input weights
    if tgt_status == "ok" and tgt_qty <= 0:
        row_errors.append(make_err("target_qty_kg", "INVALID_TARGET", "Planned target quota must be strictly positive", r.get("target_qty_kg"), "Enter positive planned target (> 0 kg)"))
    if out_status == "ok" and out_qty < 0:
        row_errors.append(make_err("output_qty_kg", "NEGATIVE_QTY", "Output quantity cannot be negative", r.get("output_qty_kg"), "Enter non-negative output weight (>= 0 kg)"))
    if inp_status == "ok" and inp_qty < 0:
        row_errors.append(make_err("input_qty_kg", "NEGATIVE_QTY", "Input quantity cannot be negative", r.get("input_qty_kg"), "Enter non-negative input weight (>= 0 kg)"))

    # Tier 2: Physical Mass-Balance Check (a spinning machine cannot output more fiber weight than fed into it)
    if rules.flag_negative_wastage and out_status == "ok" and inp_status == "ok" and out_qty > inp_qty and inp_qty >= 0:
        row_errors.append(make_err("output_qty_kg", "INCONSISTENT_WASTAGE", f"Physical mass violation: Output ({out_qty} kg) exceeds Input ({inp_qty} kg)", f"Out: {out_qty} / In: {inp_qty}", f"Ensure output_qty_kg <= input_qty_kg ({inp_qty} kg) or swap transposed columns"))

    # Only critical severity violations block KPI inclusion; warning rows stay valid.
    is_valid = not any(e.severity == "critical" for e in row_errors)

    # Non-blocking Warnings (do NOT set is_valid = False)
    raw_yarn = _clean_str(r.get("yarn_count"))
    if raw_yarn and not re.search(r"\d", raw_yarn):
        row_errors.append(make_err("yarn_count", "INVALID_CATEGORY", f"Yarn count '{raw_yarn}' lacks numeric Ne specification (non-blocking warning)", r.get("yarn_count"), "Include numeric Ne specification (e.g., 30s Ne Combed)", severity="warning"))
    if is_valid and tgt_qty > 0 and out_qty > 0 and ((out_qty / tgt_qty) * 100.0) > 150.0:
        ach_warn = round((out_qty / tgt_qty) * 100.0, 1)
        row_errors.append(make_err("output_qty_kg", "OUT_OF_RANGE", f"Unusually high target achievement ({ach_warn}% > 150%): verify shift target vs output weight", f"{out_qty} / {tgt_qty}", "Confirm high achievement against production shift sheet (non-blocking warning)", severity="warning"))

    # Safe Math KPI Calculation (strictly only for validated rows; invalid rows stay None so bad data never computes ratios)
    ach_pct = round((out_qty / tgt_qty) * 100.0, 2) if (is_valid and tgt_qty > 0) else None
    wst_kg = round(inp_qty - out_qty, 2) if is_valid else None
    wst_pct = round((wst_kg / inp_qty) * 100.0, 2) if (is_valid and wst_kg is not None and inp_qty > 0) else None
    eff_pct = round((out_qty / inp_qty) * 100.0, 2) if (is_valid and inp_qty > 0) else None

    rec = ProductionRecordSchema(
        id=rec_id,
        import_batch_id=rec_batch_id,
        row_index=idx,
        production_order_id=p_id or "UNKNOWN",
        log_date=l_date or "1970-01-01",
        stage_name=stg or "Unknown Stage",
        machine_id=m_id or "UNKNOWN",
        shift_name=shf or "Unknown Shift",
        output_qty_kg=max(0.0, out_qty) if out_status == "ok" else 0.0,
        target_qty_kg=max(0.0, tgt_qty) if tgt_status == "ok" else 0.0,
        input_qty_kg=max(0.0, inp_qty) if inp_status == "ok" else 0.0,
        downtime_mins=max(0, dw_mins),
        batch_no=_clean_str(r.get("batch_no"), "BATCH-STD"),
        operator_name=_clean_str(r.get("operator_name"), "Unassigned"),
        yarn_count=_clean_str(r.get("yarn_count"), "30s Ne Combed"),
        target_achievement_pct=ach_pct,
        wastage_qty_kg=wst_kg,
        wastage_pct=wst_pct,
        efficiency_pct=eff_pct,
        is_valid=is_valid,
        validation_errors=row_errors,
        manually_edited=bool(r.get("manually_edited", False)),
        edit_note=_clean_str(r.get("edit_note")) or None
    )

    # Resolve scoped (stage||shift||machine) limits first, then fall back to plant/stage defaults.
    stage_thresholds = rules.stage_wastage_thresholds
    eff = resolve_effective_thresholds(rules, stg, shf, m_id)
    eff_ach_crit = eff["min_target_achievement_critical"]
    eff_ach_warn = eff["min_target_achievement_warning"]
    eff_dwn_crit = eff["max_downtime_critical_mins"]
    eff_dwn_warn = eff["max_downtime_warning_mins"]
    has_wastage_rule = eff.get("has_wastage_rule", False) or (stg in stage_thresholds)
    eff_wst_crit = eff["wastage_critical_pct"]
    eff_wst_warn = eff["wastage_warning_pct"]

    # Dynamic Exception Detection on valid records ONLY (critical checks preempt warning alerts for the same metric)
    if is_valid and ach_pct is not None:
        if ach_pct < eff_ach_crit:
            row_exceptions.append(PerformanceExceptionSchema(
                id=f"EX-PRF-{idx+1}",
                record_id=rec.id,
                category="PERFORMANCE_ACHIEVEMENT",
                severity="critical",
                title=f"Critical Target Deficit on {m_id}",
                description=f"Output of {out_qty:.1f} kg is only {ach_pct:.1f}% of target {tgt_qty:.1f} kg (Critical floor: {eff_ach_crit}%).",
                log_date=l_date,
                stage_name=stg,
                machine_id=m_id,
                shift_name=shf,
                production_order_id=p_id,
                triggering_rule="PRF-01",
                metric_name="Target Achievement",
                threshold_value=f"{eff_ach_crit}%",
                actual_value=f"{ach_pct:.1f}%",
                status="New Alert",
                created_at=datetime.now(timezone.utc).isoformat(),
                updated_at=datetime.now(timezone.utc).isoformat()
            ))
        elif ach_pct < eff_ach_warn:
            row_exceptions.append(PerformanceExceptionSchema(
                id=f"EX-PRF-{idx+1}",
                record_id=rec.id,
                category="PERFORMANCE_ACHIEVEMENT",
                severity="warning",
                title=f"Target Achievement Warning on {m_id}",
                description=f"Output reached {ach_pct:.1f}%, below warning boundary of {eff_ach_warn}%.",
                log_date=l_date,
                stage_name=stg,
                machine_id=m_id,
                shift_name=shf,
                production_order_id=p_id,
                triggering_rule="PRF-02",
                metric_name="Target Achievement",
                threshold_value=f"{eff_ach_warn}%",
                actual_value=f"{ach_pct:.1f}%",
                status="New Alert",
                created_at=datetime.now(timezone.utc).isoformat(),
                updated_at=datetime.now(timezone.utc).isoformat()
            ))

        if wst_pct is not None and has_wastage_rule:
            if wst_pct > eff_wst_crit:
                row_exceptions.append(PerformanceExceptionSchema(
                    id=f"EX-WST-{idx+1}",
                    record_id=rec.id,
                    category="EXCESSIVE_WASTAGE",
                    severity="critical",
                    title=f"Critical Stage Wastage in {stg} ({m_id})",
                    description=f"Recorded fiber waste of {wst_pct:.2f}% breached stage critical ceiling of {eff_wst_crit}%.",
                    log_date=l_date,
                    stage_name=stg,
                    machine_id=m_id,
                    shift_name=shf,
                    production_order_id=p_id,
                    triggering_rule="WST-01",
                    metric_name="Fiber Wastage %",
                    threshold_value=f"{eff_wst_crit}%",
                    actual_value=f"{wst_pct:.2f}%",
                    status="New Alert",
                    created_at=datetime.now(timezone.utc).isoformat(),
                    updated_at=datetime.now(timezone.utc).isoformat()
                ))
            elif wst_pct > eff_wst_warn:
                row_exceptions.append(PerformanceExceptionSchema(
                    id=f"EX-WST-{idx+1}",
                    record_id=rec.id,
                    category="EXCESSIVE_WASTAGE",
                    severity="warning",
                    title=f"Elevated Wastage Warning in {stg} ({m_id})",
                    description=f"Recorded fiber waste of {wst_pct:.2f}% exceeded warning tolerance of {eff_wst_warn}%.",
                    log_date=l_date,
                    stage_name=stg,
                    machine_id=m_id,
                    shift_name=shf,
                    production_order_id=p_id,
                    triggering_rule="WST-02",
                    metric_name="Fiber Wastage %",
                    threshold_value=f"{eff_wst_warn}%",
                    actual_value=f"{wst_pct:.2f}%",
                    status="New Alert",
                    created_at=datetime.now(timezone.utc).isoformat(),
                    updated_at=datetime.now(timezone.utc).isoformat()
                ))

        if dw_mins > eff_dwn_crit:
            row_exceptions.append(PerformanceExceptionSchema(
                id=f"EX-DWN-{idx+1}",
                record_id=rec.id,
                category="HIGH_DOWNTIME",
                severity="critical",
                title=f"Critical Machine Stoppage on {m_id}",
                description=f"Machine accumulated {dw_mins} minutes of downtime, exceeding critical limit of {eff_dwn_crit} mins.",
                log_date=l_date,
                stage_name=stg,
                machine_id=m_id,
                shift_name=shf,
                production_order_id=p_id,
                triggering_rule="DWN-01",
                metric_name="Downtime Mins",
                threshold_value=f"> {eff_dwn_crit}m",
                actual_value=f"{dw_mins}m",
                status="New Alert",
                created_at=datetime.now(timezone.utc).isoformat(),
                updated_at=datetime.now(timezone.utc).isoformat()
            ))
        elif dw_mins > eff_dwn_warn:
            row_exceptions.append(PerformanceExceptionSchema(
                id=f"EX-DWN-WARN-{idx+1}",
                record_id=rec.id,
                category="HIGH_DOWNTIME",
                severity="warning",
                title=f"High Machine Downtime Warning on {m_id}",
                description=f"Machine accumulated {dw_mins} minutes of downtime, exceeding warning limit of {eff_dwn_warn} mins.",
                log_date=l_date,
                stage_name=stg,
                machine_id=m_id,
                shift_name=shf,
                production_order_id=p_id,
                triggering_rule="DWN-02",
                metric_name="Downtime Mins",
                threshold_value=f"> {eff_dwn_warn}m",
                actual_value=f"{dw_mins}m",
                status="New Alert",
                created_at=datetime.now(timezone.utc).isoformat(),
                updated_at=datetime.now(timezone.utc).isoformat()
            ))

    return {
        "record": rec,
        "errors": row_errors,
        "exceptions": row_exceptions,
        "comp_key": comp_key,
        "has_comp_key": has_comp_key,
        "production_order_id": p_id
    }


def build_scope_key(stage_name: str, shift_name: str, machine_id: str) -> str:
    """Build the canonical `stage||shift||machine` lookup key used inside `scoped_rules`."""
    return f"{str(stage_name or '').strip()}||{str(shift_name or '').strip()}||{str(machine_id or '').strip()}"


def resolve_effective_thresholds(
    rules: ConfigurableRulesSchema,
    stage_name: str,
    shift_name: str,
    machine_id: str,
) -> Dict[str, Any]:
    """Resolves threshold limits for a specific (stage, shift, machine), falling back to factory/stage defaults."""
    # Check scoped rules first (`stage||shift||machine`); otherwise fall back to plant and stage rules.
    scoped_rules = getattr(rules, "scoped_rules", None) or {}
    scope_key = build_scope_key(stage_name, shift_name, machine_id)
    scoped = scoped_rules.get(scope_key)
    stage_thresh = (rules.stage_wastage_thresholds or {}).get(stage_name)
    default_warn_wst = float(stage_thresh.warning_pct) if stage_thresh is not None else 3.0
    default_crit_wst = float(stage_thresh.critical_pct) if stage_thresh is not None else 5.0

    # Return granular scoped override when configured for this exact stage, shift, and machine.
    if scoped is not None:
        return {
            "min_target_achievement_critical": float(scoped.min_target_achievement_critical),
            "min_target_achievement_warning": float(scoped.min_target_achievement_warning),
            "wastage_warning_pct": float(scoped.wastage_warning_pct),
            "wastage_critical_pct": float(scoped.wastage_critical_pct),
            "max_downtime_warning_mins": int(scoped.max_downtime_warning_mins),
            "max_downtime_critical_mins": int(scoped.max_downtime_critical_mins),
            "has_wastage_rule": True,
            "is_scoped": True,
        }

    # Fall back to global achievement/downtime rules and per-stage wastage limits.
    return {
        "min_target_achievement_critical": float(rules.min_target_achievement_critical),
        "min_target_achievement_warning": float(rules.min_target_achievement_warning),
        "wastage_warning_pct": default_warn_wst,
        "wastage_critical_pct": default_crit_wst,
        "max_downtime_warning_mins": int(rules.max_downtime_warning_mins),
        "max_downtime_critical_mins": int(rules.max_downtime_critical_mins),
        "has_wastage_rule": stage_thresh is not None,
        "is_scoped": False,
    }


def evaluate_raw_records(records_raw: List[Dict[str, Any]], rules: ConfigurableRulesSchema, batch_id: Optional[str] = None) -> Dict[str, Any]:
    """Two-tier validation gate + Vectorized KPI calculations."""
    valid_records = []
    quarantine_errors = []
    exceptions = []

    # Track the first occurrence of each (log_date, machine_id, shift_name, stage_name) composite key.
    seen_keys: Dict[str, Tuple[int, str]] = {}

    for idx, r in enumerate(records_raw):
        comp_key, has_comp_key = build_composite_key(r)
        p_id = _clean_str(r.get("production_order_id"))
        conflict: Optional[Tuple[int, str]] = None
        if rules.enforce_unique_shift_machine_stage and has_comp_key:
            if comp_key in seen_keys:
                conflict = seen_keys[comp_key]
            else:
                seen_keys[comp_key] = (idx, p_id)

        # Evaluate row structure, duplicate status, and rule thresholds sequentially per row.
        single = validate_single_raw_record(
            r,
            idx=idx,
            rules=rules,
            batch_id=batch_id,
            duplicate_conflict=conflict
        )
        valid_records.append(single["record"])
        quarantine_errors.extend(single["errors"])
        exceptions.extend(single["exceptions"])

    return {
        "records": valid_records,
        "errors": quarantine_errors,
        "exceptions": exceptions
    }
