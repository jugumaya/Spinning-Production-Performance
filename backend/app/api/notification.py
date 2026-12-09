"""In-app notification feed, read/acknowledgment actions, and alert preference routes.

Architectural Role (API Layer — Notifications):
- Serves `/api/notifications*` routes and delegates feed aggregation, read/ack
  state transitions, and preference persistence to `notification_service`.
"""

# Typing helpers for notification update payloads
from typing import Any, Dict, Optional

# FastAPI routing and SQLAlchemy session dependency
from fastapi import APIRouter, Body, Depends
from sqlalchemy.orm import Session

# Auth & RBAC guards (`require_production_manager_or_admin` restricts alert setting writes & acknowledgments)
from backend.app.core.dependencies import get_current_user, get_db, require_production_manager_or_admin
from backend.app.models import DBUser
from backend.app.services import notification_service

# Mount notification routes under `/api/notifications` requiring valid Bearer JWT
router = APIRouter(
    prefix="/api/notifications",
    tags=["Notifications"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/settings")
def get_notification_settings(db: Session = Depends(get_db)):
    """Retrieve Persisted Alert & Sound Preferences.

    - Endpoint: `GET /api/notifications/settings` (`get_current_user`)
    - Request Source: `NotificationModal` / `test_api.py`
    - Parameters / Payload: None
    - Router / Service: `notification.py:get_notification_settings()` -> `notification_service.get_notification_settings()`
    - Database Interaction: Reads `threshold_rules.notification_settings_json` (`id='default'`)
    - Response: `200 OK` `{ settings: { in_app_critical_alerts, in_app_warning_alerts, notify_admins_threshold_requests, notify_managers_approval_status, sound_alert_enabled } }`
    - Error Responses: `401 Unauthorized`
    """
    # Read stored alert dispatch flags from `threshold_rules`
    return notification_service.get_notification_settings(db)


@router.put("/settings")
def update_notification_settings(
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Persist In-App Notification Preferences.

    - Endpoint: `PUT /api/notifications/settings` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleUpdateNotificationSettings`) from `NotificationModal`
    - Parameters / Payload: JSON boolean flags (`in_app_critical_alerts`, `in_app_warning_alerts`, etc.)
    - Router / Service: `notification.py:update_notification_settings()` -> `notification_service.update_notification_settings()`
    - Database Interaction: Updates `threshold_rules.notification_settings_json` and logs `NOTIFICATION_SETTINGS_UPDATED` to `system_audit_logs`
    - Response: `200 OK` `{ success: true, settings }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden`, `422 Unprocessable Entity` (non-boolean field)
    """
    _ = authorized
    # Persist updated toggle preferences and append audit record
    return notification_service.update_notification_settings(db, payload, current_user)


@router.get("")
def get_notifications(db: Session = Depends(get_db)):
    """Fetch Notifications Feed, Activity Logs & Threshold Approval Requests.

    - Endpoint: `GET /api/notifications` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`fetchData`) -> `Header` badge & `NotificationModal`
    - Parameters / Payload: None
    - Router / Service: `notification.py:get_notifications()` -> `notification_service.list_notifications()`
    - Database Interaction: Queries `app_notifications`, `threshold_approval_requests`, `threshold_rules`, and `system_audit_logs`
    - Response: `200 OK` `{ total, unread_count, notifications, activities, approvalRequests, settings }`
    - Error Responses: `401 Unauthorized`
    """
    return notification_service.list_notifications(db)


@router.patch("/{id}/read")
def mark_notification_read(
    id: str,
    payload: Optional[Dict[str, Any]] = Body(None),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Toggle Read/Unread Status on a Single Notification.

    - Endpoint: `PATCH /api/notifications/{id}/read` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`handleMarkNotificationRead`) from `NotificationModal`
    - Parameters / Payload: Path `id`; optional JSON `{ read_status: 'read' | 'unread' }`
    - Router / Service: `notification.py:mark_notification_read()` -> `notification_service.mark_notification_read()`
    - Database Interaction: Updates `app_notifications.read_status` and appends `NOTIFICATION_READ`/`NOTIFICATION_UNREAD` to `system_audit_logs`
    - Response: `200 OK` `{ success: true, id, read_status }`
    - Error Responses: `401 Unauthorized`, `404 Not Found`, `422 Unprocessable Entity`
    """
    # Toggle single alert read/unread state in `app_notifications` and audit
    return notification_service.mark_notification_read(
        db, id, current_user, payload=payload
    )


@router.post("/mark-all-read")
def mark_all_notifications_read(
    payload: Optional[Dict[str, Any]] = Body(None),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Mark All In-App Notifications as Read.

    - Endpoint: `POST /api/notifications/mark-all-read` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`handleMarkAllNotificationsRead`) from `NotificationModal`
    - Parameters / Payload: Optional JSON body (unused)
    - Router / Service: `notification.py:mark_all_notifications_read()` -> `notification_service.mark_all_notifications_read()`
    - Database Interaction: Bulk-updates `app_notifications.read_status = 'read'` and logs `NOTIFICATIONS_MARKED_READ`
    - Response: `200 OK` `{ success: true, message }`
    - Error Responses: `401 Unauthorized`
    """
    _ = payload
    # Bulk-mark unread notifications as read and append audit event
    return notification_service.mark_all_notifications_read(db, current_user)


@router.patch("/{id}/acknowledge")
@router.put("/{id}/acknowledge")
def acknowledge_notification(
    id: str,
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Acknowledge Critical Operational Alert with Floor Action Note.

    - Endpoint: `PATCH /api/notifications/{id}/acknowledge` and `PUT /api/notifications/{id}/acknowledge` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleAcknowledgeNotification`) from `NotificationModal`
    - Parameters / Payload: Path `id`; JSON `{ action_note?: string }`
    - Router / Service: `notification.py:acknowledge_notification()` -> `notification_service.acknowledge_notification()`
    - Database Interaction: Marks `app_notifications` acknowledged + read and records `ACKNOWLEDGE_NOTIFICATION` in `system_audit_logs`
    - Response: `200 OK` `{ success: true, id, acknowledged: true }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden`, `404 Not Found`
    """
    _ = authorized
    # Record formal acknowledgment timestamp/note and append audit log entry
    return notification_service.acknowledge_notification(db, id, payload, current_user)
