# Security, Authentication & Access Control (`SECURITY_AND_ACCESS_CONTROL.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Security Baseline:** Supabase Auth JWT (`ES256`/`RS256` JWKS & optional `HS256`) + Strict Two-Role PostgreSQL RBAC (`admin`, `production_manager`) + Manual Admin Authorization (Zero Auto-Provisioning) + Zero IP Tracking + Formula-Safe Spreadsheet Exports

---

## 1. Authentication Architecture (Supabase Auth + FastAPI JWT Verification)

Authentication splits cleanly between the React SPA client and the Python FastAPI resource server:

1. **Identity & Credential Store (Supabase Auth):**
   - `frontend/src/utils/supabaseClient.ts` initializes `@supabase/supabase-js` strictly with the public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The Supabase `service_role` key is **never** configured in frontend code or `.env` templates.
   - Users sign in via `LoginPage.tsx` (`signInWithPassword`), receive short-lived signed JWT `access_token` + `refresh_token`, and support email password reset flows detected via URL query/hash `type=recovery`.
   - **Remember-Me Dual Storage Control:** Unchecking Remember Me marks `sessionStorage['eurobangla-session-alive']`; on browser cold restarts where that session flag is absent, `shouldClearEphemeralSessionOnBoot()` clears any leftover token cleanly before mounting protected views.
2. **Cryptographic JWT Verification (`backend/app/core/security.py`):**
   - `frontend/src/utils/api.ts:apiFetch()` injects `Authorization: Bearer <access_token>` on all protected requests.
   - `verify_supabase_jwt()` enforces three-segment JWT syntax and verifies header `alg`:
     - **Asymmetric (`ES256` / `RS256`):** Downloads public keys from `{SUPABASE_URL}/auth/v1/.well-known/jwks.json` using thread-safe `300s` TTL caching (`_JWKS_CACHE`), automatically forcing a single refresh if a rotated `kid` appears and falling back gracefully to stale cached keys during transient JWKS outages.
     - **Symmetric (`HS256`, optional):** Verifies against server-only `SUPABASE_JWT_SECRET` when legacy HMAC tokens are enabled.
     - **Rejected Tokens:** Unsigned `alg: none`, unsupported algorithms, missing `sub`, expired `exp`, mismatched `iss`/`aud`, or non-`authenticated` JWT role claims (such as anon/service keys) are unconditionally rejected (`None` -> `HTTP 401`).

---

## 2. Database-Authoritative Two-Role RBAC Matrix (`backend/app/core/dependencies.py`)

FastAPI **never** trusts browser role flags, client headers, or client-editable `user_metadata` for permissions. Every protected request resolves the verified JWT `sub` UUID against PostgreSQL (`users` table, constrained by `chk_users_role_allowed`: `role IN ('admin', 'production_manager')`):

- Existing authorized users match on `users.supabase_user_id == sub`.
- First-time logins match ONLY pre-authorized Admin-created PostgreSQL rows with matching verified email and empty `supabase_user_id`, never overwriting accounts already bound to a different UUID.
- **Strictly Zero Auto-Provisioning:** Unrecognized authenticated Supabase users are rejected immediately with **`HTTP 403 Forbidden`** (never auto-created). Only an **Admin** can authorize or revoke users via `/api/users`.
- Deactivated users (`is_active = False`) or rows carrying any non-approved role are denied authentication (**`HTTP 403 Forbidden`**).

| Capability / Endpoint Group | `admin` | `production_manager` | FastAPI Dependency Guard |
| :--- | :---: | :---: | :--- |
| Public Healthcheck (`GET /api/health`) | Allowed | Allowed | Public (unauthenticated) |
| Session Introspection (`GET /api/auth/session`) | Allowed | Allowed | `get_optional_current_user` |
| Profile, Sync & Logout (`GET /api/auth/me`, `POST /api/auth/sync`, `logout`) | Allowed | Allowed | `get_current_user` *(requires active authorized user in `admin` or `production_manager`)* |
| Read KPIs, Records, Import History, Rules, Machines, Exceptions, Validation Errors, Notifications | Allowed | Allowed | `get_current_user` |
| Upload, Stage, Activate, Deactivate & Delete Datasets | Allowed | Allowed | `get_current_user` / `require_production_manager_or_admin` |
| Quarantine Remediation (`Edit`, Soft `Delete`, `Revalidate`, `Release to KPI`) | Allowed | Allowed | `require_production_manager_or_admin` |
| Clean CSV/XLSX Validation Exports, Preview & Download Reports (`PDF`/`XLSX`/`CSV`) | Allowed | Allowed | `get_current_user` / `require_production_manager_or_admin` / `require_audit_reader` |
| Read `GET /api/audit-events` & `audit_tracker` Reports | Allowed | Allowed | `require_audit_reader` |
| Exception Triage (`PATCH`/`PUT /api/exceptions/{id}`, `bulk-status`), Acknowledge Alerts & Alert Settings | Allowed | Allowed | `require_production_manager_or_admin` |
| Submit Threshold Modification Request (`POST /api/threshold-requests`) | Allowed | Allowed | `require_production_manager_or_admin` |
| Direct Threshold Rules Save/Reset (`PUT /api/rules`) & Approve/Reject Requests (`PATCH`/`PUT /api/threshold-requests/{id}`) | Allowed | **403** | `require_admin` |
| Admin User & Role Management (`GET/POST /api/users`, `PATCH/PUT/DELETE /api/users/{id}`) | Allowed | **403** | `require_admin` |
| Mutate or Delete Audit Logs (`PUT`/`PATCH`/`DELETE /api/audit-events/{id}`) | **403** | **403** | Explicit `AUDIT_IMMUTABILITY_ENFORCED` |

---

## 3. Supabase PostgreSQL Boundary (SSL, PgBouncer & No-RLS Architecture)

- **Exclusive Supabase PostgreSQL Mandate:** `backend/app/core/config.py:require_database_url()` and `normalize_database_url()` enforce `postgresql+psycopg://...` connections targeting Supabase PostgreSQL (`ValueError`/`RuntimeError` on unsupported schemes or missing credentials).
- **Transport Encryption & Pooler Stability (`backend/app/database/supabase_client.py`):** Remote PostgreSQL hosts enforce SSL (`sslmode=require`), connection health checks (`pool_pre_ping=True`, `pool_recycle=300`), and `prepare_threshold=None` on Supabase Pooler URLs (`pooler.supabase.com`) to eliminate PgBouncer prepared-statement collisions.
- **No-RLS Boundary:** PostgreSQL Row-Level Security (RLS) is **not** enabled because the SPA never issues direct PostgREST/Supabase table queries; FastAPI acts as the sole database client and RBAC gatekeeper. Consequently, browser code must never introduce direct `supabase.from(...)` table queries unless RLS policies are authored and enabled first.

---

## 4. Zero IP Address Privacy Policy

By explicit system mandate, the platform does **not** inspect, collect, store, serialize, export, or render client IP addresses anywhere in FastAPI middleware/dependencies, PostgreSQL (`system_audit_logs`), CSV/XLSX/PDF exports, or the React frontend.

---

## 5. Immutable Audit Logging & Optional Database Defense-in-Depth

- **API Layer (`backend/app/api/audit.py`):** `PUT`, `PATCH`, and `DELETE` requests targeting `/api/audit-events/{id}` unconditionally raise `HTTP 403 Forbidden` (`AUDIT_IMMUTABILITY_ENFORCED`), verified in `backend/tests/test_api.py`.
- **Optional PostgreSQL Layer (`database/supabase_schema.sql`):** Defines `prevent_audit_log_mutation()` and trigger `trg_prevent_mutation_system_audit_logs` (`BEFORE UPDATE OR DELETE ON system_audit_logs`) to block even manual SQL mutations when installed via Supabase SQL Editor (kept intentionally outside Alembic migrations).

---

## 6. Input Validation, File Upload & Export Security

- **Upload Hardening (`upload_storage.py`, `spreadsheet_parser.py`):** Restricts extensions to `.csv`, `.xls`, `.xlsx`, caps reads at `20 MB` (`MAX_UPLOAD_SIZE_BYTES`), sanitizes saved filenames (`sanitize_download_filename`), enforces strict type/bounds checks in `validation_service.py`, and rejects invalid date ranges (`start_date > end_date`).
- **Spreadsheet Formula Neutralization (`sanitize_spreadsheet_cell()`):** Prefixes leading `=`, `+`, `-`, `@`, `\t`, or `\r` characters with a safe leading apostrophe across all CSV and `.xlsx` validation/report exports to prevent Excel/LibreOffice DDE/formula execution attacks.
- **Safe Error Handling (`backend/app/main.py`):** Intercepts `SQLAlchemyError` (`503`) and unexpected exceptions (`500`) to log server-side diagnostics while returning generic JSON messages free of database hostnames, SQL queries, or stack traces.
- **CORS Policy:** Restricts cross-origin credentialed requests via explicit `CORS_ORIGINS` and optional `CORS_ORIGIN_REGEX` (`^https://.*\.vercel\.app$` in `render.yaml`).

---

## 7. Environment Variable Governance (`.env.example` & `render.yaml`)

- Secrets (`DATABASE_URL`, `DB_PASSWORD`, `SUPABASE_JWT_SECRET`) live strictly on backend runtime environments and untracked `.env` files (`git check-ignore -v .env backend/.env`).
- Only `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` (public anon key) are exposed to Vite bundles.
- No demo seed flags, hardcoded demo credentials, or password-storage payloads exist anywhere in runtime configuration.

---

## 8. Implemented Controls vs. Recommended Hardening

| Category | Currently Implemented in Codebase | Recommended Hardening for Production |
| :--- | :--- | :--- |
| **Auth & Two-Role RBAC** | Supabase JWKS/HS256 verification + strict 2-role DB RBAC (`admin`, `production_manager`) + zero auto-provisioning + Admin `/api/users` governance | Configure email verification & strict MFA/password complexity in Supabase Auth dashboard. |
| **CORS Policy** | Explicit `CORS_ORIGINS` + optional preview regex | Lock `CORS_ORIGINS` strictly to production Vercel custom domain rather than wildcard preview regex if preview deployments should be excluded. |
| **Audit Integrity** | HTTP `403` immutability gate on `/api/audit-events/{id}` (no IP collection) | Execute section 11 of `database/supabase_schema.sql` in Supabase SQL Editor if DB-admin trigger enforcement is required. |
| **Raw Upload Storage** | Safe local archival in `database/uploads/` (`20 MB` limit, sanitized names) | Migrate binary upload storage to private Supabase Storage / S3 buckets for container restart persistence. |
| **Client Dependencies** | `xlsx@0.18.5` restricted solely to outbound trend workbook generation | Replace client-side `xlsx` trend export with backend `openpyxl` endpoint if strict SCA zero-advisory scanning is mandated. |
