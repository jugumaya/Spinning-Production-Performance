# Faculty Presentation & Live Demo Script (`PRESENTATION.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Author:** Jugumaya Saha Disha (Student ID: `2320434`, CSE, Independent University, Bangladesh — IUB)  
**Host Organization:** EuroBangla IT (Spinning Manufacturing Governance)  
**Target Environment:** Local (`http://localhost:3000` + `http://127.0.0.1:8000`) or Production (`Vercel` + `Render` + `Supabase`)

> **How to Use This Guide:** Each of the 19 presentation sections below provides **Slide Content** (bullets to display), **Verbal Explanation** (key technical depth for faculty evaluation), **Live Demo Target** (exact UI view, file, or endpoint to show), and a concise **Suggested Speaking Script**.

---

## Slide 1 — Title & Industrial Problem Statement
- **Slide Content:**
  - **Title:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System
  - **Core Problem:** Fragmented Excel/ERP exports, unweighted "average-of-percentages" KPI distortion, late defect detection, and lack of immutable accountability across multi-shift cotton spinning mills.
  - **Core Guarantee:** Strict **Zero-ERP Mutation** — analytical governance without touching source ERP databases.
- **Verbal Explanation:** Explain that spinning factories run 3 shifts daily across 6 sequential stages; production teams often export CSV/Excel logs from ERP and average daily percentages manually, hiding severe mass-balance errors (`output > input`) or high-volume line losses.
- **Live Demo Target:** Browser at `http://localhost:3000` showing `PublicLandingView.tsx` (`frontend/src/components/PublicLandingView.tsx`).
- **Suggested Speaking Script:** *"Good morning. My project for EuroBangla IT solves data blindness and KPI distortion in cotton ring spinning mills. Instead of modifying the plant's live ERP database, our platform ingests finalized ERP exports under a strict Zero-ERP Mutation Guarantee, quarantines impossible numbers before they pollute metrics, and gives production managers real-time exception and maintenance governance."*

---

## Slide 2 — Spinning Domain Model & Operational Vocabulary
- **Slide Content:**
  - **6 Sequential Spinning Stages:** `Blow Room` -> `Carding` -> `Drawing` -> `Simplex` -> `Ring Spinning` -> `Winding`
  - **16 Canonical Plant Machines:** `BR-01..02`, `CD-01..03`, `DR-01..02`, `SX-01..02`, `RF-01..04`, `RF-08`, `WN-01..02`
  - **3 Shifts:** `Shift A (Morning Shift)`, `Shift B (Evening Shift)`, `Shift C (Night Shift)`
- **Verbal Explanation:** Canonical ERP codes (`Shift A`, `Shift B`, `Shift C`) are preserved in PostgreSQL and API filters so ERP round-tripping never breaks, while `formatShiftLabel()` (`spinningConstants.ts` / `constants.py`) renders readable labels everywhere in the UI and PDF/XLSX exports.
- **Live Demo Target:** `backend/app/utils/constants.py` & `frontend/src/utils/spinningConstants.ts` (show matching stage thresholds and 16-machine catalog).
- **Suggested Speaking Script:** *"Textile manufacturing has strict physical dependencies from Blow Room cleaning through Carding, Drawing, Simplex, Ring Spinning, and Winding. Every machine code and stage tolerance—such as 4.5%/6.5% in Blow Room versus 1.2%/2.0% in Drawing and Simplex—is synchronized identically between Python and TypeScript."*

---

## Slide 3 — High-Level System Architecture
- **Slide Content:**
  - **Frontend SPA:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (Port `3000`)
  - **Backend API:** Python FastAPI + Pydantic v2 + Pandas/NumPy (Port `8000`)
  - **Cloud Identity & Database:** Supabase Auth (JWT/JWKS) + Supabase PostgreSQL 15+ (PgBouncer + SSL)
  - **No Intermediate Node Gateway:** Direct REST + Bearer JWT communication (`frontend/src/utils/api.ts`)
- **Verbal Explanation:** Contrast the clean 3-tier architecture against unnecessary middleware: Vite compiles the React SPA directly (`vite.config.ts`), `apiFetch` sends authenticated requests to FastAPI (`backend/app/main.py`), and FastAPI queries Supabase PostgreSQL over SQLAlchemy 2.x + Psycopg 3.
- **Live Demo Target:** Mermaid diagram in [ARCHITECTURE.md](./ARCHITECTURE.md) and `GET http://127.0.0.1:8000/api/health` returning `"status": "healthy"`, `"is_postgres": true`, `"zero_erp_mutation": true`.
- **Suggested Speaking Script:** *"Architecturally, the system separates presentation, analytical enforcement, and persistence cleanly. There is no SQLite fallback and no extra Node.js proxy—React communicates directly with FastAPI over Bearer JWTs, while FastAPI acts as the single gatekeeper to Supabase PostgreSQL."*

---

## Slide 4 — Verified Technology Stack
- **Slide Content:**
  - **UI & Charts:** React `19.0.1`, TypeScript, Tailwind CSS `v4.3.3`, Chart.js `4.5.1`, `lucide-react`
  - **Client Helpers:** `@supabase/supabase-js`, `xlsx`, `jspdf`, `jspdf-autotable`
  - **Backend & Data:** FastAPI, SQLAlchemy `2.x`, Alembic, Psycopg `3` (`psycopg[binary]`), Pandas, NumPy, OpenPyXL, `xlrd`
- **Verbal Explanation:** Highlight why each library was chosen: Psycopg 3 with `prepare_threshold=None` resolves PgBouncer `DuplicatePreparedStatement` conflicts; Pandas vectorizes weighted KPI sums; OpenPyXL + `xlrd` cover both `.xlsx` and legacy `.xls` ERP files; `_BlueWhitePdfDocument` generates `%PDF-1.4` purely in Python memory.
- **Live Demo Target:** `package.json`, `backend/requirements.txt`, and [TECH_STACK_AND_SYSTEM_WORKFLOW.md](./TECH_STACK_AND_SYSTEM_WORKFLOW.md).
- **Suggested Speaking Script:** *"Every package serves a concrete engineering constraint. For example, Supabase's PgBouncer pooler conflicts with server-side prepared statements, so we use Psycopg 3 with `prepare_threshold=None`, and our custom Python PDF engine emits vector PDF 1.4 reports in memory with zero external OS dependencies."*

---

## Slide 5 — Repository & Modular Code Structure
- **Slide Content:**
  - **Root Configuration:** `package.json`, `vite.config.ts`, `tsconfig.json`, `alembic.ini`, `render.yaml`, `vercel.json`
  - **Backend (`backend/app/`):** `core/` (config, security, dependencies), `database/`, `models/`, `schemas/`, `services/` (`kpi_service`, `validation_service`, `report_service`, etc.), `api/` (`11` routers, `56` handlers, `62` route bindings)
  - **Frontend (`frontend/src/`):** `App.tsx` (11 tabs), 22 modular components, 8 utility modules
- **Verbal Explanation:** Show how business logic is isolated cleanly inside `services/` rather than stuffed into route handlers, and how `frontend/src/utils/` mirrors shared constants and resilient API fetching.
- **Live Demo Target:** VS Code Explorer tree open on `backend/app/` and `frontend/src/components/`.
- **Suggested Speaking Script:** *"The codebase is organized by strict separation of concerns: 11 modular FastAPI routers delegate validation, KPI aggregation, and reporting to 14 dedicated domain services, while 22 modular React components render the 11 operational tabs."*

---

## Slide 6 — Supabase Authentication & Authoritative RBAC
- **Slide Content:**
  - **Login & Recovery:** Supabase Auth (`signInWithPassword`, Remember Me storage hygiene, recovery URL handling)
  - **Server Verification:** `PyJWT` checks JWKS `ES256`/`RS256` (300s lock cache) or `HS256` fallback; rejects `anon` role tokens
  - **Authoritative RBAC:** Resolved strictly from PostgreSQL `users` table (`admin`, `production_manager`, `operator`), ignoring JWT `app_metadata`
- **Verbal Explanation:** Explain the defense against token privilege escalation: even if a client manipulates JWT `app_metadata`, `backend/app/core/dependencies.py` discards it (`_ = app_meta`), maps by verified `sub`/`email`, and auto-provisions unknown emails strictly as `operator`.
- **Live Demo Target:** Log into `LoginPage.tsx` -> inspect **Security & RBAC** tab (or compare `Operator` operational limits vs. `Production Manager` & `Admin` controls).
- **Suggested Speaking Script:** *"Authentication relies on Supabase Auth JWTs verified cryptographically on every FastAPI call. Crucially, authorization is never trusted from client claims—FastAPI looks up the user's authoritative role in PostgreSQL across Admin, Production Manager, and Operator, restricting unknown signups strictly to Operator permissions."*

---

## Slide 7 — Database Schema & Consolidated Alembic Baseline
- **Slide Content:**
  - **10 Normalized PostgreSQL Tables · 181 Columns · 14 Indexes**
  - **Consolidated Migration:** `0001_initial_migration` (`alembic/versions/0001_initial_migration.py`, `down_revision = None`)
  - **Reference DDL:** `database/supabase_schema.sql` (`v2.4.0`) matching ORM `1:1`
- **Verbal Explanation:** Be candid and precise: zero SQL-level foreign keys are declared—referential cleanup (such as deleting a batch across `production_records`, `validation_quarantine_log`, and `performance_exceptions`) is coordinated transactionally in FastAPI, and RLS is disabled because FastAPI owns all database connections.
- **Live Demo Target:** Mermaid ERD in [DATABASE_TECHNICAL_DOCUMENTATION.md](../DATABASE_TECHNICAL_DOCUMENTATION.md) + `alembic/versions/0001_initial_migration.py`.
- **Suggested Speaking Script:** *"Our PostgreSQL schema comprises 10 tables and 181 columns consolidated into a single authoritative Alembic baseline (`0001_initial_migration`). Notice that all timestamps use timezone-aware `TIMESTAMPTZ` normalized to UTC, fresh databases initialize cleanly via `alembic upgrade head`, and existing databases stamp safely without data loss."*

---

## Slide 8 — Non-Mutating ERP Ingestion & Staging Pipeline
- **Slide Content:**
  - **Step 1 (`POST /api/upload-file/stage`):** Validates `.csv`/`.xls`/`.xlsx` (`<= 20 MB`), checks 8 required + 4 optional columns, saves raw binary to `database/uploads/`, returns 5-row preview
  - **Step 2 (`POST /api/upload`):** Runs Two-Tier validation without altering the raw file
  - **Modes & Safety:** `Replace` vs. `Append`, Single Active Dataset Scope (`ActiveDatasetBar.tsx`), and isolated QA Sandbox (`BATCH-TEST-*`)
- **Verbal Explanation:** Show how `HEADER_ALIAS_MAP` normalizes slightly different ERP column headers (e.g., `Output (kg)` -> `output_qty_kg`) while `raw_record_json` and `database/uploads/{batch_id}__*` preserve the untouched original ERP artifact.
- **Live Demo Target:** Navigate to **Data Import** (`DataImportView.tsx`), upload `public/EuroBangla_Validation_Test_Sample.csv`, show staged preview before commit.
- **Suggested Speaking Script:** *"When an operator or production manager uploads an ERP file, Step 1 stages the untouched binary on disk and previews the header mapping without altering any dashboard KPI. Step 2 commits the rows into PostgreSQL under an isolated batch ID, preserving Single Active Dataset Scope."*

---

## Slide 9 — Two-Tier Validation & Quarantine Lab
- **Slide Content:**
  - **Tier 1 (Structural):** Mandatory fields, `YYYY-MM-DD` date validity, canonical stage & shift domains, numeric types, `0 <= downtime <= 480`
  - **Tier 2 (Physical & Uniqueness):** `output >= 0`, `input >= 0`, `target > 0`, composite key uniqueness, **Physical Mass Balance** (`output_qty_kg <= input_qty_kg`)
  - **KPI Release Gate:** Blocks `POST /api/validation/release-kpi` (`HTTP 400`) while any critical quarantine item remains unresolved
- **Verbal Explanation:** Walk through why physical mass balance matters in spinning: yarn output weight cannot exceed cotton fiber input weight (`INCONSISTENT_WASTAGE`), and targets cannot be zero (`INVALID_TARGET`). Every fix or soft delete requires a mandatory written justification logged to `system_audit_logs`.
- **Live Demo Target:** Open **Validation Lab** (`DataValidationView.tsx`) on the uploaded `EuroBangla_Validation_Test_Sample.csv`, fix/soft-delete defective rows with a note, click **Revalidate**, then click **Release to KPI Engine**.
- **Suggested Speaking Script:** *"Dirty ERP rows never reach management KPIs. Here in the Validation Lab, Tier 2 catches impossible physics—like output exceeding input—and quarantines those cells. Only after a production manager fixes or soft-deletes every critical defect with a written audit reason will the Release Gate unlock the batch."*

---

## Slide 10 — Safe-Math Ratio-of-Sums KPI Engine
- **Slide Content:**
  - `Target Achievement % = (Sum(Output) / Sum(Target)) * 100`
  - `Net Fiber Wastage (kg) = Sum(Input) - Sum(Output)`
  - `Fiber Wastage % = (Net Wastage / Sum(Input)) * 100`
  - `Spinning Yield % = (Sum(Output) / Sum(Input)) * 100`
  - **Zero-Denominator Protection:** Returns safe fallback / `No Data Available` when `Sum <= 0`
- **Verbal Explanation:** Demonstrate with a concrete example why unweighted averages fail when one machine runs `3,500 kg` and another runs `200 kg`, and show how `kpi_service.py` computes weighted sums via Pandas vectorized operations.
- **Live Demo Target:** Open **Dashboard** (`DashboardView.tsx`, including trend stage filters inside `ProductionPerformanceTrends.tsx`) and **KPI Calculation & Analysis** (`PerformanceAnalysisView.tsx`), and toggle stage/date filters (`DateRangeFilter.tsx`).
- **Suggested Speaking Script:** *"Instead of taking an unweighted average of daily percentages—which gives a small 200 kg run the same weight as a 3,500 kg run—`kpi_service.py` aggregates raw kilograms first and computes ratio-of-sums formulas with strict zero-denominator guards."*

---

## Slide 11 — Scoped Threshold Rules & Approval Governance
- **Slide Content:**
  - **3-Level Resolution:** Scoped `Stage||Shift||Machine` override -> Stage/Global default (`threshold_rules`)
  - **Dynamic Machine Discovery:** `GET /api/rules/machines` merges canonical 16 machines + live dataset + maintenance + saved overrides
  - **Governance Loop:** Production Manager monitors thresholds & submits `threshold_approval_requests` -> Admin approves/rejects (`PATCH /api/threshold-requests/{id}`) -> `_recalculate_exceptions()` re-evaluates active records instantaneously
- **Verbal Explanation:** Explain why one-size-fits-all plant thresholds fail—older Ring Frames (`RF-08`) or heavy Carding blends may need calibrated tolerances per shift/machine without silently bypassing Admin oversight.
- **Live Demo Target:** Open **Threshold Rules** (`RulesConfigView.tsx`), select a stage/shift/machine scope, preview threshold changes, and show pending approval requests in `NotificationModal.tsx`.
- **Suggested Speaking Script:** *"Admins can calibrate tolerances down to an exact `Stage||Shift||Machine` combination, while Production Managers monitor thresholds in read-only mode and submit formal threshold change requests. As soon as an Admin approves a rule update, the backend synchronously recalculates all active exceptions."*

---

## Slide 12 — Exception Detection & 4-Stage Triage Lifecycle
- **Slide Content:**
  - **Evaluated Rules:** `PRF-01`/`PRF-02` (Low Achievement), `WST-01`/`WST-02` (Excessive Wastage), `DWN-01`/`DWN-02` (High Downtime)
  - **4-Stage Lifecycle:** `New Alert` -> `Under Investigation` -> `Action Taken` -> `Resolved`
  - **Triage Capabilities:** Single modal investigation notes (`review_notes_json`), assignee tracking, and bulk status transitions
- **Verbal Explanation:** Explain that exceptions carry zero carryover across replacement uploads and are automatically re-synchronized when Validation Lab edits repair or alter underlying metrics.
- **Live Demo Target:** Open **Exception Tracker** (`ExceptionTrackerView.tsx`), click a row to launch `ExceptionDetailModal.tsx`, add an investigation note, and advance status.
- **Suggested Speaking Script:** *"Every validated row is evaluated against effective thresholds to surface achievement, wastage, and downtime exceptions. Production managers track root causes across a four-stage workflow with persistent timestamped investigation notes and bulk triage."*

---

## Slide 13 — Machine Comparison & Maintenance MTTR Analytics
- **Slide Content:**
  - **Same-Stage Benchmarking:** `MachineComparisonSection.tsx` ranks peer machines side-by-side within identical stages
  - **Auto-Reconciliation:** Production rows with `downtime_mins > 0` automatically generate/sync `MAINT-PROD-*` downtime logs
  - **MTTR & ISO Reason Codes:** 15 standard textile stoppage codes (`ELEC-INV`, `MECH-BRG`, `PNEU-SUC`, `PREV-CLOTH`, etc.) and `MTTR = Unscheduled Downtime / Unscheduled Incidents`
- **Verbal Explanation:** Show how separating **Scheduled** preventive maintenance (`PREV-COT`, `PREV-CAL`) from **Unscheduled** breakdowns (`ELEC-INV`, `MECH-BRG`) ensures MTTR reflects genuine mechanical/electrical reliability.
- **Live Demo Target:** Open **Machine Comparison** and **Maintenance** (`MaintenanceView.tsx`), filter by reason category, and demonstrate creating/updating a manual `MAINT-*` log.
- **Suggested Speaking Script:** *"Machine Comparison benchmarks sister machines within the exact same stage, while the Maintenance module reconciles shift stoppages with manual engineering logs using 15 standardized textile fault codes to compute accurate Mean Time To Repair."*

---

## Slide 14 — Immutable Audit Trail & Security Governance
- **Slide Content:**
  - **Append-Only Ledger (`system_audit_logs`):** Captures server-verified `user_id`/`user_role`, action diffs (`previous_value`/`new_value`), `related_batch_id`, and server-extracted client IP
  - **HTTP 403 Immutability Gate:** `PUT`/`PATCH`/`DELETE /api/audit-events/{id}` unconditionally blocked (`AUDIT_IMMUTABILITY_ENFORCED`)
  - **Defense-in-Depth SQL Trigger:** Optional PL/pgSQL trigger included in `database/supabase_schema.sql`
- **Verbal Explanation:** Cover all 11 governance points concisely: zero-ERP mutation, cell-level quarantine before KPI release, server-side RBAC, JWT validation, PgBouncer safety, ratio-of-sums math, scoped thresholds, exception lifecycle, shift label mapping, immutable audit ledger, and dynamic multi-format reporting.
- **Live Demo Target:** Open **Audit Trail** (`AuditTrackerView.tsx`), filter by category (`FILE_UPLOAD`, `THRESHOLD_CHANGE`, `REPORT_EXPORTED`), and inspect captured diff metadata.
- **Suggested Speaking Script:** *"Every upload, cell edit, soft deletion, threshold update, and report export is written to `system_audit_logs` with server-extracted IP addresses. Any attempt to update or delete an audit entry is rejected at the FastAPI layer with HTTP 403 Forbidden."*

---

## Slide 15 — In-App Notification Hub & Preferences
- **Slide Content:**
  - **Live Alert Stream:** Combines `app_notifications` (critical exceptions + threshold approvals) and `threshold_approval_requests`
  - **Actions:** Individual read/unread toggle, Mark All Read, privileged floor acknowledgment (`acknowledged_by`, `acknowledged_at`)
  - **Persisted Preferences:** 5 boolean notification toggles stored in PostgreSQL `threshold_rules.notification_settings_json` (`0001_initial_migration`)
- **Verbal Explanation:** Highlight that notification preferences are persisted directly in PostgreSQL JSON configuration (`threshold_rules.notification_settings_json`) inside `0001_initial_migration` alongside the 3-role RBAC constraint (`chk_users_role_allowed`).
- **Live Demo Target:** Click the header bell icon (`Header.tsx` -> `NotificationModal.tsx`), acknowledge an alert, and toggle a notification preference.
- **Suggested Speaking Script:** *"Production managers receive immediate in-app alerts for critical production exceptions and threshold requests, can formally acknowledge floor alerts, and Admins can configure persistent notification rules stored directly in PostgreSQL."*

---

## Slide 16 — Dynamic Report Previews & Multi-Format Exports
- **Slide Content:**
  - **10 Dynamic Report Types:** `production`, `machine_performance`, `shift_performance`, `wastage_analysis`, `efficiency`, `downtime`, `target_vs_actual`, `validation`, `exception_analytics`, `audit_tracker`
  - **4 Output Formats:** Interactive JSON Preview (`All Auth`), **PDF 1.4** (`%PDF-1.4` US Letter Landscape), multi-sheet **Excel (`.xlsx`)**, **CSV**, plus Browser Print (`@media print`)
  - **RBAC Export Control:** Binary exports restricted to `admin` / `production_manager` (`REPORT_EXPORTED` logged automatically)
- **Verbal Explanation:** Show how server-side exports obey the exact same date, stage, shift, and search filters active on screen, and note that browser Print intentionally omits fixed `@page` sizing so mill printers choose paper orientation freely.
- **Live Demo Target:** Open **Reports & Export** (`ReportsView.tsx`), switch `ReportCategory`, click **Preview**, and download a `.pdf` or `.xlsx` report.
- **Suggested Speaking Script:** *"Management can preview any of 10 analytical reports live, filter by granularity or stage, and export formatted PDF 1.4, multi-sheet Excel, or CSV files—all respecting the same active dataset and RBAC audit rules."*

---

## Slide 17 — Testing Strategy & Quality Assurance
- **Slide Content:**
  - **Static Verification:** `tsc --noEmit` (`npm run lint`), `npm run build`, `python -m compileall -q backend alembic`
  - **Automated Backend Suite (`backend/tests/test_api.py`):** 17 isolated integration tests running against ephemeral PostgreSQL schemas (`test_eb_<uuid>`) + generated `ES256`/`HS256` JWTs
  - **Current Boundary:** Zero frontend Vitest/Playwright automation yet; backend suite requires reachable PostgreSQL
- **Verbal Explanation:** Emphasize test isolation: `test_api.py` never touches production tables or falls back to SQLite—it creates and drops temporary PostgreSQL schemas per test, verifying real SQL, Pandas KPIs, JWT signatures, RBAC `403`s, and binary `%PDF-1.4` headers.
- **Live Demo Target:** Show `backend/tests/test_api.py` and `pytest.ini` (and run `npm run lint` / `pytest` if local `.env` is configured).
- **Suggested Speaking Script:** *"Rather than mocking databases with SQLite, our 17 automated integration tests spin up isolated schemas inside real PostgreSQL, verify cryptographic ES256 and HS256 JWTs, and assert everything from mass-balance quarantine to HTTP 403 audit immutability."*

---

## Slide 18 — Limitations & Engineering Roadmap
- **Slide Content:**
  - **Verified Current Limitations:**
    1. No PostgreSQL RLS enabled (`FastAPI` acts as sole database gatekeeper).
    2. 0 DDL foreign keys (referential cleanup orchestrated in FastAPI transactions).
    3. No automated frontend Vitest/Playwright tests or 10k-row load benchmarks yet.
    4. Batch-based ERP ingestion rather than direct PLC/MQTT machine telemetry.
  - **Future Roadmap:** Vitest + Playwright E2E suite, optional SQLite-free read-only DB role + RLS policies, automated scheduled ERP SFTP ingestion, and machine IoT streaming.
- **Verbal Explanation:** Being transparent about boundaries demonstrates senior engineering maturity during academic evaluation.
- **Live Demo Target:** [ARCHITECTURE.md](./ARCHITECTURE.md) Section 5 & [SRS.md](./SRS.md) Section 7.
- **Suggested Speaking Script:** *"Every engineering system has intentional trade-offs. Currently, RLS is omitted because all database connections flow strictly through FastAPI, and ERP input is batch-validated rather than streamed from PLCs—both clean extension points for Phase 2."*

---

## Slide 19 — Conclusion & Anticipated Evaluation Q&A

### Closing Statement
*"In summary, EuroBangla IT delivers an auditable, mathematically sound, and non-invasive governance layer over cotton spinning operations—guaranteeing clean physical data before KPI release, fast exception triage, and role-enforced accountability from the shop floor to executive reporting."*

### Top 6 Anticipated Evaluation Questions & Ready Answers
1. **Why not connect directly to the ERP database and fix bad rows there?**
   - *Answer:* Modifying live ERP tables risks accounting, payroll, and inventory integrity. Our **Zero-ERP Mutation Guarantee** keeps untouched ERP files in `database/uploads/` and quarantines/remediates anomalies externally in `validation_quarantine_log`.
2. **Why is `prepare_threshold=None` used in `supabase_client.py`?**
   - *Answer:* Supabase's PgBouncer pooler reuses backend connections across requests, causing `DuplicatePreparedStatement` errors if Psycopg 3 caches server-side prepared statements.
3. **How do you prevent an Operator from faking Admin permissions in the browser or JWT?**
   - *Answer:* Frontend hiding is purely UX; FastAPI ignores JWT `app_metadata` (`dependencies.py`) and checks `users.role` in PostgreSQL on every request, returning `HTTP 403` to unauthorized callers.
4. **Why do your KPIs use Ratio-of-Sums instead of `AVG(row_pct)`?**
   - *Answer:* Averaging percentages treats a small 200 kg trial identically to a 3,500 kg main shift. Summing kg first (`Sum(Output)/Sum(Target)`) ensures production metrics reflect true material mass.
5. **What happens if someone tries to erase an audit log via the API?**
   - *Answer:* `audit.py` explicitly registers `PUT`, `PATCH`, and `DELETE /api/audit-events/{id}` to return `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED`, backed optionally by `trg_prevent_mutation_system_audit_logs` in `database/supabase_schema.sql`.
6. **How did you avoid running `pytest` on fake SQLite mocks?**
   - *Answer:* `config.py` raises `ValueError` on SQLite URLs, and `test_api.py` creates isolated temporary schemas (`test_eb_<uuid>`) inside real PostgreSQL (`DROP SCHEMA ... CASCADE` on teardown).
