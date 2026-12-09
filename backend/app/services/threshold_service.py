"""Global and scoped KPI threshold configuration and approval request service.

Architectural Role (Service Layer — Threshold Rules & Exception Recalibration):
- Invoked by `api/threshold.py` (`/api/rules*` and `/api/threshold-requests*`).
- Persists global and `stage||shift||machine` overrides into `DBConfigRule`, rebuilds
  `DBPerformanceException` alerts via `validation_service` and `production_service`,
  and emits `DBAuditEvent` and `DBAppNotification` rows.
"""

# Standard library JSON serializer, UUID generator, and typing helpers
import json
import uuid
from typing import Any, Dict, List, Optional, Tuple

# FastAPI exceptions and SQLAlchemy database session type
from fastapi import HTTPException
from sqlalchemy.orm import Session

# ORM tables touched during rule updates, approval requests, alert notifications, and audit logging
from backend.app.models import (
    DBAppNotification,
    DBAuditEvent,
    DBConfigRule,
    DBImportBatch,
    DBPerformanceException,
    DBProductionRecord,
    DBThresholdApprovalRequest,
    DBUser,
)
# Production/exception synchronization helpers and rule evaluator
from backend.app.services.production_service import (
    _active_records_filter,
    _kpi_eligible_record_filter,
    _record_to_raw_dict,
    _safe_json_loads,
    _sync_scoped_exceptions,
    get_current_rules,
)
from backend.app.services.validation_service import build_scope_key, evaluate_raw_records
# Spinning catalog constants, dataset scope resolvers, and UTC helpers
from backend.app.utils.constants import (
    DEFAULT_STAGE_MACHINES,
    DEFAULT_STAGE_WASTAGE_DICT,
    VALID_SHIFT_NAMES,
    format_shift_label,
    is_valid_machine_id,
)
from backend.app.utils.dataset_scope import apply_record_batch_scope, resolve_dataset_scope
from backend.app.utils.datetime_utils import iso_timestamp, utc_now


def _serialize_db_rule(db: Session, rule: Optional[DBConfigRule]) -> Dict[str, Any]:
    """Serialize the active `threshold_rules` row along with audit modification metadata."""
    rules_schema = get_current_rules(db)
    payload = rules_schema.model_dump()
    payload["last_modified_at"] = iso_timestamp(rule.last_modified_at) if rule else None
    payload["last_modified_by"] = rule.last_modified_by if rule else None
    return payload


def _normalize_selected_shifts(raw_shifts: Any) -> List[str]:
    """Validate shift selections against `VALID_SHIFT_NAMES` and return them in canonical Shift A/B/C order."""
    if not isinstance(raw_shifts, list):
        return []
    selected_set = {str(s).strip() for s in raw_shifts if str(s).strip()}
    invalid = [s for s in selected_set if s not in VALID_SHIFT_NAMES]
    if invalid:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid shift selection: {', '.join(sorted(invalid))}. Expected Shift A (Morning Shift), Shift B (Evening Shift), or Shift C (Night Shift).",
        )
    return [s for s in VALID_SHIFT_NAMES if s in selected_set]


def _normalize_selected_machines(raw_machines: Any) -> List[str]:
    """Trim and deduplicate selected machine IDs while preserving client order."""
    if not isinstance(raw_machines, list):
        return []
    seen = set()
    cleaned: List[str] = []
    for item in raw_machines:
        m_id = str(item or "").strip()
        if not m_id or m_id in seen:
            continue
        seen.add(m_id)
        cleaned.append(m_id)
    return cleaned


def _normalize_stage_list(
    raw_stages: Any,
    fallback_single: Any = None,
) -> List[str]:
    """Parse list or comma-delimited stage inputs, validate against canonical stages, and preserve pipeline order."""
    candidates: List[str] = []
    if isinstance(raw_stages, list):
        for entry in raw_stages:
            if entry is not None:
                candidates.extend(part.strip() for part in str(entry).split(",") if part.strip())
    elif isinstance(raw_stages, str) and raw_stages.strip():
        candidates.extend(part.strip() for part in raw_stages.split(",") if part.strip())

    if not candidates and fallback_single is not None:
        raw_single = str(fallback_single or "").strip()
        if raw_single:
            candidates.extend(part.strip() for part in raw_single.split(",") if part.strip())

    if not candidates:
        return []

    invalid = [s for s in candidates if s not in DEFAULT_STAGE_WASTAGE_DICT]
    if invalid:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown production stage '{', '.join(sorted(set(invalid)))}'. Expected one of: {', '.join(DEFAULT_STAGE_WASTAGE_DICT.keys())}.",
        )
    selected_set = set(candidates)
    return [s for s in DEFAULT_STAGE_WASTAGE_DICT if s in selected_set]


def _resolve_machine_stage_associations(
    db: Session,
    stages: List[str],
    machines: List[str],
    existing_scoped: Optional[Dict[str, Any]] = None,
) -> Dict[str, set]:
    """Infer `{machine_id: {stage_names}}` links from catalog, production history, and saved rules."""
    assoc: Dict[str, set] = {m: set() for m in machines}
    stage_set = set(stages)

    for stg in stages:
        for m_id in DEFAULT_STAGE_MACHINES.get(stg, []):
            if m_id in assoc:
                assoc[m_id].add(stg)

    if machines and stages:
        rec_rows = (
            db.query(DBProductionRecord.machine_id, DBProductionRecord.stage_name)
            .filter(_active_records_filter())
            .filter(DBProductionRecord.stage_name.in_(stages))
            .filter(DBProductionRecord.machine_id.in_(machines))
            .distinct()
            .all()
        )
        for m_id, stg in rec_rows:
            cleaned_m = str(m_id or "").strip()
            cleaned_s = str(stg or "").strip()
            if cleaned_m in assoc and cleaned_s in stage_set:
                assoc[cleaned_m].add(cleaned_s)

    if isinstance(existing_scoped, dict):
        for entry in existing_scoped.values():
            if not isinstance(entry, dict):
                continue
            cleaned_m = str(entry.get("machine_id") or "").strip()
            cleaned_s = str(entry.get("stage_name") or "").strip()
            if cleaned_m in assoc and cleaned_s in stage_set:
                assoc[cleaned_m].add(cleaned_s)

    return assoc


def _recalculate_exceptions(db: Session, rule: DBConfigRule) -> int:
    """Re-evaluate all eligible production records against updated rules and auto-resolve obsolete alerts."""
    _ = rule
    # Load all active KPI-eligible production rows ordered stably per batch so ID remapping matches `evaluate_raw_records`.
    db_records = (
        db.query(DBProductionRecord)
        .filter(_active_records_filter())
        .filter(_kpi_eligible_record_filter(db))
        .order_by(DBProductionRecord.row_index.asc())
        .all()
    )
    rules_obj = get_current_rules(db)

    # Group records by import batch so rule evaluation matches the original ingestion grouping.
    records_by_batch: Dict[Optional[str], list] = {}
    for rec in db_records:
        records_by_batch.setdefault(rec.import_batch_id, []).append(rec)

    batch_ex_counts: Dict[Optional[str], int] = {}
    all_valid_record_ids = []
    for bid, batch_recs in records_by_batch.items():
        raw_list = [_record_to_raw_dict(r) for r in batch_recs]
        evaluated = evaluate_raw_records(raw_list, rules_obj, batch_id=bid)
        # Map transient evaluation record IDs back to persistent database primary keys.
        id_remap = {
            eval_r.id: db_r.id
            for db_r, eval_r in zip(batch_recs, evaluated["records"])
        }
        valid_ids = {r.id for r in batch_recs if r.is_valid}
        valid_exceptions = [
            ex for ex in evaluated["exceptions"]
            if id_remap.get(ex.record_id, ex.record_id) in valid_ids
        ]
        _sync_scoped_exceptions(
            db,
            valid_exceptions,
            record_id_remap=id_remap,
            scope_record_ids=[r.id for r in batch_recs],
        )
        batch_ex_counts[bid] = len(valid_exceptions)
        all_valid_record_ids.extend([r.id for r in batch_recs])
        if bid:
            b = db.query(DBImportBatch).filter_by(id=bid).first()
            if b:
                b.exceptions_detected = len(valid_exceptions)

    # Close open alerts belonging to archived/soft-deleted records no longer in the active KPI scope.
    stale_query = db.query(DBPerformanceException).filter(DBPerformanceException.status != "Resolved")
    if all_valid_record_ids:
        stale_query = stale_query.filter(
            (DBPerformanceException.record_id.is_(None))
            | (~DBPerformanceException.record_id.in_(all_valid_record_ids))
        )
    now_utc = utc_now()
    for stale_ex in stale_query.all():
        stale_ex.status = "Resolved"
        stale_ex.resolved_at = now_utc
        stale_ex.resolution_summary = "Automatically closed during threshold recalculation."
        stale_ex.updated_at = now_utc

    mode, active_ids = resolve_dataset_scope(db, None)
    if mode == "active" and active_ids:
        return batch_ex_counts.get(active_ids[0], 0)
    if mode == "none":
        return 0
    return sum(batch_ex_counts.values())


def get_rules_payload(db: Session) -> Dict[str, Any]:
    """Return the active global and scoped KPI threshold ruleset."""
    rule = db.query(DBConfigRule).filter_by(id="default").first()
    return _serialize_db_rule(db, rule)


def get_stage_machines_data(
    db: Session,
    stage_name: Optional[str] = None,
    stage_names: Optional[List[str]] = None,
    batch_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Aggregate known machine IDs for requested stage(s) across active data, history, and catalog."""
    requested_stages = _normalize_stage_list(stage_names, stage_name)
    if not requested_stages:
        return {
            "stage_name": "",
            "stage_names": [],
            "machines": [],
            "stage_machines": {},
            "machine_stages": {},
            "source": "none",
        }

    per_stage_machines: Dict[str, set] = {stg: set() for stg in requested_stages}
    machine_to_stages: Dict[str, List[str]] = {}
    sources_used: List[str] = []

    def _add_machine(stg: str, m_id: str) -> None:
        if stg in per_stage_machines and is_valid_machine_id(m_id):
            per_stage_machines[stg].add(m_id)

    # Gather candidate machines across 4 priority sources: active batch -> history -> stage catalog -> existing overrides.
    mode, _ = resolve_dataset_scope(db, batch_id)
    active_found = False
    if mode != "none":
        rec_query = (
            db.query(DBProductionRecord.stage_name, DBProductionRecord.machine_id)
            .filter(_active_records_filter())
            .filter(DBProductionRecord.stage_name.in_(requested_stages))
        )
        rec_query = apply_record_batch_scope(rec_query, db, batch_id)
        if mode == "all":
            rec_query = rec_query.filter(_kpi_eligible_record_filter(db))
        for stg, m_id in rec_query.distinct().all():
            cleaned_m = str(m_id or "").strip()
            cleaned_s = str(stg or "").strip()
            if cleaned_s in per_stage_machines and is_valid_machine_id(cleaned_m):
                _add_machine(cleaned_s, cleaned_m)
                active_found = True
    if active_found:
        sources_used.append("active_dataset")

    # Supplement with historical machine sightings so rule scope selectors never lose known equipment.
    hist_found = False
    hist_rows = (
        db.query(DBProductionRecord.stage_name, DBProductionRecord.machine_id)
        .filter(_active_records_filter())
        .filter(DBProductionRecord.stage_name.in_(requested_stages))
        .distinct()
        .all()
    )
    for stg, m_id in hist_rows:
        cleaned_m = str(m_id or "").strip()
        cleaned_s = str(stg or "").strip()
        if cleaned_s in per_stage_machines and is_valid_machine_id(cleaned_m):
            if cleaned_m not in per_stage_machines[cleaned_s]:
                hist_found = True
            _add_machine(cleaned_s, cleaned_m)
    if hist_found and "active_dataset" not in sources_used:
        sources_used.append("all_records")

    # Ensure standard mill machine catalog entries remain selectable even on an empty database.
    for stg in requested_stages:
        for m_id in DEFAULT_STAGE_MACHINES.get(stg, []):
            _add_machine(stg, m_id)
    if not sources_used:
        sources_used.append("stage_catalog")

    # Include any machines already present in saved scoped rule overrides.
    current_rules = get_current_rules(db)
    for scoped_rule in (current_rules.scoped_rules or {}).values():
        if scoped_rule.stage_name in per_stage_machines and is_valid_machine_id(scoped_rule.machine_id):
            _add_machine(scoped_rule.stage_name, scoped_rule.machine_id)

    all_machines_set = set()
    for stg in requested_stages:
        for m_id in sorted(per_stage_machines[stg]):
            all_machines_set.add(m_id)
            machine_to_stages.setdefault(m_id, [])
            if stg not in machine_to_stages[m_id]:
                machine_to_stages[m_id].append(stg)

    return {
        "stage_name": requested_stages[0],
        "stage_names": requested_stages,
        "machines": sorted(all_machines_set),
        "stage_machines": {stg: sorted(per_stage_machines[stg]) for stg in requested_stages},
        "machine_stages": {m_id: stages_list[0] if len(stages_list) == 1 else ", ".join(stages_list) for m_id, stages_list in sorted(machine_to_stages.items())},
        "source": sources_used[0],
    }


def update_rules_config(
    db: Session,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Save factory defaults, scoped (stage, shift, machine) overrides, or resets, then re-run exception detection."""
    rule = db.query(DBConfigRule).filter_by(id="default").first()
    if not rule:
        rule = DBConfigRule(
            id="default",
            min_target_achievement_critical=75.0,
            min_target_achievement_warning=85.0,
            max_downtime_warning_mins=45,
            max_downtime_critical_mins=75,
            stage_wastage_thresholds=json.dumps(DEFAULT_STAGE_WASTAGE_DICT),
            selected_scope_json=json.dumps({
                "stage_name": "Ring Spinning",
                "stages": ["Ring Spinning"],
                "shifts": list(VALID_SHIFT_NAMES),
                "machines": [],
            }),
            scoped_rules_json="{}",
            flag_negative_wastage=True,
            enforce_unique_shift_machine_stage=True,
        )
        db.add(rule)
        db.flush()

    # Route request across three update modes: full factory reset, scoped override upsert/delete, or flat global update.
    now_utc = utc_now()
    reset_to_defaults = bool(payload.get("reset_to_defaults", False))
    remove_scope_keys = payload.get("remove_scope_keys")
    remove_only = bool(payload.get("remove_only", False))
    has_scope_selection = (
        ("selected_stage" in payload or "selected_stages" in payload)
        and "selected_shifts" in payload
        and "selected_machines" in payload
    )
    is_scoped_update = (not reset_to_defaults) and (
        bool(payload.get("apply_scope_only")) or has_scope_selection or bool(remove_scope_keys)
    )

    audit_details = ""

    # Mode 1: Restore factory default limits and wipe all per-(stage, shift, machine) overrides.
    if reset_to_defaults:
        default_stages = _normalize_stage_list(
            payload.get("selected_stages"),
            payload.get("selected_stage") or "Ring Spinning",
        ) or ["Ring Spinning"]
        default_shifts = _normalize_selected_shifts(payload.get("selected_shifts")) or list(VALID_SHIFT_NAMES)
        default_machines = _normalize_selected_machines(payload.get("selected_machines"))

        rule.min_target_achievement_critical = 75.0
        rule.min_target_achievement_warning = 85.0
        rule.max_downtime_warning_mins = 45
        rule.max_downtime_critical_mins = 75
        rule.stage_wastage_thresholds = json.dumps(DEFAULT_STAGE_WASTAGE_DICT)
        rule.flag_negative_wastage = True
        rule.enforce_unique_shift_machine_stage = True
        rule.scoped_rules_json = "{}"
        rule.selected_scope_json = json.dumps({
            "stage_name": default_stages[0],
            "stages": default_stages,
            "shifts": default_shifts,
            "machines": default_machines,
        })
        audit_details = "Reset factory threshold configuration and cleared all stage/shift/machine overrides to defaults."

    elif is_scoped_update:
        existing_scoped = _safe_json_loads(getattr(rule, "scoped_rules_json", None), {})
        existing_stage_wst = _safe_json_loads(
            getattr(rule, "stage_wastage_thresholds", None),
            DEFAULT_STAGE_WASTAGE_DICT,
        )
        existing_scope = _safe_json_loads(getattr(rule, "selected_scope_json", None), {})

        if isinstance(remove_scope_keys, list) and remove_scope_keys:
            for key_to_remove in remove_scope_keys:
                existing_scoped.pop(str(key_to_remove), None)

        if remove_only:
            if has_scope_selection:
                sel_stages = _normalize_stage_list(
                    payload.get("selected_stages"),
                    payload.get("selected_stage") or existing_scope.get("stage_name") or "Ring Spinning",
                ) or ["Ring Spinning"]
                sel_shifts = _normalize_selected_shifts(payload.get("selected_shifts"))
                sel_machines = _normalize_selected_machines(payload.get("selected_machines"))
                rule.selected_scope_json = json.dumps({
                    "stage_name": sel_stages[0],
                    "stages": sel_stages,
                    "shifts": sel_shifts,
                    "machines": sel_machines,
                })
            rule.scoped_rules_json = json.dumps(existing_scoped)
            audit_details = (
                f"Reverted {len(remove_scope_keys or [])} scoped threshold override(s) back to factory default limits."
            )
        else:
            sel_stages = _normalize_stage_list(
                payload.get("selected_stages"),
                payload.get("selected_stage"),
            )
            if not sel_stages:
                raise HTTPException(
                    status_code=400,
                    detail=f"Please select at least one valid Production Stage ({', '.join(DEFAULT_STAGE_WASTAGE_DICT.keys())}).",
                )
            sel_shifts = _normalize_selected_shifts(payload.get("selected_shifts"))
            if not sel_shifts:
                raise HTTPException(
                    status_code=400,
                    detail="Please select at least one Shift before saving threshold configuration.",
                )
            sel_machines = _normalize_selected_machines(payload.get("selected_machines"))
            if not sel_machines:
                raise HTTPException(
                    status_code=400,
                    detail="Please select at least one Machine for the selected Production Stage(s) before saving threshold configuration.",
                )

            ach_crit = float(
                payload.get(
                    "min_target_achievement_critical",
                    rule.min_target_achievement_critical if rule.min_target_achievement_critical is not None else 75.0,
                )
            )
            ach_warn = float(
                payload.get(
                    "min_target_achievement_warning",
                    rule.min_target_achievement_warning if rule.min_target_achievement_warning is not None else 85.0,
                )
            )
            dwn_warn = int(
                payload.get(
                    "max_downtime_warning_mins",
                    rule.max_downtime_warning_mins if rule.max_downtime_warning_mins is not None else 45,
                )
            )
            dwn_crit = int(
                payload.get(
                    "max_downtime_critical_mins",
                    rule.max_downtime_critical_mins if rule.max_downtime_critical_mins is not None else 75,
                )
            )

            # Validate numeric boundary invariants (Critical <= Warning for achievement; Warning <= Critical for wastage & downtime).
            if ach_crit < 0 or ach_warn > 100 or ach_crit > ach_warn:
                raise HTTPException(
                    status_code=400,
                    detail="Target achievement thresholds must satisfy 0 <= Critical (%) <= Warning (%) <= 100.",
                )
            if dwn_warn < 0 or dwn_crit > 480 or dwn_warn > dwn_crit:
                raise HTTPException(
                    status_code=400,
                    detail="Downtime limits must satisfy 0 <= Warning (mins) <= Critical (mins) <= 480.",
                )

            incoming_stage_wst = payload.get("stage_wastage_thresholds") or {}
            per_stage_wastage: Dict[str, Tuple[float, float]] = {}
            for stg in sel_stages:
                stage_wst_entry = (
                    incoming_stage_wst.get(stg)
                    if isinstance(incoming_stage_wst, dict) and isinstance(incoming_stage_wst.get(stg), dict)
                    else existing_stage_wst.get(stg, DEFAULT_STAGE_WASTAGE_DICT[stg])
                )
                wst_warn = float(stage_wst_entry.get("warning_pct", DEFAULT_STAGE_WASTAGE_DICT[stg]["warning_pct"]))
                wst_crit = float(stage_wst_entry.get("critical_pct", DEFAULT_STAGE_WASTAGE_DICT[stg]["critical_pct"]))
                if wst_warn < 0 or wst_crit > 100 or wst_warn > wst_crit:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Wastage ceilings for {stg} must satisfy 0 <= Warning (%) <= Critical (%) <= 100.",
                    )
                per_stage_wastage[stg] = (wst_warn, wst_crit)

            if "flag_negative_wastage" in payload:
                rule.flag_negative_wastage = bool(payload["flag_negative_wastage"])
            if "enforce_unique_shift_machine_stage" in payload:
                rule.enforce_unique_shift_machine_stage = bool(payload["enforce_unique_shift_machine_stage"])

            # Map each selected machine to its authentic stage(s) so multi-stage updates do not cross-pollinate mismatched machines.
            machine_stage_assoc = _resolve_machine_stage_associations(
                db, sel_stages, sel_machines, existing_scoped
            )

            now_iso = now_utc.isoformat()
            applied_combos = 0
            for machine_id in sel_machines:
                matched_stages = [s for s in sel_stages if s in machine_stage_assoc.get(machine_id, set())]
                target_stages = matched_stages if matched_stages else sel_stages
                for stg in target_stages:
                    wst_warn, wst_crit = per_stage_wastage[stg]
                    for shift_name in sel_shifts:
                        s_key = build_scope_key(stg, shift_name, machine_id)
                        existing_scoped[s_key] = {
                            "stage_name": stg,
                            "shift_name": shift_name,
                            "machine_id": machine_id,
                            "min_target_achievement_warning": ach_warn,
                            "min_target_achievement_critical": ach_crit,
                            "wastage_warning_pct": wst_warn,
                            "wastage_critical_pct": wst_crit,
                            "max_downtime_warning_mins": dwn_warn,
                            "max_downtime_critical_mins": dwn_crit,
                            "updated_at": now_iso,
                            "updated_by": current_user.full_name,
                        }
                        applied_combos += 1

            rule.selected_scope_json = json.dumps({
                "stage_name": sel_stages[0],
                "stages": sel_stages,
                "shifts": sel_shifts,
                "machines": sel_machines,
            })
            rule.scoped_rules_json = json.dumps(existing_scoped)

            formatted_shifts = [format_shift_label(s) for s in sel_shifts]
            wastage_summary = ", ".join(
                f"{stg} ({per_stage_wastage[stg][0]}%/{per_stage_wastage[stg][1]}%)"
                for stg in sel_stages
            )
            audit_details = (
                f"Calibrated {applied_combos} scoped threshold combination(s) for Stages={sel_stages}, Shifts={formatted_shifts}, "
                f"Machines={sel_machines}: Ach Warn={ach_warn}%/Crit={ach_crit}%, "
                f"Wastage={wastage_summary}, Downtime Warn={dwn_warn}m/Crit={dwn_crit}m"
            )

    else:
        # Mode 3: Direct global threshold update (no machine-level scoped overrides specified).
        rule.min_target_achievement_critical = float(payload.get("min_target_achievement_critical", 75.0))
        rule.min_target_achievement_warning = float(payload.get("min_target_achievement_warning", 85.0))
        rule.max_downtime_warning_mins = int(payload.get("max_downtime_warning_mins", 45))
        rule.max_downtime_critical_mins = int(payload.get("max_downtime_critical_mins", 75))
        if "stage_wastage_thresholds" in payload:
            rule.stage_wastage_thresholds = json.dumps(payload["stage_wastage_thresholds"])
        if "scoped_rules" in payload and isinstance(payload["scoped_rules"], dict):
            rule.scoped_rules_json = json.dumps(payload["scoped_rules"])
        rule.flag_negative_wastage = bool(payload.get("flag_negative_wastage", True))
        rule.enforce_unique_shift_machine_stage = bool(payload.get("enforce_unique_shift_machine_stage", True))
        audit_details = (
            f"Calibrated factory thresholds: Critical Ach={rule.min_target_achievement_critical}%, "
            f"Max Downtime={rule.max_downtime_critical_mins}m"
        )

    # Flush new limits and immediately recalculate open exceptions against live production history.
    rule.last_modified_at = now_utc
    rule.last_modified_by = current_user.full_name
    db.flush()

    recalc_count = _recalculate_exceptions(db, rule)

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=now_utc,
        user_id=current_user.id,
        user_name=current_user.full_name,
        user_role=current_user.role_title,
        category="THRESHOLD_CHANGE",
        action="UPDATE_DYNAMIC_THRESHOLDS",
        details=audit_details,
        target_resource="Threshold Engine",
        status="SUCCESS",
    )
    db.add(audit)
    db.commit()
    db.refresh(rule)

    return {
        "success": True,
        "rules": _serialize_db_rule(db, rule),
        "recalculated_exceptions": recalc_count,
    }


def list_threshold_requests(db: Session) -> List[Dict[str, Any]]:
    """List all production-manager-submitted threshold calibration requests ordered newest first."""
    reqs = db.query(DBThresholdApprovalRequest).order_by(DBThresholdApprovalRequest.submitted_at.desc()).all()
    return [
        {
            "id": r.id,
            "submitted_by": r.submitted_by,
            "user_role": r.user_role,
            "user_id": r.user_id,
            "submitted_at": r.submitted_at,
            "parameter_name": r.parameter_name,
            "stage_or_scope": r.stage_or_scope,
            "previous_value": r.previous_value,
            "proposed_value": r.proposed_value,
            "justification": r.justification,
            "status": r.status,
            "reviewed_by": r.reviewed_by,
            "reviewed_at": r.reviewed_at,
            "review_notes": r.review_notes,
        }
        for r in reqs
    ]


def submit_threshold_request(
    db: Session,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Submit a pending threshold modification proposal and notify Plant Operations Administrators."""
    req = DBThresholdApprovalRequest(
        id=f"REQ-THR-{uuid.uuid4().hex[:4].upper()}",
        submitted_by=current_user.full_name,
        user_role=current_user.role_title,
        user_id=current_user.id,
        submitted_at=utc_now(),
        parameter_name=payload.get("parameter_name", "Stage Wastage"),
        stage_or_scope=payload.get("stage_or_scope", "Carding"),
        previous_value=float(payload.get("previous_value", 5.5)),
        proposed_value=float(payload.get("proposed_value", 6.0)),
        justification=payload.get("justification", "Fiber batch trash variation"),
        status="pending",
    )
    db.add(req)

    notif = DBAppNotification(
        id=f"NOTIF-THR-{uuid.uuid4().hex[:4].upper()}",
        category="THRESHOLD_APPROVAL",
        severity="warning",
        title=f"Threshold Calibration Request: {req.stage_or_scope}",
        description=f"{req.submitted_by} requested {req.parameter_name} change to {req.proposed_value} ({req.justification})",
        related_record_id=req.id,
        related_module="rules",
        created_at=utc_now(),
        read_status="unread",
        recipient_role="Admin",
        acknowledged=False,
    )
    db.add(notif)

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=utc_now(),
        user_id=current_user.id,
        user_name=current_user.full_name,
        user_role=current_user.role_title,
        category="THRESHOLD_CHANGE",
        action="Threshold Request Submitted",
        details=f"Submitted request {req.id} for {req.parameter_name} ({req.stage_or_scope}): {req.previous_value} -> {req.proposed_value}.",
        target_resource=req.id,
        status="SUCCESS",
        previous_value=str(req.previous_value),
        new_value=str(req.proposed_value),
    )
    db.add(audit)
    db.commit()
    return {"success": True, "request_id": req.id}


def review_threshold_request(
    db: Session,
    request_id: str,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Approve or reject a threshold request; approvals immediately update `threshold_rules` and recalculate exceptions."""
    req = db.query(DBThresholdApprovalRequest).filter_by(id=request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Threshold request not found")

    # Record approval decision metadata before applying rule changes.
    req_status = payload.get("status", "approved")
    req.status = req_status
    req.reviewed_by = current_user.full_name
    req.reviewed_at = utc_now()
    req.review_notes = payload.get("review_notes", "")

    user_id = current_user.id
    user_role = current_user.role_title

    # Approved proposals immediately patch `threshold_rules` and trigger alert recalculation.
    if req_status == "approved":
        rule = db.query(DBConfigRule).filter_by(id="default").first()
        if rule:
            param = req.parameter_name.lower()
            scope = req.stage_or_scope
            prop_val = float(req.proposed_value)

            if "wastage" in param or scope in ["Blow Room", "Carding", "Drawing", "Simplex", "Ring Spinning", "Winding"]:
                try:
                    w_dict = json.loads(rule.stage_wastage_thresholds or "{}")
                except Exception:
                    w_dict = dict(DEFAULT_STAGE_WASTAGE_DICT)

                # Derive warning tolerance at 80% of the approved critical wastage ceiling for balanced early warnings.
                if scope in w_dict:
                    w_dict[scope]["critical_pct"] = round(prop_val, 2)
                    w_dict[scope]["warning_pct"] = round(prop_val * 0.8, 2)
                else:
                    w_dict[scope] = {"warning_pct": round(prop_val * 0.8, 2), "critical_pct": round(prop_val, 2)}
                rule.stage_wastage_thresholds = json.dumps(w_dict)
            elif "critical" in param and "target" in param:
                rule.min_target_achievement_critical = prop_val
            elif "warning" in param and "target" in param:
                rule.min_target_achievement_warning = prop_val
            elif "critical" in param and "downtime" in param:
                rule.max_downtime_critical_mins = int(prop_val)
            elif "warning" in param and "downtime" in param:
                rule.max_downtime_warning_mins = int(prop_val)

            rule.last_modified_at = utc_now()
            rule.last_modified_by = req.reviewed_by
            _recalculate_exceptions(db, rule)

        audit = DBAuditEvent(
            id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
            timestamp=utc_now(),
            user_id=user_id,
            user_name=current_user.full_name,
            user_role=user_role,
            category="THRESHOLD_CHANGE",
            action="Threshold Request Approved",
            details=f"Approved {req.parameter_name} change to {req.proposed_value}. Notes: {req.review_notes or 'Approved'}",
            target_resource=req.id,
            status="SUCCESS",
        )
        db.add(audit)

        notif = DBAppNotification(
            id=f"NOTIF-THR-{uuid.uuid4().hex[:4].upper()}",
            category="THRESHOLD_APPROVAL",
            severity="info",
            title=f"Threshold Calibration Approved: {req.stage_or_scope}",
            description=f"Request {req.id} for {req.parameter_name} was approved by {req.reviewed_by}. Active limits updated to {req.proposed_value}.",
            related_record_id=req.id,
            related_module="rules",
            created_at=utc_now(),
            read_status="unread",
            recipient_role="Production Managers",
            acknowledged=False,
        )
        db.add(notif)
    else:
        audit = DBAuditEvent(
            id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
            timestamp=utc_now(),
            user_id=user_id,
            user_name=current_user.full_name,
            user_role=user_role,
            category="THRESHOLD_CHANGE",
            action=f"Threshold Request {req_status.upper()}",
            details=f"Rejected or requested more info on {req.parameter_name}. Notes: {req.review_notes or 'None'}",
            target_resource=req.id,
            status="WARNING",
        )
        db.add(audit)

        notif = DBAppNotification(
            id=f"NOTIF-THR-{uuid.uuid4().hex[:4].upper()}",
            category="THRESHOLD_APPROVAL",
            severity="warning",
            title=f"Threshold Calibration Rejected: {req.stage_or_scope}",
            description=f"Request {req.id} for {req.parameter_name} was rejected by {req.reviewed_by}. Reason: {req.review_notes or 'Standard operational limits retained.'}",
            related_record_id=req.id,
            related_module="rules",
            created_at=utc_now(),
            read_status="unread",
            recipient_role="Production Managers",
            acknowledged=False,
        )
        db.add(notif)

    db.commit()
    return {
        "success": True,
        "request": {
            "id": req.id,
            "submitted_by": req.submitted_by,
            "user_role": req.user_role,
            "user_id": req.user_id,
            "submitted_at": req.submitted_at,
            "parameter_name": req.parameter_name,
            "stage_or_scope": req.stage_or_scope,
            "previous_value": req.previous_value,
            "proposed_value": req.proposed_value,
            "justification": req.justification,
            "status": req.status,
            "reviewed_by": req.reviewed_by,
            "reviewed_at": req.reviewed_at,
            "review_notes": req.review_notes,
        },
    }
