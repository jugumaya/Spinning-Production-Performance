"""Pydantic v2 schemas for raw and validated spinning production records."""

# Typing helpers for optional fields and nested validation errors
from typing import List, Optional

# Pydantic BaseModel base class
from pydantic import BaseModel

# Nested validation error schema serialized on each production record
from backend.app.schemas.validation import ValidationErrorSchema


class ProductionRecordSchema(BaseModel):
    """Serialized production record returned to the UI including computed KPIs and soft-delete status."""

    id: str  # Unique record identifier
    import_batch_id: Optional[str] = None  # Parent batch ID
    row_index: int  # 1-based source row number
    production_order_id: str  # ERP order code
    log_date: str  # Canonical YYYY-MM-DD date string
    stage_name: str  # Normalized spinning stage
    machine_id: str  # Normalized machine identifier
    shift_name: str  # Display-normalized shift label
    output_qty_kg: float  # Actual output weight (kg)
    target_qty_kg: float  # Planned target weight (kg)
    input_qty_kg: float  # Input weight (kg)
    downtime_mins: int  # Stoppage minutes
    batch_no: str  # Lot/batch code
    operator_name: str  # Floor operator name
    yarn_count: str  # Yarn count label
    target_achievement_pct: Optional[float] = None  # Computed achievement % (output / target * 100)
    wastage_qty_kg: Optional[float] = None  # Computed waste kg (input - output)
    wastage_pct: Optional[float] = None  # Computed waste % (wastage / input * 100)
    efficiency_pct: Optional[float] = None  # Computed machine/production efficiency %
    is_valid: bool  # True when record passed all critical Tier-2 rules
    validation_errors: List[ValidationErrorSchema] = []  # Field-level defects attached to quarantined rows
    manually_edited: Optional[bool] = False  # True after manager/admin inline edit
    edit_note: Optional[str] = None  # Reason recorded for inline edit
    is_deleted: Optional[bool] = False  # Soft-delete flag
    deleted_at: Optional[str] = None  # ISO deletion timestamp
    deleted_by: Optional[str] = None  # Actor who excluded the record
    deletion_reason: Optional[str] = None  # Reason for soft deletion
