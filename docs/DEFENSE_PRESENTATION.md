# Final Academic & Internship Project Defense Presentation (`DEFENSE_PRESENTATION.md`)

**Project Title:** Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Host Organization:** EuroBangla IT — Spinning Division  
**Presenter:** Jugumaya Saha Disha (`Student ID: 2320434`, Dept. of CSE, Independent University, Bangladesh)  
**Slide Deck (23 Slides):** Grounded strictly in the live codebase · **Compiled PDF:** [`EuroBangla_Defense_Presentation.pdf`](./academic-report/EuroBangla_Defense_Presentation.pdf)

---

## Slide 1 — Title & Overview
- **Title:** Spinning Production Performance Monitoring, Analysis & Exception Detection System
- **Host Organization:** EuroBangla IT — Spinning Division
- **Presenter:** Jugumaya Saha Disha (`Student ID: 2320434`, B.Sc. in CSE, IUB)
- **Core Stack:** React 19 + TypeScript 7 + Vite 8 + Tailwind CSS v4 | Python 3.11+ FastAPI + SQLAlchemy 2.x + Pandas/NumPy | Supabase Auth + Supabase PostgreSQL 15+
- **Speaker Notes:** Good morning, honorable faculty members and industry supervisors. Today I present my final internship project developed for EuroBangla IT — Spinning Division: a downstream industrial analytics, validation, and governance platform designed specifically for cotton ring-spinning operations without altering upstream mill ERP systems.

---

## Slide 2 — Organizational Context & Cotton Ring-Spinning Domain
- **Operational Domain:** Industrial cotton ring-spinning manufacturing across **6 sequential production stages** (`Blow Room` -> `Carding` -> `Drawing` -> `Simplex` -> `Ring Spinning` -> `Winding`) and **16 registered plant machines** (`BR-01`..`WN-02`).
- **Shift Schedule:** Three rotating daily 8-hour shifts — `Shift A (Morning Shift)`, `Shift B (Evening Shift)`, `Shift C (Night Shift)`.
- **Speaker Notes:** Raw cotton flows sequentially from Blow Room through Winding across three shifts and 16 frames. Even modest deviations in fiber wastage or machine downtime compound rapidly across shifts, making stage- and machine-level visibility essential.

---

## Slide 3 — Problem Statement
1. **Unchecked Spreadsheet Defects:** Missing log dates, invalid calendar dates (`2026-02-30`), placeholder machine IDs (`UNKNOWN`, `N/A`), duplicate shift entries, and physically impossible negative wastage (`output_qty_kg > input_qty_kg`).
2. **KPI Distortion ("Average of Percentages"):** Averaging row-level percentages over-weights small trial runs and hides true losses on high-volume ring frames.
3. **Zero Remediation Traceability:** Direct edits in desktop Excel erase cell provenance and accountability.
4. **Static Alerts & Uncontrolled Edits:** Without stage- and machine-scoped thresholds and approval workflows, managers lack precise anomaly detection.
5. **Access & Privacy Risks:** Operations require strict server-side RBAC (**Admin** vs. **Production Manager**), zero auto-provisioning, immutable audit logs, and zero personal IP tracking.
- **Speaker Notes:** Manual spreadsheet review breaks down across these five failure modes. Our platform protects executive dashboards from silent corruption while preserving non-repudiable history.

---

## Slide 4 — Project Objectives & Zero-ERP Mutation Guarantee
1. **Non-Invasive ERP Ingestion:** Stage and inspect `.csv`, `.xls`, and `.xlsx` files up to `20 MB` with 50+ alias header mappings before touching active KPIs (**Zero-ERP Mutation Guarantee**).
2. **Two-Tier Quality Gate:** Separate Tier 1 structural syntax checks from Tier 2 physical mass-balance and duplicate-key validation inside an isolated Quarantine Lab.
3. **Audited Remediation Lifecycle:** Enforce mandatory audit notes and deletion reasons on every **Edit** and soft **Delete** prior to **Revalidate** and **Release to KPI Engine**.
4. **Defensive Ratio-of-Sums KPI Math:** Compute Plant, Stage, Shift, Machine, and Time KPIs strictly on valid, non-deleted rows using Pandas/NumPy.
5. **Governed Rules, Triage & Security:** Enforce scoped thresholds with Admin approvals, 4-stage exception triage, 2-role PostgreSQL RBAC (`admin`, `production_manager`), `HTTP 403` audit immutability, and zero IP tracking.
- **Speaker Notes:** Unlike intrusive MES write-back tools, zero write-back connectors exist anywhere in our codebase; upstream ERPs remain 100% untouched.

---

## Slide 5 — High-Level Three-Tier Architecture
- **Presentation Tier:** Vercel Static SPA (`React 19 + TypeScript 7 + Vite 8 + Tailwind CSS v4`, `10 VALID_TABS` / `9` workspace views, `21` modular components).
- **Application & Governance Tier:** Render FastAPI (`11` routers, `57` route handlers, `14` domain services, Pandas/NumPy, pure-Python `%PDF-1.4` writer).
- **Identity & Persistence Tier:** Supabase Auth (`ES256`/`RS256` JWKS + optional `HS256`) + Supabase PostgreSQL `15+` (`psycopg` 3 with `sslmode=require` & `prepare_threshold=None` for PgBouncer).
- **Speaker Notes:** Browser clients call FastAPI directly with short-lived Supabase Bearer JWTs; there are zero direct browser `supabase.from(...)` SQL calls, keeping all KPI computation and RBAC enforcement strictly server-side.

---

## Slide 6 — Core Technology Stack
| Layer | Verified Technologies (`package.json` & `backend/requirements.txt`) |
| :--- | :--- |
| **Frontend UI & Build** | React `^19.0.1`, TypeScript `^7.0.2`, Vite `^8.3.0`, Tailwind CSS `^4.3.3` |
| **Visualization & Icons** | Chart.js `^4.6.1`, `react-chartjs-2 ^5.3.1`, `lucide-react ^0.546.0` |
| **Client Auth & Export** | `@supabase/supabase-js ^2.119.2`, `jspdf ^4.2.1`, `jspdf-autotable ^5.0.9`, `xlsx ^0.18.5` |
| **Backend API** | Python `3.11+`, FastAPI `>=0.110.0`, Uvicorn, `python-multipart` |
| **Analytics & Spreadsheets** | Pydantic v2, Pandas, NumPy, `openpyxl`, `xlrd` |
| **Database & Security** | Supabase PostgreSQL `15+`, SQLAlchemy `2.x`, Psycopg `3`, Alembic (`0001_initial_migration`), `python-jose[cryptography]`, `httpx` |
- **Speaker Notes:** Notice the pure-Python PDF generator (`_BlueWhitePdfDocument`), which outputs valid `%PDF-1.4` management reports without native C dependencies.

---

## Slide 7 — Authentication & Two-Role RBAC Architecture
- **Identity Provider (`LoginPage.tsx`):** Supabase Auth `signInWithPassword`, Remember-Me session hygiene (`localStorage` vs. `sessionStorage`), and password recovery (`type=recovery`).
- **Strictly Two Authoritative Roles (`chk_users_role_allowed`):**
  1. **`admin`**: Full analytics, imports, validation remediation, exceptions, direct threshold rules (`PUT /api/rules`), approving/rejecting threshold requests, audit inspection, and **Admin User Governance (`/api/users`)**.
  2. **`production_manager`**: Full analytics, imports, quarantine remediation & KPI release, exception triage, alert acknowledgments, audit log reading, and submitting threshold *requests* (`POST /api/threshold-requests`).
- **Zero Auto-Provisioning:** Unrecognized or deactivated accounts receive `HTTP 403 Forbidden`; legacy `operator`/`supervisor` login roles were retired (`operator_name` stays optional shift metadata).
- **Speaker Notes:** Security never trusts client role flags or JWT metadata alone—FastAPI resolves active roles directly from PostgreSQL on every request.

---

## Slide 8 — Database Design & Single Consolidated Migration
- **Engine & Migration:** Supabase PostgreSQL `15+` governed by a single consolidated Alembic baseline (`alembic/versions/0001_initial_migration.py`, `down_revision = None`).
- **Exact Schema Totals:** **9 Active Tables** · **163 Columns** · **13 Indexes** · **1 `CHECK` Constraint** (`chk_users_role_allowed`) · **0 DDL Foreign Keys** (logical cross-table integrity coordinated by FastAPI services).
- **Schema Modernization Verified:** `system_audit_logs.ip_address` removed (`15` columns); `maintenance_incidents` permanently dropped (stoppage stored inside `production_records.downtime_mins`).
- **Speaker Notes:** Maintaining logical rather than DDL foreign keys lets administrators delete staged batches or deactivate accounts without destroying immutable audit trails or historical batch references.

---

## Slide 9 — Staged Data Import & ERP Header Normalization
- **Supported Uploads:** `.csv`, `.xls`, and `.xlsx` up to `20 MB` (`HTTP 400` above limit or on empty/corrupted files).
- **Alias Mapping (`erp_headers.py`):** Recognizes 50+ spreadsheet column aliases across **8 required** fields (`production_order_id`, `log_date`, `stage_name`, `machine_id`, `shift_name`, `output_qty_kg`, `target_qty_kg`, `input_qty_kg`) and **4 optional** fields (`downtime_mins`, `batch_no`, `operator_name`, `yarn_count`).
- **Batch Scope Switching (`ActiveDatasetBar.tsx`):** Replace vs. Keep-Active modes, single-batch isolation, `ALL` validated batches, explicit empty scope (`__NONE__`), original file archival in `database/uploads/`, and batch deletion.
- **Speaker Notes:** Uploading stages bytes in `import_batches` (`status='uploaded'`) first—live KPIs are never overwritten by unmapped or dirty sheets.

---

## Slide 10 — Two-Tier Data Validation Engine
- **Tier 1 (Structural Integrity):** `MISSING_FIELD` (8 required fields), `INVALID_DATE` (calendar-strict dates), `INVALID_CATEGORY` (6 stages, 3 shifts, placeholder machine token rejection), `INVALID_TYPE` (non-numeric quantities).
- **Tier 2 (Physical Mass Balance & Uniqueness):** `NEGATIVE_QTY`, `INVALID_TARGET` (`<= 0`), `OUT_OF_RANGE` (`input == 0` or `downtime_mins > 480`), `INCONSISTENT_WASTAGE` (`output > input`), `DUPLICATE_RECORD` `(log_date, machine_id, shift_name, stage_name)`, plus non-blocking `>150%` achievement warnings.
- **Speaker Notes:** `/public/EuroBangla_Validation_Test_Sample.csv` exercises every single defect code in this matrix during live demos.

---

## Slide 11 — Quarantine Remediation Lab & KPI Release Gate
- **Isolation Gate:** Batches with `invalid_rows > 0` set `kpi_blocked = true` in `/api/summary` and abort clean exports (`GET /api/export-clean`, `GET /api/validation/export-xlsx`) with **`HTTP 409 Conflict`**.
- **Two Audited Actions (`validation_workflow_service.py`):**
  - **Edit (`PUT /api/records/edit`):** Mandatory `audit_note`, preserves `raw_record_json`, marks `manually_edited = True`, logs `RECORD_EDIT_CORRECTION`.
  - **Soft Delete (`DELETE /api/records/by-index/{row_index}`):** Mandatory `deletion_reason`, sets `is_deleted = True` tombstone, logs `RECORD_DELETION`.
- **Revalidate & Release:** `POST /api/validation/revalidate` refreshes batch counters -> `POST /api/validation/release-kpi` promotes clean batches (`invalid_rows == 0`).
- **Speaker Notes:** Even after a defective row is fixed or excluded, its raw uploaded values and operator justification remain permanently searchable for audits.

---

## Slide 12 — Weighted Ratio-of-Sums KPI Engine
- **Mathematical Rigor (`kpi_service.py`):** Computes aggregates strictly over `is_valid = True AND is_deleted = False` rows using vectorized Pandas/NumPy with zero-denominator safety:
  - $\text{Target Achievement (\%)} = \frac{\sum \text{output\_qty\_kg}}{\sum \text{target\_qty\_kg}} \times 100$
  - $\text{Net Wastage (kg)} = \sum \text{input\_qty\_kg} - \sum \text{output\_qty\_kg}$
  - $\text{Wastage (\%)} = \frac{\text{Net Wastage (kg)}}{\sum \text{input\_qty\_kg}} \times 100$
  - $\text{Spinning Yield (\%)} = \frac{\sum \text{output\_qty\_kg}}{\sum \text{input\_qty\_kg}} \times 100$
- **Multi-Dimensional Breakdown:** Computed independently across Plant, 6 Stages, 3 Shifts, Machines, and Time (`daily`, `weekly`, `monthly`, `yearly`).
- **Speaker Notes:** Ratio-of-Sums ensures a small 50 kg trial batch never overwhelms a 5,000 kg full production shift.

---

## Slide 13 — Executive Dashboard & Analytics Filtering
- **Dashboard (`DashboardView.tsx`):** 6 summary KPI cards, active dataset alert banner (`ActiveDatasetBar.tsx`), 6-stage performance breakdown, 3-shift comparison, and critical alert queue.
- **Cross-View Synchronization (`DateRangeFilter.tsx` & `MultiSelectStageFilter.tsx`):** Preset calendar windows (`Today`, `Last 7 Days`, `Last 30 Days`, `All Dates`, `Custom`) remain synchronized across modules alongside `ProductionPerformanceTrends.tsx` Chart.js canvases.
- **Speaker Notes:** Interactive Chart.js visualizations also support client-side trend PDF/XLSX snapshots and browser print ergonomics.

---

## Slide 14 — Machine Benchmarking & Integrated Downtime Analysis
- **Fleet Coverage (`MachineComparisonSection.tsx` & `GET /api/rules/machines`):** Benchmarks all **16 default plant machines** (`BR-01..02`, `CD-01..03`, `DR-01..02`, `SX-01..02`, `RF-01..04, RF-08`, `WN-01..02`) plus dynamic batch frames, excluding placeholder tokens (`is_valid_machine_id()`).
- **Integrated Stoppage Tracking:** Evaluates Actual vs. Target kg, Achievement %, Wastage %, Yield %, Active Exceptions, and **Stoppage Duration (`production_records.downtime_mins`)** (`0–480` mins/row) without any separate `maintenance_incidents` table.
- **Speaker Notes:** Managers compare ring frames `RF-01` through `RF-08` side by side within their spinning stage to isolate underperforming or high-downtime frames immediately.

---

## Slide 15 — Scoped Threshold Governance & Approval Workflow
- **Global & Stage Defaults (`threshold_rules`):** Achievement warnings/criticals (`85%`/`75%`), Downtime tolerances (`45`/`75` mins), and stage-specific Wastage ceilings (e.g., Carding `5.5%/7.5%` vs. Drawing `1.2%/2.0%`).
- **Scoped Override Precedence:** `stage||shift||machine` -> wildcard scopes -> global stage wastage + global achievement/downtime rules.
- **Separation of Duties:** `admin` saves directly (`PUT /api/rules`), recalculating active exceptions; `production_manager` submits justified proposals (`POST /api/threshold-requests`) for Admin review (`PATCH`/`PUT /api/threshold-requests/{id}`).
- **Speaker Notes:** Non-admin managers cannot silently relax plant targets; every rule change proposal goes through a formal Admin approval queue.

---

## Slide 16 — Automated Exception Detection & 4-Stage Triage
- **Automated Scoring (`exception_service.py`):** Evaluates valid non-deleted rows across `PRF-01`/`02` (`Low Target Achievement`), `WST-01`/`02` (`Excessive Wastage`), and `DWN-01`/`02` (`High Machine Downtime`).
- **4-Stage Triage Lifecycle:** `New Alert` -> `Under Investigation` -> `Action Taken` -> `Resolved` (with investigator assignment, chronological `review_notes_json`, reopening support, and `POST /api/exceptions/bulk-status`).
- **Speaker Notes:** Every rule update automatically refreshes active exceptions so alert boards stay synchronized with live mill tolerances.

---

## Slide 17 — In-App Notification Hub & Alert Settings
- **Real-Time Alert Surface (`NotificationModal.tsx`):** Displays unread count badge, critical/warning banners, and pending threshold proposals.
- **Capabilities (`notification.py`):** Individual read/unread state, mark-all-read, formal alert acknowledgment (`PATCH`/`PUT /api/notifications/{id}/acknowledge` writing an audit row), and 5 persistent toggle settings in `threshold_rules.notification_settings_json`.
- **Speaker Notes:** Managers acknowledge critical alerts with operational notes directly inside the notification drawer, preserving an auditable response log.

---

## Slide 18 — Multi-Format Reporting & Spreadsheet Formula Security
- **Interactive Preview & Export (`ReportsView.tsx` & `report_service.py`):**
  - **5 UI Report Tabs:** `Production Summary`, `KPI Performance Analysis`, `Machine Performance`, `Validation Summary`, `Exception Summary` (plus `5` additional backend `report_type` endpoints = **10 total**, including `audit_tracker`).
  - **3 Download Formats:** Zero-dependency pure-Python `%PDF-1.4` (`_BlueWhitePdfDocument`), styled OpenPyXL `.xlsx`, and UTF-8 CSV.
- **Security Hardening:** Every CSV/XLSX string cell passes through `sanitize_spreadsheet_cell()` to neutralize leading `=`, `+`, `-`, `@`, `\t`, and `\r` formula-injection payloads, and every download logs `REPORT_EXPORTED`.
- **Speaker Notes:** Our pure-Python PDF engine renders formatted multi-page US Letter landscape reports cleanly on any container without Cairo or WeasyPrint dependencies.

---

## Slide 19 — Immutable Audit Trail, Admin User Governance & Privacy
- **Append-Only Ledger (`system_audit_logs`, 15 columns):** Captures actor, role, category, action, target resource, `previous_value` -> `new_value`, batch ID, and UTC timestamp across 8 categories.
- **Immutability Enforcement:** `PUT`/`PATCH`/`DELETE /api/audit-events/{id}` unconditionally raise **`HTTP 403 AUDIT_IMMUTABILITY_ENFORCED`**, reinforced by optional PostgreSQL trigger `trg_prevent_mutation_system_audit_logs` in `database/supabase_schema.sql`.
- **Zero IP Tracking & Admin `/api/users` Governance:** No client IP addresses are collected or stored anywhere. Admins manage users inside `AuditTrackerView.tsx` with backend self-demotion/self-deletion guards (`400 Bad Request`).
- **Speaker Notes:** Privacy and non-repudiation work hand in hand: every mutation leaves an unalterable trail without collecting personal network IP telemetry.

---

## Slide 20 — REST API Coverage & Verification Status
- **API Coverage:** **11 FastAPI routers** exposing **57 route handlers** across **14 domain services** with interactive OpenAPI `/docs` and normalized `400/401/403/404/409/422/503` responses.
- **Verification Honesty (`TESTING_AND_QA.md`):**
  - **Static Verification (`PASSED`):** `npm run lint` (`tsc --noEmit`), strict unused-symbol check (`0` errors), Vite `npm run build`, and Python `compileall` + AST unused check (`0` unused imports/dead functions).
  - **PostgreSQL/FastAPI Integration Suite (`NOT EXECUTED` in Sandbox):** `backend/tests/test_api.py` (`18` tests `TC-01`–`TC-18`) is authored and ready; execution requires a live PostgreSQL instance (`TEST_DATABASE_URL`/`DATABASE_URL`) and Python runtime `.venv`.
- **Speaker Notes:** We maintain complete verification transparency: static type checks, Vite production builds, and Python compilation all passed, while live database tests run in environments configured with Supabase PostgreSQL credentials.

---

## Slide 21 — Deployment Topology (`Vercel` + `Render` + `Supabase`)
- **Frontend (`vercel.json`):** Vite static bundle (`dist/`) with SPA history fallback rewrites.
- **Backend (`render.yaml`):** Python `3.11.9` web service running `alembic upgrade head && uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT`, health probe `/api/health`, and `CORS_ORIGIN_REGEX`.
- **Database (`Supabase`):** PostgreSQL `15+` via Session/Transaction Pooler (`sslmode=require`, `prepare_threshold=None`).
- **Speaker Notes:** Public `VITE_*` variables remain strictly isolated from backend `DATABASE_URL` and `SUPABASE_JWT_SECRET` secrets.

---

## Slide 22 — Technical Challenges Solved & Future Roadmap
- **Challenges Solved:** PgBouncer `DuplicatePreparedStatement` elimination (`prepare_threshold=None`), CSV/Excel formula injection defense (`sanitize_spreadsheet_cell()`), average-of-percentages elimination, two-role `0001_initial_migration` consolidation, and dependency-free PDF generation.
- **Future Enhancements:** Migrate staged files (`database/uploads/`) to private Supabase Storage / S3 buckets, route chart trend `.xlsx` downloads through backend `openpyxl`, add CI PostgreSQL test automation for `test_api.py`, and add Playwright UI regression tests.
- **Speaker Notes:** Identifying container-local upload storage and client-side trend `.xlsx` routing shows clear engineering awareness for production scaling.

---

## Slide 23 — Conclusion & Q/A
- **Delivered Platform Highlights:** Zero-ERP Mutation Guarantee · Two-Tier Quarantine Remediation Lab · Pandas/NumPy Ratio-of-Sums KPIs · 6 Stages & 16 Machines (`downtime_mins`) · Scoped Rules & 4-Stage Triage · 10 Report Channels (`PDF`/`XLSX`/`CSV`) · Strict 2-Role PostgreSQL RBAC & Immutable Zero-IP Audit Trail.
- **Interactive API Docs:** `/docs` (Swagger UI) & `/redoc` (ReDoc) · **Documentation Hub:** [`docs/README.md`](./README.md)
- **Speaker Notes:** Thank you very much for your time and attention. I am ready to demonstrate any workflow or answer questions regarding architecture, validation rules, KPI math, database design, or RBAC security.
