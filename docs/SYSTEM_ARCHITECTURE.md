# System Architecture & Software Design (`SYSTEM_ARCHITECTURE.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Architecture Pattern:** Decoupled SPA Client + Layer-Based Modular FastAPI Backend + Supabase Auth & Supabase PostgreSQL 15+  
**API Version:** `v2.2.0` (`backend/app/core/config.py`) | **Database Migration Head:** `0001_initial_migration` (Single Consolidated Initial Migration)

---

## 1. Architectural Design Principles

The platform is engineered around four strict operational principles derived directly from textile mill audit requirements:

1. **Zero-ERP Mutation Boundary:** The system exclusively ingests finalized spreadsheet exports (`.csv`, `.xls`, `.xlsx`) downstream of legacy mill ERP systems and never writes back to proprietary manufacturing databases.
2. **Quarantine Before KPI Contamination:** Uploaded batches remain isolated (`is_active_scope = False`, `status = 'quarantined'`) whenever structural or mass-balance errors exist; KPI calculations run solely against validated, non-soft-deleted records (`is_valid = True AND is_deleted = False`).
3. **Database-Authoritative Two-Role RBAC & Manual Provisioning:** Role claims (`admin`, `production_manager`) are resolved exclusively from PostgreSQL (`users` table) after cryptographic Supabase JWT verification—never from browser payloads or client-editable token metadata. Unrecognized or inactive accounts receive `HTTP 403`; there is zero self-registration, zero auto-provisioning, and zero pre-seeded demo users.
4. **Single-Source Supabase PostgreSQL Persistence:** Persistence runs exclusively on **Supabase PostgreSQL 15+** via `postgresql+psycopg://`; Express/Node middleware gateways and legacy `maintenance_incidents` tables are completely absent.

---

## 2. End-to-End Architecture Diagram

```mermaid
flowchart TB
    User["Mill User Browser (Admin / Production Manager)"]

    subgraph FrontendTier["Presentation Tier — Vercel / Vite 8 SPA (:3000)"]
        SPA["React 19 + TypeScript App Shell (App.tsx, 10 VALID_TABS)"]
        SupaClient["Supabase Auth Client (@supabase/supabase-js)"]
        ApiFetch["Authenticated Fetch Wrapper (utils/api.ts:apiFetch)"]
        ClientExports["Chart.js + SheetJS Writer + jsPDF Trend Export"]
        SPA --> SupaClient
        SPA --> ApiFetch
        SPA --> ClientExports
    end

    subgraph AuthCloud["Identity Tier — Supabase Auth"]
        SupaAuth["GoTrue Auth API (/auth/v1/token, recover, JWKS ES256/RS256)"]
    end

    subgraph BackendTier["Application Tier — Python 3.11+ FastAPI + Uvicorn (:8000)"]
        Middleware["CORS Middleware & Safe JSON Error Handlers (main.py)"]
        Security["JWT Verifier (core/security.py) + Two-Role RBAC Guards (dependencies.py)"]
        Routers["11 FastAPI Routers (57 Route Decorators in backend/app/api/)"]
        Services["14 Domain Services (KPI, Validation, Import, Thresholds, Users, Audit, Reports)"]
        LocalUploads[("Ephemeral Local Staging (database/uploads/)")]

        Middleware --> Security
        Security --> Routers
        Routers --> Services
        Services --> LocalUploads
    end

    subgraph DataTier["Persistence Tier — Supabase PostgreSQL 15+"]
        Pooler["Supabase Pooler (port 5432, sslmode=require, prepare_threshold=None)"]
        Postgres[("9 Tables | 163 Columns | 13 Indexes | Alembic 0001_initial_migration")]
        Pooler --> Postgres
    end

    User -->|"HTTPS / Browser UI"| SPA
    SupaClient <-->|"Sign-In / Refresh / Recovery"| SupaAuth
    ApiFetch -->|"HTTPS + Bearer JWT"| Middleware
    Security -.->|"Fetch JWKS Public Keys (300s TTL cache)"| SupaAuth
    Services -->|"SQLAlchemy 2.x + Psycopg 3"| Pooler
```

---

## 3. Tier-by-Tier Decomposition

### 3.1 Presentation Tier (`frontend/src/`)
- **Entry & Routing Shell:** `/index.html` mounts `/frontend/src/main.tsx` and `/frontend/src/App.tsx` (`1,464` lines), which coordinates a three-state top-level shell (`landing`, `login`, `app`), Supabase `onAuthStateChange` listeners, password recovery detection (`?type=recovery` / `#type=recovery`), Remember-Me dual-storage persistence, and dataset scope tracking (`activeBatchId`).
- **Modular View Components (`frontend/src/components/`):** 21 focused UI modules mapped across **10 canonical `VALID_TABS`** (`9` primary workspace views). See [`FRONTEND_IMPLEMENTATION.md`](./FRONTEND_IMPLEMENTATION.md) for the complete module catalog.
- **Architectural Boundary:** While backend layers strictly separate HTTP parsing, business rules, and ORM queries, `frontend/src/App.tsx` centralizes workspace state and API orchestration (`loadAllData`, mutation handlers), paired with pure calculation helpers in `frontend/src/utils/engine.ts` for reactive UI parity.

### 3.2 Identity Tier (Supabase Auth)
- **Role in Architecture:** Owns credential storage, salted password verification, session refresh tokens, and recovery emails.
- **Security Boundary:** Never enforces application authorization alone. FastAPI recomputes authoritative permissions from PostgreSQL (`users.role`), strictly rejecting unrecognized or inactive accounts with `HTTP 403`.

### 3.3 Backend API Tier (`backend/app/api/`)
Thin HTTP routers handle route binding, query/body parsing, dependency injection (`get_db`, `get_current_user`, `require_admin`, `require_production_manager_or_admin`, `require_audit_reader`), and HTTP status/attachment formatting. All routers are registered centrally via `backend/app/api/__init__.py:ALL_ROUTERS`:

| Router File | Prefix | Route Handlers | Primary Service Dependencies |
| :--- | :--- | :---: | :--- |
| `health.py` | *(none)* | 1 | `supabase_client.check_database_connection` |
| `auth.py` | `/api/auth` | 4 | `auth_service`, `audit_service`, `dependencies` |
| `users.py` | `/api/users` | 5 | `user_service`, `audit_service`, `dependencies` |
| `dashboard.py` | `/api` | 2 | `dashboard_service`, `production_service`, `kpi_service` |
| `data_import.py` | *(none)* | 12 | `data_import_service`, `upload_storage` |
| `validation.py` | *(none)* | 8 | `validation_workflow_service`, `validation_service`, `upload_storage` |
| `exception.py` | `/api/exceptions` | 4 | `exception_service`, `audit_service` |
| `threshold.py` | *(none)* | 7 | `threshold_service`, `audit_service` |
| `notification.py` | `/api/notifications` | 7 | `notification_service`, `audit_service` |
| `audit.py` | *(none)* | 5 | `audit_service` |
| `reports.py` | `/api/reports` | 2 | `report_service`, `audit_service` |
| **Total** | — | **57** | **14 Service Modules (+ `__init__.py`)** |

### 3.4 Domain & Service Tier (`backend/app/services/`)
- **Pure Computational Services:** `kpi_service.py` (Pandas/NumPy ratio-of-sums aggregations) and `validation_service.py` (Tier 1/2 record evaluation and exception rule evaluation) operate cleanly across ingestion, revalidation, threshold recalculation, and report generation.
- **Transactional Orchestration Services:** `data_import_service.py`, `validation_workflow_service.py`, `threshold_service.py`, `exception_service.py`, `notification_service.py`, `audit_service.py`, `auth_service.py`, `user_service.py`, `dashboard_service.py`, `production_service.py`, `bootstrap_service.py`, and `report_service.py`. See [`BACKEND_IMPLEMENTATION.md`](./BACKEND_IMPLEMENTATION.md) for full details.

### 3.5 Persistence Tier (`backend/app/models/` & `database/`)
- **Connection Pooling (`backend/app/database/supabase_client.py`):** Uses SQLAlchemy `create_engine` with `pool_pre_ping=True`, `pool_recycle=300`, `pool_size=5`, `max_overflow=10` (for remote DBs), SSL negotiation (`sslmode=require` on remote PostgreSQL hosts), and `connect_args={"prepare_threshold": None}` when connecting through `pooler.supabase.com` to prevent PgBouncer `DuplicatePreparedStatement` failures.
- **Schema Governance:** Strictly 9 ORM tables (`8` model files including `base.py`, `163` columns, `13` indexes, `chk_users_role_allowed`) managed by the single consolidated migration `alembic/versions/0001_initial_migration.py`.

---

## 4. Component Relationships & Module Interactions

| Module / View | Primary UI Component | Backend Router & Service | Database Tables Touched |
| :--- | :--- | :--- | :--- |
| **Dashboard Overview** | `DashboardView.tsx` | `dashboard.py` -> `dashboard_service.py`, `kpi_service.py` | `import_batches`, `production_records`, `performance_exceptions`, `threshold_rules` |
| **Data Import** | `DataImportView.tsx` | `data_import.py` -> `data_import_service.py`, `erp_headers.py` | `import_batches`, `production_records`, `validation_quarantine_log`, `performance_exceptions`, `system_audit_logs` |
| **Validation Lab** | `DataValidationView.tsx` | `validation.py` -> `validation_workflow_service.py`, `validation_service.py` | `production_records`, `validation_quarantine_log`, `import_batches`, `performance_exceptions`, `system_audit_logs` |
| **KPI Calculation & Analysis** | `PerformanceAnalysisView.tsx`, `ProductionPerformanceTrends.tsx` | `dashboard.py` -> `kpi_service.py`, `production_service.py` | `production_records`, `import_batches` |
| **Machine Analysis** | `MachineComparisonSection.tsx` | `dashboard.py` & `threshold.py` -> `kpi_service.py` | `production_records` (`downtime_mins`), `performance_exceptions` |
| **Threshold Configuration** | `RulesConfigView.tsx` | `threshold.py` -> `threshold_service.py` | `threshold_rules`, `threshold_approval_requests`, `app_notifications`, `performance_exceptions`, `system_audit_logs` |
| **Exception Detection** | `ExceptionTrackerView.tsx`, `ExceptionDetailModal.tsx` | `exception.py` -> `exception_service.py` | `performance_exceptions`, `production_records`, `system_audit_logs` |
| **Reports & Export** | `ReportsView.tsx` | `reports.py` -> `report_service.py` | `production_records`, `import_batches`, `performance_exceptions`, `system_audit_logs` |
| **Audit Tracker & User Governance** | `AuditTrackerView.tsx`, `NotificationModal.tsx` | `audit.py`, `notification.py`, `users.py` | `system_audit_logs`, `app_notifications`, `threshold_approval_requests`, `users` |

---

## 5. Active Dataset Scope Resolution (`dataset_scope.py`)

Because mills upload historical and daily batches over time, dashboards, KPIs, machine benchmarks, exceptions, and reports share centralized batch scoping in `backend/app/utils/dataset_scope.py`:
- **`batch_id` omitted / `None`:** Queries all `import_batches` marked `is_active_scope = True`.
- **`batch_id='ALL'`:** Aggregates across all non-sandbox active/completed operational batches.
- **`batch_id='__NONE__'`:** Forces an explicit zero-record context when the user clicks **Clear / Deactivate Active Dataset**.
- **`batch_id='<BATCH-ID>'`:** Isolates calculations strictly to the requested batch (supporting unactivated Validation Lab inspection).

---

## 6. Startup & Runtime Lifecycle

1. `main.py:lifespan` calls `settings.require_database_url()`, verifying a valid Supabase PostgreSQL connection string (`postgresql+psycopg://...`) and raising an immediate startup error if missing or misconfigured.
2. `bootstrap_service.init_database_defaults()` checks schema readiness:
   - Verifies all 9 PostgreSQL tables exist (raising a descriptive `RuntimeError` directing `alembic upgrade head` if uninitialized).
   - Ensures baseline `threshold_rules` (`id='default'`) exists with the 6 stage wastage defaults and notification settings.
   - Purges any legacy demo user record (`USR-DEMO-DISHA`) and normalizes any legacy roles (`operator`/`supervisor`) to `production_manager`, **without** creating any default or demo users.

---

## 7. Key Architectural Design Decisions & Rationale

| Design Decision | Rationale Verified in Codebase |
| :--- | :--- |
| **0 DDL Foreign Keys (Logical References Only)** | Allows deleted batches (`DELETE /api/imports/{id}`), deactivated users, and quarantine/audit logs to retain historical provenance (`system_audit_logs.related_batch_id`) without cascade-delete data loss or migration locks ([`DATABASE_ERD.md`](./DATABASE_ERD.md)). |
| **Ratio-of-Sums KPI Math (`SUM / SUM`)** | Eliminates Simpson's-paradox / small-batch distortion caused by averaging per-row percentages in spreadsheets (`kpi_service.py`). |
| **Pure-Python `_BlueWhitePdfDocument`** | Generates valid `%PDF-1.4` Helvetica reports with zero native C dependencies (avoiding Cairo/Pango/WeasyPrint failures on Linux/Render containers). |
| **Single Consolidated Alembic Migration (`0001_initial_migration`)** | Keeps clean schema deployment deterministic (`down_revision=None`) with idempotent inspection guards protecting existing Supabase tables. |
| **No Client IP Tracking & Strictly 2 Roles (`admin`, `production_manager`)** | Reduces personal telemetry exposure (`system_audit_logs` has no `ip_address` column) and eliminates ambiguous mid-tier privilege boundaries. |

---

## 8. Complete Repository File & Folder Structure

```text
EuroBangla-IT/
├── .env.example                           # Sanitized environment template (no secrets)
├── .gitignore                             # Excludes .env, backend/.env, node_modules, dist, database/uploads
├── AGENTS.md                              # Repository engineering guidelines & verification rules
├── COMMANDS.md                            # Setup, Alembic migration & QA execution runbook
├── README.md                              # Root entry README & quickstart
├── alembic.ini                            # Alembic CLI configuration
├── backend.py                             # Root ASGI shim exporting FastAPI `app` (`uvicorn backend:app`)
├── bun.lock                               # Frontend package lockfile
├── index.html                             # Vite SPA HTML shell loading /frontend/src/main.tsx
├── metadata.json                          # Applet metadata descriptor
├── package.json                           # Frontend dependencies & scripts (dev, build, preview, lint)
├── pytest.ini                             # Pytest discovery configuration (`backend/tests/`)
├── render.yaml                            # Render backend deployment blueprint
├── tsconfig.json                          # TypeScript 7 configuration
├── vercel.json                            # Vercel SPA build & rewrite configuration
├── vite.config.ts                         # Vite 8 bundler configuration (`@/` -> ./frontend/src)
├── alembic/
│   ├── env.py                             # Alembic environment & DATABASE_URL binding
│   ├── script.py.mako                     # Revision template
│   └── versions/
│       └── 0001_initial_migration.py      # Consolidated single-head baseline (`down_revision = None`)
├── backend/
│   ├── .env.example                       # Backend environment template
│   ├── requirements.txt                   # Pinned Python dependencies
│   ├── app/
│   │   ├── main.py                        # FastAPI app factory, CORS, lifespan & error handlers
│   │   ├── api/                           # 11 thin FastAPI routers (57 route decorators)
│   │   ├── core/                          # config.py, security.py (JWT/JWKS), dependencies.py (RBAC)
│   │   ├── database/                      # supabase_client.py (SQLAlchemy Engine & PgBouncer pooler safety)
│   │   ├── models/                        # 8 ORM files defining 9 PostgreSQL tables (163 columns)
│   │   ├── schemas/                       # 5 domain Pydantic v2 schema modules
│   │   ├── services/                      # 14 business-logic, KPI, validation, user, audit & report modules
│   │   └── utils/                         # 7 domain helpers (constants, dataset_scope, erp_headers, parser, storage, etc.)
│   └── tests/
│       └── test_api.py                    # 18 PostgreSQL/FastAPI integration tests (`TC-01`–`TC-18`)
├── database/
│   ├── seed_data.sql                      # Clean baseline threshold defaults (no pre-seeded users)
│   └── supabase_schema.sql                # Authoritative DDL parity mirror + optional audit trigger
├── frontend/
│   └── src/
│       ├── App.tsx                        # Root shell (`1,464` lines), session sync, 10 VALID_TABS
│       ├── index.css                      # Tailwind CSS v4 tokens & @media print rules
│       ├── main.tsx                       # React 19 DOM root mount
│       ├── assets/images/                 # 3 landing/brand photography assets (.jpg)
│       ├── components/                    # 21 modular React UI components
│       ├── types/index.ts                 # Shared TypeScript interfaces
│       └── utils/                         # 7 TypeScript utility modules (api, supabaseClient, engine, etc.)
├── public/
│   ├── assets/eurobangla-logo.png         # Institutional EuroBangla IT brand logo
│   ├── EuroBangla_Clean_Production_Benchmark.csv # 48-row benchmark sample CSV (all 6 stages)
│   └── EuroBangla_Validation_Test_Sample.csv     # Multi-defect QA sample CSV exercising Tier 1/2 quarantine
└── docs/                                  # ONE CENTRALIZED DOCUMENTATION LOCATION
    ├── README.md                          # Documentation hub & master index
    ├── *.md                               # All consolidated technical, QA, deployment & academic Markdown files
    ├── DATABASE_ERD.drawio                # Editable Draw.io ERD diagram (`mxGraph` XML)
    ├── diagrams/                          # 18 Mermaid (.mmd) + 18 vector (.svg) system diagrams
    └── academic-report/                   # LaTeX source & compiled PDF academic/defense deliverables
```

---

## 9. Deployment Topology (`render.yaml` & `vercel.json`)

| Environment | Frontend Host | Backend Host | Database & Auth |
| :--- | :--- | :--- | :--- |
| **Local Dev** | Vite Dev Server (`http://localhost:3000`) | Uvicorn (`http://127.0.0.1:8000`) | Remote Supabase PostgreSQL (`DATABASE_URL`) + Supabase Auth |
| **Cloud Blueprint** | Vercel Static SPA (`vercel.json`, `dist/` + SPA rewrites) | Render Web Service (`render.yaml`, `alembic upgrade head && uvicorn ...`) | Remote Supabase PostgreSQL (`pooler.supabase.com:5432`) + Supabase Auth |

> **Deployment Verification Status:** `render.yaml` and `vercel.json` blueprints are maintained in the repository root; live cloud provisioning and public DNS routing are environment-dependent. See [`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md) for step-by-step cloud deployment instructions.
