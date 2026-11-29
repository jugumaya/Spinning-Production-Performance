"""Append-only system audit log query and event recording service.

Architectural Role (Service Layer — Audit Compliance):
- Invoked by `api/audit.py` (`/api/audit-events*`).
- Queries `DBAuditEvent` rows with UTC date-range and actor/category filters, and appends
  server-attributed `DBAuditEvent` records using the client IP extracted by the API layer.
"""

import json
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, Optional, cast

from fastapi import HTTPException
from sqlalchemy.orm import Session

from backend.app.models import DBAuditEvent, DBImportBatch, DBUser
from backend.app.utils.date_range import validate_date_range
from backend.app.utils.datetime_utils import as_utc_datetime, utc_now


def _parse_metadata(raw_json: Optional[str]) -> Optional[Dict[str, Any]]:
    """Safely deserialize JSON-encoded audit metadata for API responses."""
    if not raw_json:
        return None
    try:
        parsed = json.loads(raw_json)
        return parsed if isinstance(parsed, dict) else {"value": parsed}
    except Exception:
        return None


def list_audit_events(
    db: Session,
    category: Optional[str] = "all",
    status_filter: Optional[str] = "all",
    user_id: Optional[str] = "all",
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Dict[str, Any]:
    """Retrieve chronological immutable audit logs filtered by category, status, actor, and UTC date range."""
    validate_date_range(start_date, end_date)
    query = db.query(DBAuditEvent).order_by(DBAuditEvent.timestamp.desc())
    if category != "all":
        query = query.filter_by(category=category)
    if status_filter != "all":
        query = query.filter_by(status=status_filter)
    if user_id != "all":
        query = query.filter_by(user_id=user_id)
    if start_date:
        query = query.filter(DBAuditEvent.timestamp >= datetime.combine(start_date, time.min, tzinfo=timezone.utc))
    if end_date:
        query = query.filter(
            DBAuditEvent.timestamp < datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=timezone.utc)
        )
    events = query.all()
    return {
        "total": len(events),
        "immutability_guarantee": "ENFORCED (API Mutation Gate HTTP 403; Optional PostgreSQL Triggers in database/supabase_schema.sql)",
        "events": [
            {
                "id": e.id,
                "timestamp": e.timestamp,
                "userId": e.user_id,
                "userName": e.user_name,
                "userRole": e.user_role,
                "category": e.category,
                "action": e.action,
                "details": e.details,
                "targetResource": e.target_resource,
                "status": e.status,
                "ip_address": str(e.ip_address) if e.ip_address is not None else None,
                "ipAddress": str(e.ip_address) if e.ip_address is not None else None,
                "previous_value": e.previous_value,
                "new_value": e.new_value,
                "action_result": e.action_result,
                "related_batch_id": e.related_batch_id,
                "metadata": _parse_metadata(cast(Optional[str], e.metadata_json)),
            }
            for e in events
        ],
    }


def append_audit_event(
    db: Session,
    payload: Dict[str, Any],
    current_user: DBUser,
    client_ip: str,
) -> Dict[str, Any]:
    """Append a new server-attributed audit event for the authenticated user."""
    metadata = payload.get("metadata")
    metadata_str = json.dumps(metadata) if isinstance(metadata, (dict, list)) else payload.get("metadata_json")
    try:
        event_timestamp = as_utc_datetime(payload.get("timestamp")) or utc_now()
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=f"Invalid timestamp: {exc}") from exc

    related_batch_id = payload.get("related_batch_id")
    if related_batch_id and not db.query(DBImportBatch.id).filter_by(id=related_batch_id).first():
        raise HTTPException(status_code=404, detail="Related import batch not found")

    ev = DBAuditEvent(
        id=f"AUD-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}",
        timestamp=event_timestamp,
        user_id=current_user.id,
        user_name=current_user.full_name,
        user_role=current_user.role_title,
        category=payload.get("category", "USER_OPERATION"),
        action=payload.get("action", "OP_EVENT"),
        details=payload.get("details", ""),
        target_resource=payload.get("targetResource"),
        status=payload.get("status", "SUCCESS"),
        ip_address=client_ip,
        previous_value=str(payload["previous_value"]) if payload.get("previous_value") is not None else None,
        new_value=str(payload["new_value"]) if payload.get("new_value") is not None else None,
        action_result=payload.get("action_result"),
        related_batch_id=related_batch_id,
        metadata_json=metadata_str,
    )
    db.add(ev)
    db.commit()
    ip_address = str(ev.ip_address) if ev.ip_address is not None else None
    return {
        "success": True,
        "event": {
            "id": ev.id,
            "timestamp": ev.timestamp,
            "ip_address": ip_address,
            "ipAddress": ip_address,
        },
    }

