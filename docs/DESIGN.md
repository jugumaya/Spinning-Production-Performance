# System Design & Engineering Specification (`DESIGN.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**API Version:** `2.2.0` (`backend/app/core/config.py`) · **Schema Version:** `2.4.0` (`database/supabase_schema.sql`)

This specification documents the **implemented** system design cleanly across four architectural layers:
1. [Part 1 — Frontend Design & Setup](#part-1--frontend-design--setup)
2. [Part 2 — Backend Design & Setup](#part-2--backend-design--setup)
3. [Part 3 — Database Design & Setup](#part-3--database-design--setup)
4. [Part 4 — Full-Stack Integration](#part-4--full-stack-integration)

---

## Part 1 — Frontend Design & Setup

### 1.1 Tech Stack & Build Configuration
- **Framework:** React `^19.0.1` + TypeScript `^7.0.2` (`jsx: "react-jsx"`, `target: "ES2022"` in `/tsconfig.json`).
- **Bundler & Dev Server:** Vite `^8.3.0` configured at repository root `/vite.config.ts`:
  - Plugins: `@vitejs/plugin-react` (`^6.1.1`) and `@tailwindcss/vite` (`^4.3.3`).
  - Alias: `'@': path.resolve('.')`.
  - Dev Server: `port: 3000`, `host: '0.0.0.0'`, optional `DISABLE_HMR=true` support.
  - Entry HTML (`/index.html`) loads `/frontend/src/main.tsx` and Google Fonts (`Plus Jakarta Sans` and `JetBrains Mono`).
- **Visualization & Client Export Libraries:**
  - `chart.js` (`^4.6.1`) + `react-chartjs-2` (`^5.3.1`) for line, bar, combo, and doughnut charts (`DashboardView`, `PerformanceAnalysisView`, `ProductionPerformanceTrends`, `MachineComparisonSection`, `ReportsView`).
  - `lucide-react` (`^0.546.0`) for UI iconography.
  - `jspdf` (`^4.2.1`), `jspdf-autotable` (`^5.0.9`), and `xlsx` (`^0.18.5`) inside `ProductionPerformanceTrends.tsx` for client-side chart/table exports.
  - `@supabase/supabase-js` (`^2.119.2`) for Supabase Auth session management.

### 1.2 Global Visual Design System & Styling (`frontend/src/index.css`)
- **Tailwind CSS v4 Integration:** Configured directly via `@import "tailwindcss";` in `/frontend/src/index.css` without a legacy `tailwind.config.js` file.
- **Standardized Design Tokens (Master Reference from Production Dashboard):**
  - **Typography:** `Plus Jakarta Sans` for UI copy; `JetBrains Mono` with `font-variant-numeric: tabular-nums` for numeric KPIs, batch IDs, timestamps, and code identifiers.
  - **Color Palette (`:root` variables):**
    - `--eb-canvas`: `#f8fafc` (light slate canvas)
    - `--eb-surface`: `#ffffff` (card surfaces)
    - `--eb-navy-deep`: `#0a1e3f` / `--eb-navy-header`: `#0f294a` / `--eb-navy-mid`: `#13325b` / `--eb-navy-light`: `#1a3f73` (executive headers, modal banners, table headers)
    - `--eb-accent`: `#2563eb` / `--eb-accent-hover`: `#1d4ed8` (primary CTAs, active tabs, focus rings)
    - `--eb-border`: `#e2e8f0` and `--eb-text-primary`: `#0f172a` / `--eb-text-secondary`: `#334155` / `--eb-text-muted`: `#64748b`.
  - **Reusable `@layer components` Classes (`index.css`):**
    `.eb-page-header`, `.eb-page-title`, `.eb-page-subtitle`, `.eb-toolbar-card`, `.eb-section-card`, `.eb-section-header`, `.eb-section-header-gradient`, `.eb-section-title`, `.eb-kpi-card`, `.eb-kpi-label`, `.eb-kpi-value`, `.eb-kpi-subtext`, `.eb-subcard`, `.eb-table-head`, `.eb-btn-primary`, `.eb-btn-secondary`, `.eb-input`, `.eb-modal-card`, `.eb-modal-header`.
- **Consolidated Print Stylesheet (`@media print` in `frontend/src/index.css`):** Hides navigation, toolbars, buttons, inputs, and alert banners (`.no-print`, `header`, `nav`, `button`, `[role="alert"]`, `[role="status"]`), preserves exact brand/table colors (`print-color-adjust: exact`), repeats `<thead>` across pages, constrains chart canvases (`max-height: 140px`), and formats `.print-signature-block` & `.print-watermark-footer` when `window.print()` is invoked—without imposing fixed `@page` paper-size restrictions so browser/printer settings control page format.

### 1.3 Client State, Navigation & Auth Session Design (`App.tsx`, `api.ts`, `supabaseClient.ts`)
- **View Hierarchy (`App.tsx`):** State-driven navigation (`currentView`: `'landing' | 'login' | 'app'`) paired with `VALID_TABS` (`dashboard`, `import`, `validation`, `analysis`, `rules`, `exceptions`, `comparison`, `reports`, `audit`, `security`) rather than URL route paths (`window.location` search/hash parameters are used strictly for Supabase password-recovery callbacks `type=recovery`).
- **Remember Me Persistence (`supabaseClient.ts`):**
  - Stores `eurobangla-remember-me` (`'true' | 'false'`) in `localStorage` and `eurobangla-session-alive` (`'1'`) in `sessionStorage`.
  - On browser restart after an un-remembered login (`rememberFlag === 'false' && sessionAlive !== '1'`), `shouldClearEphemeralSessionOnBoot()` clears the Supabase session cleanly.
- **Deduplicated JWT Refresh & 401 Retry (`supabaseClient.ts` & `api.ts`):**
  - `getSupabaseAccessToken()` shares a single `inFlightRefreshPromise` if a token expires within 60 seconds (`expiresAtMs - nowMs <= 60_000`), preventing concurrent refresh stampedes.
  - `apiFetch()` injects `Authorization: Bearer <token>` and performs **one automatic retry** with `getAccessToken(true)` on `HTTP 401` (except non-replayable `ReadableStream` bodies).
  - `API_BASE_URL` defaults to `http://127.0.0.1:8000` in Vite dev (`import.meta.env.DEV`) or uses `VITE_API_BASE_URL` in production.

---

## Part 2 — Backend Design & Setup

### 2.1 FastAPI Application & Startup Lifespan (`backend/app/main.py`)
- **Entrypoint:** `backend.app.main:app` (also re-exported by `/backend.py` and `/backend/backend.py`).
- **Lifespan Hook (`lifespan`):**
  1. Validates PostgreSQL configuration via `settings.require_database_url()`.
  2. Runs `init_database_defaults()` (`backend/app/services/bootstrap_service.py`): invokes `Base.metadata.create_all()` (idempotent fallback), executes compatibility schema checks, creates `DBConfigRule(id="default")` if missing, seeds 5 RBAC user profiles in `users` if empty, writes `AUD-INIT-001` audit marker if empty, and **only** seeds demo operational data if `ENABLE_DEMO_SEED=true`.
- **Middleware & Global Exception Handlers:**
  - `CORSMiddleware` using `settings.CORS_ORIGINS` + optional `settings.CORS_ORIGIN_REGEX` (`allow_credentials=True`).
  - Global JSON exception handlers normalize `HTTPException`, `RequestValidationError` (`422`), `SQLAlchemyError` (`503`), and unhandled `Exception` (`500`).
- **Modular Routers (10 Routers):**
  `health`, `auth`, `dashboard`, `data_import`, `validation`, `exception`, `threshold`, `notification`, `audit`, `reports`.

### 2.2 Security & DB-Backed RBAC (`core/security.py`, `core/dependencies.py`)
- **Cryptographic Token Verification (`security.py`):**
  - Supports **asymmetric JWKS (`ES256`, `RS256`)** fetched from `{SUPABASE_URL}/auth/v1/.well-known/jwks.json` with a thread-safe 300s TTL cache and automatic single cache-bypass refresh on `kid` rotation.
  - Supports **symmetric `HS256`** when `SUPABASE_JWT_SECRET` is configured.
  - Verifies signature, expiration, audience (`"authenticated"`), issuer (`{SUPABASE_URL}/auth/v1`), non-empty `sub`, and rejects non-user tokens where `role != "authenticated"` (e.g., Supabase `anon` keys).
- **Authoritative Database RBAC (`dependencies.py`):**
  - `get_current_user()` resolves the `DBUser` by `supabase_user_id` -> `email` (linking `supabase_user_id` once) -> auto-provisioning unknown valid Supabase users strictly as **`role="operator"`** (`is_active=True`).
  - Ignores client-supplied privilege claims (`app_metadata` is ignored: `_ = app_meta`).
  - Route guards: `require_admin` (`admin` — user/role administration, threshold configuration, and approval decisions), `require_production_manager_or_admin` (`admin`, `production_manager`), and `require_audit_reader` (`admin`, `production_manager`).

### 2.3 Core Domain Services & Utilities

| Module | Design Responsibility | Key Implemented Rules / Formulas |
| --- | --- | --- |
| `validation_service.py` | Header canonicalization, Two-Tier row evaluation, scoped thresholds | **Tier 1:** `.csv`/`.xls`/`.xlsx`, `<= 20 MB`, 8 mandatory headers (with `HEADER_ALIAS_MAP`), `YYYY-MM-DD`, non-empty fields, valid stage/shift, numeric types, `0 <= downtime_mins <= 480`.<br>**Tier 2:** `output >= 0`, `input >= 0`, `target > 0`, unique `(log_date, machine_id, shift_name, stage_name)`, `output <= input` (`INCONSISTENT_WASTAGE`).<br>**Non-blocking Warnings:** Missing `Ne` in `yarn_count`, Achievement `> 150%`.<br>**Scoped Rules:** `resolve_effective_thresholds()` checks `"{stage}||{shift}||{machine}"` first, then global/stage defaults. |
| `kpi_service.py` | Vectorized Pandas/NumPy KPI & breakdown calculations | Safe ratio-of-sums:<br>`Achievement % = (SUM(output) / SUM(target)) * 100`<br>`Net Wastage = SUM(input) - SUM(output)`<br>`Wastage % = (Net Wastage / SUM(input)) * 100`<br>`Yield % = (SUM(output) / SUM(input)) * 100`<br>Zero/non-positive denominators return `None` (`0.0` in Pydantic floats; UI shows `No Data Available`). |
| `dataset_scope.py` | Single Active Dataset Isolation | `resolve_dataset_scope(db, batch_id)`: defaults to single `is_active_scope=True` KPI-eligible batch (`"active"`), or `"all"` (`batch_id="ALL"`), `"specific"` (`batch_id=<id>`), or `"none"` (`__NONE__` / no active batch). Always excludes `BATCH-TEST-*` unless sandbox requested. |
| `report_service.py` | Dynamic report aggregation & CSV/XLSX/PDF rendering | 10 report types (`production`, `machine_performance`, `shift_performance`, `wastage_analysis`, `efficiency`, `downtime`, `target_vs_actual`, `validation`, `exception_analytics`, `audit_tracker`). Pure-Python `_BlueWhitePdfDocument` generates `%PDF-1.4` (`MediaBox [0 0 792 612]` US Letter Landscape) with zero external system binary dependencies. |
| `upload_storage.py` & `production_service.py` | File archiving & exception recomputation | Untouched raw uploads saved to `database/uploads/{batch_id}__{safe_name}`; `production_service.py` recomputes valid record exceptions (`PRF-01/02`, `WST-01/02`, `DWN-01/02`) and tracks `downtime_mins` directly on `production_records`. |

---

## Part 3 — Database Design & Setup

### 3.1 Connection, Driver & Pooling (`backend/app/core/config.py` & `supabase_client.py`)
- **Engine:** Supabase PostgreSQL 15+ accessed via SQLAlchemy `>=2.0.0` and Psycopg 3 (`postgresql+psycopg://...`).
- **URL Normalization (`normalize_database_url`):** Accepts `postgres://`, `postgresql://`, `postgresql+psycopg://`, libpq key-value strings, or discrete `DB_HOST`/`DB_PORT`/`DB_NAME`/`DB_USER`/`DB_PASSWORD` variables; strips accidental `,hostname` pooler username suffixes; enforces `sslmode=require` on remote hosts; and **raises `ValueError` on `sqlite`**.
- **PgBouncer Compatibility:** Sets `connect_args["prepare_threshold"] = None` whenever `pooler.supabase.com` is detected or `DB_DISABLE_PREPARED_STATEMENTS=true`, avoiding prepared-statement collisions across pooled connections.

### 3.2 Schema & Migration Design (`alembic/` & `backend/app/models/*.py`)
- **9 Active ORM & DDL Entities (164 Columns, 13 Indexes):**
  Active ORM models and `database/supabase_schema.sql` cover `users`, `threshold_rules`, `import_batches`, `production_records`, `validation_quarantine_log`, `performance_exceptions`, `threshold_approval_requests`, `app_notifications`, and `system_audit_logs`.
- **Alembic Migration Chain (`0001_initial_migration` -> `0002_reconcile_roles` -> `0003_drop_maintenance_table`):** Encapsulates the PostgreSQL DDL, 13 active indexes, Supabase Auth mapping, scoped threshold rules, notification settings, `chk_users_role_allowed`, and reversible cleanup of the unused `maintenance_incidents` table.
- **Zero DDL Foreign Keys (Design Nuance):** No `FOREIGN KEY` constraints are declared in SQLAlchemy models, Alembic migrations, or `database/supabase_schema.sql`. Logical associations (`import_batch_id`, `record_id`, `user_id`, `parent_batch_id`, `related_batch_id`) are managed and cascade-cleaned at the application service layer (`delete_dataset_batch`, etc.), while append-only `system_audit_logs` records remain strictly immutable (`related_batch_id` is preserved intact without `UPDATE` on batch deletion so PostgreSQL immutability triggers never conflict).
- **Row-Level Security (RLS) Status:** PostgreSQL RLS policies are **not** defined in Alembic or `database/supabase_schema.sql`; all multi-role data access control is enforced by the FastAPI RBAC tier rather than direct browser PostgREST queries.
- **Audit Immutability:** FastAPI rejects `PUT`/`PATCH`/`DELETE /api/audit-events/{id}` with `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED`; `database/supabase_schema.sql` additionally provides an optional `plpgsql` trigger (`trg_prevent_mutation_system_audit_logs`) for SQL-layer enforcement.

For the complete column-level schema and Mermaid ER diagram, see [DATABASE_TECHNICAL_DOCUMENTATION.md](../DATABASE_TECHNICAL_DOCUMENTATION.md).

---

## Part 4 — Full-Stack Integration

### 4.1 Request & Response Flow
1. **Authentication:** Browser signs in via `@supabase/supabase-js` -> acquires JWT -> `apiFetch()` attaches `Authorization: Bearer <jwt>` -> `POST /api/auth/sync` verifies JWT via JWKS/HS256, loads/provisions `DBUser`, updates `last_login_at`, logs `USER_LOGIN`, and returns `permissions`.
2. **Synchronized Scope Context:** Frontend stores `activeBatchId` and builds `?batch_id=...` (or `?batch_id=__NONE__` when cleared) across Dashboard, Analysis, Machine Comparison, Exceptions, and Reports so every tab reflects the identical active dataset and date filter.
3. **Upload-to-KPI Gate:**
   - Step 1 (`POST /api/upload-file/stage`) saves raw bytes to `database/uploads/`, parses headers, and returns a 5-row preview (`status="uploaded"`).
   - Step 2 (`POST /api/upload`) validates rows against active/scoped rules. Clean batches become `"validated"` (`is_active_scope=True`); defective batches enter `"validation_required"`, quarantining failing rows (`is_valid=False`) into `validation_quarantine_log` and blocking KPI release until repaired or soft-deleted in **Validation Lab** and explicitly released (`POST /api/validation/release-kpi`).
4. **Cross-Module Propagation:** Releasing KPIs or saving rules (`PUT /api/rules`) synchronously recalculates `performance_exceptions`, dispatches `app_notifications` alerts (subject to `notification_settings_json` toggles), and writes delta audit events to `system_audit_logs`.
