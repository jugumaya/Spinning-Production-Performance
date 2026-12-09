# Software Requirements Specification (`SRS.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Basis:** Verified strictly against `frontend/src/`, `backend/app/`, `alembic/versions/0001_initial_migration.py`, and `database/supabase_schema.sql`.

---

## 1. Purpose, Product Perspective & Intended Audience

This Software Requirements Specification (SRS) defines all functional, non-functional, user, software, hardware, security, and interface requirements implemented in the **EuroBangla IT Spinning Production Performance Monitoring, Analysis & Exception Detection System**.

The platform operates as a decoupled three-tier analytical web application downstream of proprietary spinning ERP software (**Zero-ERP Mutation Guarantee**):
- **Client SPA (`frontend/src/`):** React 19 + TypeScript 7 + Vite 8 + Tailwind CSS v4.
- **Application Server (`backend/app/`):** Python 3.11+ FastAPI (`v2.2.0`) communicating via JSON/multipart/binary HTTP with Supabase Bearer JWTs.
- **Identity & Persistence:** Supabase GoTrue Auth (`/auth/v1`) and Supabase PostgreSQL 15+ (`psycopg` 3 + SQLAlchemy 2.x + single-baseline Alembic `0001_initial_migration`).

---

## 2. Functional Requirements (`FR-01` – `FR-15`)

| ID | Functional Requirement Description (Implemented Behavior) | Primary Code Evidence |
| :--- | :--- | :--- |
| **FR-01** | **Public Landing & Authenticated Session Gateway:** Present a pre-login platform overview (`PublicLandingView`) and email/password Supabase sign-in with Remember-Me dual storage and password recovery (`type=recovery`). | `PublicLandingView.tsx`, `LoginPage.tsx`, `supabaseClient.ts` |
| **FR-02** | **Server-Side JWT & Two-Role DB Authorization:** Verify Supabase `ES256`/`RS256` JWKS (or `HS256`) JWTs, match against PostgreSQL `users` (`admin` or `production_manager`), update `last_login_at`, and reject unrecognized/inactive accounts with `HTTP 403` (zero auto-provisioning). | `security.py`, `dependencies.py`, `auth.py`, `auth_service.py` |
| **FR-03** | **Admin User & Role Governance:** Allow `admin` users exclusively to list, authorize, update roles (`admin` <-> `production_manager`), activate/deactivate, and revoke non-self accounts via `/api/users` with `USER_MANAGEMENT` audit logging. | `users.py`, `user_service.py`, `AuditTrackerView.tsx` |
| **FR-04** | **ERP Import Specification & CSV Template Download:** Expose authoritative required (8) / optional (4) schema metadata (`GET /api/import/specification`) and downloadable template (`GET /api/import/template`). | `data_import.py`, `data_import_service.py`, `erp_headers.py` |
| **FR-05** | **Two-Phase File Staging & Header Mapping:** Accept `.csv`, `.xls`, and `.xlsx` files up to `20 MB` (`HTTP 400` on invalid/empty/oversized files), persist raw bytes in `database/uploads/`, detect 50+ header aliases, and create staged `import_batches` (`status='uploaded'`) without mutating active KPIs. | `POST /api/upload-file/stage`, `spreadsheet_parser.py`, `upload_storage.py`, `DataImportView.tsx` |
| **FR-06** | **Batch Scope Isolation & Management:** Support Replace vs. Append ingestion, activating single batches (`POST /api/imports/{id}/activate`), combined validated scope (`ALL`), explicit empty scope (`POST /api/datasets/deactivate` / `__NONE__`), original file download, and batch deletion. | `dataset_scope.py`, `ActiveDatasetBar.tsx`, `data_import.py` |
| **FR-07** | **Two-Tier Data Validation & Quarantine Logging:** Validate Tier 1 syntax/enums (`YYYY-MM-DD`, 6 stages, 3 shifts, non-placeholder machine IDs, numeric weights) and Tier 2 business rules (`target > 0`, non-negative weights, downtime `0..480`, mass balance `output <= input`, duplicate composite keys), storing per-cell defects in `validation_quarantine_log`. | `validation_service.py`, `production.py` |
| **FR-08** | **Audited Remediation Lab & KPI Release Gate:** Provide `PUT /api/records/edit` (**Edit** with mandatory `audit_note`), `DELETE /api/records/by-index/{row_index}` (soft **Delete** with mandatory `deletion_reason`), `POST /api/validation/revalidate`, `POST /api/validation/release-kpi`, and `409 Conflict`-gated clean CSV/XLSX exports. | `validation.py`, `validation_workflow_service.py`, `DataValidationView.tsx` |
| **FR-09** | **Ratio-of-Sums KPI Calculation & Analytics:** Compute Plant, Stage (6), Shift (3), Machine (16+ dynamic), and Date (`daily`/`weekly`/`monthly`/`yearly`) Target Achievement %, Net Wastage kg, Wastage %, Spinning Yield %, and Downtime Mins strictly on valid non-deleted rows, blocking single quarantined batches (`kpi_blocked: true`). | `kpi_service.py`, `dashboard_service.py`, `DashboardView.tsx`, `PerformanceAnalysisView.tsx` |
| **FR-10** | **Same-Stage Machine Benchmarking & Downtime Analysis:** Rank machines within spinning stages by achievement, output vs. target, wastage, yield, active exceptions, and stoppage duration (`production_records.downtime_mins` + optional scheduled/unscheduled breakdown fields). | `MachineComparisonSection.tsx`, `machineComparison.ts`, `GET /api/rules/machines` |
| **FR-11** | **Global & Scoped Threshold Configuration & Approvals:** Allow `admin` users to save/reset global, per-stage, and `stage||shift||machine` overrides (`PUT /api/rules`), and allow `production_manager` users to submit justified threshold change requests (`POST /api/threshold-requests`) for Admin approval/rejection (`PATCH`/`PUT /api/threshold-requests/{id}`). | `threshold.py`, `threshold_service.py`, `RulesConfigView.tsx` |
| **FR-12** | **Automated Rule-Based Exception Detection & Triage:** Generate `Low Target Achievement` (`PRF-01`/`02`), `Excessive Wastage` (`WST-01`/`02`), and `High Machine Downtime` (`DWN-01`/`02`) exceptions on valid rows and manage 4-stage lifecycle (`New Alert → Under Investigation → Action Taken → Resolved`) individually or via bulk status update. | `validation_service.py`, `exception_service.py`, `ExceptionTrackerView.tsx`, `ExceptionDetailModal.tsx` |
| **FR-13** | **In-App Notification Hub & Preferences:** Fan out exception and threshold approval notifications (`app_notifications`), support read/unread toggles, mark-all-read, formal acknowledgments, and toggle notification settings (`threshold_rules.notification_settings_json`). | `notification.py`, `notification_service.py`, `NotificationModal.tsx` |
| **FR-14** | **Immutable Audit Trail (`Zero IP Tracking`):** Record authentication, upload, remediation, threshold, exception, notification, export, and user-management events into `system_audit_logs` (15 columns, no IP column), allow filtered reads for authorized roles, and unconditionally return `HTTP 403` on `PUT`/`PATCH`/`DELETE /api/audit-events/{id}`. | `audit.py`, `audit_service.py`, `AuditTrackerView.tsx` |
| **FR-15** | **Multi-Format Reporting & Formula Sanitization:** Preview and export 10 backend `report_type` datasets (`5` mapped UI tabs in `ReportsView.tsx`) in pure-Python `%PDF-1.4` (`_BlueWhitePdfDocument`), OpenPyXL `.xlsx`, and CSV formats with `sanitize_spreadsheet_cell()` formula-injection protection, plus client-side trend export (`jsPDF` / SheetJS) and `@media print` CSS. | `reports.py`, `report_service.py`, `ReportsView.tsx`, `ProductionPerformanceTrends.tsx` |

---

## 3. Non-Functional Requirements (`NFR-01` – `NFR-05`)

| ID | Category | Implemented Standard / Behavior |
| :--- | :--- | :--- |
| **NFR-01** | **Security & Privacy** | Cryptographic JWT validation (`ES256`/`RS256` JWKS `300s` cache + `HS256`), DB-backed 2-role RBAC, zero auto-provisioning, zero client IP tracking, `sanitize_spreadsheet_cell()` and `sanitize_download_filename()`, global error handlers hiding SQL tracebacks (`503`/`500`). |
| **NFR-02** | **Data Integrity** | Ratio-of-sums aggregation preventing division-by-zero (`0.0`/`null`), soft-delete tombstones preserving historical rows, single-head Alembic `0001_initial_migration` schema parity, `chk_users_role_allowed` DB constraint. |
| **NFR-03** | **Usability & Responsiveness** | Responsive Tailwind CSS v4 layout collapsing sidebar on mobile viewports, interactive Chart.js canvases, synchronized date-range persistence across views (`useSharedDateRange`), and dedicated print media stylesheet. |
| **NFR-04** | **Portability & Deployment** | Split cloud IaC blueprints (`render.yaml` Python `3.11.9`, `vercel.json` Vite static SPA), dependency-free pure-Python PDF generator requiring zero OS graphics libraries, and PgBouncer `prepare_threshold=None` pooler support. |
| **NFR-05** | **Maintainability & Reliability** | Modular backend layers (`api/`, `services/`, `models/`, `schemas/`, `utils/`), TypeScript strict compile checks (`tsc --noEmit`), and an 18-case PostgreSQL integration suite (`backend/tests/test_api.py`). |

---

## 4. User, Software & Hardware Requirements

### 4.1 User Requirements
- **Production Managers (`production_manager`):** Guided quarantine diagnostics explaining *why* a row failed (e.g., `Output 540 > Input 500`), audited **Edit** with mandatory audit notes, audited **Delete** with deletion reasons, stage/shift/machine KPI drill-downs, exception triage, threshold modification proposals, and exportable PDFs/Excels.
- **Plant Admins (`admin`):** Full manager capabilities plus direct threshold override governance, approval/rejection queue for Production Manager proposals, and self-service user authorization/revocation via `/api/users`.

### 4.2 Software & Runtime Stack
- **Frontend Build/Runtime (`package.json`):** Node.js 20 LTS+ & npm (`react@^19.0.1`, `react-dom@^19.0.1`, `typescript@^7.0.2`, `vite@^8.3.0`, `tailwindcss@^4.3.3`, `@tailwindcss/vite@^4.3.3`, `@supabase/supabase-js@^2.119.2`, `chart.js@^4.6.1`, `react-chartjs-2@^5.3.1`, `lucide-react@^0.546.0`, `jspdf@^4.2.1`, `jspdf-autotable@^5.0.9`, `xlsx@^0.18.5`).
- **Backend Runtime (`backend/requirements.txt`):** Python `3.11.x`–`3.14.x` (`3.11.9` in `render.yaml`) with `fastapi`, `uvicorn[standard]`, `pydantic`, `sqlalchemy`, `psycopg[binary]`, `pandas`, `numpy`, `openpyxl`, `xlrd`, `python-multipart`, `httpx`, `python-jose[cryptography]`, `python-dotenv`, `alembic`, `pytest`.
- **Database & Identity:** Managed **Supabase PostgreSQL 15+** and **Supabase GoTrue Auth**.

### 4.3 Minimum Hardware Requirements
- **Client Workstation:** Modern Chromium/Firefox/Edge/Safari browser, 4 GB RAM, `1280×720+` display.
- **Application Server (Local / Cloud):** 1+ vCPU, `512 MB–2 GB` RAM (sufficient for Pandas/OpenPyXL spreadsheet parsing up to `20 MB`), plus Supabase PostgreSQL storage.

---

## 5. User Roles & Permissions Matrix

> **Codebase Note:** Active PostgreSQL RBAC (`users.role`, `chk_users_role_allowed`, `dependencies.py`) enforces strictly **two system login roles: `admin` and `production_manager`**. Legacy `operator` and `supervisor` login roles were consolidated (`0001_initial_migration.py` and `bootstrap_service.py`), while floor operators remain represented solely as optional shift string metadata (`production_records.operator_name`). Unrecognized Supabase accounts receive `HTTP 403 Forbidden`.

| Capability | Unauthenticated | `production_manager` | `admin` | Code Guard |
| :--- | :---: | :---: | :---: | :--- |
| Public Landing & `/api/health` | Allowed | Allowed | Allowed | Public |
| Sign In / Session Sync (`/api/auth/sync`) | `401`/`403` | Allowed | Allowed | `get_current_user` |
| View Dashboard KPIs, Analysis, Machine Comparison | `401` | Allowed | Allowed | `get_current_user` |
| Stage, Upload, Activate, Deactivate, Delete Datasets | `401` | Allowed | Allowed | `get_current_user` / `require_production_manager_or_admin` |
| Quarantine Remediation (`Edit`, Soft `Delete`, `Revalidate`, `Release`) | `401` | Allowed | Allowed | `require_production_manager_or_admin` |
| Update Exceptions & Acknowledge Notifications | `401` | Allowed | Allowed | `require_production_manager_or_admin` |
| Submit Threshold Change Request (`POST /api/threshold-requests`) | `401` | Allowed | Allowed | `require_production_manager_or_admin` |
| Save/Reset Global & Scoped Rules (`PUT /api/rules`) | `401` | **Denied (`403`)** | Allowed | `require_admin` |
| Approve/Reject Threshold Requests (`PATCH`/`PUT /api/threshold-requests/{id}`) | `401` | **Denied (`403`)** | Allowed | `require_admin` |
| Preview & Export Analytical Reports (`PDF`/`XLSX`/`CSV`) | `401` | Allowed | Allowed | `get_current_user` / `require_production_manager_or_admin` |
| Inspect Audit Trail & `audit_tracker` Reports | `401` | Allowed | Allowed | `require_audit_reader` |
| Manage Users & Roles (`/api/users`) | `401` | **Denied (`403`)** | Allowed | `require_admin` |
| Modify or Delete Audit Logs (`PUT`/`PATCH`/`DELETE /api/audit-events/{id}`) | **Denied (`403`)** | **Denied (`403`)** | **Denied (`403`)** | Explicit `AUDIT_IMMUTABILITY_ENFORCED` |

---

## 6. Use Case Specifications (`UC-01` – `UC-09`)

| Use Case ID | Name | Primary Actor(s) | Main Flow & Outcome |
| :--- | :--- | :--- | :--- |
| **UC-01** | Authenticate & Sync RBAC Session | Admin, Production Manager | User signs in via Supabase Auth (`LoginPage.tsx`), browser sends JWT to `POST /api/auth/sync`, FastAPI verifies signature & PostgreSQL active role (`403` if pre-registration missing), logs `USER_LOGIN`. |
| **UC-02** | Stage & Map ERP Export | Admin, Production Manager | User uploads `.csv`/`.xls`/`.xlsx` (`<= 20 MB`) via `DataImportView`; backend parses headers via `erp_headers.py`, saves raw file, and returns `staged_batch_id` + format report. |
| **UC-03** | Remediate Quarantined Defects | Admin, Production Manager | When `invalid_rows > 0`, batch stays isolated (`is_active_scope=False`). User applies **Edit** (with `audit_note`) or soft **Delete** (with `deletion_reason`), clicks **Revalidate**, then **Release to KPI Engine**. |
| **UC-04** | Analyze Stage, Shift & Daily KPIs | Admin, Production Manager | System filters `is_valid=True AND is_deleted=False` rows via `dataset_scope.py` and computes ratio-of-sums KPIs in `kpi_service.py` for `DashboardView` & `PerformanceAnalysisView`. |
| **UC-05** | Benchmark Plant Machines & Downtime | Admin, Production Manager | User inspects 16 canonical machines + uploaded frames in `MachineComparisonSection`, comparing achievement %, wastage %, yield %, downtime minutes, and exceptions. |
| **UC-06** | Configure or Request Threshold Changes | Admin (`PUT /api/rules`), Production Manager (`POST /api/threshold-requests`) | Admin directly configures global or `(stage, shift, machine)` thresholds and recalculates exceptions; Production Manager submits justified proposal for Admin approval. |
| **UC-07** | Triage & Resolve Exceptions | Admin, Production Manager | User filters `ExceptionTrackerView` by severity/status/stage/date, transitions alerts through `New Alert → Under Investigation → Action Taken → Resolved` with investigator notes. |
| **UC-08** | Generate & Export Filtered Reports | Admin, Production Manager | User previews 5 report categories in `ReportsView` (`10` backend `report_type` endpoints), exports pure-Python PDF, formula-sanitized `.xlsx`, or CSV (`REPORT_EXPORTED` audit logged). |
| **UC-09** | Audit Ledger Inspection & User Governance | Production Manager (read audit), Admin (read audit + CRUD users) | Authorized user filters `AuditTrackerView` ledger and exports CSV; Admin authorizes new Supabase users, toggles `admin`/`production_manager` roles, or revokes access (`/api/users`). |

---

## 7. Feasibility & System Constraints

### 7.1 Feasibility Summary
- **Technical Feasibility:** Proven via React 19 + TypeScript + FastAPI + SQLAlchemy 2 + Supabase managed auth/Postgres, requiring zero native C PDF libraries (`_BlueWhitePdfDocument`).
- **Operational Feasibility:** Aligns cleanly with EuroBangla IT's 6 spinning stages, 3 shifts, 16 machines, and finalized ERP exports without disrupting upstream ERP operations.
- **Economic Feasibility:** Relies strictly on open-source stacks and cloud-compatible blueprints (`vercel.json`, `render.yaml`, Supabase).

### 7.2 Hard System Constraints
1. **Zero-ERP Mutation Constraint:** Read-downstream spreadsheet ingestion only; zero outbound ERP DB write-back logic.
2. **Supabase PostgreSQL Mandate:** `backend/app/core/config.py` enforces **Supabase PostgreSQL 15+** via `postgresql+psycopg://` exclusively.
3. **Upload Ceiling:** Hard cap of `20 MB` (`MAX_UPLOAD_SIZE_BYTES = 20 * 1024 * 1024`) per uploaded spreadsheet.
4. **Shift Downtime Bound:** `validation_service.py` enforces `0 <= downtime_mins <= 480` per 8-hour shift record.
5. **Audit Immutability & Privacy:** No `PUT`/`PATCH`/`DELETE` mutations on `system_audit_logs` (`HTTP 403`) and zero client IP address collection.
