"""Pydantic v2 schema for immutable system audit log events."""

from typing import Any, Dict, Optional

from pydantic import BaseModel


class AuditEventSchema(BaseModel):
    """Audit event DTO formatted with camelCase identity fields expected by the frontend audit tracker."""

    id: str
    timestamp: str
    userId: str
    userName: str
    userRole: str
    category: str
    action: str
    details: str
    targetResource: Optional[str] = None
    status: str = "SUCCESS"
    previous_value: Optional[Any] = None
    new_value: Optional[Any] = None
    action_result: Optional[str] = None
    related_batch_id: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None
    ipAddress: Optional[str] = None
