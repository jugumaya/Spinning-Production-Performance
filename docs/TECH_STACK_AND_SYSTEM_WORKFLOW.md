# Tech Stack Model & System Workflow (`TECH_STACK_AND_SYSTEM_WORKFLOW.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Architecture:** React 19 + TypeScript + Vite 8 (Frontend) · Python FastAPI + Pydantic v2 + Pandas/NumPy (Backend) · SQLAlchemy 2.x + Alembic + Psycopg 3 (Persistence & Migrations) · Supabase Auth + Supabase PostgreSQL 15+ (Identity & Database)

---

## 1. Source Code Preservation Status Notice

Per project preservation rules, an exhaustive filesystem search was executed across `/frontend/`, `/backend/`, `/docs/`, and local workspace caches for the previously referenced interactive TSX components (`tech-stack-model.tsx` / `TechStackModal.tsx` and `system-workflow.tsx` / `SystemWorkflowDiagram.tsx`):

- **Missing Source Files Confirmed:** Neither `tech-stack-model.tsx` / `TechStackModal.tsx` nor `system-workflow.tsx` / `SystemWorkflowDiagram.tsx` exists in the current workspace, and the workspace has no initialized `.git` commit history (`fatal: not a git repository: .git`). Those components were removed in an earlier cleanup pass prior to this documentation build.
- **No Fabricated TSX Code:** Per strict non-fabrication rules, **no replacement `.tsx` source code has been invented or recreated** in `/frontend/src/components/`.
- **Authoritative Technical Documentation:** This document captures the **verified, currently implemented** technology stack and end-to-end operational workflow directly from the live repository manifests and source code (`package.json`, `backend/requirements.txt`, `backend/app/`, `alembic/`, and `frontend/src/`).

---

## 2. Authoritative Technology Stack Model

### 2.1 Full Stack Inventory (Source-Verified)

| Layer | Technology | Repository Version | Verification Source | Runtime Role |
| --- | --- | --- | --- | --- |
| **Frontend UI** | React + React DOM | `^19.0.1` | `package.json` | State-driven SPA shell (`currentView` + 11 workspace tabs in `App.tsx`) |
| **Type Safety** | TypeScript | `^7.0.2` (`tsc --noEmit`) | `package.json`, `tsconfig.json` | Compile-time domain interfaces (`frontend/src/types/index.ts`) |
| **Build Tool & Dev Server** | Vite + `@vitejs/plugin-react` | `^8.3.0` / `^6.1.1` | `package.json`, `vite.config.ts` | ES module bundling & local dev server on port `3000` (no Vite proxy) |
| **Styling Engine** | Tailwind CSS v4 + `@tailwindcss/vite` | `^4.3.3` | `package.json`, `frontend/src/index.css` | `@import "tailwindcss";` + `.eb-*` Navy/Slate/Blue theme + `@media print` |
| **Data Visualization** | Chart.js + `react-chartjs-2` | `^4.6.1` / `^5.3.1` | `package.json` | Stage, shift, trend, downtime, and comparison charts |
| **Iconography** | Lucide React | `^0.546.0` | `package.json` | Semantic icons across views, sidebar, alerts, and modals |
| **Client Export Helpers** | `xlsx` (SheetJS), `jspdf`, `jspdf-autotable` | `^0.18.5`, `^4.2.1`, `^5.0.9` | `package.json`, `ProductionPerformanceTrends.tsx` | Client-side trend workbook and PDF summary generation |
| **Auth Client SDK** | `@supabase/supabase-js` | `^2.119.2` | `package.json`, `supabaseClient.ts` | Email/password login, Remember Me coordination, password recovery, silent JWT refresh |
| **Backend API Framework** | Python + FastAPI + Uvicorn | Python `3.11+`, FastAPI `0.110–0.162`, Uvicorn `0.28–0.54` | `backend/requirements.txt`, `backend/app/main.py` | 11 modular routers (`56` handlers / `62` route bindings), Pydantic v2 schemas, `/docs` OpenAPI |
| **JWT & HTTP Security** | `python-jose[cryptography]`, `httpx` | `>=3.3.0`, `0.27–0.28` | `backend/requirements.txt`, `core/security.py` | `ES256`/`RS256` JWKS (300s lock cache) & `HS256` verification |
| **ORM, Driver & Migrations** | SQLAlchemy 2.x, Psycopg 3, Alembic | `2.0–2.1`, `3.1–3.3`, `1.13–1.x` | `backend/requirements.txt`, `supabase_client.py`, `alembic/` | Supabase PostgreSQL 15+ persistence (`sslmode=require`, `prepare_threshold=None`) |
| **Vector Analytics & Spreadsheets** | Pandas, NumPy, OpenPyXL, `xlrd`, `python-multipart` | `2.2–3.1`, `1.26–2.4`, `3.1.5`, `2.0.1`, `0.0.9–0.0.33` | `backend/requirements.txt`, `kpi_service.py`, `report_service.py` | Ratio-of-sums KPI engine, `.csv`/`.xls`/`.xlsx` ingestion, server XLSX/CSV/PDF (`%PDF-1.4`) exports |
| **Test Framework** | `pytest` | `8.0–8.x` | `backend/requirements.txt`, `pytest.ini`, `test_api.py` | 17 isolated PostgreSQL schema (`test_eb_*`) integration & RBAC tests |
| **Cloud Hosting Blueprints** | Vercel & Render | Declarative configs | `vercel.json`, `render.yaml` | Static SPA hosting (Vercel) + FastAPI web service (Render); not executed locally |

### 2.2 Explicit Architectural Exclusions (Verified Absent)

- **No SQLite Runtime:** `normalize_database_url()` in `backend/app/core/config.py` explicitly raises `ValueError` for any `sqlite` scheme.
- **No Node.js/Express Gateway:** Browser calls FastAPI directly over CORS (`VITE_API_BASE_URL`); `server.ts` is absent.
- **No PostgreSQL RLS or SQL Foreign Keys:** Access control executes in FastAPI RBAC (`core/dependencies.py`); relational links are application-managed across 10 normalized tables.
- **No Outbound SMTP / AI Agents / MCP Servers:** Alerts are in-app (`app_notifications`); zero LLM calls or MCP servers exist.

---

## 3. End-to-End System Workflow

### 3.1 Full Operational Workflow Diagram

```mermaid
flowchart LR
    A["1. Mill ERP Export\n(.csv / .xls / .xlsx)\nRead-Only Boundary"] --> B["2. Data Import Staging\nPOST /api/upload-file/stage\nSave Raw File in database/uploads/"]
    B --> C{"3. Tier 1 Structural Gate\nExt, <=20 MB, 8 Headers,\nYYYY-MM-DD, Stage/Shift, Types"}
    C -- "Fatal File Error" --> C1["status = 'failed'\nDashboard Untouched"]
    C -- "Headers OK" --> D["4. Commit & Tier 2 Gate\nPOST /api/upload\nQty >= 0, Target > 0,\nUnique Key, Output <= Input"]
    D -- "0 Critical Errors" --> E["status = 'validated'\nis_active_scope = true"]
    D -- ">=1 Critical Error" --> F["5. Validation Lab Quarantine\nstatus = 'validation_required'\nvalidation_quarantine_log"]
    F --> G["Fix / Edit / Soft Delete\n(Mandatory Audit Reason)\n+ Revalidate"]
    G --> H{"Active Invalid\nRows == 0?"}
    H -- "No" --> F
    H -- "Yes" --> I["POST /api/validation/release-kpi\nstatus = 'validated'"]
    E --> J["6. Ratio-of-Sums KPI & Rules Engine\nPandas/NumPy + Scoped Overrides"]
    I --> J
    J --> K["Dashboard · Analysis · Machine Comparison\n5-Category Exceptions · Maintenance MTTR\nIn-App Alerts · Reports (PDF/XLSX/CSV) · Audit Log"]
```

### 3.2 Step-by-Step Request Lifecycle

1. **Authentication & Session Sync:**
   - User opens `PublicLandingView` -> clicks portal access -> signs in on `LoginPage` via Supabase Auth (`signInWithPassword`).
   - Browser receives Supabase JWT (`access_token`) and calls `POST /api/auth/sync` via `apiFetch()`.
   - FastAPI verifies JWT via JWKS (`ES256`/`RS256`) or `HS256`, looks up or auto-provisions the row in PostgreSQL `users` (strictly `operator` for unknown users), updates `last_login_at`, writes `USER_LOGIN` to `system_audit_logs`, and returns role + `permissions`.
2. **Dataset Scope Coordination (`ActiveDatasetBar` + `dataset_scope.py`):**
   - `App.tsx` tracks `activeBatchId` (`null` when empty, `<batch_id>` for a single active batch, or `'ALL'` for combined production analysis) and queries `/api/summary`, `/api/records`, `/api/exceptions`, and `/api/maintenance` with matching `?batch_id=...` parameters.
3. **Zero-ERP Mutation Import & Two-Tier Validation:**
   - `/api/upload-file/stage` archives untouched raw uploaded bytes under `database/uploads/{batch_id}__{filename}` and parses headers + 5-row preview (`status="uploaded"`).
   - `/api/upload` executes `evaluate_raw_records()` (`validation_service.py`):
     - **Tier 1:** 8 required headers (`production_order_id`, `log_date`, `stage_name`, `machine_id`, `shift_name`, `output_qty_kg`, `target_qty_kg`, `input_qty_kg`), strict `YYYY-MM-DD`, canonical 6 stages & 3 shifts, numeric parsing, `0 <= downtime_mins <= 480`.
     - **Tier 2:** `output >= 0`, `input >= 0`, `target > 0`, unique `(log_date, machine_id, shift_name, stage_name)`, physical mass balance `output_qty_kg <= input_qty_kg`.
   - Any batch with critical errors enters `validation_required`, quarantines failing rows in `validation_quarantine_log`, and blocks `/api/validation/release-kpi` (`HTTP 400`) until fixed or soft-deleted.
4. **KPI Aggregation, Exceptions & Maintenance Sync:**
   - Validated non-deleted records drive `compute_aggregates_from_records()` (`kpi_service.py`) using weighted ratio-of-sums formulas (`SUM(output)/SUM(target)`, `(SUM(input)-SUM(output))/SUM(input)`, `SUM(output)/SUM(input)`).
   - `resolve_effective_thresholds()` checks `Stage||Shift||Machine` overrides before global/stage defaults to create/recalculate `performance_exceptions` (`PRF-01/02`, `WST-01/02`, `DWN-01/02`) and emit `app_notifications`.
   - `sync_maintenance_from_production()` creates or updates deterministic `MAINT-PROD-{record.id}` incidents whenever `downtime_mins > 0`.
5. **Governance, Reporting & Audit Immutability:**
   - Every upload, edit, soft-delete, rule update, approval decision, exception transition, alert acknowledgment, and report export writes an append-only row into `system_audit_logs` (`PUT`/`PATCH`/`DELETE /api/audit-events/{id}` permanently blocked with `HTTP 403`).
   - `ReportsView` fetches live `/api/reports/preview/{report_type}` and streams server-generated `PDF` (`%PDF-1.4`), `.xlsx`, or `CSV` files across 10 report types.

---

## 4. Related Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — Tier diagrams, sequence flows, and implemented vs. planned capabilities
- [DESIGN.md](./DESIGN.md) — Frontend, Backend, Database, and Full-Stack design specification
- [WEBSITE_DOCUMENTATION.md](./WEBSITE_DOCUMENTATION.md) — Workspace tabs, RBAC UI visibility, and user journeys
- [DATABASE_TECHNICAL_DOCUMENTATION.md](../DATABASE_TECHNICAL_DOCUMENTATION.md) — Complete 10-table, 181-column schema and Mermaid ER diagram
- [COMMANDS.md](../COMMANDS.md) — Windows VS Code PowerShell setup, build, and test commands
