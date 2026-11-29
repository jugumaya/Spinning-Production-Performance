"""CSV and Excel workbook parsing helpers shared by Data Import staging and clean file exports.

Architectural Role (Utilities - Spreadsheet Parser):
- Reads UTF-8 CSV, legacy .xls (`xlrd`), and .xlsx (`openpyxl` / Pandas) uploads.
- Identifies the single ERP-shaped worksheet in multi-sheet workbooks and removes trailing blank Excel rows/columns.
"""

import csv
import io
import math
from datetime import date, datetime, time
from typing import Any, Dict, List, Tuple

import openpyxl
import pandas as pd

from backend.app.utils.erp_headers import (
    REQUIRED_COLUMN_NAMES,
    canonicalize_erp_column_name,
    validate_file_headers,
)


def _clean_dataframe_records(df: pd.DataFrame) -> Tuple[List[str], List[Dict[str, Any]]]:
    """Normalize worksheet columns/values while dropping completely blank trailing Excel rows/columns."""
    df = df.dropna(how="all").copy()
    df.columns = [str(c) for c in df.columns]

    # Drop completely empty Excel phantom columns ("Unnamed: N" where every cell is blank/null).
    cols_to_keep = []
    for col in df.columns:
        col_str = str(col).strip()
        if not col_str or col_str.startswith("Unnamed:"):
            series = df[col]
            has_any_val = any(
                v is not None
                and not (isinstance(v, float) and (math.isnan(v) or math.isinf(v)))
                and not pd.isna(v)
                and str(v).strip() != ""
                for v in series.tolist()
            )
            if not has_any_val:
                continue
        cols_to_keep.append(col)
    if cols_to_keep and len(cols_to_keep) != len(df.columns):
        df = df[cols_to_keep].copy()

    found_columns = list(df.columns)
    records_out: List[Dict[str, Any]] = []

    for row in df.to_dict(orient="records"):
        cleaned_row: Dict[str, Any] = {}
        for k, v in row.items():
            # Map aliased spreadsheet headers to canonical ERP field names when recognized.
            field_name = canonicalize_erp_column_name(k) or k
            if v is None:
                cleaned_row[field_name] = None
            elif isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
                cleaned_row[field_name] = None
            elif isinstance(v, (pd.Timestamp, datetime, date)):
                cleaned_row[field_name] = v.strftime("%Y-%m-%d")
            elif isinstance(v, time):
                cleaned_row[field_name] = v.strftime("%H:%M:%S")
            else:
                try:
                    if pd.isna(v):
                        cleaned_row[field_name] = None
                        continue
                except Exception:
                    pass
                cleaned_row[field_name] = v.item() if hasattr(v, "item") and callable(getattr(v, "item")) else v
        records_out.append(cleaned_row)

    return found_columns, records_out


def _excel_sheet_headers(contents: bytes, ext: str) -> Tuple[List[str], Dict[str, List[str]]]:
    """Read every worksheet header row so multi-sheet workbooks can be inspected without loading all cells."""
    if ext == ".xlsx":
        workbook = openpyxl.load_workbook(io.BytesIO(contents), read_only=True, data_only=True)
        try:
            sheet_names = list(workbook.sheetnames)
            headers = {}
            for sheet_name in sheet_names:
                worksheet = workbook[sheet_name]
                values = next(worksheet.iter_rows(min_row=1, max_row=1, values_only=True), ())
                headers[sheet_name] = ["" if value is None else str(value) for value in values]
            return sheet_names, headers
        finally:
            workbook.close()

    workbook = pd.ExcelFile(io.BytesIO(contents), engine="xlrd")
    try:
        sheet_names = list(workbook.sheet_names)
        headers = {}
        for sheet_name in sheet_names:
            first_row = pd.read_excel(workbook, sheet_name=sheet_name, header=None, nrows=1)
            values = first_row.iloc[0].tolist() if not first_row.empty else []
            headers[sheet_name] = [
                "" if value is None or pd.isna(value) else str(value)
                for value in values
            ]
        return sheet_names, headers
    finally:
        workbook.close()


def _select_erp_sheet(sheet_names: List[str], headers: Dict[str, List[str]]) -> Tuple[str, List[str], List[str]]:
    """Return selected sheet, its headers, and any workbook ambiguity issues."""
    if not sheet_names:
        return "", [], ["The workbook contains no worksheets."]
    if len(sheet_names) == 1:
        selected = sheet_names[0]
        return selected, headers[selected], []

    required = set(REQUIRED_COLUMN_NAMES)
    complete = [
        name for name in sheet_names
        if required.issubset({
            canonicalize_erp_column_name(header)
            for header in headers.get(name, [])
            if canonicalize_erp_column_name(header) is not None
        })
    ]
    candidates = complete
    if len(candidates) == 1:
        selected = candidates[0]
        return selected, headers[selected], []
    if len(candidates) > 1:
        selected = candidates[0]
        return selected, headers[selected], [
            "Multiple worksheets contain the required ERP columns: "
            + ", ".join(candidates)
            + ". Keep one ERP data worksheet and upload again."
        ]

    # For header diagnostics, use the unique sheet with the most required ERP fields.
    scores = {
        name: len(required.intersection({
            canonicalize_erp_column_name(header)
            for header in headers.get(name, [])
            if canonicalize_erp_column_name(header) is not None
        }))
        for name in sheet_names
    }
    best_score = max(scores.values(), default=0)
    best = [name for name in sheet_names if scores[name] == best_score]
    selected = best[0]
    if best_score > 0 and len(best) == 1:
        return selected, headers[selected], []
    message = (
        "No worksheet contains the required ERP headers."
        if best_score == 0
        else "Multiple worksheets partially match the ERP headers: " + ", ".join(best) + "."
    )
    return selected, headers[selected], [message + " Keep one identifiable ERP data worksheet and upload again."]


def _read_xlsx_via_openpyxl(contents: bytes, sheet_name: str) -> pd.DataFrame:
    """Fallback .xlsx reader using openpyxl directly in read-only mode when pandas cannot open a workbook."""
    workbook = openpyxl.load_workbook(io.BytesIO(contents), read_only=True, data_only=True)
    try:
        worksheet = workbook[sheet_name]
        rows_iter = worksheet.iter_rows(values_only=True)
        header_row = next(rows_iter, None)
        if header_row is None:
            return pd.DataFrame()
        header_vals = list(header_row)
        while header_vals and (header_vals[-1] is None or str(header_vals[-1]).strip() == ""):
            header_vals.pop()
        if not header_vals:
            return pd.DataFrame()
        columns = [
            f"Unnamed: {idx}" if val is None or str(val).strip() == "" else str(val)
            for idx, val in enumerate(header_vals)
        ]
        data_rows = []
        for row in rows_iter:
            padded = list(row) + [None] * max(0, len(columns) - len(row))
            row_values = padded[:len(columns)]
            if all(v is None or (isinstance(v, str) and v.strip() == "") for v in row_values):
                continue
            data_rows.append(row_values)
        return pd.DataFrame(data_rows, columns=columns)
    finally:
        workbook.close()


def _read_upload_dataframe(contents: bytes, ext: str) -> pd.DataFrame:
    """Decode CSV (with UTF-8 BOM tolerance) or select and load the ERP worksheet from .xls/.xlsx bytes."""
    if ext == ".csv":
        decoded = contents.decode("utf-8-sig", errors="replace")
        return pd.read_csv(io.StringIO(decoded))
    sheet_names, headers = _excel_sheet_headers(contents, ext)
    sheet_name, _, _ = _select_erp_sheet(sheet_names, headers)
    if not sheet_name:
        raise ValueError("The Excel workbook contains no worksheets.")
    engine = "xlrd" if ext == ".xls" else "openpyxl"
    try:
        return pd.read_excel(io.BytesIO(contents), sheet_name=sheet_name, engine=engine)
    except ImportError:
        if ext == ".xlsx":
            return _read_xlsx_via_openpyxl(contents, sheet_name)
        raise


def _inspect_upload_headers(
    contents: bytes,
    ext: str,
    column_mapping: Dict[str, str] | None = None,
) -> Tuple[List[str], Dict[str, Any]]:
    """Inspect source headers and multi-sheet workbook structure to produce an ERP format match report."""
    if ext == ".csv":
        decoded = contents.decode("utf-8-sig", errors="replace")
        header = next(csv.reader(io.StringIO(decoded)), [])
        columns = ["" if value is None else str(value) for value in header]
        sheet_structure = {
            "kind": "csv",
            "sheet_count": None,
            "sheet_names": [],
            "is_valid": True,
            "issues": [],
        }
    else:
        sheet_names, sheet_headers = _excel_sheet_headers(contents, ext)
        selected_sheet, columns, sheet_issues = _select_erp_sheet(sheet_names, sheet_headers)
        sheet_structure = {
            "kind": ext[1:],
            "sheet_count": len(sheet_names),
            "sheet_names": sheet_names,
            "data_sheet_name": selected_sheet,
            "is_valid": not sheet_issues,
            "issues": sheet_issues,
        }

    report = validate_file_headers(columns, column_mapping=column_mapping)
    report["sheet_structure"] = sheet_structure
    report["structure_issues"] = list(sheet_structure["issues"])
    if not sheet_structure["is_valid"]:
        report["is_erp_format_match"] = False
        report["is_structurally_valid"] = False
        report["overall_status"] = "mismatch"
    return columns, report


def sanitize_spreadsheet_cell(value: Any) -> Any:
    """Prefix string values starting with formula characters to prevent spreadsheet formula evaluation."""
    if value is None:
        return ""
    if isinstance(value, str) and value.startswith(("=", "+", "-", "@", "\t", "\r")):
        return f"'{value}"
    return value
