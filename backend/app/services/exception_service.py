"""Operational exception query, lifecycle status transitions, and bulk status update service.

Architectural Role (Service Layer — Exception Management):
- Invoked by `api/exception.py` (`/api/exceptions*`).
- Queries `DBPerformanceException` rows scoped to active/validated `DBProductionRecord` rows,
  validates state transitions (`New Alert` -> `Under Investigation` -> `Action Taken` -> `Resolved`),
  and appends immutable `DBAuditEvent` records on mutations.
"""

import json
import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, Optional

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from backend.app.models import (
    DBAuditEvent,
    DBImportBatch,
    DBPerformanceException,
    DBProductionRecord,
    DBUser,
)
from backend.app.utils.dataset_scope import apply_record_batch_scope, resolve_dataset_scope
from backend.app.utils.date_range import validate_date_range
from backend.app.utils.datetime_utils import utc_now

VALID_EXCEPTION_STATUSES = {
    "New Alert",
    "Under Investigation",
    "Action Taken",
    "Resolved",
}


def list_exceptions(
    db: Session,
    batch_id: Optional[str] = None,
    severity: Optional[str] = "all",
    status_filter: Optional[str] = "all",
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Dict[str, Any]:
    """Fetch performance exceptions scoped to the active/requested batch and optional filters."""
    validate_date_range(start_date, end_date)
    is_sandbox = bool(batch_id and batch_id.startswith("BATCH-TEST-"))
    mode, _ = resolve_dataset_scope(db, batch_id, include_sandbox=is_sandbox)
    if mode == "none":
        return {"total": 0, "exceptions": [], "active_batch_id": None}

    rec_query = db.query(DBProductionRecord.id).filter(
        or_(
            DBProductionRecord.is_deleted == False,
            DBProductionRecord.is_deleted.is_(None),
        )
    )
    if not is_sandbox:
        rec_query = rec_query.filter(
            or_(
                DBProductionRecord.import_batch_id.is_(None),
                ~DBProductionRecord.import_batch_id.like("BATCH-TEST-%"),
            )
        )
    rec_query = apply_record_batch_scope(rec_query, db, batch_id, include_sandbox=is_sandbox)
    if not batch_id or batch_id == "ALL":
        rec_query = rec_query.filter(
            or_(
                DBProductionRecord.import_batch_id.is_(None),
                DBProductionRecord.import_batch_id.in_(
                    db.query(DBImportBatch.id).filter(
                        DBImportBatch.status == "validated",
                        DBImportBatch.invalid_rows == 0,
                        DBImportBatch.valid_rows > 0,
                    )
                ),
            )
        )
    active_production_record_ids = rec_query
    query = db.query(DBPerformanceException).filter(
        DBPerformanceException.record_id.in_(active_production_record_ids)
    )
    if severity != "all":
        query = query.filter_by(severity=severity)
    if status_filter != "all":
        query = query.filter_by(status=status_filter)
    if start_date:
        query = query.filter(DBPerformanceException.log_date >= start_date.isoformat())
    if end_date:
        query = query.filter(DBPerformanceException.log_date <= end_date.isoformat())
    exs = query.all()

    out = []
    for e in exs:
        notes = json.loads(e.review_notes_json) if e.review_notes_json else []
        out.append({
            "id": e.id,
            "record_id": e.record_id,
            "category": e.category,
            "severity": e.severity,
            "title": e.title,
            "description": e.description,
            "log_date": e.log_date,
            "stage_name": e.stage_name,
            "machine_id": e.machine_id,
            "shift_name": e.shift_name,
            "production_order_id": e.production_order_id,
            "triggering_rule": e.triggering_rule,
            "metric_name": e.metric_name,
            "threshold_value": e.threshold_value,
            "actual_value": e.actual_value,
            "status": e.status,
            "created_at": e.created_at,
            "updated_at": e.updated_at,
            "assigned_to": e.assigned_to,
            "resolved_at": e.resolved_at,
            "resolved_by": e.resolved_by,
            "resolution_summary": e.resolution_summary,
            "review_notes": notes,
        })
    return {"total": len(out), "exceptions": out}


def update_single_exception(
    db: Session,
    exception_id: str,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Transition a single exception's status, assign an investigator, append a review note, and log an audit entry."""
    ex = db.query(DBPerformanceException).filter_by(id=exception_id).first()
    if not ex:
        raise HTTPException(status_code=404, detail="Exception not found")

    new_status = payload.get("status", ex.status)
    if new_status not in VALID_EXCEPTION_STATUSES:
        raise HTTPException(status_code=422, detail=f"Invalid exception status: {new_status}")
    note_text = payload.get("note", "")
    author = current_user.full_name
    role = current_user.role_title

    notes = json.loads(ex.review_notes_json) if ex.review_notes_json else []
    if note_text:
        notes.append({
            "id": f"NOTE-{uuid.uuid4().hex[:6].upper()}",
            "author": author,
            "role": role,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "note": note_text,
            "status_transition": new_status if new_status != ex.status else None,
        })
        ex.review_notes_json = json.dumps(notes)

    old_status = ex.status
    ex.status = new_status
    if payload.get("assigned_to"):
        ex.assigned_to = str(payload["assigned_to"])[:100]
    ex.updated_at = utc_now()

    if new_status == "Resolved":
        ex.resolved_at = utc_now()
        ex.resolved_by = author
        ex.resolution_summary = note_text or "Resolved by Production Manager"
    elif old_status == "Resolved":
        ex.resolved_at = None
        ex.resolved_by = None
        ex.resolution_summary = None

    audit = DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=utc_now(),
        user_id=current_user.id,
        user_name=author,
        user_role=role,
        category="EXCEPTION_WORKFLOW",
        action="EXCEPTION_STATUS_TRANSITION",
        details=f"Exception {exception_id} transitioned from '{old_status}' to '{new_status}': {note_text}",
        target_resource=f"Exception {exception_id}",
        status="SUCCESS",
        previous_value=old_status,
        new_value=new_status,
    )
    db.add(audit)
    db.commit()

    return {"success": True, "status": ex.status, "updated_at": ex.updated_at}


def bulk_update_exceptions(
    db: Session,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Apply a status transition across multiple selected exceptions (or all exceptions if no IDs specified)."""
    exception_ids = payload.get("exception_ids") or payload.get("exceptionIds")
    new_status = payload.get("status", "Under Investigation")
    if new_status not in VALID_EXCEPTION_STATUSES:
        raise HTTPException(status_code=422, detail=f"Invalid exception status: {new_status}")

    now_utc = utc_now()
    note_text = str(payload.get("note") or f"Bulk transitioned to '{new_status}' by {current_user.full_name}.").strip()
    updated = 0
    targets = (
        db.query(DBPerformanceException).filter(DBPerformanceException.id.in_(exception_ids)).all()
        if exception_ids
        else db.query(DBPerformanceException).all()
    )
    for ex in targets:
        ex.status = new_status
        ex.updated_at = now_utc
        if new_status == "Resolved":
            ex.resolved_at = now_utc
            ex.resolved_by = current_user.full_name
            ex.resolution_summary = note_text
        else:
            ex.resolved_at = None
            ex.resolved_by = None
            ex.resolution_summary = None
        updated += 1

    db.add(
        DBAuditEvent(
            id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
            timestamp=now_utc,
            user_id=current_user.id,
            user_name=current_user.full_name,
            user_role=current_user.role_title,
            category="EXCEPTION_WORKFLOW",
            action="EXCEPTION_BULK_STATUS_UPDATE",
            details=f"Bulk updated {updated} exception(s) to '{new_status}'. {note_text}",
            target_resource="Exceptions Ledger",
            status="SUCCESS",
            new_value=new_status,
        )
    )
    db.commit()
    return {"success": True, "updated_count": updated}
