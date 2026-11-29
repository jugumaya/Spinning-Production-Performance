"""Pydantic v2 schemas for performance exceptions and review notes."""

from typing import List, Optional, Union

from pydantic import BaseModel


class ExceptionReviewNoteSchema(BaseModel):
    """Chronological triage note added by a Production Manager or Admin on a performance exception."""

    id: str
    author: str
    role: str
    timestamp: str
    note: str
    status_transition: Optional[str] = None


class PerformanceExceptionSchema(BaseModel):
    """Serialized performance anomaly item with rule thresholds, actual metrics, and workflow state."""

    id: str
    record_id: Optional[str] = None
    category: str
    severity: str
    title: str
    description: str
    log_date: str
    stage_name: str
    machine_id: str
    shift_name: str
    production_order_id: str
    triggering_rule: str
    metric_name: str
    threshold_value: Union[float, str]
    actual_value: Union[float, str]
    status: str
    created_at: str
    updated_at: str
    assigned_to: Optional[str] = None
    resolved_at: Optional[str] = None
    resolved_by: Optional[str] = None
    resolution_summary: Optional[str] = None
    review_notes: List[ExceptionReviewNoteSchema] = []
