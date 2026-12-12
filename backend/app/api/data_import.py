"""Data Import staging, validation ingestion, batch history, activation, and deletion routes.

Architectural Role (API Layer — Data Import & Dataset Lifecycle):
- Consolidates upload/staging and batch lifecycle endpoints while delegating all
  business logic, file staging, Tier 1/2 validation, and PostgreSQL persistence
  to `backend.app.services.data_import_service`.
"""

#Here, I am showing the backend upload APIs. These endpoints receive and process uploaded files.

# Date query filter and JSON body typing
from datetime import date
from typing import Any, Dict, Optional

# FastAPI routing, multipart UploadFile/Form parsing, and downloadable Response
from fastapi import APIRouter, Body, Depends, File, Form, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy.orm import Session

# Auth & RBAC guards (`require_production_manager_or_admin` restricts destructive batch deletes)
from backend.app.core.dependencies import get_current_user, get_db, require_production_manager_or_admin
from backend.app.models import DBUser
from backend.app.services import data_import_service
# Upload guardrails (20 MB limit + safe Content-Disposition filename helper)
from backend.app.utils.upload_storage import MAX_UPLOAD_SIZE_BYTES, sanitize_download_filename

# Mount import/staging/batch routes requiring authenticated session
router = APIRouter(
    tags=["Data Import & Ingestion"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/api/import/specification")
def get_import_specification():
    """Retrieve Authoritative ERP CSV/Excel Schema & Validation Specification.

    - Endpoint: `GET /api/import/specification` (`get_current_user`)
    - Request Source: `frontend/src/components/DataImportView.tsx`
    - Parameters / Payload: None
    - Router / Service: `data_import.py:get_import_specification()` -> `data_import_service.get_import_specification()`
    - Database Interaction: None (reads static ERP schema constants & alias map)
    - Response: `200 OK` `{ required_columns, optional_columns, validation_rules, accepted_formats }`
    - Error Responses: `401 Unauthorized`
    """
    return data_import_service.get_import_specification()


@router.get("/api/import/template")
def download_import_template():
    """Download Clean Header-Only ERP Production Import CSV Template.

    - Endpoint: `GET /api/import/template` (`get_current_user`)
    - Request Source: `frontend/src/components/DataImportView.tsx` & `DataValidationView.tsx`
    - Parameters / Payload: None
    - Router / Service: `data_import.py:download_import_template()` -> `data_import_service.build_import_template_csv()`
    - Database Interaction: None
    - Response: `200 OK` `text/csv` attachment (`EuroBangla_ERP_Spinning_Template.csv`)
    - Error Responses: `401 Unauthorized`
    """
    return Response(
        content=data_import_service.build_import_template_csv(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=EuroBangla_ERP_Spinning_Template.csv"},
    )


@router.post("/api/upload-file/stage")
async def stage_uploaded_file(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Step 1 of ERP Data Import: Stage & Inspect Raw Spreadsheet Without Touching KPIs.

    - Endpoint: `POST /api/upload-file/stage` (`get_current_user`)
    - Request Source: `frontend/src/components/DataImportView.tsx` (`stageSelectedFile` XHR upload)
    - Parameters / Payload: Multipart `file` (`.csv`, `.xls`, `.xlsx`, max 20 MB)
    - Router / Service: `data_import.py:stage_uploaded_file()` -> `data_import_service.stage_uploaded_file_bytes()`
    - Database Interaction: Saves raw bytes under `database/uploads/`, inserts `status='uploaded'` row in `import_batches`, logs `FILE_STAGED`
    - Response: `200 OK` `{ staged: true, staged_batch_id, filename, total_rows, found_columns, preview_rows, records, format_report }`
    - Error Responses: `400 Bad Request` (unsupported extension, empty/oversized >20 MB file, blank workbook), `401 Unauthorized`
    """
    # Read at most MAX_UPLOAD_SIZE_BYTES + 1 so service can reject >20 MB uploads with HTTP 400 cleanly
    contents = await file.read(MAX_UPLOAD_SIZE_BYTES + 1)
    # Stage raw file on disk, parse worksheet rows, and verify ERP column headers without altering live KPIs
    return data_import_service.stage_uploaded_file_bytes(
        db, current_user, file.filename, contents
    )


@router.post("/api/upload")
def upload_production_records(
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Step 2 of ERP Data Import: Validate Staged Records & Persist Production Batch.

    - Endpoint: `POST /api/upload` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`handleUploadData`) invoked from `DataImportView` / `DataValidationView`
    - Parameters / Payload: JSON `{ staged_batch_id?, filename?, records, file_columns?, append?, column_mapping? }`
    - Router / Service: `data_import.py:upload_production_records()` -> `data_import_service.process_upload_records()`
    - Database Interaction: Inserts `production_records`, `validation_quarantine_log`, `performance_exceptions`, updates `import_batches`, activates clean batches, and logs audit events
    - Response: `200 OK` `{ success, batch_id, status, eligible_for_kpi, total_rows, valid_rows, invalid_rows, exceptions_detected, ... }`
    - Error Responses: `400 Bad Request` (header validation failure), `401 Unauthorized`, `422 Unprocessable Entity`
    """
    # Run Tier-2 validation, quarantine defective rows, evaluate thresholds, and persist batch transactionally
    return data_import_service.process_upload_records(db, current_user, payload)


@router.post("/api/upload-file")
async def upload_file(
    file: UploadFile = File(...),
    append: bool = Form(False),
    uploaded_by: str = Form("Production Manager"),
    uploaded_by_id: str = Form("USR-PM-01"),
    user_role: str = Form("production_manager"),
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Single-Step Multipart CSV/Excel Upload & Validation Ingestion.

    - Endpoint: `POST /api/upload-file` (`require_production_manager_or_admin`)
    - Request Source: Direct multipart API uploaders / `test_api.py`
    - Parameters / Payload: Multipart form (`file`, `append`, optional metadata)
    - Router / Service: `data_import.py:upload_file()` -> `stage_uploaded_file_bytes()` + `process_upload_records()`
    - Database Interaction: Stages raw upload and commits validated/quarantined batch rows transactionally
    - Response: `200 OK` batch processing summary (same structure as `POST /api/upload`)
    - Error Responses: `400 Bad Request` (including >20 MB / unsupported / empty), `401 Unauthorized`, `403 Forbidden`
    """
    _ = authorized
    # Stage uploaded bytes first, then immediately feed parsed rows into process_upload_records
    contents = await file.read(MAX_UPLOAD_SIZE_BYTES + 1)
    staged = data_import_service.stage_uploaded_file_bytes(
        db, current_user, file.filename, contents
    )
    return data_import_service.process_upload_records(
        db,
        current_user,
        {
            "staged_batch_id": staged["staged_batch_id"],
            "filename": staged["filename"],
            "records": staged["records"],
            "file_columns": staged["found_columns"],
            "append": append,
            "uploaded_by": uploaded_by,
            "uploaded_by_id": uploaded_by_id,
            "user_role": user_role,
        },
    )


@router.get("/api/imports")
def get_imports(
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: Session = Depends(get_db),
):
    """List Import Batch History Ordered Newest-First.

    - Endpoint: `GET /api/imports` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`fetchData`) -> `DataImportView` & `ActiveDatasetBar`
    - Parameters: Query `start_date`, `end_date`
    - Router / Service: `data_import.py:get_imports()` -> `data_import_service.list_imports()`
    - Database Interaction: Reads `import_batches` plus record/error aggregates
    - Response: `200 OK` `{ total, active_batch_id, imports: ImportBatch[] }`
    - Error Responses: `401 Unauthorized`, `422 Unprocessable Entity`
    """
    return data_import_service.list_imports(
        db,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/api/imports/{batch_id}/original-file")
def download_original_batch_file(batch_id: str, db: Session = Depends(get_db)):
    """Download Untouched Raw ERP File Preserved During Staging.

    - Endpoint: `GET /api/imports/{batch_id}/original-file` (`get_current_user`)
    - Request Source: `frontend/src/components/DataImportView.tsx` & `DataValidationView.tsx`
    - Parameters: Path `batch_id`
    - Router / Service: `data_import.py:download_original_batch_file()` -> `data_import_service.get_original_batch_file()`
    - Database Interaction: Validates `import_batches` row exists, reads confined file from `database/uploads/`
    - Response: `200 OK` raw `.csv`/`.xls`/`.xlsx` attachment with sanitized `Content-Disposition`
    - Error Responses: `401 Unauthorized`, `404 Not Found`
    """
    file_bytes, media_type, filename = data_import_service.get_original_batch_file(db, batch_id)
    safe_filename = sanitize_download_filename(filename, fallback=f"{batch_id}.csv")
    return Response(
        content=file_bytes,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}"'},
    )


@router.post("/api/imports/{batch_id}/activate")
def activate_dataset(
    batch_id: str,
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Switch Shared Active Dataset Scope to Another Validated Batch.

    - Endpoint: `POST /api/imports/{batch_id}/activate` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`handleSelectDatasetScope`) via `ActiveDatasetBar` / `DataImportView`
    - Parameters: Path `batch_id`
    - Router / Service: `data_import.py:activate_dataset()` -> `data_import_service.activate_dataset()`
    - Database Interaction: Sets `is_active_scope=True` exclusively on target batch in `import_batches` and logs `ACTIVE_DATASET_SWITCHED`
    - Response: `200 OK` `{ success: true, active_batch_id, batch }`
    - Error Responses: `400 Bad Request` (unvalidated batch), `401 Unauthorized`, `404 Not Found`
    """
    return data_import_service.activate_dataset(db, batch_id, current_user)


@router.post("/api/datasets/deactivate")
def deactivate_active_dataset(
    db: Session = Depends(get_db),
    current_user: DBUser = Depends(get_current_user),
):
    """Clear Active Dataset Pointer Without Deleting Any Historical Data.

    - Endpoint: `POST /api/datasets/deactivate` (`get_current_user`)
    - Request Source: `frontend/src/App.tsx` (`handleDeactivateDatasetScope`) via `ActiveDatasetBar`
    - Parameters / Payload: None
    - Router / Service: `data_import.py:deactivate_active_dataset()` -> `data_import_service.deactivate_active_dataset()`
    - Database Interaction: Clears `import_batches.is_active_scope=False` and logs `ACTIVE_DATASET_DEACTIVATED`
    - Response: `200 OK` `{ success: true, active_batch_id: null }`
    - Error Responses: `401 Unauthorized`
    """
    return data_import_service.deactivate_active_dataset(db, current_user)


@router.delete("/api/imports/{batch_id}")
def delete_dataset_batch(
    batch_id: str,
    db: Session = Depends(get_db),
    authorized: bool = Depends(require_production_manager_or_admin),
    current_user: DBUser = Depends(get_current_user),
):
    """Permanently Delete Dataset Batch & Derived Operational Rows (Preserving Immutable Audit Logs).

    - Endpoint: `DELETE /api/imports/{batch_id}` (`require_production_manager_or_admin`)
    - Request Source: `frontend/src/App.tsx` (`handleDeleteBatch`) from `DataImportView`
    - Parameters: Path `batch_id`
    - Router / Service: `data_import.py:delete_dataset_batch()` -> `data_import_service.delete_dataset_batch()`
    - Database Interaction: Deletes `import_batches`, `production_records`, `validation_quarantine_log`, `performance_exceptions`, stored upload file, and appends `BATCH_DELETED` to `system_audit_logs`
    - Response: `200 OK` `{ success: true, deleted_batch_id, next_active_batch_id }`
    - Error Responses: `401 Unauthorized`, `403 Forbidden`, `404 Not Found`
    """
    _ = authorized
    return data_import_service.delete_dataset_batch(db, batch_id, current_user)


@router.get("/api/imports/{batch_id}/staged-data")
def get_staged_import_data(batch_id: str, db: Session = Depends(get_db)):
    """Reload Parsed Staged Rows & Header Report for Pending Batch.

    - Endpoint: `GET /api/imports/{batch_id}/staged-data` (`get_current_user`)
    - Request Source: `frontend/src/components/DataImportView.tsx` (resume staged upload)
    - Parameters: Path `batch_id`
    - Router / Service: `data_import.py:get_staged_import_data()` -> `data_import_service.get_staged_import_data()`
    - Database Interaction: Reads `import_batches` metadata and re-parses original file from `database/uploads/`
    - Response: `200 OK` `{ staged: true, staged_batch_id, filename, total_rows, found_columns, preview_rows, records, format_report }`
    - Error Responses: `401 Unauthorized`, `404 Not Found`
    """
    return data_import_service.get_staged_import_data(db, batch_id)


@router.get("/api/imports/{batch_id}")
def get_import_batch_details(batch_id: str, db: Session = Depends(get_db)):
    """Inspect Detailed Batch Rows, Quarantine Errors & Batch Audit History.

    - Endpoint: `GET /api/imports/{batch_id}` (`get_current_user`)
    - Request Source: `frontend/src/components/DataImportView.tsx` & `DataValidationView.tsx`
    - Parameters: Path `batch_id`
    - Router / Service: `data_import.py:get_import_batch_details()` -> `data_import_service.get_import_batch_details()`
    - Database Interaction: Reads `import_batches`, `production_records`, `validation_quarantine_log`, `system_audit_logs`
    - Response: `200 OK` `{ batch, active_rows, deleted_rows, errors, audit_history }`
    - Error Responses: `401 Unauthorized`, `404 Not Found`
    """
    return data_import_service.get_import_batch_details(db, batch_id)
