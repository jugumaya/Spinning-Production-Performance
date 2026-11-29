"""Pydantic v2 schema for individual field-level validation quarantine errors."""

from typing import Optional

from pydantic import BaseModel


class ValidationErrorSchema(BaseModel):
    """Single field-level validation defect attached to a quarantined production record."""

    row_index: int
    row_number: Optional[int] = None
    field: str
    column_name: Optional[str] = None
    code: str
    error_type: Optional[str] = None
    message: str
    error_description: Optional[str] = None
    severity: str
    original_value: Optional[str] = None
    corrected_value: Optional[str] = None
    correction_status: Optional[str] = "pending"
    expected_guidance: Optional[str] = None
    record_id: Optional[str] = None
    import_batch_id: Optional[str] = None
