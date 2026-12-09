# Final Academic & Internship Project Defense Report (`FINAL_ACADEMIC_REPORT.md`)

**Project Title:** Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Host Organization:** EuroBangla IT — Spinning Division  
**Submitted By:** Jugumaya Saha Disha  
**Student ID:** `2320434`  
**Email:** `2320434@iub.edu.bd`  
**Academic Institution:** Department of Computer Science and Engineering (CSE), Independent University, Bangladesh (IUB)  
**Verification Standard:** Single Source of Truth — Audited Directly Against Live Source Code (`/frontend/src/`, `/backend/app/`, `/alembic/`, `/database/`)  
**Compiled PDF / LaTeX Artifacts:** [`FINAL_ACADEMIC_REPORT.pdf`](./academic-report/FINAL_ACADEMIC_REPORT.pdf) · [`FINAL_ACADEMIC_REPORT.tex`](./academic-report/FINAL_ACADEMIC_REPORT.tex) · [`Internship_Final_Report.pdf`](./academic-report/Internship_Final_Report.pdf)

---

## Front Matter

### 1. Title & Document Identification
- **Document Type:** Final Undergraduate CSE Internship / Capstone Defense Report
- **System Version:** API `v2.2.0` (`backend/app/main.py`, `backend/app/core/config.py`)
- **Architecture Baseline:** React `19.0.1` + TypeScript `7.0.2` + Vite `8.3.0` + Tailwind CSS `4.3.3` | Python `3.11+` + FastAPI + SQLAlchemy `2.x` + Pandas + NumPy | Supabase Auth & Supabase PostgreSQL `15+`

### 2. Student Declaration
I hereby declare that this academic report documents the design, engineering implementation, security architecture, and verification status of the **Spinning Production Performance Monitoring, Analysis and Exception Detection System** developed for **EuroBangla IT — Spinning Division**, and that every architectural claim, database table, API endpoint, KPI formula, and test status reported herein reflects the actual codebase without fabrication.

### 3. Organizational & Academic Approval
Prepared for submission to the Department of Computer Science and Engineering (CSE), Independent University, Bangladesh (IUB), and technical stakeholders at **EuroBangla IT — Spinning Division**.

### 4. Acknowledgments
Gratitude is extended to the engineering and operations mentors at EuroBangla IT — Spinning Division for domain guidance across cotton ring-spinning workflows, and to the faculty advisors in the Department of CSE at Independent University, Bangladesh (IUB) for architectural review and software engineering standards oversight.

### 5. Abstract
Modern textile spinning mills produce high-frequency shift production logs across sequential fiber-processing stages, yet upstream Enterprise Resource Planning (ERP) exports frequently require rigorous data hygiene and specialized yield analytics before operational decisions can safely be made. This report presents the **Spinning Production Performance Monitoring, Analysis and Exception Detection System** engineered for **EuroBangla IT — Spinning Division**. Built as a strictly decoupled downstream governance platform (**Zero-ERP Mutation Guarantee**), the system combines a React 19 + TypeScript 7 Single Page Application (SPA) with a Python FastAPI REST backend (`57` route handlers across `11` routers and `14` domain services) backed by Supabase PostgreSQL (`9` tables, `163` columns, `13` indexes) and Supabase Auth. Key technical contributions include a **Two-Tier Data Validation and Quarantine Remediation Lab** supporting audited **Edit** and **Soft Delete** workflows prior to KPI release; a vectorized Pandas/NumPy **Ratio-of-Sums KPI Engine** spanning six spinning stages and `16` default plant machines (`production_records.downtime_mins` stoppage tracking); a **Scoped Threshold Governance and 4-Stage Exception Detection Engine** (`PRF`, `WST`, `DWN`); multi-format formula-sanitized exports (`PDF`, `XLSX`, `CSV`); strict two-role PostgreSQL RBAC (`admin`, `production_manager`) with zero auto-provisioning; and an append-only audit log enforcing `HTTP 403` immutability without collecting client IP addresses.

### 6. Executive Summary
Manual spreadsheet tracking in spinning mills leads to distorted KPI averages, undetected negative-wastage mass-balance errors, and ungoverned rule edits. The delivered platform isolates raw spreadsheet ingestion (`<= 20 MB`) from live executive dashboards via explicit quarantine gates, enforces two-role accountability (`admin` and `production_manager`), and delivers full audit provenance across every data correction, threshold proposal, exception triage transition, and report download.

### 7. List of Abbreviations
- **API:** Application Programming Interface · **CORS:** Cross-Origin Resource Sharing · **CSV:** Comma-Separated Values · **DDL:** Data Definition Language · **DFD:** Data Flow Diagram · **DTO:** Data Transfer Object · **ERD:** Entity Relationship Diagram · **ERP:** Enterprise Resource Planning · **JWKS:** JSON Web Key Set · **JWT:** JSON Web Token · **KPI:** Key Performance Indicator · **ORM:** Object-Relational Mapping · **PDF:** Portable Document Format · **RBAC:** Role-Based Access Control · **RLS:** Row-Level Security · **RTM:** Requirements Traceability Matrix · **SPA:** Single Page Application · **XLSX:** Office Open XML Workbook

---

## Section 9: Introduction & Domain Background
Cotton ring-spinning transforms raw cotton bales through six ordered production stages operating across three daily shifts (`Shift A (Morning Shift)`, `Shift B (Evening Shift)`, `Shift C (Night Shift)`):
1. **Blow Room** (`BR-01`, `BR-02`) — Opening, cleaning, and blending raw cotton lint.
2. **Carding** (`CD-01`, `CD-02`, `CD-03`) — Fiber individualization and short-fiber trash extraction.
3. **Drawing** (`DR-01`, `DR-02`) — Drafting and doubling sliver uniformity.
4. **Simplex** (`SX-01`, `SX-02`) — Attenuating sliver into roving bobbins.
5. **Ring Spinning** (`RF-01`, `RF-02`, `RF-03`, `RF-04`, `RF-08`) — High-speed twisting and spinning yarn onto cops.
6. **Winding** (`WN-01`, `WN-02`) — Clearing slubs/imperfections and winding yarn onto finished cones.

---

## Section 10: Problem Statement
Upstream ERP systems capture shift entries accurately enough for inventory accounting, yet mill engineering teams face recurring operational blind spots:
1. **Structural & Physical Spreadsheet Defects:** Missing dates, invalid calendar dates (e.g., `2026-02-30`), placeholder machine IDs (`UNKNOWN`, `N/A`), negative quantities, duplicate `(log_date, machine_id, shift_name, stage_name)` keys, and impossible negative wastage (`output_qty_kg > input_qty_kg`) corrupt raw reports.
2. **Arithmetic Average Distortion:** Simple row-level averages misrepresent mill efficiency when small test lots carry identical weight to full shifts.
3. **Opaque Edits:** Direct manual edits in Excel destroy cell history and accountability.
4. **Ungoverned Thresholds:** One-size-fits-all plant tolerances trigger false alarms on high-waste stages like Carding while missing anomalies on Drawing/Simplex.
5. **Security & Privacy Gaps:** Uncontrolled accounts or unnecessary IP logging create compliance risks.

---

## Section 11: Project Objectives & Implemented Scope Boundaries
1. **Zero-ERP Mutation Ingestion:** Accept finalized `.csv`, `.xls`, and `.xlsx` files (`<= 20 MB`) with zero write-back to external ERPs.
2. **Two-Tier Quarantine Gate:** Isolate bad rows into `validation_quarantine_log` before dashboard release (`invalid_rows == 0` check).
3. **Weighted Ratio-of-Sums Analytics:** Compute Plant, Stage, Shift, Machine, and Time KPIs using Pandas/NumPy strictly on `is_valid=True AND is_deleted=False` rows.
4. **Integrated Downtime Tracking:** Monitor stoppage duration inside `production_records.downtime_mins` (`0–480` mins) without a separate maintenance table.
5. **Two-Role Governance & Privacy:** Enforce strictly `admin` and `production_manager` accounts via Supabase JWT + PostgreSQL RBAC, immutable `HTTP 403` audit logs, and zero IP collection.

*(Explicit Non-Goals Verified: No live PLC/SCADA polling, no SFTP ingestion daemon, no ERP database write-back, no AI chatbot/root-cause model, no `operator`/`supervisor` login roles, and no `maintenance_incidents` table.)*

---

## Section 12: Methodology & Engineering Lifecycle
The project followed an iterative, specification-driven Software Engineering workflow:
- **Domain Modeling:** Established canonical spinning stages, machines, shift labels (`backend/app/utils/constants.py`), and 50+ ERP column header aliases (`erp_headers.py`).
- **Contract-First API & Schema Design:** Consolidated PostgreSQL DDL (`0001_initial_migration.py`, `database/supabase_schema.sql`), SQLAlchemy 2.x ORM classes (`backend/app/models/`), and Pydantic v2 DTOs (`backend/app/schemas/`).
- **Modular Decoupling:** Separated thin FastAPI routers (`backend/app/api/`) from computational services (`backend/app/services/`) and React UI presentation (`frontend/src/components/`).
- **Hardening & Refactoring Cycles:** Eliminated legacy `operator`/`supervisor` login roles in favor of strict `admin`/`production_manager` RBAC, removed all client IP tracking (`system_audit_logs.ip_address` dropped cleanly), and verified zero-dependency PDF exports (`_BlueWhitePdfDocument`).

---

## Section 13: Requirements Specification Summary
Fifteen core functional requirements (`FR-01`–`FR-15`) and five non-functional requirements (`NFR-01`–`NFR-05`) govern authentication, staged import, header mapping, Tier 1/2 validation, quarantine remediation (`Edit`, `Soft Delete`, `Revalidate`, `Release`), Ratio-of-Sums KPIs, machine comparison (`downtime_mins`), scoped thresholds & approval workflows, exception triage, in-app notifications, 10 report types (`PDF`/`XLSX`/`CSV`), Admin user management, immutable audit logging, formula sanitization, and PgBouncer SSL stability. See [`SRS.md`](./SRS.md) and [`TESTING_AND_QA.md`](./TESTING_AND_QA.md).

---

## Section 14: System Architecture Overview
The deployed architecture separates concerns into three cloud-ready tiers ([`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md)):
- **Client Tier (Vercel):** React 19 SPA compiled with Vite 8 and Tailwind CSS v4 (`vercel.json` rewrites routes to `/index.html`). Communicates exclusively over HTTPS with `Authorization: Bearer <Supabase JWT>`.
- **Application Tier (Render):** Python FastAPI server (`render.yaml` runs `alembic upgrade head && uvicorn backend.app.main:app`) enforcing CORS allowlists, cryptographic JWT validation (`security.py`), DB RBAC (`dependencies.py`), Pandas/NumPy KPI math, and disk upload staging (`database/uploads/`).
- **Persistence & Identity Tier (Supabase Cloud):** Managed Supabase Auth (JWKS `ES256`/`RS256` & optional `HS256`) and Supabase PostgreSQL `15+` accessed over SSL via Psycopg 3 with `prepare_threshold=None` for PgBouncer compatibility.

---

## Section 15: Database Design & Persistence Governance
The relational schema contains **9 active tables, 163 columns, 13 performance indexes, 1 `CHECK` constraint (`chk_users_role_allowed`), and 0 DDL `FOREIGN KEY` constraints** ([`DATABASE_ERD.md`](./DATABASE_ERD.md), [`DATA_DICTIONARY.md`](./DATA_DICTIONARY.md)):
1. `users` (`13` cols) — Authorized `admin` and `production_manager` accounts linked via `supabase_user_id`.
2. `threshold_rules` (`13` cols) — Singleton baseline (`'default'`) storing global limits, 6-stage wastage JSON, scoped overrides JSON, and 5 boolean notification toggles.
3. `import_batches` (`22` cols) — Staging/validation summary, header mapping provenance, and `is_active_scope`.
4. `production_records` (`28` cols) — Core metrics (`output_qty_kg`, `target_qty_kg`, `input_qty_kg`, `downtime_mins`), precomputed percentages, `raw_record_json`, edit notes, and soft-delete flags.
5. `validation_quarantine_log` (`21` cols) — Field-level defects/warnings with `original_value`, `corrected_value`, and resolution history.
6. `performance_exceptions` (`23` cols) — Threshold violations across 5 categories, 4 workflow statuses, and `review_notes_json`.
7. `threshold_approval_requests` (`14` cols) — Manager-proposed threshold changes and Admin decision records.
8. `app_notifications` (`14` cols) — Unread/read and acknowledgment states for alerts and approvals.
9. `system_audit_logs` (`15` cols) — Append-only event history (`previous_value`, `new_value`, `category`, `status`; **zero `ip_address` column**).

---

## Section 16: Backend Service & API Architecture
Backend endpoints are grouped across **11 routers (`57` route decorators)** delegating to **14 domain services** ([`BACKEND_IMPLEMENTATION.md`](./BACKEND_IMPLEMENTATION.md), [`API_REFERENCE.md`](./API_REFERENCE.md)):
- `health` (`1`), `auth` (`4`), `dashboard` (`2`), `data_import` (`12`), `validation` (`8`), `threshold` (`7`), `exception` (`4`), `notification` (`7`), `audit` (`5`), `reports` (`2`), and `users` (`5`).
- All routers enforce strict dependency guards (`get_current_user`, `require_production_manager_or_admin`, `require_admin`, `require_audit_reader`), while `PUT`/`PATCH`/`DELETE /api/audit-events/{id}` unconditionally raise `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED`.

---

## Section 17: Frontend UI Architecture
`frontend/src/App.tsx` (`1,464` lines) coordinates authentication state, dataset scope selection (`ActiveDatasetBar.tsx`), bounded date filtering (`DateRangeFilter.tsx`), and **10 `VALID_TABS`** rendering **9 operational workspace views** (`DashboardView`, `DataImportView`, `DataValidationView`, `PerformanceAnalysisView`, `RulesConfigView`, `ExceptionTrackerView`, `MachineComparisonSection`, `ReportsView`, `AuditTrackerView`) supported by `PublicLandingView`, `LoginPage`, `NotificationModal`, `ProductionPerformanceTrends`, and `ExceptionDetailModal` ([`FRONTEND_IMPLEMENTATION.md`](./FRONTEND_IMPLEMENTATION.md)).

---

## Section 18: Two-Tier Data Validation & Quarantine Lab
Spreadsheet uploads up to `20 MB` (`HTTP 400` if empty, oversized, or invalid format) pass through `erp_headers.py` mapping and `validation_service.py`:
- **Tier 1:** Checks missing required cells (`MISSING_FIELD`), invalid calendar dates (`INVALID_DATE`), unrecognized stages/shifts or placeholder machine tokens (`INVALID_CATEGORY`), and non-numeric quantities (`INVALID_TYPE`).
- **Tier 2:** Checks negative quantities (`NEGATIVE_QTY`), non-positive targets (`INVALID_TARGET`), `downtime_mins > 480` or zero input (`OUT_OF_RANGE`), physical mass-balance violation `output_qty_kg > input_qty_kg` (`INCONSISTENT_WASTAGE`), duplicate `(log_date, machine_id, shift_name, stage_name)` keys (`DUPLICATE_RECORD`), and non-blocking `>150%` achievement warnings.
- Faulty batches block clean CSV/XLSX exports (`HTTP 409`) until every critical error is corrected (`Edit` with mandatory `audit_note`) or removed via audited soft delete (`is_deleted=True` with mandatory `deletion_reason`), revalidated, and explicitly released via `POST /api/validation/release-kpi`.

---

## Section 19: Weighted KPI & Business Logic Engine
`kpi_service.py` computes authoritative aggregates strictly over `is_valid=True AND is_deleted=False` records using Ratio-of-Sums with zero-denominator safety ([`BUSINESS_LOGIC_AND_VALIDATION.md`](./BUSINESS_LOGIC_AND_VALIDATION.md)):
- $\text{Target Achievement (\%)} = \frac{\sum \text{output\_qty\_kg}}{\sum \text{target\_qty\_kg}} \times 100$
- $\text{Net Wastage (kg)} = \sum \text{input\_qty\_kg} - \sum \text{output\_qty\_kg}$
- $\text{Wastage (\%)} = \frac{\text{Net Wastage (kg)}}{\sum \text{input\_qty\_kg}} \times 100$
- $\text{Spinning Yield (\%)} = \frac{\sum \text{output\_qty\_kg}}{\sum \text{input\_qty\_kg}} \times 100$
- $\text{Total Downtime (mins)} = \sum \text{downtime\_mins}$

---

## Section 20: Threshold Governance & Exception Engine
`threshold_service.py` resolves limits using deterministic precedence (`stage||shift||machine` -> wildcard overrides -> global stage wastage + global achievement/downtime rules). `exception_service.py` evaluates every eligible record against `PRF-01`/`PRF-02` (`<75%` / `<85%`), `WST-01`/`WST-02` (stage-specific %), and `DWN-01`/`DWN-02` (`>75m` / `>45m`), creating `performance_exceptions` tracked through `New Alert` -> `Under Investigation` -> `Action Taken` -> `Resolved` (with reopen support) and emitting `app_notifications`.

---

## Section 21: Reporting & Multi-Format Export Engine
`report_service.py` previews and exports **10 distinct report types** (`production`, `machine_performance`, `shift_performance`, `wastage_analysis`, `efficiency`, `downtime`, `target_vs_actual`, `validation`, `exception_analytics`, `audit_tracker`). CSV and `openpyxl` `.xlsx` streams pass every string cell through `sanitize_spreadsheet_cell()` to neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`), while PDF exports use a zero-external-dependency `%PDF-1.4` builder (`_BlueWhitePdfDocument`). Every export logs `REPORT_EXPORTED` to `system_audit_logs`.

---

## Section 22: Security, Access Control & Privacy Architecture
Security combines cryptographic Supabase JWT validation (`ES256`/`RS256` JWKS cached for `300s` + optional `HS256`), database-authoritative two-role RBAC (`admin`, `production_manager`) with zero auto-provisioning, Admin-only user governance (`/api/users`), no direct browser PostgREST queries, SSL PostgreSQL enforcement, unconditional `HTTP 403` audit immutability (backed by optional SQL trigger `trg_prevent_mutation_system_audit_logs`), and complete absence of client IP collection ([`SECURITY_AND_ACCESS_CONTROL.md`](./SECURITY_AND_ACCESS_CONTROL.md)).

---

## Section 23: Testing & Verification Results
Verification reflects strict honesty against container runtime constraints ([`TESTING_AND_QA.md`](./TESTING_AND_QA.md)):
1. **Static Frontend & Build Verification (`PASSED`):** `npm run lint` (`tsc --noEmit`), `npx tsc --noEmit --noUnusedLocals --noUnusedParameters`, and `npm run build` (`vite build`) executed and passed with `0` errors.
2. **Backend Bytecode Compilation & AST Audit (`PASSED`):** `python3 -m compileall -q backend alembic backend.py` and Python AST checks passed with `0` syntax errors and `0` unused imports/dead functions.
3. **PostgreSQL/FastAPI Integration Suite (`NOT EXECUTED` in Sandbox):** `backend/tests/test_api.py` contains **18 automated integration tests (`TC-01`–`TC-18`)** verifying auth rejection, two-role RBAC, staging limits (`400`), clean export gates (`409`), quarantine edit/soft-delete/release, KPI ratio-of-sums math, scoped thresholds, approval workflow, exception triage, audit immutability (`403`), and zero IP leakage. Execution requires a live PostgreSQL target (`TEST_DATABASE_URL`/`DATABASE_URL`) and Python packages from `backend/requirements.txt`.

---

## Section 24: Deployment & Operational Readiness
`vercel.json` and `render.yaml` define reproducible cloud deployment pipelines (`npm run build` -> `dist/` on Vercel; `pip install -r backend/requirements.txt` and `alembic upgrade head && uvicorn backend.app.main:app` on Render) paired with `0001_initial_migration.py` single-baseline schema initialization. Staged disk uploads (`database/uploads/`) assume non-ephemeral storage or future migration to object storage (S3/Supabase Storage) for multi-instance Render setups.

---

## Section 25: Limitations & Engineering Challenges
1. **Ephemeral Container Upload Storage:** Local disk staging (`database/uploads/`) does not persist across free-tier container restarts without object storage backing.
2. **Client-Side Trend `xlsx` Package:** `ReportsView` uses hardened backend `openpyxl`, whereas `ProductionPerformanceTrends.tsx` retains `xlsx@0.18.5` for instant chart-data workbook download.
3. **Manual ERP Export Trigger:** Upstream ERP files are exported and uploaded manually by plant personnel (intentional safety trade-off preserving the Zero-ERP Mutation Guarantee).

---

## Section 26: Conclusion & Future Enhancements
The **Spinning Production Performance Monitoring, Analysis and Exception Detection System** fulfills its engineering objective: transforming unverified spinning ERP spreadsheets into governed, audit-traceable, kilogram-weighted intelligence across 6 spinning stages and 16 machines. Recommended future enhancements include migrating `upload_storage.py` to private Supabase Storage / S3 buckets, routing trend-chart `.xlsx` exports exclusively through FastAPI, adding scheduled digest notifications, and executing the 18-case `pytest` integration suite inside CI/CD against an ephemeral PostgreSQL service container.

---

## Section 27: References & Appendices

### Appendix A: Authoritative Technical & Engineering References
1. **FastAPI Framework Documentation.** Tiangolo, S. *FastAPI Official Documentation (Routing, Dependencies, OpenAPI, Security).* `https://fastapi.tiangolo.com/`
2. **React 19 Official Documentation.** Meta Open Source. *React Reference & Hooks API.* `https://react.dev/`
3. **TypeScript Language Specification.** Microsoft. *TypeScript Documentation & Compiler (`tsc`).* `https://www.typescriptlang.org/docs/`
4. **Vite Build Tool.** VoidZero / Vite Contributors. *Vite Guide & Configuration.* `https://vitejs.dev/`
5. **Tailwind CSS v4.** Tailwind Labs. *Tailwind CSS Documentation (`@tailwindcss/vite`).* `https://tailwindcss.com/docs`
6. **SQLAlchemy 2.0 ORM Documentation.** Bayer, M. *SQLAlchemy 2.x Unified Tutorial & Declarative Mapping.* `https://docs.sqlalchemy.org/en/20/`
7. **Psycopg 3 PostgreSQL Adapter.** Varrazzo, D. *Psycopg 3 Documentation (PgBouncer Prepared Statements & Pooler Compatibility).* `https://www.psycopg.org/psycopg3/docs/`
8. **Alembic Database Migrations.** SQLAlchemy Project. *Alembic Documentation.* `https://alembic.sqlalchemy.org/`
9. **Pandas & NumPy Documentation.** *Pandas DataFrame Operations & NumPy Vectorized Arrays.* `https://pandas.pydata.org/docs/` and `https://numpy.org/doc/`
10. **Supabase Auth & PostgreSQL Documentation.** Supabase Inc. *Supabase Auth JWT Verification (JWKS) & Connection Pooling.* `https://supabase.com/docs`
11. **Chart.js & `react-chartjs-2`.** Chart.js Contributors. *Canvas Charts Documentation.* `https://www.chartjs.org/docs/`
12. **OWASP CSV / Spreadsheet Formula Injection Prevention.** OWASP Foundation. *CSV Injection Threat & Mitigation Guidelines (`=`, `+`, `-`, `@`, `\t`, `\r`).* `https://owasp.org/www-community/attacks/CSV_Injection`
13. **RFC 7519 — JSON Web Token (JWT) & RFC 7517 — JSON Web Key (JWK).** IETF. `https://datatracker.ietf.org/doc/html/rfc7519`

### Appendix B: Repository Verification Artifacts & Sample Datasets
| Artifact Path | Purpose |
| :--- | :--- |
| [`/public/EuroBangla_Clean_Production_Benchmark.csv`](../public/EuroBangla_Clean_Production_Benchmark.csv) | 48-row verified clean benchmark dataset covering all 6 spinning stages (`Blow Room`..`Winding`) |
| [`/public/EuroBangla_Validation_Test_Sample.csv`](../public/EuroBangla_Validation_Test_Sample.csv) | Multi-defect QA spreadsheet exercising Tier 1 & Tier 2 quarantine rules |
| [`/database/supabase_schema.sql`](../database/supabase_schema.sql) | Full PostgreSQL 15+ DDL mirror (9 tables, 163 columns, 13 indexes, audit immutability trigger) |
| [`/alembic/versions/0001_initial_migration.py`](../alembic/versions/0001_initial_migration.py) | Consolidated single-head Alembic schema baseline (`down_revision = None`) |
| [`/backend/tests/test_api.py`](../backend/tests/test_api.py) | 18 end-to-end PostgreSQL/FastAPI automated test cases (`TC-01`..`TC-18`) |
| [`/docs/DATA_DICTIONARY.md`](./DATA_DICTIONARY.md) | Canonical 9-table, 163-column database reference |
| [`/docs/API_REFERENCE.md`](./API_REFERENCE.md) | Full 57-endpoint FastAPI payload & response catalog |
| [`/docs/SECURITY_AND_ACCESS_CONTROL.md`](./SECURITY_AND_ACCESS_CONTROL.md) | Security, Two-Role RBAC & Zero-IP privacy baseline |
| [`/COMMANDS.md`](../COMMANDS.md) | Local setup, PostgreSQL Alembic, and testing CLI commands |
