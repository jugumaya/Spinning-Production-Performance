"""Canonical ERP column metadata, header canonicalization, and Tier-1 header verification helpers."""

import re
from typing import Any, Dict, List, Optional

# Canonical mandatory columns expected in ERP production CSV/Excel uploads.
REQUIRED_EXPORT_FIELDS: List[Dict[str, Any]] = [
    {
        "field": "production_order_id",
        "required": True,
        "format": "String",
        "description": "Unique ERP production order ID (e.g., PO-2026-1042)",
    },
    {
        "field": "log_date",
        "required": True,
        "format": "YYYY-MM-DD",
        "description": "Production log date",
    },
    {
        "field": "stage_name",
        "required": True,
        "format": "String",
        "description": "Blow Room, Carding, Drawing, Simplex, Ring Spinning, Winding",
    },
    {
        "field": "machine_id",
        "required": True,
        "format": "String",
        "description": "Spinning machine ID (e.g., BR-01, CD-02, RF-01)",
    },
    {
        "field": "shift_name",
        "required": True,
        "format": "String",
        "description": "Shift A (Morning Shift), Shift B (Evening Shift), or Shift C (Night Shift) (ERP codes: Shift A, Shift B, Shift C)",
    },
    {
        "field": "output_qty_kg",
        "required": True,
        "format": "Decimal",
        "description": "Non-negative output quantity (kg)",
    },
    {
        "field": "target_qty_kg",
        "required": True,
        "format": "Decimal",
        "description": "Positive planned target quantity (> 0 kg)",
    },
    {
        "field": "input_qty_kg",
        "required": True,
        "format": "Decimal",
        "description": "Non-negative input material quantity (kg)",
    },
]

OPTIONAL_EXPORT_FIELDS: List[Dict[str, Any]] = [
    {
        "field": "downtime_mins",
        "required": False,
        "format": "Integer",
        "description": "Machine stoppage duration in minutes (defaults to 0)",
    },
    {
        "field": "batch_no",
        "required": False,
        "format": "String",
        "description": "Lot or batch reference number (defaults to BATCH-STD)",
    },
    {
        "field": "operator_name",
        "required": False,
        "format": "String",
        "description": "Assigned shift operator name (defaults to Unassigned)",
    },
    {
        "field": "yarn_count",
        "required": False,
        "format": "String",
        "description": "Yarn count specification (defaults to 30s Ne Combed)",
    },
]

REQUIRED_COLUMN_NAMES: List[str] = [item["field"] for item in REQUIRED_EXPORT_FIELDS]
OPTIONAL_COLUMN_NAMES: List[str] = [item["field"] for item in OPTIONAL_EXPORT_FIELDS]
EXPECTED_EXPORT_COLUMNS: List[str] = REQUIRED_COLUMN_NAMES + OPTIONAL_COLUMN_NAMES
ALL_KNOWN_COLUMNS = set(EXPECTED_EXPORT_COLUMNS)
_CANONICAL_LOWER_MAP: Dict[str, str] = {col.lower(): col for col in EXPECTED_EXPORT_COLUMNS}

# Normalized token-to-canonical-column alias dictionary used to suggest mappings for non-standard headers.
HEADER_ALIAS_MAP: Dict[str, str] = {
    "productionorderid": "production_order_id",
    "orderid": "production_order_id",
    "poid": "production_order_id",
    "pono": "production_order_id",
    "orderno": "production_order_id",
    "productionorder": "production_order_id",
    "prodorderid": "production_order_id",
    "logdate": "log_date",
    "date": "log_date",
    "proddate": "log_date",
    "productiondate": "log_date",
    "shiftdate": "log_date",
    "entrydate": "log_date",
    "stagename": "stage_name",
    "stage": "stage_name",
    "department": "stage_name",
    "dept": "stage_name",
    "processstage": "stage_name",
    "spinningstage": "stage_name",
    "machineid": "machine_id",
    "machine": "machine_id",
    "machineno": "machine_id",
    "machinecode": "machine_id",
    "frameid": "machine_id",
    "shiftname": "shift_name",
    "shift": "shift_name",
    "shiftcode": "shift_name",
    "shiftid": "shift_name",
    "outputqtykg": "output_qty_kg",
    "outputkg": "output_qty_kg",
    "output": "output_qty_kg",
    "actualoutput": "output_qty_kg",
    "actualoutputkg": "output_qty_kg",
    "actualqty": "output_qty_kg",
    "prodqty": "output_qty_kg",
    "targetqtykg": "target_qty_kg",
    "targetkg": "target_qty_kg",
    "target": "target_qty_kg",
    "plannedqty": "target_qty_kg",
    "plannedqtykg": "target_qty_kg",
    "targetoutput": "target_qty_kg",
    "inputqtykg": "input_qty_kg",
    "inputkg": "input_qty_kg",
    "input": "input_qty_kg",
    "feedqty": "input_qty_kg",
    "feedkg": "input_qty_kg",
    "inputmaterialkg": "input_qty_kg",
    "rawinputkg": "input_qty_kg",
    "downtimemins": "downtime_mins",
    "downtime": "downtime_mins",
    "stoppagemins": "downtime_mins",
    "downtimeminutes": "downtime_mins",
    "batchno": "batch_no",
    "batch": "batch_no",
    "lotno": "batch_no",
    "lotnumber": "batch_no",
    "operatorname": "operator_name",
    "operator": "operator_name",
    "workername": "operator_name",
    "yarncount": "yarn_count",
    "count": "yarn_count",
    "necount": "yarn_count",
}


def _normalize_header_token(col: str) -> str:
    """Lowercase and strip punctuation/spaces from a spreadsheet header for fuzzy alias matching."""
    return re.sub(r"[^a-z0-9]", "", str(col or "").strip().lower())


def canonicalize_erp_column_name(col: Any) -> Optional[str]:
    """Map an exact case-insensitive header name to its canonical ERP column identifier."""
    if col is None:
        return None
    cleaned = str(col).strip()
    if not cleaned:
        return None
    return _CANONICAL_LOWER_MAP.get(cleaned.lower())


def canonicalize_erp_record(record: Dict[str, Any]) -> Dict[str, Any]:
    """Rewrite known case-variant keys in a raw row dictionary to canonical snake_case field names."""
    canonical: Dict[str, Any] = {}
    for key, value in record.items():
        canonical_key = canonicalize_erp_column_name(key)
        if canonical_key is not None:
            canonical[canonical_key] = value
        else:
            canonical[key] = value
    return canonical


def validate_file_headers(
    columns: List[str],
    column_mapping: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Verify uploaded file headers against required ERP columns and compute alias suggestions."""
    column_mapping = column_mapping or {}
    raw_headers = [str(c).strip() for c in columns]
    non_empty_headers = [c for c in raw_headers if c]

    canonical_columns: List[Optional[str]] = []
    mapped_columns: Dict[str, str] = {}
    mapped_targets = set()
    seen_canonical = set()
    duplicate_columns: List[str] = []
    seen_raw_lower = set()

    for col in non_empty_headers:
        explicit = column_mapping.get(col)
        target = None
        if explicit and explicit in ALL_KNOWN_COLUMNS:
            target = explicit
        else:
            target = canonicalize_erp_column_name(col)

        canonical_columns.append(target)

        raw_key = col.lower()
        if target:
            if target in seen_canonical and target not in duplicate_columns:
                duplicate_columns.append(target)
            seen_canonical.add(target)
            mapped_columns[col] = target
            mapped_targets.add(target)
        elif raw_key in seen_raw_lower and col not in duplicate_columns:
            duplicate_columns.append(col)
        seen_raw_lower.add(raw_key)

    matched = [col for col in REQUIRED_COLUMN_NAMES if col in mapped_targets]
    missing = [col for col in REQUIRED_COLUMN_NAMES if col not in mapped_targets]
    unexpected = [col for col in non_empty_headers if col not in mapped_columns]

    mapping_suggestions: Dict[str, str] = {}
    column_name_mismatches: List[Dict[str, str]] = []
    remaining_missing = set(missing)
    for col in unexpected:
        alias = HEADER_ALIAS_MAP.get(_normalize_header_token(col))
        if alias and (alias in remaining_missing or alias not in mapped_targets):
            mapping_suggestions[col] = alias
            column_name_mismatches.append({"provided": col, "expected": alias})
            remaining_missing.discard(alias)

    recognized_in_order = [c for c in canonical_columns if c in EXPECTED_EXPORT_COLUMNS]
    expected_present = [c for c in EXPECTED_EXPORT_COLUMNS if c in seen_canonical]
    column_order_matches = recognized_in_order == expected_present and len(missing) == 0

    is_valid = len(missing) == 0 and len(duplicate_columns) == 0
    messages: List[str] = []
    if len(missing) == 0:
        messages.append(
            f"All {len(REQUIRED_COLUMN_NAMES)} required ERP columns verified ({len(matched)}/{len(REQUIRED_COLUMN_NAMES)})."
        )
    else:
        messages.append(
            f"Missing {len(missing)} required ERP column(s): {', '.join(missing)}."
        )
    if duplicate_columns:
        messages.append(
            f"Duplicate ERP header(s) detected: {', '.join(duplicate_columns)}."
        )
    if unexpected:
        messages.append(
            f"Detected {len(unexpected)} unmapped/extra column(s): {', '.join(unexpected)}."
        )

    return {
        "is_erp_format_match": is_valid,
        "is_format_valid": is_valid,
        "can_proceed_to_validation": is_valid,
        "is_structurally_valid": is_valid,
        "overall_status": "match" if is_valid else "mismatch",
        "total_columns": len(non_empty_headers),
        "expected_columns": list(EXPECTED_EXPORT_COLUMNS),
        "required_columns": list(REQUIRED_COLUMN_NAMES),
        "found_columns": non_empty_headers,
        "canonical_columns": [c or orig for c, orig in zip(canonical_columns, non_empty_headers)],
        "mapped_columns": mapped_columns,
        "matched_columns": matched,
        "missing_columns": missing,
        "unexpected_columns": unexpected,
        "duplicate_columns": duplicate_columns,
        "column_order_matches": column_order_matches,
        "column_name_mismatches": column_name_mismatches,
        "mapping_suggestions": mapping_suggestions,
        "messages": messages,
        "sheet_structure": {
            "kind": "csv",
            "sheet_count": 1,
            "sheet_names": [],
            "data_sheet_name": None,
            "is_valid": True,
            "issues": [],
        },
        "structure_issues": [],
    }
