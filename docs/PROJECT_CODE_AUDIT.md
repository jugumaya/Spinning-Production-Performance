# Project Code Audit Report (`PROJECT_CODE_AUDIT.md`)

**Project:** Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Organization:** Euro Bangla IT – Spinning Division  
**Architecture:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (Frontend SPA) | Python FastAPI + SQLAlchemy 2.x + Pandas + OpenPyXL + Pure-Python `_BlueWhitePdfDocument` (Backend REST API) | Supabase Auth (ES256/RS256 JWKS & HS256) + Supabase PostgreSQL 15+ (Database & Alembic `0001_initial_migration`)

---

## 1. Executive Summary

A full repository-wide code audit was performed across all backend routers, domain services, ORM models, Pydantic schemas, SQL/Alembic schemas, tests, frontend React components, utilities, assets, and documentation.  
All genuine bugs, React Rules of Hooks violations, duplicate CSV escaping helpers, dead UI handlers/props, redundant server-side validation passes, and spreadsheet/header sanitization gaps were corrected directly in the existing source files without altering the system's modular FastAPI + React + Supabase architecture.

---

## 2. Architecture & Layer Verification

1. **Unidirectional Backend Dependency Flow Verified (`API -> Services -> Models / Database`):**
   - **API Layer (`backend/app/api/`, 11 routers, 56 handler functions, 62 route decorators):** Enforces Supabase Bearer JWT authentication (`get_current_user` / `get_optional_current_user`) and DB-backed RBAC (`require_admin`, `require_production_manager_or_admin`, `require_audit_reader`), validates query/path inputs, and delegates business rules to services.
   - **Service Layer (`backend/app/services/`, 14 modules):** Encapsulates dataset scoping (`resolve_dataset_scope`), Two-Tier structural/physical validation (`validation_service.py`), ratio-of-sums KPI math (`kpi_service.py`), exception detection (`production_service.py`, `exception_service.py`), threshold governance (`threshold_service.py`), maintenance MTTR (`maintenance_service.py`), immutable audit recording (`audit_service.py`), and multi-format report rendering (`report_service.py`).
   - **Model & Schema Layer (`backend/app/models/`, `backend/app/schemas/`):** 10 SQLAlchemy ORM classes across 9 model files + 13 Pydantic v2 DTO schemas across 7 schema files.
   - **AST Internal Import Integrity:** Verified across every `.py` file (`MISSING_INTERNAL_IMPORTS: []`) — zero broken or circular module imports.
2. **Database & Alembic 1:1 Parity Verified:**
   - All **10 tables**, **181 columns**, and **14 indexes** defined across `backend/app/models/*.py` match `alembic/versions/0001_initial_migration.py`, `database/supabase.sql`, and `database/supabase_schema.sql`.
3. **Frontend / Backend Route Parity Verified:**
   - Every `apiFetch()` and `apiUrl()` call across `App.tsx`, `LoginPage.tsx`, `DataImportView.tsx`, `DataValidationView.tsx`, `RulesConfigView.tsx`, and `ReportsView.tsx` maps 1:1 to mounted FastAPI endpoints.

---

## 3. Critical Issues Found & Resolved

1. **React Rules of Hooks Violations (`ExceptionDetailModal.tsx`, `NotificationModal.tsx`):**
   - Both modals previously placed `if (!exception) return null;` / `if (!isOpen) return null;` *before* `useState`, `useEffect`, and `useMemo` hooks, which risks runtime hook-order crashes when toggling modals open/closed. Hooks were moved unconditionally to the top of each component, and state reset effects were added when `exception` or `settings` props change.
   - `ExceptionDetailModal.tsx` also replaced a hardcoded QA lead author string with the authenticated `currentUser` profile passed from `App.tsx`.
2. **Immutable Audit Log Trigger Conflict on Batch Deletion (`data_import_service.py`, `database/supabase.sql`):**
   - `delete_dataset_batch()` previously attempted `UPDATE system_audit_logs SET related_batch_id = NULL`, which conflicts with the PostgreSQL `BEFORE UPDATE OR DELETE` immutability trigger (`trg_prevent_mutation_system_audit_logs`) on Supabase. Because `system_audit_logs.related_batch_id` is an un-constrained reference string with no foreign key, the mutating `UPDATE` was removed so audit records stay permanently immutable.
3. **Redundant Double Validation & `is_active_scope` Default (`data_import_service.py`, `validation_workflow_service.py`, `bootstrap_service.py`):**
   - Removed a duplicate `evaluate_raw_records` pass in `process_upload_records`, fixed `"warning"` vs `"invalid"` error status recording, removed a dead `single_eval` overwrite block in `edit_production_record`, and corrected `bootstrap_service.py`'s runtime compatibility DDL default for `is_active_scope` from `TRUE` to `FALSE`.
4. **Spreadsheet & Download Header Hardening (`spreadsheet_parser.py`, `upload_storage.py`, `report_service.py`, `validation_workflow_service.py`, `frontend/src/utils/download.ts`, `ProductionPerformanceTrends.tsx`):**
   - Added `sanitize_spreadsheet_cell()` (backend) and `sanitizeSpreadsheetValue()` / `escapeCsvCell()` (frontend) to neutralize leading formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`) in exported CSV and Excel files while keeping numeric cells unquoted.
   - Added `sanitize_download_filename()` across file/report download endpoints to guard `Content-Disposition` response headers against path traversal or CR/LF injection.
5. **Data Import Runtime & Auth Retry Fixes (`data_import_service.py`, `DataImportView.tsx`, `maintenance_service.py`):**
   - Fixed a `NameError` in `process_upload_records()` (`data_import_service.py`) where `evaluated` was referenced instead of `batch_evaluated` during quarantine and error serialization.
   - Wrapped multipart `XMLHttpRequest` staging (`POST /api/upload-file/stage`) in `DataImportView.tsx` so HTTP `401` triggers a single `getAccessToken(true)` refresh and replay, matching `apiFetch()`.
   - Added concise inline comments in `maintenance_service.py` (`list_maintenance_incidents`) documenting sandbox isolation, `MAINT-PROD-*` scoping, unscheduled MTTR math, and downtime aggregation.
6. **Inline Code Documentation & Link Hygiene:**
   - Added missing module docstrings to `__init__.py` packages, aligned model/SQL comments, consolidated 3 duplicate `escapeCSV` implementations into `frontend/src/utils/download.ts`, pruned unused props/imports/handlers across 14 frontend files, deleted 12 stale/duplicate markdown docs, and resolved all broken markdown links across `README.md` and `docs/`.

---

## 4. Dependency & Security Audit Notes

- **`xlsx@0.18.5` NPM Advisory (`bun audit`):** `bun audit` flags two known high-severity advisories on `xlsx@0.18.5` (`GHSA-4r6h-8v6p-xvw6` prototype pollution and `GHSA-5pgg-2g8v-p4x9` ReDoS) with no patched upstream `0.18.x` release on npm. In this application, `xlsx` is imported **only** in `frontend/src/components/ProductionPerformanceTrends.tsx` (`XLSX.utils.json_to_sheet`, `book_new`, `writeFile`) to generate client-side `.xlsx` downloads from validated API data — untrusted spreadsheet uploads are never parsed by `xlsx` in the browser (all upload parsing happens server-side in Python via `openpyxl`/`pandas` with a 20 MB ceiling). Even so, migrating `ProductionPerformanceTrends.tsx` to a lightweight server-side export or alternative writer (`exceljs`) is recommended for future hardening.
- **No Hardcoded Secrets:** Verified `.env.example` and `backend/.env.example` hold placeholders only; runtime secrets (`DATABASE_URL`, `SUPABASE_JWT_SECRET`, `VITE_SUPABASE_ANON_KEY`) come strictly from environment variables.

---

## 5. Executed Verification Summary

| Check | Command Executed | Observed Result |
| :--- | :--- | :--- |
| Strict TypeScript Unused & Type Check | `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` | **Passed** (`TS_STRICT_OK`, 0 errors) |
| NPM TypeScript Lint | `npm run lint` (`tsc --noEmit`) | **Passed** (0 errors) |
| Production Frontend Bundle | `npm run build` (`vite build`) | **Passed** (`dist/` built in ~2.3s, 1,944 modules) |
| Python Syntax & AST Undefined-Name Check | `python3 -m compileall -q backend alembic backend.py` + AST undefined-name scan | **Passed** (`PY_COMPILE_OK`, `TOTAL_UNDEFINED_NAME_ERRORS: 0`) |
| Python AST Internal Import Check | AST module & symbol cross-resolution across all `.py` files | **Passed** (`MISSING_INTERNAL_IMPORTS: []`) |
| Documentation Link Verification | Markdown link check across root `*.md` and `docs/*.md` | **Verified** (all stale links fixed; zero broken links post-doc generation) |
| Python `pytest` Integration Suite (`17` tests) | `pytest backend/tests/test_api.py` | **Not executed in sandbox** — container `/usr/bin/python3` does not have `fastapi`/`pytest` pip packages or a live PostgreSQL instance provisioned. Run locally against PostgreSQL per `COMMANDS.md`. |
