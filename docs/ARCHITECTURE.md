# System Architecture Documentation (`ARCHITECTURE.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Architecture Style:** Decoupled 3-Tier Analytical Governance Platform (**React SPA** + **Python FastAPI REST/Analytics Tier** + **Supabase Auth & PostgreSQL 15+**) operating under a strict **Zero-ERP Mutation Guarantee**.

---

## 1. High-Level System Architecture

The application separates browser presentation, analytical data processing, and relational persistence across three independent tiers (there is **no** Node.js/Express backend proxy; Vite serves static/dev frontend assets directly and calls FastAPI over HTTPS via `VITE_API_BASE_URL`).

```mermaid
flowchart TB
    subgraph External["External Read-Only ERP Boundary"]
        ERP["Mill ERP Exports (.csv / .xls / .xlsx)"]
    end

    subgraph Client["Tier 1: Presentation & Client SPA (React 19 + Vite 8 + Tailwind v4)"]
        UI["11 Workspace Tabs + Public Landing + Login"]
        Charts["Chart.js 4 + react-chartjs-2 Visuals"]
        ClientExp["Client Graph Export (jsPDF / SheetJS xlsx) & Print CSS"]
        SupaClient["@supabase/supabase-js (Session & Refresh Coordinator)"]
        ApiFetch["apiFetch (frontend/src/utils/api.ts)\nBearer JWT + 401 Single Retry"]
    end

    subgraph AuthCloud["Identity Provider: Supabase Auth"]
        AuthAPI["Supabase Auth (/auth/v1/token, recover, refresh)"]
        JWKS["JWKS Endpoint (/.well-known/jwks.json)"]
    end

    subgraph Backend["Tier 2: Python FastAPI Service (Uvicorn + Pydantic v2 + Pandas)"]
        AppCore["FastAPI App (backend/app/main.py)\nCORSMiddleware + Lifespan + Exception Handlers"]
        Sec["JWT Verification (core/security.py)\nES256/RS256 JWKS (300s Cache) & HS256"]
        RBAC["DB RBAC Guard (core/dependencies.py)\nadmin / operator / production_manager"]
        Routers["11 Modular Routers\n(health, auth, dashboard, data_import, validation,\nexception, threshold, maintenance, notification, audit, reports)"]
        ValSvc["Two-Tier Validation & Workflow\n(services/validation_service.py & validation_workflow_service.py)"]
        KPISvc["Pandas/NumPy Ratio-of-Sums Engine\n(services/kpi_service.py)"]
        RepSvc["CSV / OpenPyXL / Pure-Python PDF Engine\n(services/report_service.py)"]
        RawFS["Preserved Raw File Store\n(database/uploads/{batch_id}__{name})"]
    end

    subgraph DB["Tier 3: Supabase PostgreSQL 15+"]
        Pooler["PgBouncer / Session Pooler\n(sslmode=require, prepare_threshold=None)"]
        PG[("10 Tables + 14 Indexes\n(Alembic 0001_initial_migration)")]
    end

    ERP -- "Finalized Exports Only (Zero Write-Back)" --> UI
    UI --- Charts
    UI --- ClientExp
    UI --> SupaClient
    SupaClient <-- "Sign In / Recovery / Refresh" --> AuthAPI
    UI --> ApiFetch
    ApiFetch -- "HTTPS + Authorization: Bearer JWT" --> AppCore
    AppCore --> Sec
    Sec -. "Fetch / Refresh Public Keys" .-> JWKS
    Sec --> RBAC
    RBAC -- "Lookup / Provision User" --> PG
    AppCore --> Routers
    Routers --> ValSvc
    Routers --> KPISvc
    Routers --> RepSvc
    Routers -- "Archive Untouched Bytes" --> RawFS
    ValSvc --> Pooler
    KPISvc --> Pooler
    RepSvc --> Pooler
    Pooler --> PG
```

---

## 2. Authentication & RBAC Architecture

Authentication uses **Supabase Auth** for credential verification and **FastAPI + PostgreSQL** for authoritative Role-Based Access Control (RBAC):

1. **Login & Session Boot:** `LoginPage.tsx` calls `supabase.auth.signInWithPassword()`. `supabaseClient.ts` records a `eurobangla-remember-me` flag in `localStorage` paired with `eurobangla-session-alive` in `sessionStorage` so un-remembered sessions automatically sign out when the browser restarts.
2. **Silent Refresh Coordination:** `getSupabaseAccessToken()` deduplicates concurrent token refreshes into a single `inFlightRefreshPromise` whenever a JWT is within 60 seconds of expiry; `apiFetch()` automatically retries once on HTTP `401`.
3. **Backend Cryptographic Verification (`backend/app/core/security.py`):**
   - Inspects unverified JWT `alg` and `kid` headers.
   - Verifies `ES256`/`RS256` tokens against cached JWKS keys (`TTL = 300s`, forcing one immediate refresh on unknown `kid`), or verifies `HS256` tokens using `SUPABASE_JWT_SECRET`.
   - Enforces `aud == "authenticated"`, `iss == SUPABASE_JWT_ISSUER`, valid `sub`, and `role == "authenticated"` (rejecting Supabase `anon` keys).
4. **Database Role Authoritativeness (`backend/app/core/dependencies.py`):**
   - Resolves `DBUser` by `supabase_user_id` -> `email` -> least-privilege auto-provisioning (`role="operator"`).
   - **Explicitly ignores** client JWT `app_metadata` roles (`_ = app_meta`).
   - Route guards: `get_current_user` (any active user: `admin`, `production_manager`, `operator`), `require_production_manager_or_admin` (`admin`, `production_manager`), `require_admin` (`admin` — `PUT /api/rules`, `PATCH/PUT /api/threshold-requests/{id}`), and `require_audit_reader` (`admin`, `production_manager`).

```mermaid
sequenceDiagram
    actor User
    participant SPA as React SPA
    participant Supa as Supabase Auth
    participant API as FastAPI Security & RBAC
    participant PG as PostgreSQL (users + system_audit_logs)

    User->>SPA: Submit email + password
    SPA->>Supa: signInWithPassword()
    Supa-->>SPA: Access JWT (ES256/RS256/HS256) + Refresh Token
    SPA->>API: POST /api/auth/sync (Authorization: Bearer JWT)
    API->>API: Verify JWT signature, aud, iss, exp, role='authenticated'
    API->>PG: Lookup users by supabase_user_id / email (or create operator)
    API->>PG: Update last_login_at & insert USER_LOGIN audit event
    API-->>SPA: UserSession + boolean permissions matrix
```

---

## 3. Data Ingestion, Validation & Analytical Pipeline

```mermaid
flowchart TD
    Start(["Production Manager / Operator Selects ERP File (.csv / .xls / .xlsx)"]) --> Stage["POST /api/upload-file/stage\nArchive Raw Bytes to database/uploads/"]
    Stage --> Tier1{"Tier 1 Structural Gate:\nAllowed Ext, <=20 MB, 8 Required Headers,\nYYYY-MM-DD, Valid Stage/Shift, Downtime <=480?"}
    Tier1 -- "Fatal Header / File Error" --> Failed["import_batches.status = 'failed'"]
    Tier1 -- "Staged OK" --> Commit["POST /api/upload\nParse + Canonicalize Aliases"]
    Commit --> Tier2{"Tier 2 Physical & Key Gate:\nQty >= 0, Target > 0,\nUnique (Date, Machine, Shift, Stage),\nOutput <= Input (Mass Balance)?"}
    Tier2 -- "Zero Blocking Errors" --> Validated["status = 'validated'\nis_active_scope = true"]
    Tier2 -- "Blocking Errors Found" --> Quarantine["Quarantine Rows (is_valid = false)\nInsert validation_quarantine_log\nstatus = 'validation_required'"]
    Quarantine --> Lab["Validation Lab:\nPUT /api/records/edit (with edit_reason)\nDELETE /api/records/by-index/{row_index} (soft delete)\nPOST /api/validation/resolve-issue (warnings)"]
    Lab --> Reval["POST /api/validation/revalidate"]
    Reval --> ZeroCheck{"Active Invalid Rows == 0?"}
    ZeroCheck -- "No" --> Partial["status = 'partially_validated'\nKPI Release Blocked (HTTP 400)"]
    Partial --> Lab
    ZeroCheck -- "Yes" --> Release["POST /api/validation/release-kpi\nstatus = 'validated', is_active_scope = true"]
    Validated --> Engine["Ratio-of-Sums KPI Engine + Scoped Threshold Scan\n+ sync_maintenance_from_production()"]
    Release --> Engine
    Engine --> Outputs["Dashboard KPIs · Performance Exceptions · Maintenance MTTR\nIn-App Alerts · CSV / XLSX / PDF Reports · Immutable Audit Log"]
```

### 3.1 Key Isolation & Consistency Mechanisms

1. **Single Active Dataset Isolation (`backend/app/utils/dataset_scope.py`):**
   - Queries default to the single batch marked `is_active_scope == True` (and KPI-eligible: `status == "validated"`, `invalid_rows == 0`, `valid_rows > 0`), preventing historical batches from silently merging unless the caller explicitly requests `batch_id=ALL` or a specific `batch_id`, or `batch_id=__NONE__` when cleared.
2. **QA Sandbox Isolation (`BATCH-TEST-*`):**
   - Sandbox datasets generated via `POST /api/import/test-action` (`ENABLE_QA_IMPORT_TESTS=true`) are filtered out of production queries, cannot be activated (`400`), and cannot be released to KPIs (`400`).
3. **Cross-Module Maintenance Synchronization (`sync_maintenance_from_production`):**
   - Clean, non-deleted production rows with `downtime_mins > 0` automatically create or update `maintenance_incidents` records keyed deterministically by `MAINT-PROD-{record.id}`, preserving manual maintenance records (`MAINT-*`) alongside production-derived ones.
4. **Immutable Audit Ledger (`backend/app/api/audit.py`):**
   - Every upload, edit, soft deletion, threshold update, exception status transition, login/logout, notification ack, and report export appends to `system_audit_logs` with server-extracted client IP.
   - `PUT`, `PATCH`, and `DELETE` requests to `/api/audit-events/{id}` unconditionally raise `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED`.

---

## 4. Database Architecture Summary

- **10 Tables · 181 Columns · 14 Indexes** managed by the consolidated Alembic baseline (`0001_initial_migration`) on **Supabase PostgreSQL 15+**.
- **Zero SQL DDL Foreign Keys:** Logical identifiers (`import_batch_id`, `record_id`, `user_id`, `parent_batch_id`, `related_batch_id`) connect tables at the ORM query and service transaction level without PostgreSQL FK DDL constraints.
- **No PostgreSQL RLS Policies:** Security and tenancy isolation reside strictly in the FastAPI JWT + DB-RBAC tier; direct anonymous PostgREST table access is not used by the frontend.

For full column definitions and the strict Mermaid ER diagram, see [DATABASE_TECHNICAL_DOCUMENTATION.md](../DATABASE_TECHNICAL_DOCUMENTATION.md).

---

## 5. Reporting & Export Architecture

The platform provides **two complementary export paths**:

| Export Channel | Source Component / Service | Format & Page Layout | Scope & Audit Logging |
| --- | --- | --- | --- |
| **Server-Side Executive Reports** | `ReportsView.tsx` -> `GET /api/reports/export/{report_type}` -> `report_service.py` | **PDF** (`%PDF-1.4` pure-Python `_BlueWhitePdfDocument`, `MediaBox [0 0 792 612]` **US Letter Landscape**), multi-sheet **XLSX** (`openpyxl`), and **CSV** | Supports all 10 report types, multi-stage/shift/date/search filters, and logs `REPORT_EXPORTED` to `system_audit_logs` |
| **Browser Print & Unified Graph Export** | `ReportsView.tsx`, `ProductionPerformanceTrends.tsx` & `frontend/src/index.css` | **Browser Print** (`@media print` in `index.css`, browser/printer-controlled page format), **Client PDF** (`jsPDF` + `jspdf-autotable`), and **Client XLSX** (`xlsx`) | Prints report previews cleanly or exports the rendered unified trend chart/summary tables from client state |
| **Clean Dataset Export** | `DataValidationView.tsx` -> `/api/validation/export-xlsx`, `/api/export/clean-csv`, `/api/export-clean`, `/api/reports/csv` | Reconstructed clean **CSV** & corrected **XLSX** (`Raw_Corrected_Data` + `Summary_Metadata`) | Exports only validated, non-deleted rows and logs `CORRECTED_DATASET_EXPORTED` |

---

## 6. Implemented vs. Non-Implemented Architecture Matrix

| Capability | Status | Details in Current Codebase |
| --- | --- | --- |
| React 19 SPA + Chart.js + Tailwind v4 | **Implemented** | All 11 workspace views, modals, landing & login views active |
| Supabase Auth + FastAPI JWKS/HS256 RBAC | **Implemented** | `security.py`, `dependencies.py`, `supabaseClient.ts` |
| Two-Tier Validation + Validation Lab + KPI Gate | **Implemented** | `validation_service.py`, `validation_workflow_service.py`, `validation.py`, `DataValidationView.tsx` |
| Ratio-of-Sums KPI & Scoped Rules Engine | **Implemented** | `kpi_service.py`, `threshold.py`, `threshold_service.py`, `Stage||Shift||Machine` keys |
| Immutable Audit Gate (HTTP 403) | **Implemented** | `audit.py` + optional trigger in `database/supabase_schema.sql` |
| Live ERP DB Polling / Write-Back | **Not Implemented** | Explicitly excluded by Zero-ERP Mutation Guarantee |
| Real-Time PLC / IoT Machine Streaming | **Not Implemented** | Data enters strictly via `.csv`/`.xls`/`.xlsx` batch uploads |
| Outbound SMTP Email Alerts | **Not Implemented** | Notifications are strictly **in-app** (`app_notifications`) |
| Supabase Storage for Raw Files | **Not Implemented** | Raw files write locally to `database/uploads/` |
| PostgreSQL Row-Level Security (RLS) | **Not Implemented** | Enforced exclusively at FastAPI API layer |

---

## 7. Future Recommended Architecture Enhancements

1. **Object Storage Migration (`database/uploads/` -> Supabase Storage):** Move raw binary upload preservation off local container disk so Render container restarts never break `/api/imports/{batch_id}/original-file` or resuming staged `"uploaded"` batches.
2. **Async Worker Queue for Large Spreadsheets:** Offload multi-megabyte `.xlsx` validation/recalculation and heavy PDF/XLSX exports to background workers if factory datasets exceed 50,000+ rows per batch.
3. **Automated UI & E2E CI Pipeline:** Add Playwright browser tests + `pytest` against a CI PostgreSQL service container on every pull request.
4. **PostgreSQL Trigger Enforcement via Alembic:** Promote `trg_prevent_mutation_system_audit_logs` from `database/supabase_schema.sql` into a dedicated follow-up Alembic migration (`0002_...`) so SQL-level audit immutability is versioned automatically.
