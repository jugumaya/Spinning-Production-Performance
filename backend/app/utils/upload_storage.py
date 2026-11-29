"""Raw ERP upload storage utilities shared by Data Import staging, batch inspection, and clean exports.

Architectural Role (Utilities - Upload Preservation):
- Preserves untouched CSV/Excel uploads under `database/uploads/{batch_id}__{safe_name}` so
  DataImportView can re-download originals and DataValidationView can match source headers on export.
"""

import re
from pathlib import Path
from typing import Optional

# Upload guardrails: max 20 MB per spreadsheet/CSV file stored untouched under database/uploads/.
MAX_UPLOAD_SIZE_BYTES = 20 * 1024 * 1024  # 20 MB
ALLOWED_UPLOAD_EXTENSIONS = {".csv", ".xls", ".xlsx"}
UPLOAD_STORAGE_DIR = Path(__file__).resolve().parents[3] / "database" / "uploads"
UPLOAD_STORAGE_DIR.mkdir(parents=True, exist_ok=True)


def _save_original_upload_file(batch_id: str, filename: str, contents: bytes) -> Path:
    """Persist the untouched raw uploaded CSV/Excel bytes to disk keyed by batch_id for auditability and re-export."""
    UPLOAD_STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    # Strip unsafe path characters from client-supplied filenames before writing to disk.
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", Path(filename).name or "upload.csv")
    target_path = UPLOAD_STORAGE_DIR / f"{batch_id}__{safe_name}"
    target_path.write_bytes(contents)
    return target_path


def _find_original_upload_file(batch_id: str) -> Optional[Path]:
    """Locate the preserved original upload file on disk matching a given import batch ID."""
    if not UPLOAD_STORAGE_DIR.exists():
        return None
    clean_batch_id = re.sub(r"[^A-Za-z0-9._-]", "", (batch_id or "").strip())
    if not clean_batch_id or clean_batch_id != (batch_id or "").strip():
        return None
    base_dir = UPLOAD_STORAGE_DIR.resolve()
    matches = sorted(base_dir.glob(f"{clean_batch_id}__*"))
    for match in matches:
        resolved = match.resolve()
        if resolved.is_relative_to(base_dir) and resolved.is_file():
            return resolved
    return None


def sanitize_download_filename(filename: Optional[str], fallback: str = "download.bin") -> str:
    """Strip directory paths, quotes, and control/CR-LF characters from download filenames."""
    raw_name = Path(str(filename or fallback)).name
    cleaned = re.sub(r"[^A-Za-z0-9._ -]", "_", raw_name).strip(" .")
    return cleaned or fallback
