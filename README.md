# EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System

An industrial analytical governance, data validation, KPI monitoring, and operational exception-tracking web platform built for cotton ring-spinning manufacturing operations under a strict **Zero-ERP Mutation Guarantee**.

---

## Core Architecture & Stack

- **Frontend SPA (`/frontend/src/`):** React 19 + TypeScript 7 + Vite 8 (`port 3000`) + Tailwind CSS v4 + Chart.js 4 + `@supabase/supabase-js` + jsPDF + SheetJS (outbound trend `.xlsx` writer).
- **Backend REST API (`/backend/app/`):** Python 3.11+ FastAPI (`v2.2.0`) + Pydantic v2 + Pandas + NumPy + OpenPyXL + pure-Python `%PDF-1.4` generator (`_BlueWhitePdfDocument`), structured into **11 routers (57 route handlers)**, **14 service modules (+ `__init__.py`)**, **8 ORM model modules (9 tables)**, **5 schema modules**, and **7 utilities**.
- **Authentication & Two-Role RBAC:** **Supabase Auth** (`ES256`/`RS256` JWKS and optional `HS256` JWT verification) combined with strict server-side **PostgreSQL RBAC** restricted exclusively to two roles (`admin`, `production_manager`) with zero auto-provisioning (unrecognized/inactive accounts receive HTTP `403`). Admins manage authorized users and roles via `/api/users` and the **Audit Tracker -> User & Role Governance** UI.
- **Database & Migrations:** **Supabase PostgreSQL 15+ ONLY** (SQLAlchemy 2.x + Psycopg 3 with `sslmode=require` & PgBouncer `prepare_threshold=None`), governed by a single initial Alembic migration (`0001_initial_migration`) matching **9 tables**, **163 columns**, **13 indexes**, and **0 DDL foreign keys**.
- **Immutable Audit Trail (Zero IP Tracking):** Append-only `system_audit_logs` ledger backed by HTTP `403 AUDIT_IMMUTABILITY_ENFORCED` protection (`PUT`/`PATCH`/`DELETE` disabled), with all IP address collection, storage, and export completely removed.

---

## Key Capabilities

- **Non-Invasive ERP Data Import (`DataImportView.tsx`):** Multi-step `.csv`, `.xls`, and `.xlsx` (`<= 20 MB`) staging, header alias detection, interactive column mapping, and batch scope isolation (`ALL`, single batch, or empty deactivated context).
- **Two-Tier Validation & Quarantine Lab (`DataValidationView.tsx`):** Tier 1 structural schema checks and Tier 2 physical mass-balance (`output_qty_kg <= input_qty_kg`) + duplicate key checks with cell-level quarantine logging, audited **Edit**, audited **Soft Delete**, revalidation, KPI release gating, and `409 Conflict` clean-export protection.
- **Ratio-of-Sums KPI Engine (`DashboardView.tsx`, `PerformanceAnalysisView.tsx`, `MachineComparisonSection.tsx`):** Defensive Pandas/NumPy KPI math across all **6 spinning stages** (`Blow Room`, `Carding`, `Drawing`, `Simplex`, `Ring Spinning`, `Winding`), **3 shifts**, and **16 plant machines**.
- **Thresholds, Approvals & Exception Triage (`RulesConfigView.tsx`, `ExceptionTrackerView.tsx`, `NotificationModal.tsx`):** Global and `(stage, shift, machine)` scoped overrides (`Admin` save vs. `Production Manager` approval requests), 4-stage alert triage (`New Alert → Under Investigation → Action Taken → Resolved`), and in-app alert acknowledgment.
- **Multi-Format Reporting (`ReportsView.tsx`):** Filtered previews and downloadable **PDF**, **Excel (`.xlsx`)**, and **CSV** reports with spreadsheet formula-injection neutralization and client print styles.

---

## Canonical Documentation Suite

### Root Guides
| Document | Purpose |
| :--- | :--- |
| [`COMMANDS.md`](./COMMANDS.md) | Step-by-step setup, Supabase PostgreSQL configuration, Alembic `0001` migration runbook, and verification commands |
| [`AGENTS.md`](./AGENTS.md) | Repository architecture rules, conventions, and verification commands for AI coding agents |

### Centralized Engineering, Governance & Academic Documentation (`docs/`)
All documentation lives centrally under [`docs/`](./docs/README.md):

| Document | Purpose |
| :--- | :--- |
| [`docs/README.md`](./docs/README.md) | Master Documentation Hub (Architecture, API, DB, QA, Deployment, Manual, Diagrams, Academic Reports) |
| [`docs/PROJECT_OVERVIEW.md`](./docs/PROJECT_OVERVIEW.md) | Project overview, problem statement, objectives, scope, Zero-ERP boundary, and implementation status matrix |
| [`docs/SRS.md`](./docs/SRS.md) | Software Requirements Specification (`FR-01`–`FR-15`, `NFR-01`–`NFR-05`), 2-role permissions, and use cases |
| [`docs/SYSTEM_ARCHITECTURE.md`](./docs/SYSTEM_ARCHITECTURE.md) | Three-tier architecture, component relationships, repository file tree, and SDD design rationale |
| [`docs/SYSTEM_WORKFLOW.md`](./docs/SYSTEM_WORKFLOW.md) | End-to-end Workflows A–F (Auth/User Governance, Staging, Remediation, KPIs, Reports, Audit) |
| [`docs/FRONTEND_IMPLEMENTATION.md`](./docs/FRONTEND_IMPLEMENTATION.md) | React 19 + TypeScript SPA shell (`10 VALID_TABS`), 21 components, and utilities |
| [`docs/BACKEND_IMPLEMENTATION.md`](./docs/BACKEND_IMPLEMENTATION.md) | FastAPI 4-layer architecture (11 routers / 57 endpoints, 14 services, 9 ORM models, 5 schema modules) |
| [`docs/DATABASE_ERD.md`](./docs/DATABASE_ERD.md) & [`docs/DATABASE_ERD.drawio`](./docs/DATABASE_ERD.drawio) | Mermaid `erDiagram`, Draw.io XML ERD, logical relationships (`0` DDL FKs), 13 indexes, and PgBouncer/Alembic governance |
| [`docs/DATA_DICTIONARY.md`](./docs/DATA_DICTIONARY.md) | Full column-by-column specification covering all 9 tables and 163 columns |
| [`docs/API_REFERENCE.md`](./docs/API_REFERENCE.md) | Verified REST endpoint reference covering all 11 FastAPI routers, 57 route handlers, and HTTP status taxonomy |
| [`docs/SECURITY_AND_ACCESS_CONTROL.md`](./docs/SECURITY_AND_ACCESS_CONTROL.md) | Supabase Auth JWT/JWKS, strict 2-role PostgreSQL RBAC matrix, Admin user management, and export security |
| [`docs/BUSINESS_LOGIC_AND_VALIDATION.md`](./docs/BUSINESS_LOGIC_AND_VALIDATION.md) | Import staging, Two-Tier Quarantine validation, Ratio-of-Sums KPI math, machine analysis, thresholds, alerts & exports |
| [`docs/CODE_ANALYSIS.md`](./docs/CODE_ANALYSIS.md) & [`docs/TESTING_AND_QA.md`](./docs/TESTING_AND_QA.md) | Static code/unused-symbol audit, test cases (`ST-01`–`ST-03`, `TC-01`–`TC-18`), RTM, and known limitations |
| [`docs/DEPLOYMENT_GUIDE.md`](./docs/DEPLOYMENT_GUIDE.md) & [`docs/USER_MANUAL.md`](./docs/USER_MANUAL.md) | Installation, environment variables, Vercel/Render/Supabase deployment, troubleshooting, and user manual |
| [`docs/DIAGRAMS.md`](./docs/DIAGRAMS.md) | Index of 18 system/UML diagrams ([`docs/diagrams/`](./docs/diagrams/)) |
| [`docs/FINAL_ACADEMIC_REPORT.md`](./docs/FINAL_ACADEMIC_REPORT.md) & [`docs/DEFENSE_PRESENTATION.md`](./docs/DEFENSE_PRESENTATION.md) | Final academic defense report (with appendices/references) and 23-slide presentation deck with speaker notes |

---

## Quick Verification

```bash
# 1. Frontend TypeScript check & production build
npm run lint
npm run build

# 2. Backend syntax check
python3 -m compileall -q backend alembic

# 3. Full PostgreSQL + FastAPI integration suite (18 tests; requires DATABASE_URL / TEST_DATABASE_URL)
pytest backend/tests/test_api.py -v
```

> **Setup & Environment:** Copy [`.env.example`](./.env.example) to `.env` (and configure your Supabase PostgreSQL connection and Supabase Auth project settings) before starting Uvicorn (`uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000`) and Vite (`npm run dev`). See [`COMMANDS.md`](./COMMANDS.md) for detailed instructions.
