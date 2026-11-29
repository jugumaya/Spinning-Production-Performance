"""Pydantic v2 schemas for ERP header verification and import batch metadata."""

from typing import Dict, List, Optional

from pydantic import BaseModel


class FormatVerificationSchema(BaseModel):
    """Header verification and fuzzy column-mapping summary generated before row-level validation."""

    is_format_valid: bool
    can_proceed_to_validation: bool
    required_columns: List[str]
    found_columns: List[str]
    mapped_columns: Dict[str, str] = {}
    matched_columns: List[str] = []
    missing_columns: List[str] = []
    unexpected_columns: List[str] = []
    mapping_suggestions: Dict[str, str] = {}
    messages: List[str] = []


class ImportBatchSchema(BaseModel):
    """Batch metadata summary describing an uploaded dataset, its quality counts, and active scope flag."""

    id: str
    filename: str = ""
    upload_date: str
    uploaded_by: str
    uploaded_by_id: Optional[str] = None
    user_role: Optional[str] = None
    total_rows: int
    valid_rows: int
    invalid_rows: int
    warning_rows: int = 0
    passed_rows: int = 0
    deleted_rows: int = 0
    exceptions_detected: int
    status: str
    parent_batch_id: Optional[str] = None
    version: int = 1
    correction_cycle: int = 0
    is_corrected_batch: bool = False
    original_columns: Optional[List[str]] = None
    column_mapping: Optional[Dict[str, str]] = None
    format_verified: bool = False
    format_verification: Optional[FormatVerificationSchema] = None
    is_active_scope: bool = True
