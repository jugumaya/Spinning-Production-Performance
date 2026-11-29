# Authorization & Security Architecture (`AUTHORIZATION_SECURITY.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Primary Source Files:** `backend/app/core/security.py` · `backend/app/core/dependencies.py` · `backend/app/core/config.py` · `backend/app/api/audit.py` · `frontend/src/utils/supabaseClient.ts` · `frontend/src/utils/api.ts`

---

## 1. Defense-in-Depth Security Controls

### 1.1 Cryptographic JWT Verification (`backend/app/core/security.py`)
Every protected FastAPI endpoint requires `Authorization: Bearer <supabase_access_token>`. `verify_supabase_token()` enforces:
1. **Header Inspection:** Extracts JWT `alg` and `kid` prior to decoding.
2. **Asymmetric JWKS Verification (`ES256` / `RS256`):** Fetches public keys from `{SUPABASE_URL}/auth/v1/.well-known/jwks.json`, cached in memory for `SUPABASE_JWKS_CACHE_TTL_SECONDS` (`300s` default) protected by a `threading.Lock`. If an unknown `kid` arrives, JWKS refreshes **once** automatically to support zero-downtime key rotation.
3. **Symmetric Fallback (`HS256`):** Supported only when `SUPABASE_JWT_SECRET` is explicitly configured for legacy projects.
4. **Audience & Role Enforcement:** Validates `aud = SUPABASE_JWT_AUDIENCE` (`"authenticated"`), expiration (`exp`), and explicitly rejects any token whose `role != "authenticated"`—blocking Supabase `anon` keys from accessing protected REST endpoints (`HTTP 401`).

### 1.2 Authoritative PostgreSQL RBAC (`backend/app/core/dependencies.py`)
Frontend component hiding (`App.tsx`) is strictly UX convenience; server authorization is enforced independently on every request:
1. `get_current_user()` receives the verified JWT payload (`sub`, `email`, `app_metadata`) and explicitly discards client-controllable `app_metadata` (`_ = app_meta`) to prevent privilege spoofing.
2. Queries PostgreSQL `users` by `supabase_user_id == sub`, falling back to `func.lower(email)` to auto-link pre-seeded staff accounts on first login.
3. Any brand-new valid Supabase Auth email absent from `users` is auto-provisioned strictly with **`role = "operator"`** and `is_active = True`.
4. Inactive accounts (`is_active == False`) are immediately blocked with **`HTTP 403`**.

### 1.3 Endpoint RBAC Permissions Matrix

| Dependency Guard | Allowed Roles | Protected Capabilities |
| :--- | :--- | :--- |
| Public (No Dependency) | Everyone | `GET /api/health`, `GET /api/auth/session` (returns `authenticated: false` if anonymous) |
| `get_current_user` (`Any Auth`) | `admin`, `production_manager`, `operator` | Auth sync/me/logout, `/api/summary`, `/api/records`, `/api/imports*` reads & two-step staging (`POST /api/upload-file/stage` & `staged_batch_id` `/api/upload`), `/api/exceptions` read, `/api/maintenance` read, `/api/rules` & `/api/rules/machines` read, `/api/notifications` read & read-status toggles, `/api/reports/preview/*` (except `audit_tracker`), clean CSV/XLSX downloads |
| `require_production_manager_or_admin` (`Operational Governance`) | `admin`, `production_manager` | Direct un-staged `/api/upload`, `/api/upload-file`, `DELETE /api/imports/{id}`, `PUT /api/records/edit`, `DELETE /api/records/by-index/{row_index}`, `/api/validation/resolve-issue`, `/api/validation/revalidate`, `/api/validation/release-kpi`, `POST /api/threshold-requests`, `PATCH/PUT /api/exceptions/{id}`, `POST /api/exceptions/bulk-status`, `POST/PATCH/PUT/DELETE /api/maintenance*`, `PATCH/PUT /api/notifications/{id}/acknowledge`, `POST /api/auth/simulate-failure`, `GET /api/reports/export/*` |
| `require_admin` (`Administration`) | `admin` | `PUT /api/rules`, `PATCH/PUT /api/threshold-requests/{id}`, `PUT /api/notifications/settings`, system & user administration |
| `require_audit_reader` (`Audit & Reporting`) | `admin`, `production_manager` | `GET /api/audit-events`, `GET /api/reports/preview/audit_tracker`, `GET /api/reports/export/audit_tracker` |

---

## 2. Audit Immutability & Tamper Prevention

- **FastAPI Gate (`backend/app/api/audit.py`):** `PUT`, `PATCH`, and `DELETE /api/audit-events/{event_id}` unconditionally raise **`HTTP 403`** with detail code `AUDIT_IMMUTABILITY_ENFORCED`.
- **Server-Verified Attribution:** `POST /api/audit-events` derives `user_id`, `user_name`, and `user_role` from the verified PostgreSQL user (never trusting client body claims) and extracts client IP from `x-forwarded-for`, `x-real-ip`, or socket peer (`_extract_client_ip`).
- **Database Trigger (Optional Defense-in-Depth):** `database/supabase_schema.sql` provides `prevent_audit_log_mutation()` + `trg_prevent_mutation_system_audit_logs` (`BEFORE UPDATE OR DELETE ON system_audit_logs`). Note that Alembic `0001_initial_migration` does not execute this trigger automatically; administrators may apply it in Supabase SQL Editor.

---

## 3. Data, CORS & Credential Hygiene

1. **No Secrets in Frontend:** Vite exposes only `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_API_BASE_URL`; `service_role` keys are never used or stored anywhere in the repository.
2. **PostgreSQL SSL & No SQLite:** `config.py` rejects `sqlite://` DSNs (`ValueError`) and enforces `sslmode=require` for all remote hosts.
3. **Explicit CORS Allowlist:** In `production` (`APP_ENV=production`), `backend/app/core/config.py` restricts origins strictly to `CORS_ORIGINS`, `FRONTEND_URL`, `APP_URL`, and optional `CORS_ORIGIN_REGEX` (never wildcard `*` with credentials).
4. **Ephemeral Browser Sessions:** Unchecking **Remember Me** (`supabaseClient.ts`) marks sessions as tab-ephemeral via `sessionStorage` + `shouldClearEphemeralSessionOnBoot()`, clearing cached tokens when a new browser session begins.
5. **PostgreSQL RLS Status:** Row Level Security is **not enabled** in current Alembic migrations because Supabase Data API/PostgREST is not used directly by the React client—FastAPI is the single server-side database gatekeeper.
