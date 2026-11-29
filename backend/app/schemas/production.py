"""Pydantic v2 schemas for raw and validated spinning production records."""

from typing import List, Optional, Union

from pydantic import BaseModel

from backend.app.schemas.validation import ValidationErrorSchema


class RawProductionRecordSchema(BaseModel):
    """Unvalidated production row submitted from spreadsheet ingestion or inline quarantine edits."""

    production_order_id: str
    log_date: str
    stage_name: str
    machine_id: str
    shift_name: str
    output_qty_kg: Union[float, str, int]
    target_qty_kg: Union[float, str, int]
    input_qty_kg: Union[float, str, int]
    downtime_mins: Optional[Union[float, str, int]] = 0
    batch_no: Optional[str] = "BATCH-STD"
    operator_name: Optional[str] = "Unassigned"
    yarn_count: Optional[str] = "30s Ne Combed"
    manually_edited: Optional[bool] = False
    edit_note: Optional[str] = None


class ProductionRecordSchema(BaseModel):
    """Serialized production record returned to the UI including computed KPIs and soft-delete status."""

    id: str
    import_batch_id: Optional[str] = None
    row_index: int
    production_order_id: str
    log_date: str
    stage_name: str
    machine_id: str
    shift_name: str
    output_qty_kg: float
    target_qty_kg: float
    input_qty_kg: float
    downtime_mins: int
    batch_no: str
    operator_name: str
    yarn_count: str
    target_achievement_pct: Optional[float] = None
    wastage_qty_kg: Optional[float] = None
    wastage_pct: Optional[float] = None
    efficiency_pct: Optional[float] = None
    is_valid: bool
    validation_errors: List[ValidationErrorSchema] = []
    manually_edited: Optional[bool] = False
    edit_note: Optional[str] = None
    is_deleted: Optional[bool] = False
    deleted_at: Optional[str] = None
    deleted_by: Optional[str] = None
    deletion_reason: Optional[str] = None
