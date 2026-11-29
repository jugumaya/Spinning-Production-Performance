"""Machine maintenance incident CRUD, stoppage classification, and MTTR summary service.

Architectural Role (Service Layer — Maintenance Domain):
- Invoked by `api/maintenance.py` (`/api/maintenance*`).
- Merges production-derived downtime incidents (`MAINT-PROD-{record_id}`) with manual
  maintenance tickets in `DBMaintenanceIncident`, computes scheduled vs. unscheduled
  downtime and MTTR, and writes immutable `DBAuditEvent` records on mutations.
"""

import uuid
from datetime import date as date_type, datetime, timezone
from typing import Any, Dict, Optional

from fastapi import HTTPException
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from backend.app.models import (
    DBAuditEvent,
    DBImportBatch,
    DBMaintenanceIncident,
    DBProductionRecord,
    DBUser,
)
from backend.app.utils.constants import STANDARD_REASON_CODES
from backend.app.utils.dataset_scope import apply_record_batch_scope, resolve_dataset_scope
from backend.app.utils.date_range import validate_date_range
from backend.app.utils.datetime_utils import as_utc_datetime, utc_now


def _serialize_incident(inc: DBMaintenanceIncident) -> Dict[str, Any]:
    return {
        "id": inc.id,
        "machine_id": inc.machine_id,
        "stage_name": inc.stage_name,
        "shift_name": inc.shift_name,
        "log_date": inc.log_date,
        "duration_mins": inc.duration_mins,
        "downtime_type": inc.downtime_type,
        "reason_code": inc.reason_code,
        "reason_category": inc.reason_category,
        "description": inc.description,
        "corrective_action": inc.corrective_action,
        "technician_name": inc.technician_name,
        "status": inc.status,
        "production_order_id": inc.production_order_id,
        "estimated_output_loss_kg": inc.estimated_output_loss_kg,
        "created_at": inc.created_at,
        "resolved_at": inc.resolved_at,
    }


def list_maintenance_incidents(
    db: Session,
    batch_id: Optional[str] = None,
    start_date: Optional[date_type] = None,
    end_date: Optional[date_type] = None,
) -> Dict[str, Any]:
    """List maintenance incidents, compute downtime & MTTR summaries, and include standard reason codes."""
    validate_date_range(start_date, end_date)
    # Sandbox QA batches stay isolated unless explicitly targeted via `BATCH-TEST-*`.
    is_sandbox = bool(batch_id and batch_id.startswith("BATCH-TEST-"))
    mode, _ = resolve_dataset_scope(db, batch_id, include_sandbox=is_sandbox)

    # Collect valid, non-deleted production record IDs in scope so auto-generated `MAINT-PROD-{id}`
    # downtime entries follow the active dataset without leaking quarantined or other-batch records.
    if mode == "none":
        active_prod_ids = []
    else:
        eligible_batches = db.query(DBImportBatch.id).filter(
            DBImportBatch.status == "validated",
            DBImportBatch.invalid_rows == 0,
            DBImportBatch.valid_rows > 0,
        )
        prod_query = db.query(DBProductionRecord.id).filter(
            and_(
                or_(DBProductionRecord.is_deleted == False, DBProductionRecord.is_deleted.is_(None)),
                DBProductionRecord.is_valid == True,
            )
        )
        if not is_sandbox:
            prod_query = prod_query.filter(
                or_(
                    DBProductionRecord.import_batch_id.is_(None),
                    ~DBProductionRecord.import_batch_id.like("BATCH-TEST-%"),
                )
            )
        prod_query = apply_record_batch_scope(prod_query, db, batch_id, include_sandbox=is_sandbox)
        if not batch_id or batch_id == "ALL":
            prod_query = prod_query.filter(
                or_(
                    DBProductionRecord.import_batch_id.is_(None),
                    DBProductionRecord.import_batch_id.in_(eligible_batches),
                )
            )
        active_prod_ids = [row[0] for row in prod_query.all()]
    active_maint_ids = [f"MAINT-PROD-{rid}"[:100] for rid in active_prod_ids]

    # Always keep manual maintenance logs while filtering `MAINT-PROD-*` rows to the resolved production scope.
    query = db.query(DBMaintenanceIncident).order_by(DBMaintenanceIncident.log_date.desc())
    if mode == "none":
        query = query.filter(DBMaintenanceIncident.id == "__NONE__")
    elif active_maint_ids:
        query = query.filter(
            or_(
                ~DBMaintenanceIncident.id.like("MAINT-PROD-%"),
                DBMaintenanceIncident.id.in_(active_maint_ids),
            )
        )
    else:
        query = query.filter(~DBMaintenanceIncident.id.like("MAINT-PROD-%"))
    if start_date:
        query = query.filter(DBMaintenanceIncident.log_date >= start_date.isoformat())
    if end_date:
        query = query.filter(DBMaintenanceIncident.log_date <= end_date.isoformat())
    incidents = query.all()

    # Aggregate total, unscheduled, and scheduled downtime; MTTR uses unscheduled breakdowns only.
    tot_dwn = sum(int(getattr(i, "duration_mins", 0) or 0) for i in incidents)
    unsch_dwn = sum(
        int(getattr(i, "duration_mins", 0) or 0)
        for i in incidents
        if str(getattr(i, "downtime_type", "") or "") == "unscheduled"
    )
    sch_dwn = float(tot_dwn - unsch_dwn)

    unsch_count = len([
        i for i in incidents if str(getattr(i, "downtime_type", "") or "") == "unscheduled"
    ])
    mttr = round(float(unsch_dwn) / unsch_count, 1) if unsch_count > 0 else 0.0

    # Identify worst-performing machine and most frequent stoppage code across the filtered slice.
    machine_downtime_totals: Dict[str, int] = {}
    reason_counts: Dict[str, int] = {}
    for inc in incidents:
        m_id = str(getattr(inc, "machine_id", "") or "").strip()
        if m_id:
            machine_downtime_totals[m_id] = machine_downtime_totals.get(m_id, 0) + int(getattr(inc, "duration_mins", 0) or 0)
        r_code = str(getattr(inc, "reason_code", "") or "").strip()
        if r_code:
            reason_counts[r_code] = reason_counts.get(r_code, 0) + 1

    highest_downtime_machine = (
        max(machine_downtime_totals, key=lambda m: machine_downtime_totals[m])
        if machine_downtime_totals
        else "N/A"
    )
    most_frequent_reason = (
        max(reason_counts, key=lambda r: reason_counts[r])
        if reason_counts
        else "N/A"
    )

    summary = {
        "total_incidents": len(incidents),
        "total_downtime_mins": tot_dwn,
        "scheduled_downtime_mins": sch_dwn,
        "unscheduled_downtime_mins": unsch_dwn,
        "scheduled_percentage": round((sch_dwn / float(tot_dwn)) * 100.0, 1) if tot_dwn > 0 else 0.0,
        "unscheduled_percentage": round((float(unsch_dwn) / float(tot_dwn)) * 100.0, 1) if tot_dwn > 0 else 0.0,
        "mttr_mins": mttr,
        "in_progress_count": len([
            i for i in incidents if str(getattr(i, "status", "") or "") == "In Progress"
        ]),
        "resolved_count": len([
            i for i in incidents if str(getattr(i, "status", "") or "") == "Resolved"
        ]),
        "scheduled_count": len([
            i for i in incidents if str(getattr(i, "status", "") or "") == "Scheduled"
        ]),
        "highest_downtime_machine": highest_downtime_machine,
        "most_frequent_reason": most_frequent_reason,
    }

    return {
        "total": len(incidents),
        "incidents": [_serialize_incident(i) for i in incidents],
        "summary": summary,
        "reasonCodes": STANDARD_REASON_CODES,
    }


def create_maintenance_incident(
    db: Session,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Log a new machine maintenance incident and emit a corresponding audit event."""
    m_id = payload.get("id") or f"MAINT-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{uuid.uuid4().hex[:3].upper()}"
    inc = DBMaintenanceIncident(
        id=m_id,
        machine_id=payload.get("machine_id", "RF-01"),
        stage_name=payload.get("stage_name", "Ring Spinning"),
        shift_name=payload.get("shift_name", "Shift A"),
        log_date=payload.get("log_date") or payload.get("date") or datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        duration_mins=int(payload.get("duration_mins", 30)),
        downtime_type=payload.get("downtime_type", "unscheduled"),
        reason_code=payload.get("reason_code", "MECH-BRG"),
        reason_category=payload.get("reason_category", "Mechanical"),
        description=payload.get("description", "Maintenance incident logged"),
        corrective_action=payload.get("corrective_action") or payload.get("action_taken", "Inspected and resolved"),
        technician_name=payload.get("technician_name", "Floor Maintenance Team"),
        status=payload.get("status", "Resolved"),
        production_order_id=payload.get("production_order_id", ""),
        estimated_output_loss_kg=float(payload.get("estimated_output_loss_kg", 0.0)),
        created_at=as_utc_datetime(payload.get("created_at")) or utc_now(),
        resolved_at=as_utc_datetime(payload.get("resolved_at")),
    )
    db.add(inc)

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=utc_now(),
        user_id=current_user.id,
        user_name=current_user.full_name,
        user_role=current_user.role_title,
        category="USER_OPERATION",
        action="Maintenance Incident Logged",
        details=f"Logged maintenance event {inc.id} on machine {inc.machine_id} ({inc.duration_mins} mins, {inc.reason_code})",
        target_resource=inc.machine_id,
        status="SUCCESS",
    )
    db.add(audit)
    db.commit()

    return {
        "success": True,
        "incident": _serialize_incident(inc),
    }


def update_maintenance_incident(
    db: Session,
    incident_id: str,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Update editable fields on an existing maintenance incident with 0-1440 minute bounds checks."""
    inc = db.query(DBMaintenanceIncident).filter_by(id=incident_id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")

    old_status = inc.status
    allowed_fields = {
        "machine_id",
        "stage_name",
        "shift_name",
        "log_date",
        "duration_mins",
        "downtime_type",
        "reason_code",
        "reason_category",
        "description",
        "corrective_action",
        "technician_name",
        "status",
        "production_order_id",
        "estimated_output_loss_kg",
        "resolved_at",
    }
    for k, v in payload.items():
        if k in allowed_fields and hasattr(inc, k):
            if k == "duration_mins":
                dur = int(v)
                if dur < 0 or dur > 1440:
                    raise HTTPException(status_code=422, detail="duration_mins must be between 0 and 1440.")
                setattr(inc, k, dur)
            elif k == "estimated_output_loss_kg":
                setattr(inc, k, max(0.0, float(v)))
            elif k == "resolved_at":
                try:
                    setattr(inc, k, as_utc_datetime(v))
                except (TypeError, ValueError) as exc:
                    raise HTTPException(status_code=422, detail=f"Invalid {k} timestamp: {exc}") from exc
            else:
                setattr(inc, k, v)

    if inc.status == "Resolved" and inc.resolved_at is None:
        inc.resolved_at = utc_now()
    elif inc.status != "Resolved" and "status" in payload and "resolved_at" not in payload:
        inc.resolved_at = None

    db.add(
        DBAuditEvent(
            id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
            timestamp=utc_now(),
            user_id=current_user.id,
            user_name=current_user.full_name,
            user_role=current_user.role_title,
            category="USER_OPERATION",
            action="Maintenance Incident Updated",
            details=f"Updated maintenance incident {inc.id} on {inc.machine_id} (status: {old_status} -> {inc.status}).",
            target_resource=inc.machine_id,
            status="SUCCESS",
            previous_value=str(old_status) if old_status is not None else None,
            new_value=str(inc.status) if inc.status is not None else None,
        )
    )
    db.commit()
    return {
        "success": True,
        "incident": _serialize_incident(inc),
    }


def delete_maintenance_incident(
    db: Session,
    incident_id: str,
    current_user: DBUser,
) -> Dict[str, Any]:
    """Permanently delete a maintenance incident record and write an audit log entry."""
    inc = db.query(DBMaintenanceIncident).filter_by(id=incident_id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    machine_id = inc.machine_id
    reason_code = inc.reason_code
    db.delete(inc)
    db.add(
        DBAuditEvent(
            id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
            timestamp=utc_now(),
            user_id=current_user.id,
            user_name=current_user.full_name,
            user_role=current_user.role_title,
            category="USER_OPERATION",
            action="Maintenance Incident Deleted",
            details=f"Deleted maintenance incident {incident_id} on machine {machine_id} ({reason_code}).",
            target_resource=machine_id,
            status="SUCCESS",
        )
    )
    db.commit()
    return {"success": True}
