# Software Requirements Specification (`SRS.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Standard Alignment:** ISO/IEC/IEEE 29148:2018 (*Systems and software engineering — Life cycle processes — Requirements engineering*)  
**Document Version:** `1.1` (Synchronized to Backend API `2.2.0` & Database Schema `2.4.0` / Alembic `0001_initial_migration`)  
**Repository References:** [ARCHITECTURE.md](./ARCHITECTURE.md) · [DESIGN.md](./DESIGN.md) · [API_DOCUMENTATION.md](../API_DOCUMENTATION.md) · [DATABASE_TECHNICAL_DOCUMENTATION.md](../DATABASE_TECHNICAL_DOCUMENTATION.md)

---

## 1. Introduction

### 1.1 Purpose
This Software Requirements Specification (SRS) defines the verified functional, non-functional, external interface, data persistence, and verification requirements for the **EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System**. It is intended for academic evaluators, production managers, quality assurance engineers, and software maintainers reviewing the actual implemented platform and its documented boundaries.

### 1.2 Scope
The platform is an external, non-invasive analytical governance system for cotton ring spinning manufacturing lines (`Blow Room`, `Carding`, `Drawing`, `Simplex`, `Ring Spinning`, `Winding`). Under a strict **Zero-ERP Mutation Guarantee**, the software ingests exported ERP shift logs (`.csv`, `.xls`, `.xlsx`), enforces Two-Tier structural and physical mass-balance validation, isolates defective rows inside a Validation Lab, computes weighted ratio-of-sums KPIs, detects threshold-driven exceptions, tracks machine maintenance and MTTR, manages in-app alerts, preserves an immutable audit ledger, and exports multi-format reports backed by **Supabase Auth** and **Supabase PostgreSQL**.

### 1.3 Definitions, Acronyms, and Abbreviations
| Term | Definition |
| :--- | :--- |
| **ERP** | Enterprise Resource Planning system producing external shift/order CSV or Excel exports. |
| **Zero-ERP Mutation** | Core design invariant guaranteeing the monitoring system never modifies or writes back to the source ERP database or original staged upload binary. |
| **KPI** | Key Performance Indicator (`Target Achievement %`, `Net Fiber Wastage kg`, `Fiber Wastage %`, `Spinning Yield %`, `Downtime mins`, `MTTR`). |
| **MTTR** | Mean Time To Repair (`Sum(Unscheduled Downtime mins) / Unscheduled Incident Count`). |
| **RBAC** | Role-Based Access Control resolved from PostgreSQL `users` (`admin`, `operator`, `production_manager`). |
| **Two-Tier Validation** | Sequential **Tier 1** (file format, columns, syntax, stage/shift domains) and **Tier 2** (mass balance `output <= input`, positive target, composite uniqueness) gate. |
| **PgBouncer** | Supabase PostgreSQL connection pooler requiring `prepare_threshold=None` in Psycopg 3. |

### 1.4 Standards & Official Technical References
1. **ISO/IEC/IEEE 29148:2018** — Requirements engineering specification structure (purpose, overall description, specific functional/non-functional requirements, external interfaces, verification traceability).
2. **NASA Systems Engineering Handbook (SP-2016-6105 Rev2, Section 4.2)** — Technical requirements definition best practices (verifiable, unambiguous, implementation-traceable "shall" statements and requirement-to-verification traceability).
3. **React 19** (`https://react.dev/`), **TypeScript** (`https://www.typescriptlang.org/docs/`), **Vite** (`https://vite.dev/guide/`), **Tailwind CSS v4** (`https://tailwindcss.com/docs`).
4. **FastAPI** (`https://fastapi.tiangolo.com/`), **Pydantic v2** (`https://docs.pydantic.dev/`), **SQLAlchemy 2.x** (`https://docs.sqlalchemy.org/`), **Alembic** (`https://alembic.sqlalchemy.org/`), **Psycopg 3** (`https://www.psycopg.org/psycopg3/docs/`).
5. **Supabase Auth & PostgreSQL 15+** (`https://supabase.com/docs`, `https://www.postgresql.org/docs/`).

---

## 2. Overall Description

### 2.1 Product Perspective
The system operates as a decoupled three-tier web platform:
1. **Client SPA (`frontend/src/`)**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 served on port `3000` in development (`vercel.json` SPA rewrites in production).
2. **REST API & Analytics Backend (`backend/app/`)**: Python 3.11+ FastAPI application (`backend/app/main.py`) mounted across 11 modular routers (`56` handler functions / `62` route bindings) on port `8000` (`render.yaml` in production), executing Pandas/NumPy KPI calculations, Two-Tier validation, and binary PDF/XLSX/CSV streaming.
3. **Authentication & Relational Persistence**: **Supabase Auth** issues ES256/RS256 (or HS256) JWTs; **Supabase PostgreSQL 15+** persists 10 normalized tables managed via consolidated Alembic baseline `0001_initial_migration` (`database/supabase_schema.sql` reference DDL).

### 2.2 Product Functions Summary
- Public marketing/overview portal (`PublicLandingView.tsx`) and Supabase Auth login + password recovery (`LoginPage.tsx`).
- Two-step non-mutating ERP import staging (`/api/upload-file/stage`) and validation commit (`/api/upload`), plus Replace/Append modes and QA Sandbox (`BATCH-TEST-*`) when explicitly flagged.
- Cell-level Quarantine Validation Lab (`DataValidationView.tsx`) with Quick Fix, Edit, Soft Delete, Revalidation, and KPI Release Gate.
- Weighted ratio-of-sums KPI computation across 6 spinning stages, 3 shifts (`Shift A/B/C`), and 16+ plant machines.
- Scoped `Stage||Shift||Machine` threshold configuration (`RulesConfigView.tsx`, Admin-only saves) paired with read-only threshold monitoring and Production-Manager-to-Admin change requests (`threshold_approval_requests`).
- Exception detection & 4-stage investigation lifecycle (`New Alert -> Under Investigation -> Action Taken -> Resolved`).
- Machine comparison benchmarking and Maintenance/MTTR incident management (`maintenance_incidents`).
- Append-only `system_audit_logs` ledger, in-app `app_notifications` hub, and 10 dynamic server-generated report types (`CSV`, `XLSX`, `PDF 1.4`).

### 2.3 User Classes and Characteristics (RBAC)
| Role Code | Canonical Title | Permissions & Constraints (`backend/app/core/dependencies.py`) |
| :--- | :--- | :--- |
| **`admin`** | Admin | Full application administration, user/role management, system configuration, threshold rule saves (`PUT /api/rules`), threshold approval decisions (`PATCH /api/threshold-requests/{id}`), imports, Validation Lab, exceptions, maintenance, audit trail, notification settings, and privileged exports. |
| **`production_manager`** | Production Manager | Production performance monitoring, KPI & machine performance analysis, exception monitoring and investigation, Validation Lab remediation & release, maintenance CRUD, notification acknowledgments, audit trail read access, production report exports, read-only threshold monitoring, and threshold change requests (`POST /api/threshold-requests`). Blocked (`HTTP 403`) from `PUT /api/rules` and `PATCH /api/threshold-requests/{id}`. |
| **`operator`** | Operator | Access to operational functionalities, production data viewing, data import staging & staged-file upload, dataset switching, report previews, and notification read toggles; no administrative privileges (blocked `HTTP 403` from privileged mutations, audit trail `GET /api/audit-events`, and binary report exports `GET /api/reports/export/*`). |

*(Strictly these three roles are permitted via `chk_users_role_allowed`; any unknown authenticated email auto-provisions strictly as `operator`, and `0001_initial_migration` / `bootstrap_service.py` safely migrate any legacy accounts to `production_manager`.)*

### 2.4 Operating Environment & Constraints
- **Database Mandate:** Runtime must connect exclusively to PostgreSQL/Supabase PostgreSQL; SQLite DSNs raise `ValueError` in `backend/app/core/config.py`.
- **No Node.js/Express Gateway:** Frontend communicates directly with FastAPI via `VITE_API_BASE_URL`.
- **File Upload Ceiling:** 20 MB maximum per `.csv`, `.xls`, or `.xlsx` upload; untouched source bytes saved in `database/uploads/`.
- **Offline / Browser Constraint:** Local development requires Node 20+, Python 3.11–3.14, and active network reachability to Supabase Auth JWKS and Supabase PostgreSQL.

---

## 3. Specific Requirements

### 3.1 Functional Requirements (`FR-001` – `FR-020`)

| ID | Requirement Statement ("The system shall...") | Primary Implementation Modules |
| :--- | :--- | :--- |
| **FR-001** | Authenticate users via Supabase Auth email/password login, support "Remember Me" ephemeral vs. persistent browser sessions, and handle `?type=recovery` / `#type=recovery` password reset links. | `frontend/src/utils/supabaseClient.ts`, `LoginPage.tsx`, `App.tsx` |
| **FR-002** | Cryptographically verify Supabase Bearer JWTs on protected API routes using JWKS (`ES256`/`RS256`, 300s lock cache) or `HS256` fallback, and reject tokens where `role != "authenticated"`. | `backend/app/core/security.py`, `backend/app/core/dependencies.py` |
| **FR-003** | Enforce authoritative RBAC from PostgreSQL `users`, ignore client-supplied `app_metadata` claims, link `supabase_user_id` on first sign-in, and auto-provision new emails strictly as `operator`. | `backend/app/core/dependencies.py`, `auth.py` |
| **FR-004** | Accept `.csv`, `.xls`, and `.xlsx` files up to `20 MB` in a non-mutating staging step (`/api/upload-file/stage`), preserve raw untouched bytes in `database/uploads/`, and provide raw file download (`/api/imports/{id}/original-file`). | `backend/app/api/data_import.py`, `data_import_service.py`, `upload_storage.py` |
| **FR-005** | Canonicalize flexible ERP column headers via `HEADER_ALIAS_MAP` and validate 8 required fields (`production_order_id`, `log_date`, `stage_name`, `machine_id`, `shift_name`, `output_qty_kg`, `target_qty_kg`, `input_qty_kg`) plus 4 optional fields (`downtime_mins`, `batch_no`, `operator_name`, `yarn_count`). | `backend/app/utils/erp_headers.py`, `validation_service.py`, `data_import_service.py` |
| **FR-006** | Execute **Tier 1** structural validation (`YYYY-MM-DD` date validity, 6 canonical stages, 3 canonical shifts `Shift A/B/C`, numeric parsing, `0 <= downtime_mins <= 480`) and **Tier 2** physical/uniqueness validation (`output >= 0`, `input >= 0`, `target > 0`, `output <= input`, duplicate `(log_date, machine_id, shift_name, stage_name)` detection). | `backend/app/services/validation_service.py` |
| **FR-007** | Quarantine failing rows in `production_records` (`is_valid = false`) and record cell-level metadata (`original_value`, `observed_value`, `error_code`, `severity`, `expected_guidance`) in `validation_quarantine_log`. | `production_service.py`, `models/production.py`, `models/batch.py` |
| **FR-008** | Support Validation Lab remediation by privileged users: cell-level guided resolution (`/api/validation/resolve-issue`), full row edit (`/api/records/edit` with mandatory `edit_reason`), and soft deletion (`/api/records/by-index/{row_index}` with mandatory `deletion_reason`). | `DataValidationView.tsx`, `validation.py`, `validation_workflow_service.py` |
| **FR-009** | Enforce a strict KPI Release Gate (`/api/validation/release-kpi`): block activation (`HTTP 400`) when `invalid_rows > 0` or `valid_rows == 0` or for `BATCH-TEST-*` sandbox batches; promote clean batches to active KPI scope upon release. | `validation.py`, `validation_workflow_service.py`, `dataset_scope.py` |
| **FR-010** | Maintain Single Active Dataset Scope isolation across stored batches (`is_active_scope`), allowing explicit batch switching (`/api/imports/{id}/activate`), clearing (`/api/datasets/deactivate`), `ALL` cross-batch viewing, and transactional deletion (`DELETE /api/imports/{id}`) with automatic fallback activation. | `backend/app/utils/dataset_scope.py`, `ActiveDatasetBar.tsx`, `data_import.py`, `data_import_service.py` |
| **FR-011** | Compute weighted ratio-of-sums KPIs across validated, non-deleted active records: `Target Achievement % = (Sum(Output)/Sum(Target))*100`, `Net Wastage = Sum(Input)-Sum(Output)`, `Wastage % = (Net Wastage/Sum(Input))*100`, `Yield % = (Sum(Output)/Sum(Input))*100`, guarding against zero denominators (`0.0` / `No Data Available`). | `backend/app/services/kpi_service.py`, `frontend/src/utils/engine.ts` |
| **FR-012** | Preserve canonical ERP shift codes (`Shift A`, `Shift B`, `Shift C`) in storage/APIs while displaying human-readable shift labels (`Shift A (Morning Shift)`, `Shift B (Evening Shift)`, `Shift C (Night Shift)`) across UI views and exports. | `constants.py`, `spinningConstants.ts` |
| **FR-013** | Support global, stage-level, and scoped `Stage||Shift||Machine` threshold overrides (`threshold_rules`), dynamically merge canonical 16 plant machines with discovered machines (`/api/rules/machines`), and synchronously recalculate exceptions on rule updates (`_recompute_records_and_exceptions`). | `backend/app/api/threshold.py`, `threshold_service.py`, `RulesConfigView.tsx` |
| **FR-014** | Provide a Production-Manager-to-Admin Threshold Approval workflow (`POST /api/threshold-requests` for Production Manager/Admin; `PATCH /api/threshold-requests/{id}` restricted to Admin), applying approved changes automatically to `threshold_rules` and recalculating exceptions. | `threshold.py`, `threshold_service.py`, `NotificationModal.tsx` |
| **FR-015** | Automatically detect `PERFORMANCE_ACHIEVEMENT` (`PRF-01`/`PRF-02`), `EXCESSIVE_WASTAGE` (`WST-01`/`WST-02`), and `HIGH_DOWNTIME` (`DWN-01`/`DWN-02`) exceptions on valid rows and manage their 4-stage triage lifecycle (`New Alert` -> `Under Investigation` -> `Action Taken` -> `Resolved`) individually and in bulk. | `exception.py`, `exception_service.py`, `ExceptionTrackerView.tsx`, `ExceptionDetailModal.tsx` |
| **FR-016** | Track machine maintenance incidents (`maintenance_incidents`), automatically reconcile `MAINT-PROD-*` downtime logs from production rows (`downtime_mins > 0`), support manual incident CRUD (`MAINT-*`) with ISO stoppage reason codes (`STANDARD_REASON_CODES`), and compute `MTTR = Unscheduled Downtime / Unscheduled Incidents`. | `maintenance.py`, `maintenance_service.py`, `MaintenanceView.tsx`, `machineComparison.ts` |
| **FR-017** | Maintain an append-only audit ledger (`system_audit_logs`) recording actor identity from the verified DB user and server-extracted client IP, while unconditionally rejecting `PUT`, `PATCH`, and `DELETE` requests to `/api/audit-events/{id}` with `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED`. | `audit.py`, `audit_service.py`, `AuditTrackerView.tsx` |
| **FR-018** | Generate in-app notifications (`app_notifications`) on exceptions and threshold requests, track unread counters, support read/mark-all-read toggles, privileged acknowledgments, and PostgreSQL-persisted notification settings (`threshold_rules.notification_settings_json`). | `notification.py`, `notification_service.py`, `NotificationModal.tsx` |
| **FR-019** | Render interactive filtered previews (`GET /api/reports/preview/{report_type}`) and stream downloadable **CSV**, **XLSX** (OpenPyXL styled workbooks), and **PDF 1.4** (`_BlueWhitePdfDocument`) exports across 10 report types (`GET /api/reports/export/{report_type}`), logging `REPORT_EXPORTED` audits. | `report_service.py`, `reports.py`, `ReportsView.tsx` |
| **FR-020** | Isolate QA sandbox and demo actions behind explicit environment flags (`ENABLE_QA_IMPORT_TESTS`, `ENABLE_DEMO_RESET`, `ENABLE_DEMO_SEED`, all defaulting `"false"`), returning `HTTP 404` when disabled and excluding `BATCH-TEST-*` from plant KPI aggregates. | `config.py`, `data_import.py`, `bootstrap_service.py`, `main.py` |

### 3.2 Non-Functional Requirements (`NFR-001` – `NFR-012`)

| ID | Category | Requirement Specification | Verified Implementation Status |
| :--- | :--- | :--- | :--- |
| **NFR-001** | **Security** | API endpoints (except `/api/health` and optional `/api/auth/session`) shall require valid Supabase JWTs; `anon` role tokens and `app_metadata` privilege claims shall be rejected/ignored. | Implemented (`security.py`, `dependencies.py`) |
| **NFR-002** | **Audit Integrity** | Audit logs shall be immutable at the application API tier (`HTTP 403`), with optional PostgreSQL `BEFORE UPDATE OR DELETE` trigger protection available in `database/supabase_schema.sql`. | Implemented in API (`audit.py`); trigger optional in SQL file |
| **NFR-003** | **Data Sovereignty** | SQLite shall never be used as a runtime or test database; all DSNs shall normalize to `postgresql+psycopg://` with `sslmode=require` on remote hosts. | Implemented (`config.py`, `supabase_client.py`) |
| **NFR-004** | **Pooler Compatibility** | Connections routed through Supabase PgBouncer (`pooler.supabase.com`) shall disable Psycopg 3 server-side prepared statements (`prepare_threshold=None`) and enable `pool_pre_ping=True`. | Implemented (`supabase_client.py`) |
| **NFR-005** | **Mathematical Accuracy** | All percentage KPIs shall use ratio-of-sums aggregation rather than mean-of-ratios and handle zero denominators without runtime division-by-zero exceptions. | Implemented (`kpi_service.py`, `engine.ts`) |
| **NFR-006** | **Temporal Precision** | Date range filters shall validate `start_date <= end_date` (`HTTP 400`), reject conflicting aliases (`422`), and normalize persisted timestamps to UTC `TIMESTAMPTZ`. | Implemented (`date_range.py`, `FlexibleUTCDateTime`) |
| **NFR-007** | **Usability & Responsiveness** | Frontend SPA shall provide 11 canonical navigable workspace tabs (`VALID_TABS`), browser Print support (`@media print` without forced `@page` paper size), and client token refresh retry on `401`. | Implemented (`App.tsx`, `index.css`, `api.ts`) |
| **NFR-008** | **Performance & Scalability** | Vectorized Pandas aggregation and 14 PostgreSQL analytical indexes shall support batch queries; bulk imports are bounded to 20 MB per file. *(Formal 10k-row load benchmarks remain untested.)* | Partially verified (indexes & Pandas implemented; load test pending) |
| **NFR-009** | **Reliability & Recoverability** | Batch deletions and revalidations shall run within SQLAlchemy transaction boundaries, automatically promoting fallback active batches when deleting the active dataset. | Implemented (`data_import_service.py`, `validation_workflow_service.py`) |
| **NFR-010** | **Maintainability** | Codebase shall enforce static TypeScript typing (`tsc --noEmit`), Pydantic v2 request validation, and Alembic reversible migration scripts (`0001_initial_migration`). | Implemented (`tsconfig.json`, `backend/app/schemas/*.py`, `alembic/`) |
| **NFR-011** | **Portability** | PDF generation (`_BlueWhitePdfDocument`) shall execute purely in Python memory (`io.BytesIO`) without OS binary dependencies (wkhtmltopdf/Chromium). | Implemented (`report_service.py`) |
| **NFR-012** | **Row Level Security** | PostgreSQL-native Row Level Security (RLS) is not enabled in current migrations because authorization is enforced by FastAPI using a pooled backend role. | Explicitly documented boundary ([SUPABASE.md](./SUPABASE.md)) |

---

## 4. External Interface Requirements

### 4.1 User Interfaces
- **Entry Shell:** `PublicLandingView.tsx` (branded introduction) -> `LoginPage.tsx` (Supabase Auth sign-in & password recovery) -> Authenticated workspace (`Header.tsx`, `Sidebar.tsx`, `ActiveDatasetBar.tsx`, `AppFooter.tsx`).
- **Workspace Tabs (`VALID_TABS` in `frontend/src/App.tsx`):** `dashboard`, `import`, `validation`, `analysis`, `rules`, `exceptions`, `comparison`, `maintenance`, `reports`, `audit`, `security`.
- **Modals:** `ExceptionDetailModal.tsx` (triage & notes), `NotificationModal.tsx` (alerts, acknowledgments, threshold approvals, notification settings).

### 4.2 Software & API Interfaces
- **FastAPI REST API:** 56 handlers (62 HTTP route bindings) across 11 modular routers (`health.py`, `auth.py`, `dashboard.py`, `data_import.py`, `validation.py`, `exception.py`, `threshold.py`, `maintenance.py`, `notification.py`, `audit.py`, `reports.py`). Full contract in [API_DOCUMENTATION.md](../API_DOCUMENTATION.md).
- **Supabase Auth Interface:** Client `@supabase/supabase-js` `signInWithPassword` / `resetPasswordForEmail` / `updateUser` + server JWKS endpoint `{SUPABASE_URL}/auth/v1/.well-known/jwks.json`.
- **Deployment Interfaces:** `vercel.json` (frontend static SPA build & fallback rewrite) and `render.yaml` (Python 3.11.9 Uvicorn web service).

---

## 5. Data & Persistence Requirements

The database layer comprises **10 PostgreSQL tables**, **181 columns**, **14 indexes**, **1 role check constraint** (`chk_users_role_allowed`), **0 DDL foreign key constraints** (application-tier correlation), and **1 consolidated Alembic baseline revision** (`0001_initial_migration`, `down_revision = None`). Full table/column definitions and Mermaid ERD are documented in [DATABASE_TECHNICAL_DOCUMENTATION.md](../DATABASE_TECHNICAL_DOCUMENTATION.md).

---

## 6. Verification & Traceability Matrix

| Requirement Range | Verification Method | Verified Artifact / Test Case | Current Execution Status |
| :--- | :--- | :--- | :--- |
| **FR-001, NFR-007** | Static TypeScript Check + Vite Build + Manual UI QA | `npm run lint` (`tsc --noEmit`), `npm run build`, [TESTING_DOCUMENTATION.md](./TESTING_DOCUMENTATION.md) §2 | Static build verified; live browser E2E not automated |
| **FR-002, FR-003, NFR-001** | Automated Integration Test | `test_supabase_jwt_verification_and_rbac_authorization` (`backend/tests/test_api.py`) | Implemented in `test_api.py`; requires live PostgreSQL to execute |
| **FR-004 – FR-010** | Automated Integration Tests | `test_import_specification_and_template`, `test_excel_upload_replacement_and_date_filtering`, `test_validation_date_and_missing_fields`, `test_data_import_staging_xlsx_and_testing_options_isolated`, `test_validation_lab_remediation_and_soft_delete`, `test_validation_visibility_quarantine_log_and_resolve_workflow`, `test_e2e_15_rows_10_valid_5_invalid_corrected_xlsx_export`, `test_unlimited_multi_file_isolation_switching_and_deletion` | Implemented in `test_api.py`; unexecuted locally without `.env` / PostgreSQL |
| **FR-011 – FR-015, NFR-005** | Automated Integration Tests | `test_kpi_ratio_of_sums_and_dwn_rules`, `test_e2e_zero_error_and_exception_threshold_recalc_and_zero_carryover`, `test_scoped_threshold_configuration_and_dynamic_stage_machines` | Implemented in `test_api.py`; unexecuted locally without `.env` / PostgreSQL |
| **FR-016, FR-018** | Static Code Inspection + Manual QA | `maintenance.py`, `notification.py`, `MaintenanceView.tsx`, `NotificationModal.tsx` | Dedicated automated CRUD `pytest` cases recommended |
| **FR-017, NFR-002** | Automated Integration Test + SQL DDL Inspection | `test_supabase_jwt_verification_and_rbac_authorization` (`403 AUDIT_IMMUTABILITY_ENFORCED`), `database/supabase_schema.sql` | API gate tested in `test_api.py`; SQL trigger verified by inspection |
| **FR-019, NFR-011** | Automated Integration Test | `test_dynamic_report_filtering_and_blue_white_pdf_exports` | Implemented in `test_api.py` (`%PDF-1.4`, `.xlsx`, `.csv`) |
| **NFR-003, NFR-004** | Automated Integration Test | `test_supabase_dsn_normalization` (`normalize_database_url`) | Implemented in `test_api.py` |

---

## 7. Implemented vs. Planned / Pending Verification

- **Implemented & Verified in Source Code:** All `FR-001..FR-020` modules, FastAPI 11 modular routers (`56` handler functions / `62` route bindings), 14 domain services, React 19 SPA (11 tabs, 22 components), Alembic `0001_initial_migration`, `17` backend integration test cases (`test_api.py`), and `tsc --noEmit` + Vite production build.
- **Pending Live Environment Verification:** Executing `alembic upgrade head` and `pytest backend/tests/test_api.py -v` against a provisioned Supabase PostgreSQL instance (`DATABASE_URL` / `.env` absent in isolated build sandbox).
- **Planned / Not Yet Implemented:** Automated frontend unit tests (`Vitest`), automated browser E2E suite (`Playwright`), PostgreSQL Row Level Security policies (if direct client PostgREST access is ever introduced), direct ERP machine PLC/IoT real-time ingestion, and 10k-row memory load benchmarks.
