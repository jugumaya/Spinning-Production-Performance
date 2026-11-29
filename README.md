# EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System

An external, non-invasive analytical governance platform engineered for cotton ring spinning operations. Operating under a strict **Zero-ERP Mutation Guarantee**, the system ingests finalized ERP production exports (`.csv`, `.xls`, `.xlsx`), enforces Two-Tier structural and physical mass-balance validation, isolates defective rows inside an interactive Validation Lab, computes safe-math ratio-of-sums KPIs, detects stage/shift/machine exceptions, tracks machine maintenance & MTTR, manages in-app alerts, and exports multi-sheet Excel (`.xlsx`), CSV, and PDF reports backed by **Supabase Auth** and **Supabase PostgreSQL**.

---

## Core Architecture & Technology Stack

| Layer | Technologies Used | Purpose |
| :--- | :--- | :--- |
| **Frontend SPA** | React 19, TypeScript, Vite 8, Tailwind CSS v4 | Interactive dashboards, multi-stage filters, Validation Lab, Machine & Maintenance views, and responsive navigation |
| **Client Visualization & Exports** | Chart.js 4, `react-chartjs-2`, SheetJS (`xlsx`), jsPDF, `jspdf-autotable`, `lucide-react` | Stage/shift charts, trend analytics, and client-side PDF/Excel helper generation |
| **Authentication & Client SDK** | `@supabase/supabase-js` | Email/password login, Remember Me persistence, silent token refresh, and password recovery |
| **Backend REST API** | Python 3.11+, FastAPI, Pydantic v2, Uvicorn | JWT verification, DB-backed RBAC, Two-Tier validation, CRUD endpoints, and OpenAPI docs (`/docs`) |
| **Analytical & Export Engine** | Pandas, NumPy, OpenPyXL, `xlrd` | Vectorized ratio-of-sums KPI computation, `.csv`/`.xls`/`.xlsx` ingestion, and styled PDF/XLSX/CSV streaming |
| **Database & Migrations** | Supabase PostgreSQL 15+, SQLAlchemy 2.x, Psycopg 3 (`psycopg[binary]`), Alembic | Hosted PostgreSQL persistence (`sslmode=require`, PgBouncer `prepare_threshold=None`) across 10 normalized tables (`0001_initial_migration`) |

---

## Key Capabilities & Operational Modules

1. **Public Landing & Authenticated Portal (`PublicLandingView.tsx`, `LoginPage.tsx`)**: Branded EuroBangla IT introduction portal and Supabase Auth login gateway with password recovery and session persistence.
2. **ERP Data Import (`DataImportView.tsx`)**: Non-mutating multipart staging (`/api/upload-file/stage`) preserving untouched raw ERP files on disk (`database/uploads/`), explicit structural validation (`/api/upload`), **Replace** vs. **Append** dataset modes, QA Sandbox testing (`BATCH-TEST-*`), and batch provenance tracking.
3. **Two-Tier Validation & Validation Lab (`DataValidationView.tsx`)**:
   - **Tier 1 (Structural)**: Allowed extensions (`.csv`, `.xls`, `.xlsx`), 20 MB ceiling, 8 mandatory ERP columns, strict `YYYY-MM-DD` date syntax, non-empty mandatory attributes, and numeric parsing.
   - **Tier 2 (Physical & Uniqueness)**: Non-negative quantities (`output >= 0`, `input >= 0`, `downtime >= 0`), positive targets (`target > 0`), composite key uniqueness, and physical mass balance (`output_qty_kg <= input_qty_kg`).
   - **Remediation**: Cell-level guided **Fix**, full **Edit**, soft **Delete** (all requiring mandatory justification), batch **Revalidation**, and KPI Release Gate.
4. **KPI Calculation Engine (`PerformanceAnalysisView.tsx`, `kpi_service.py`)**: Ratio-of-sums formulas guarded against zero denominators (`No Data Available` when denominator `<= 0`):
   - `Target Achievement % = (Sum(Output) / Sum(Target)) * 100`
   - `Net Fiber Wastage (kg) = Sum(Input) - Sum(Output)`
   - `Fiber Wastage % = (Net Wastage / Sum(Input)) * 100`
   - `Spinning Yield % = (Sum(Output) / Sum(Input)) * 100`
   - `Total Downtime (mins)` and `MTTR (mins) = Sum(Unscheduled Downtime) / Incident Count`
5. **Dynamic Thresholds & Admin Approval (`RulesConfigView.tsx`, `NotificationModal.tsx`)**: Configurable stage-specific wastage tolerances (`Blow Room`, `Carding`, `Drawing`, `Simplex`, `Ring Spinning`, `Winding`), achievement bounds, downtime ceilings, Admin threshold configuration, and Production-Manager-to-Admin approval requests.
6. **Exception Detection & Triage (`ExceptionTrackerView.tsx`, `ExceptionDetailModal.tsx`)**: 5 exception categories evaluated across a 4-stage lifecycle (`New Alert → Under Investigation → Action Taken → Resolved`) plus bulk status updates.
7. **Machine Analysis & Maintenance MTTR (`MachineComparisonSection.tsx`, `MaintenanceView.tsx`)**: Same-stage multi-machine benchmarking across 16 canonical plant machines (`BR-01..WN-02`), downtime classification (Scheduled vs. Unscheduled), ISO stoppage reason codes, and full DB-backed maintenance incident CRUD.
8. **Integrated Shift Governance**: Preserves canonical ERP codes (`Shift A`, `Shift B`, `Shift C`) while displaying human-readable labels everywhere (`Shift A (Morning Shift)`, `Shift B (Evening Shift)`, `Shift C (Night Shift)`).
9. **Audit Tracker & In-App Notification Hub (`AuditTrackerView.tsx`, `NotificationModal.tsx`)**: Append-only `system_audit_logs` ledger protected by FastAPI HTTP 403 immutability gates (`PUT`/`PATCH`/`DELETE` blocked; optional `plpgsql` defense-in-depth trigger included in `database/supabase_schema.sql`), live unread counters, alert acknowledgments, and PostgreSQL-persisted notification settings.
10. **Reports & Export (`ReportsView.tsx`, `report_service.py`)**: Dynamic previews and downloads across 10 report types in CSV, multi-sheet Excel (`.xlsx`), and PDF formats plus browser Print support.

---

## Database Schema Summary (10 Tables · 14 Indexes)

Managed via the single consolidated Alembic baseline revision `0001_initial_migration` (`alembic/versions/0001_initial_migration.py`, with 1:1 DDL in `database/supabase_schema.sql`):

1. `users` — DB RBAC profiles (`admin`, `operator`, `production_manager`) mapped via `supabase_user_id`
2. `threshold_rules` — Active factory thresholds, scoped rule overrides, and persisted `notification_settings_json`
3. `import_batches` — ERP upload metadata, column mapping, parent-child version lineage, and `is_active_scope`
4. `production_records` — Active, quarantined (`is_valid`), and soft-deleted (`is_deleted`) shift rows
5. `validation_quarantine_log` — Cell-level errors, original/corrected values, and resolution tracking
6. `performance_exceptions` — Detected anomalies with status transitions and JSON review notes
7. `threshold_approval_requests` — Pending/reviewed Production Manager threshold change requests
8. `maintenance_incidents` — Machine breakdown/preventive logs and downtime impact
9. `app_notifications` — In-app alerts, read state, and acknowledgment metadata
10. `system_audit_logs` — Append-only operational & security audit ledger

---

## Quick Start

For complete Windows PowerShell (VS Code) and Linux/macOS setup, migration, authentication, testing, and troubleshooting commands, see **[COMMANDS.md](./COMMANDS.md)**, **[docs/VS_CODE.md](./docs/VS_CODE.md)**, and **[docs/INSTALLATION_GUIDE.md](./docs/INSTALLATION_GUIDE.md)**.

```powershell
# 1. Configure environment variables
Copy-Item .env.example .env

# 2. Terminal 1: Backend setup, migration & FastAPI server (port 8000)
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
alembic upgrade head
uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000

# 3. Terminal 2: Frontend setup & Vite dev server (port 3000)
npm install
npm run dev
```

---

## Project Documentation Index

Canonical audit, schema, API, and structure deliverables live at the repository root alongside detailed architecture, academic, and operations guides in **[docs/](./docs/)** (index at **[docs/README.md](./docs/README.md)**):

| Document | Purpose |
| :--- | :--- |
| **[README.md](./README.md)** | System overview, tech stack, features, schema summary, and quick start |
| **[COMMANDS.md](./COMMANDS.md)** | Authoritative setup, build, Alembic migration, JWT/RBAC testing, and troubleshooting runbook |
| **[PROJECT_CODE_AUDIT.md](./PROJECT_CODE_AUDIT.md)** | Complete code-level audit report: bugs/hooks fixed, security hardening, and verification evidence |
| **[FILE_STRUCTURE_DOCUMENTATION.md](./FILE_STRUCTURE_DOCUMENTATION.md)** | Complete verified directory tree and layer/MVC responsibilities across backend, frontend, and SQL |
| **[DATABASE_TECHNICAL_DOCUMENTATION.md](./DATABASE_TECHNICAL_DOCUMENTATION.md)** | Verified PostgreSQL 10-table / 181-column / 14-index schema, Alembic `0001_initial_migration`, and triggers |
| **[API_DOCUMENTATION.md](./API_DOCUMENTATION.md)** | Complete REST endpoint catalog across all 11 FastAPI routers (56 handlers / 62 bindings) |
| **[CLEANUP_CHANGELOG.md](./CLEANUP_CHANGELOG.md)** | Record of obsolete/duplicate markdown files and stale artifacts deleted during cleanup |
| **[CODE_CLEANUP_CHANGELOG.md](./CODE_CLEANUP_CHANGELOG.md)** | File-by-file record of dead code, unused imports/props, duplicate logic, and error fixes |
| **[walkthrough.md](./walkthrough.md)** | End-to-end engineering walkthrough, Security Summary, and verification PoC record |
| **[MVC.md](./MVC.md)** | Mapping of existing FastAPI + React layers to Model-View-Controller principles |
| **[frontend.md](./frontend.md)** | Detailed React SPA architecture and page-by-page component documentation |
| **[docs/README.md](./docs/README.md)** | Centralized documentation navigation index |
| **[docs/WEBSITE_DOCUMENTATION.md](./docs/WEBSITE_DOCUMENTATION.md)** | Frontend shell, RBAC UI behavior, module workflows, charts, and exports |
| **[docs/DESIGN.md](./docs/DESIGN.md)** | 4-part design specification: Frontend, Backend, Database, and Full-Stack integration |
| **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** | System/Auth/Pipeline architecture, Mermaid diagrams, and implemented vs. future roadmap |
| **[docs/TECH_STACK_AND_SYSTEM_WORKFLOW.md](./docs/TECH_STACK_AND_SYSTEM_WORKFLOW.md)** | Verified tech stack inventory and end-to-end system workflow diagram |
| **[docs/SUPABASE.md](./docs/SUPABASE.md)** | Supabase Auth JWT/JWKS flow, PgBouncer pooler config, DB RBAC, RLS boundary & SQL queries |
| **[docs/SRS.md](./docs/SRS.md)** | ISO/IEC/IEEE 29148:2018 Software Requirements Specification (`FR-001..FR-020`, `NFR-001..NFR-012`) |
| **[docs/PRD.md](./docs/PRD.md)** | Product Requirements Document, target personas, capabilities, and explicit non-goals |
| **[docs/FEATURES.md](./docs/FEATURES.md)** | Complete capability catalog across all workspace views and components |
| **[docs/PROJECT_PROPOSAL.md](./docs/PROJECT_PROPOSAL.md)** | Academic capstone proposal (`Jugumaya Saha Disha`, IUB) with architecture synchronization notes |
| **[docs/PRESENTATION.md](./docs/PRESENTATION.md)** | Faculty presentation script, live demo targets, and anticipated Q&A |
| **[docs/INSTALLATION_GUIDE.md](./docs/INSTALLATION_GUIDE.md)** | Step-by-step local setup guide for Windows PowerShell and macOS/Linux |
| **[docs/VS_CODE.md](./docs/VS_CODE.md)** | Windows VS Code two-terminal launch guide, `.venv`, and Tailwind CSS `files.associations` fix |
| **[docs/DEPLOYMENT_GUIDE.md](./docs/DEPLOYMENT_GUIDE.md)** | Production deployment guide for Vercel (`vercel.json`), Render (`render.yaml`) & Supabase |
| **[docs/AUTHORIZATION_SECURITY.md](./docs/AUTHORIZATION_SECURITY.md)** | Cryptographic JWT verification, DB RBAC matrix, and audit immutability architecture |
| **[docs/INTEGRATION.md](./docs/INTEGRATION.md)** | External & internal integrations (ERP imports, Supabase Auth/PostgreSQL, Render, Vercel) |
| **[docs/TESTING_DOCUMENTATION.md](./docs/TESTING_DOCUMENTATION.md)** | Automated `pytest` suite (`17` tests in `test_api.py`), manual UI QA flows, and test coverage notes |
| **[docs/DEBUGGING.md](./docs/DEBUGGING.md)** | Troubleshooting playbook for DB, Auth, Validation Lab, CORS, and VS Code CSS warnings |
