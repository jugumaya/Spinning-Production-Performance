"""Pydantic v2 schemas for performance exceptions and review notes."""

# Typing utilities for note lists and numeric/string threshold metrics
from typing import List, Optional, Union

# Pydantic BaseModel base class
from pydantic import BaseModel


class ExceptionReviewNoteSchema(BaseModel):
    """Chronological triage note added by a Production Manager or Admin on a performance exception."""

    id: str  # Unique review comment identifier
    author: str  # Full name of reviewer
    role: str  # RBAC role of reviewer
    timestamp: str  # ISO-8601 timestamp when note was added
    note: str  # Operational investigation text
    status_transition: Optional[str] = None  # Optional status change notation (e.g. 'New Alert -> Resolved')


class PerformanceExceptionSchema(BaseModel):
    """Serialized performance anomaly item with rule thresholds, actual metrics, and workflow state."""

    id: str  # Unique exception alert identifier
    record_id: Optional[str] = None  # Originating `production_records.id`
    category: str  # Exception classification (Target Achievement / Wastage / Downtime)
    severity: str  # Severity tier (Critical / Warning)
    title: str  # Short alert headline
    description: str  # Detailed explanation of rule violation
    log_date: str  # Production date (YYYY-MM-DD)
    stage_name: str  # Spinning stage name
    machine_id: str  # Machine ID under investigation
    shift_name: str  # Shift label
    production_order_id: str  # Linked ERP order ID
    triggering_rule: str  # Rule identifier that triggered the exception
    metric_name: str  # Evaluated KPI field name
    threshold_value: Union[float, str]  # Configured threshold limit
    actual_value: Union[float, str]  # Observed KPI value from production record
    status: str  # Current workflow status
    created_at: str  # ISO creation timestamp
    updated_at: str  # ISO last-modified timestamp
    assigned_to: Optional[str] = None  # Investigator name/assignee
    resolved_at: Optional[str] = None  # ISO resolution timestamp
    resolved_by: Optional[str] = None  # User who closed the exception
    resolution_summary: Optional[str] = None  # Root cause / corrective action note
    review_notes: List[ExceptionReviewNoteSchema] = []  # Chronological audit notes attached during triage
