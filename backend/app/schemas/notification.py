"""Pydantic v2 schema for in-app operational notifications."""

from typing import Any, Dict, Optional

from pydantic import BaseModel


class AppNotificationSchema(BaseModel):
    """In-app notification payload surfaced in the header bell popover and notification center."""

    id: str
    category: str
    severity: str
    title: str
    description: str
    related_record_id: Optional[str] = None
    related_module: str = "exceptions"
    created_at: str
    read_status: str = "unread"
    recipient_role: str = "Production Managers"
    acknowledged: bool = False
    acknowledged_at: Optional[str] = None
    acknowledged_by: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None
