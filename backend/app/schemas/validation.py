"""Pydantic v2 schema for individual field-level validation quarantine errors."""

# Optional typing helper for remediation metadata
from typing import Optional

# Pydantic BaseModel base class
from pydantic import BaseModel


class ValidationErrorSchema(BaseModel):
    """Single field-level validation defect attached to a quarantined production record."""

    row_index: int  # 1-based data row index inside uploaded spreadsheet
    row_number: Optional[int] = None  # Explicit spreadsheet line number including header offset
    field: str  # Canonical ERP column name that failed validation
    column_name: Optional[str] = None  # Display/source column name alias
    code: str  # Machine-readable defect code (e.g. NEGATIVE_QTY, INVALID_STAGE)
    error_type: Optional[str] = None  # Human-readable rule category
    message: str  # Detailed defect description shown in Validation Lab
    error_description: Optional[str] = None  # Supplemental defect narrative
    severity: str  # critical (blocks KPI inclusion) vs warning (informational)
    original_value: Optional[str] = None  # Raw offending cell value
    corrected_value: Optional[str] = None  # Repaired value entered inline by user
    correction_status: Optional[str] = "pending"  # Remediation state (pending / manually_edited / resolved / warning_verified)
    expected_guidance: Optional[str] = None  # Example format/range hint for correction
    record_id: Optional[str] = None  # Linked `production_records.id`
    import_batch_id: Optional[str] = None  # Linked `import_batches.id`
