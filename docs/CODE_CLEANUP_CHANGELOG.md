# Code-Level Cleanup & Correction Changelog (`CODE_CLEANUP_CHANGELOG.md`)

**Project:** Spinning Production Performance Monitoring, Analysis and Exception Detection System (Euro Bangla IT – Spinning Division)  
**Scope:** Exact file-by-file record of bug fixes, React hook ordering fixes, security hardening, duplicate helper consolidation, unused code removal, schema parity updates, and inline docstrings added during the code audit.

---

## 1. Backend Python Fixes, Hardening & Cleanup

| File | Changes Applied | Reason |
| :--- | :--- | :--- |
| `backend/__init__.py`<br>`backend/app/__init__.py`<br>`backend/app/services/__init__.py` | Added module-level docstrings explaining package boundary and layer responsibilities. | Complete docstring coverage across every Python package file. |
| `backend/app/models/user.py` | Aligned `DBUser.password_hash` SQLAlchemy default from `""` to `None` (`nullable=True`). | Matches Supabase Auth UUID architecture, SQL seed data (`NULL`), and Alembic `0002_supabase_auth_mapping`. |
| `backend/app/utils/upload_storage.py` | Added `sanitize_download_filename(filename, fallback)` stripping path traversal, quotes, and CR/LF control characters. | Prevents HTTP response header splitting and malformed `Content-Disposition` downloads. |
| `backend/app/utils/spreadsheet_parser.py` | Added `sanitize_spreadsheet_cell(value)` neutralizing leading spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`) with a `'` prefix while preserving numeric types. | Protects exported CSV and Excel spreadsheets from spreadsheet formula injection when opened in Excel or LibreOffice. |
| `backend/app/services/bootstrap_service.py` | Changed runtime compatibility DDL `is_active_scope` default from `TRUE` (+ bulk `UPDATE ... SET is_active_scope = TRUE`) to `FALSE`; explicitly marked `BATCH-INITIAL-01` seed batch `is_active_scope=True`. | Prevents non-active historical or staged batches from accidentally activating during startup schema checks. |
| `backend/app/services/data_import_service.py` | 1. Removed redundant second `evaluate_raw_records(...)` pass in `process_upload_records`.<br>2. Fixed `validation_status` assignment (`"warning" if e.severity == "warning" else "invalid"`).<br>3. Removed unused local variables (`uploaded_by`, `uploaded_by_id`, `user_role`) in `execute_import_test_action`.<br>4. Removed `UPDATE system_audit_logs SET related_batch_id = NULL` inside `delete_dataset_batch`. | Eliminates duplicate validation computation, ensures warning-only errors retain `"warning"` status, and avoids mutating `system_audit_logs` (which has no FK and conflicts with the PostgreSQL append-only trigger `trg_prevent_mutation_system_audit_logs`). |
| `backend/app/services/validation_workflow_service.py` | 1. Removed redundant pre-recompute `single_eval` and 20-field overwrite block inside `edit_production_record` (which was immediately overwritten by `_recompute_records_and_exceptions`).<br>2. Applied `sanitize_spreadsheet_cell()` to XLSX and CSV cell writes in `export_clean_xlsx_bytes` and `export_clean_csv_text`. | Removes dead duplicated recompute work and hardens clean-record exports. |
| `backend/app/services/validation_service.py` | Pruned 2 unused helper imports (`_normalize_header_token`, `HEADER_ALIAS_MAP`, plus `OPTIONAL_COLUMN_NAMES`, `REQUIRED_COLUMN_NAMES`) and defined explicit `__all__` covering active service/test exports. | Keeps re-exports required by `data_import_service`, `validation_workflow_service`, and `test_api.py` clean and explicit. |
| `backend/app/services/report_service.py` | Applied `sanitize_spreadsheet_cell()` to exported CSV and XLSX values inside `render_report()`. | Hardens all 10 report export formats against formula injection. |
| `backend/app/api/data_import.py`<br>`backend/app/api/validation.py`<br>`backend/app/api/reports.py` | Wrapped downloadable filenames with `sanitize_download_filename(...)` inside `Content-Disposition` response headers. | Ensures safe attachment filenames across CSV, XLSX, PDF, and original-file downloads. |
| `backend/tests/test_api.py` | Removed unused `from collections import Counter` import. | Clean test module imports. |

---

## 2. Database SQL & Alembic Alignment

| File | Changes Applied | Reason |
| :--- | :--- | :--- |
| `alembic/versions/0001_initial_schema.py` | Replaced stale docstring reference (`spinning_models.py`) with `backend/app/models/`. | Accurate migration lineage documentation. |
| `database/supabase.sql` | 1. Updated inline status comments on `performance_exceptions.status` (`New Alert \| Under Investigation \| Action Taken \| Resolved`) and `maintenance_incidents.status` (`Open \| In Progress \| Scheduled \| Resolved`).<br>2. Updated trigger comment in Section 13 to accurately reflect that `DELETE /api/imports/{batch_id}` preserves `system_audit_logs` immutably without `UPDATE` mutations. | Matches actual application state machines and `data_import_service.delete_dataset_batch` behavior. |

---

## 3. Frontend TypeScript & React Fixes & Cleanup

| File | Changes Applied | Reason |
| :--- | :--- | :--- |
| `frontend/src/utils/download.ts` | Added shared `sanitizeSpreadsheetValue()` and RFC 4180 `escapeCsvCell()` helpers. | Eliminates duplicated `escapeCSV` helpers across components and neutralizes spreadsheet formula prefixes client-side. |
| `frontend/src/utils/engine.ts` | Removed unused `ExceptionCategory` and `ExceptionSeverity` imports; removed unused `errors` parameter on `computeAggregates()` and updated its single internal caller. | Eliminates dead parameter and unused type imports. |
| `frontend/src/components/ExceptionDetailModal.tsx` | 1. Moved `useState`/`useEffect` hooks **before** `if (!exception) return null;` and added `useEffect` reset when `exception` changes.<br>2. Removed 7 unused Lucide icon imports and unused `setAuthorName` setter.<br>3. Replaced hardcoded `'Jugumaya Saha Disha (QA Lead)'` author fallback with dynamic `currentUser` (`authorLabel`). | Fixes React Rules of Hooks violation, avoids stale modal state across exceptions, and ensures review notes reflect the signed-in user. |
| `frontend/src/components/NotificationModal.tsx` | Moved `if (!isOpen) return null;` **after** all `useState`/`useEffect`/`useMemo` hooks; synchronized `localSettings` on `settings` prop updates; removed 9 unused Lucide icon imports. | Fixes React Rules of Hooks violation and keeps alert settings modal in sync with server updates. |
| `frontend/src/components/DataValidationView.tsx` | Wrapped `showToast`, `handleProcessStagedImport`, and `findRecordForError` in `useCallback`; fixed `"Swapped swapped Output..."` copy typo; replaced local `escapeCSV` with shared `escapeCsvCell`. | Stabilizes `useEffect` hook dependencies, removes duplicated CSV escaper, and cleans UI copy. |
| `frontend/src/components/AuditTrackerView.tsx` | Removed 12 unused imports/types and dead `notifSearch`/`setNotifSearch` state; replaced local `escapeCSV` with shared `escapeCsvCell`. | Removes dead search state and duplicate CSV escaper. |
| `frontend/src/components/MaintenanceView.tsx` | Removed 9 unused imports (including unused `spinningMillImage`); replaced local `escapeCSV` with shared `escapeCsvCell`. | Eliminates unused image asset import and duplicate CSV helper. |
| `frontend/src/components/ProductionPerformanceTrends.tsx` | Removed unused `machinesData` and `shiftsData` props; applied `sanitizeSpreadsheetValue` and `escapeCsvCell` to Excel/CSV exports. | Removes dead props and protects client-side trend exports. |
| `frontend/src/components/Header.tsx`<br>`frontend/src/components/PublicLandingView.tsx`<br>`frontend/src/components/MachineComparisonSection.tsx`<br>`frontend/src/components/ReportsView.tsx`<br>`frontend/src/components/ExceptionTrackerView.tsx`<br>`frontend/src/components/DashboardView.tsx` | Removed unused props (`onAccessDashboard`, `onSelectException`, `stagesData`, `shiftsData`, `machinesData`, unused `HeaderProps` fields), unused Lucide icon imports, and unused local variables (`hasDateFilter`, `statusList`). | Clean strict TypeScript compilation (`--noUnusedLocals --noUnusedParameters`). |
| `frontend/src/App.tsx` | Removed unused default `React` import, `NotificationCategory` import, dead `isResetting` state, unused handlers (`handleLogAuditEvent`, `handleSimulateLogout`, `handleRevalidateBatch`, `handleReleaseBatchToKpi`, `handleResetSampleData`), and cleaned unused props passed to child views; passed `currentUser` into `ExceptionDetailModal`. | Eliminates dead handlers superseded by direct view API workflows and satisfies strict TS checks. |
