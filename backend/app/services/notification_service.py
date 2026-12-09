"""In-app notification feed, read/acknowledgment actions, and settings persistence service.

Architectural Role (Service Layer — Notifications Domain):
- Invoked by `api/notification.py` (`/api/notifications*`).
- Reads/updates `DBAppNotification`, `DBThresholdApprovalRequest`, and alert preferences
  stored inside `DBConfigRule.notification_settings_json`, while writing interaction
  history into `DBAuditEvent`.
"""

# Standard library JSON parsing, UUID generation, and type hints
import json
import uuid
from typing import Any, Dict, List, Optional

# FastAPI error responses and SQLAlchemy session type
from fastapi import HTTPException
from sqlalchemy.orm import Session

# ORM models for alerts, audit entries, configuration defaults, threshold requests, and users
from backend.app.models import (
    DBAppNotification,
    DBAuditEvent,
    DBConfigRule,
    DBThresholdApprovalRequest,
    DBUser,
)
# Shared UTC clock helper
from backend.app.utils.datetime_utils import utc_now

# Default in-app alert toggles applied when `threshold_rules.notification_settings_json` is absent.
DEFAULT_NOTIFICATION_SETTINGS: Dict[str, bool] = {
    "in_app_critical_alerts": True,
    "in_app_warning_alerts": True,
    "notify_admins_threshold_requests": True,
    "notify_managers_approval_status": True,
    "sound_alert_enabled": True,
}


def _load_persisted_notification_settings(db: Session) -> Dict[str, bool]:
    """Read in-app notification preferences from the persisted default configuration row."""
    # Start from safe factory defaults before overlaying stored JSON flags.
    resolved = dict(DEFAULT_NOTIFICATION_SETTINGS)
    rule = db.query(DBConfigRule).filter_by(id="default").first()
    raw_json = getattr(rule, "notification_settings_json", None) if rule is not None else None
    if raw_json and isinstance(raw_json, str):
        try:
            parsed = json.loads(raw_json)
            if isinstance(parsed, dict):
                # Backward compatibility: translate legacy supervisor preference keys to production manager keys.
                if (
                    "notify_managers_approval_status" not in parsed
                    and "notify_supervisors_approval_status" in parsed
                ):
                    resolved["notify_managers_approval_status"] = bool(
                        parsed["notify_supervisors_approval_status"]
                    )
                for key in DEFAULT_NOTIFICATION_SETTINGS:
                    if key in parsed:
                        resolved[key] = bool(parsed[key])
        except (TypeError, ValueError):
            # Ignore corrupted preference JSON so alerts keep working with defaults.
            pass
    return resolved


def _parse_notification_metadata(value: Any) -> Dict[str, Any]:
    """Safely parse notification metadata without raising on malformed JSON strings."""
    if value in (None, "", {}, []):
        return {}
    if isinstance(value, dict):
        return value
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
            return parsed if isinstance(parsed, dict) else {"value": parsed}
        except (TypeError, ValueError):
            return {"raw": value}
    if hasattr(value, "__dict__"):
        return dict(value.__dict__)
    return {"value": value}


def _notification_activity_logs(db: Session, notifications: List[DBAppNotification]) -> List[Dict[str, Any]]:
    """Build a human-readable notification interaction timeline from `NOTIFICATION_ACTIVITY` audit rows."""
    # Map notifications by ID so activity log items inherit the notification category when metadata lacks one.
    notification_by_id = {notification.id: notification for notification in notifications}
    # Include legacy EMAIL_ACTIVITY category alongside NOTIFICATION_ACTIVITY for historical audit continuity.
    events = (
        db.query(DBAuditEvent)
        .filter(DBAuditEvent.category.in_(("NOTIFICATION_ACTIVITY", "EMAIL_ACTIVITY")))
        .order_by(DBAuditEvent.timestamp.desc())
        .all()
    )
    action_labels = {
        "NOTIFICATION_READ": "READ",
        "NOTIFICATION_UNREAD": "UNREAD",
        "NOTIFICATIONS_MARKED_READ": "READ",
        "ACKNOWLEDGE_NOTIFICATION": "ACKNOWLEDGED",
    }
    activity_logs = []
    for event in events:
        target = event.target_resource or ""
        # Extract the notification ID from the audit target string (e.g., "Notification NOTIF-EX-001").
        notification_id = target.removeprefix("Notification ") if target.startswith("Notification ") else (
            "ALL" if target == "All Notifications" else ""
        )
        notification = notification_by_id.get(notification_id)
        metadata = _parse_notification_metadata(event.metadata_json)
        category = metadata.get("notification_category") or (
            notification.category if notification else "ALL"
        )
        activity_logs.append(
            {
                "id": event.id,
                "notification_id": notification_id,
                "category": category,
                "action": action_labels.get(event.action, "ACTION_TAKEN"),
                "actor_name": event.user_name,
                "actor_role": event.user_role,
                "timestamp": event.timestamp,
                "details": event.details,
            }
        )
    return activity_logs


def _build_notification_audit_event(
    current_user: DBUser,
    action: str,
    details: str,
    target_resource: str,
    category: str,
) -> DBAuditEvent:
    """Create a standardized `NOTIFICATION_ACTIVITY` audit record for read/acknowledge mutations."""
    return DBAuditEvent(
        id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
        timestamp=utc_now(),
        user_id=current_user.id,
        user_name=current_user.full_name,
        user_role=current_user.role_title,
        category="NOTIFICATION_ACTIVITY",
        action=action,
        details=details,
        target_resource=target_resource,
        status="SUCCESS",
        metadata_json=json.dumps({"notification_category": category}),
    )


def get_notification_settings(db: Session) -> Dict[str, Any]:
    """Return the persisted in-app alert and sound preferences."""
    return {"settings": _load_persisted_notification_settings(db)}


def update_notification_settings(
    db: Session,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Validate boolean toggle changes and persist notification settings into `threshold_rules`."""
    # Capture before/after snapshots for the settings audit trail.
    current_settings = _load_persisted_notification_settings(db)
    previous_settings = dict(current_settings)

    updated = dict(current_settings)
    for key in DEFAULT_NOTIFICATION_SETTINGS:
        if key in payload:
            # Enforce strict booleans because form toggle payloads must not coerce arbitrary strings.
            if not isinstance(payload[key], bool):
                raise HTTPException(status_code=422, detail=f"Setting '{key}' must be a boolean.")
            updated[key] = payload[key]

    # Upsert the default threshold_rules row so notification preferences survive container restarts.
    rule = db.query(DBConfigRule).filter_by(id="default").first()
    if rule is None:
        rule = DBConfigRule(
            id="default",
            notification_settings_json=json.dumps(updated),
            last_modified_at=utc_now(),
            last_modified_by=current_user.full_name,
        )
        db.add(rule)
    else:
        rule.notification_settings_json = json.dumps(updated)
        rule.last_modified_at = utc_now()
        rule.last_modified_by = current_user.full_name

    # Log preference update with full previous/new state in the system audit trail.
    db.add(
        DBAuditEvent(
            id=f"AUD-{uuid.uuid4().hex[:8].upper()}",
            timestamp=utc_now(),
            user_id=current_user.id,
            user_name=current_user.full_name,
            user_role=current_user.role_title,
            category="NOTIFICATION_ACTIVITY",
            action="NOTIFICATION_SETTINGS_UPDATED",
            details=f"In-app notification preferences updated by {current_user.full_name}.",
            target_resource="Notification Preferences",
            status="SUCCESS",
            previous_value=json.dumps(previous_settings),
            new_value=json.dumps(updated),
            metadata_json=json.dumps({"notification_category": "ALL"}),
        )
    )
    db.commit()
    return {"success": True, "settings": updated}


def list_notifications(db: Session) -> Dict[str, Any]:
    """Return all notifications, unread counter, activity logs, threshold requests, and settings."""
    notifs = db.query(DBAppNotification).order_by(DBAppNotification.created_at.desc()).all()
    reqs = db.query(DBThresholdApprovalRequest).all()
    unread_count = db.query(DBAppNotification).filter(DBAppNotification.read_status == "unread").count()
    persisted_settings = _load_persisted_notification_settings(db)
    return {
        "total": len(notifs),
        "unread_count": unread_count,
        "notifications": [
            {
                "id": n.id,
                "category": n.category,
                "severity": n.severity,
                "title": n.title,
                "description": n.description,
                "related_record_id": n.related_record_id,
                "related_module": n.related_module,
                "created_at": n.created_at,
                "read_status": n.read_status,
                "recipient_role": n.recipient_role,
                "acknowledged": n.acknowledged,
                "acknowledged_at": n.acknowledged_at,
                "acknowledged_by": n.acknowledged_by,
                "metadata": _parse_notification_metadata(n.metadata_json)
                if getattr(n, "metadata_json", None) is not None
                else {},
            }
            for n in notifs
        ],
        "activities": _notification_activity_logs(db, notifs),
        "approvalRequests": [
            {
                "id": r.id,
                "submitted_by": r.submitted_by,
                "user_role": r.user_role,
                "submitted_at": r.submitted_at,
                "parameter_name": r.parameter_name,
                "stage_or_scope": r.stage_or_scope,
                "previous_value": r.previous_value,
                "proposed_value": r.proposed_value,
                "justification": r.justification,
                "status": r.status,
            }
            for r in reqs
        ],
        "settings": persisted_settings,
    }


def mark_notification_read(
    db: Session,
    notification_id: str,
    current_user: DBUser,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Toggle a single notification between `read` and `unread` and record an audit event if changed."""
    # Load the target notification alert or fail with 404 for unknown IDs.
    notif = db.query(DBAppNotification).filter_by(id=notification_id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    read_status = (payload or {}).get("read_status", "read")
    if read_status not in {"read", "unread"}:
        raise HTTPException(status_code=422, detail="read_status must be 'read' or 'unread'.")
    # Write an audit event only when the read state genuinely transitions to avoid noisy duplicate logs.
    if notif.read_status != read_status:
        notif.read_status = read_status
        action = "NOTIFICATION_READ" if read_status == "read" else "NOTIFICATION_UNREAD"
        db.add(
            _build_notification_audit_event(
                current_user,
                action,
                f"Notification marked as {read_status} by {current_user.full_name}.",
                f"Notification {notification_id}",
                str(notif.category),
            )
        )
    db.commit()
    return {"success": True, "id": notification_id, "read_status": read_status}


def mark_all_notifications_read(
    db: Session,
    current_user: DBUser,
) -> Dict[str, Any]:
    """Bulk-mark every notification in `app_notifications` as read and log the action."""
    # Single bulk UPDATE marks every alert read without loading full rows into memory.
    db.query(DBAppNotification).update({"read_status": "read"})
    db.add(
        _build_notification_audit_event(
            current_user,
            "NOTIFICATIONS_MARKED_READ",
            f"All in-app alerts marked as read by {current_user.full_name}.",
            "All Notifications",
            "ALL",
        )
    )
    db.commit()
    return {"success": True, "message": "All notifications marked as read"}


def acknowledge_notification(
    db: Session,
    notification_id: str,
    payload: Dict[str, Any],
    current_user: DBUser,
) -> Dict[str, Any]:
    """Acknowledge a critical alert as a production manager/admin, mark it read, and log floor response notes."""
    notif = db.query(DBAppNotification).filter_by(id=notification_id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    # Recording floor acknowledgment automatically resolves its unread badge as well.
    setattr(notif, "acknowledged", True)
    setattr(notif, "acknowledged_at", utc_now())
    notif.acknowledged_by = current_user.full_name
    setattr(notif, "read_status", "read")

    action_note = payload.get("action_note", "Floor response initiated")
    audit = _build_notification_audit_event(
        current_user,
        "ACKNOWLEDGE_NOTIFICATION",
        f"Production Manager acknowledged alert: {notif.title}. Action note: {action_note}",
        f"Notification {notification_id}",
        str(notif.category),
    )
    db.add(audit)
    db.commit()
    return {"success": True, "id": notification_id, "acknowledged": True}
