# Production Deployment Guide

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Deployment Topology:** **Vercel** (Frontend Static SPA via `vercel.json`) + **Render** (Backend Python Web Service via `render.yaml`) + **Supabase** (Managed PostgreSQL 15+ & Supabase Auth).

> **Verification Status Notice**
> The deployment configurations (`vercel.json`, `render.yaml`, `backend/app/core/config.py`, `backend/app/database/supabase_client.py`) have been verified directly in the repository source code. However, **live deployment to Vercel and Render has not been executed or verified from this workspace environment**; follow the verification checklist in Section 6 carefully when deploying to live cloud targets.

---

## 1. Deployment Architecture Overview

```text
Browser Client
  │
  ├── HTTPS Static SPA Assets ───────────────▶ Vercel Edge CDN (dist/)
  │                                            (Rewrites all non-/assets routes -> /index.html)
  │
  ├── HTTPS Auth / Token Refresh ────────────▶ Supabase Auth (https://<ref>.supabase.co/auth/v1)
  │
  └── HTTPS REST JSON / Multipart Uploads ───▶ Render Python Web Service (Uvicorn + FastAPI)
                                                  │
                                                  ├── JWKS Key Fetch (ES256/RS256) ─▶ Supabase Auth
                                                  ├── SQLAlchemy + Psycopg 3 (SSL) ─▶ Supabase PostgreSQL
                                                  └── Ephemeral Upload Snapshots  ─▶ database/uploads/
```

---

## 2. Supabase Cloud Database & Auth Preparation

Before deploying the backend or frontend, configure your production Supabase project:

1. **Database Connection String (`DATABASE_URL`):**
   - Copy the **Session Pooler** (port `5432`) or **Transaction Pooler** (port `6543`) PostgreSQL URI from **Supabase Dashboard -> Connect**.
   - Format for Psycopg 3 (auto-normalized by `normalize_database_url()` in `backend/app/core/config.py`, which automatically adds `+psycopg` and `?sslmode=require` for non-local hosts):
     ```text
     postgresql+psycopg://postgres.<project-ref>:[YOUR-SUPABASE-DB-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
     ```
   - `backend/app/database/supabase_client.py` automatically detects `pooler.supabase.com` (`IS_SUPABASE_POOLER`) and sets `connect_args["prepare_threshold"] = None` alongside `pool_pre_ping=True`, `pool_recycle=300`, `pool_size=5`, and `max_overflow=10` to prevent PgBouncer `DuplicatePreparedStatement` errors.

2. **Schema & Optional Trigger Setup:**
   - Migrations run automatically at Render startup via `alembic upgrade head` in `render.yaml` (`0001_initial_migration` -> `0002_reconcile_roles` -> `0003_drop_maintenance_table`).
   - For existing production Supabase databases transitioning from the legacy 5-file migration chain (e.g., `alembic_version = '0004_notification_settings'`), first verify the baseline tables exist, stamp ONLY the baseline (`alembic stamp 0001_initial_migration`, never blindly `stamp head`), and then run `alembic upgrade head` so `0002_reconcile_roles` safely reconciles roles, constraints, notification defaults, and indexes, and `0003_drop_maintenance_table` drops only the unused `maintenance_incidents` table without altering production data.
   - *(Optional Security Hardening)* Run the `trg_prevent_mutation_system_audit_logs` trigger SQL from `database/supabase_schema.sql` in the **Supabase SQL Editor** if you want PostgreSQL itself—in addition to the FastAPI HTTP `403` route gate—to block `UPDATE`/`DELETE` statements on `system_audit_logs`.

3. **Supabase Auth URL Configuration:**
   - In **Supabase Dashboard -> Authentication -> URL Configuration**, set **Site URL** to your production Vercel URL (`https://<your-frontend>.vercel.app`) and add your Vercel domain (and any preview domains if testing) to **Redirect URLs** so password recovery emails return to `LoginPage.tsx`.

4. **Production User Provisioning:**
   - Pre-seed or update RBAC roles (`admin`, `production_manager`, `operator`) in the PostgreSQL `users` table. Remember that unrecognized Supabase Auth accounts auto-provision as `operator`.

---

## 3. Backend Deployment (Render — `render.yaml`)

The repository includes an authoritative Infrastructure-as-Code blueprint at `/render.yaml`:

```yaml
services:
  - type: web
    name: eurobangla-spinning-api
    runtime: python
    plan: free
    buildCommand: pip install -r backend/requirements.txt
    startCommand: alembic upgrade head && uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT
    healthCheckPath: /api/health
    envVars:
      - key: PYTHON_VERSION
        value: 3.11.9
      - key: APP_ENV
        value: production
      - key: ENABLE_DEMO_SEED
        value: "false"
      - key: ENABLE_DEMO_RESET
        value: "false"
      - key: ENABLE_QA_IMPORT_TESTS
        value: "false"
      - key: DATABASE_URL
        sync: false
      - key: SUPABASE_URL
        sync: false
      - key: SUPABASE_JWT_SECRET
        sync: false
      - key: CORS_ORIGINS
        sync: false
      - key: CORS_ORIGIN_REGEX
        value: ^https://.*\.vercel\.app$
```

### 3.1 Step-by-Step Render Setup

1. Connect your Git repository to **Render -> New -> Blueprint** (auto-detects `/render.yaml`) or create a **Web Service** manually using the exact `buildCommand`, `startCommand`, and `healthCheckPath` above.
2. Configure the secret/environment values (`sync: false` keys) in the **Render Dashboard -> Environment**:
   - `DATABASE_URL`: Production Supabase PostgreSQL URI with real password and `?sslmode=require`.
   - `SUPABASE_URL`: `https://<your-project-ref>.supabase.co` (backend derives `SUPABASE_JWKS_URL` and `SUPABASE_JWT_ISSUER` automatically).
   - `SUPABASE_JWT_SECRET`: Leave empty if your Supabase project uses `ES256`/`RS256` JWKS; provide only if using legacy `HS256`.
   - `CORS_ORIGINS`: Exact production Vercel origin(s), e.g., `https://eurobangla-spinning.vercel.app` (comma-separated, no trailing slash, never `*` because `allow_credentials=True`).
   - `CORS_ORIGIN_REGEX`: `^https://.*\.vercel\.app$` (or tighten to your specific Vercel project subdomain pattern before public launch).
   - Verify all production safety flags remain **`"false"`**: `ENABLE_DEMO_SEED="false"`, `ENABLE_DEMO_RESET="false"`, `ENABLE_QA_IMPORT_TESTS="false"`.
3. Trigger deploy and monitor logs for:
   - `alembic upgrade head` reaching `0003_drop_maintenance_table (head)`
   - `FastAPI startup complete (env=production, backend=Supabase PostgreSQL, ...)`
   - Health check passing on `GET /api/health` (`HTTP 200`).

### 3.2 Render Storage Caveat (Important Operational Limitation)

Original untouched uploaded files are stored on the backend container filesystem at `database/uploads/{batch_id}__{safe_name}` (`backend/app/utils/upload_storage.py`). On Render's `free` plan (or stateless container restarts/redeploys), **local container disk is ephemeral**:
- Database rows in PostgreSQL (`production_records`, `import_batches`, `raw_record_json`, `validation_quarantine_log`) **persist permanently** across restarts.
- However, `GET /api/imports/{batch_id}/original-file` and `GET /api/imports/{batch_id}/staged-data` (for un-validated `"uploaded"` batches) read from `database/uploads/` and will return `404` if the container restarts after upload.
- **Mitigation if strict raw-file retention is required in production:** Attach a **Render Persistent Disk** mounted to `database/uploads`, or migrate `_save_original_upload_file` / `_find_original_upload_file` to **Supabase Storage** (see [ARCHITECTURE.md](./ARCHITECTURE.md) Section 7).

---

## 4. Frontend Deployment (Vercel — `vercel.json`)

The repository configures Vercel at `/vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "vite",
  "buildCommand": "npm run build",
  "outputDirectory": "dist",
  "rewrites": [
    {
      "source": "/((?!assets/).*)",
      "destination": "/index.html"
    }
  ]
}
```

### 4.1 Step-by-Step Vercel Setup

1. Import the repository into **Vercel -> Add New Project**. Vercel reads `framework: "vite"`, `buildCommand: "npm run build"`, and `outputDirectory: "dist"` from `vercel.json`.
2. Add the required **Environment Variables** in **Vercel -> Project Settings -> Environment Variables** (available at build time for Vite):
   - `VITE_API_BASE_URL`: Full HTTPS URL of your Render FastAPI service (e.g., `https://eurobangla-spinning-api.onrender.com` — **no trailing slash**).
   - `VITE_SUPABASE_URL`: `https://<your-project-ref>.supabase.co`.
   - `VITE_SUPABASE_ANON_KEY`: Your Supabase **public anon key** (never `service_role`).
   - Do **not** set `VITE_ENABLE_QA_IMPORT_TESTS="true"` in production.
3. Deploy the project. Notice `frontend/src/utils/api.ts` appends paths cleanly onto `VITE_API_BASE_URL` and omits `/api` relative fallbacks once `VITE_API_BASE_URL` is configured.
4. Once Vercel assigns your production domain, confirm that exact origin is included in Render's `CORS_ORIGINS` and Supabase Auth's **Site URL / Redirect URLs**.

---

## 5. Production Environment Variable Checklist

| Variable | Platform | Required | Production Value / Rule |
| --- | --- | --- | --- |
| `APP_ENV` | Render | Yes | `"production"` (disables localhost dev CORS defaults) |
| `DATABASE_URL` | Render | Yes | `postgresql+psycopg://...pooler.supabase.com:5432/postgres?sslmode=require` |
| `SUPABASE_URL` | Render | Yes | `https://<project-ref>.supabase.co` |
| `SUPABASE_JWT_AUDIENCE` | Render | Yes | `"authenticated"` |
| `SUPABASE_JWT_SECRET` | Render | Conditional | Empty for JWKS (`ES256`/`RS256`); secret value only for legacy `HS256` |
| `CORS_ORIGINS` | Render | Yes | Exact production Vercel URL(s), comma-separated |
| `CORS_ORIGIN_REGEX` | Render | Optional | `^https://.*\.vercel\.app$` (for Vercel preview deployments) |
| `ENABLE_DEMO_SEED` | Render | Yes | `"false"` |
| `ENABLE_DEMO_RESET` | Render | Yes | `"false"` |
| `ENABLE_QA_IMPORT_TESTS` | Render | Yes | `"false"` |
| `VITE_API_BASE_URL` | Vercel | Yes | `https://<render-service>.onrender.com` |
| `VITE_SUPABASE_URL` | Vercel | Yes | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Vercel | Yes | Supabase public `anon` key only |

---

## 6. Post-Deployment Verification Checklist

Run these checks immediately after Render and Vercel complete their initial deployment:

1. **Backend Health (`GET /api/health`):**
   ```bash
   curl -fsS https://<your-render-service>.onrender.com/api/health
   ```
   Confirm `"status": "healthy"`, `"is_postgres": true`, and `"zero_erp_mutation": true`.
2. **Auth Boundary (`GET /api/auth/me` without token):**
   Confirm `HTTP 401 Unauthorized` (never `200` or `500`).
3. **CORS Preflight Check:**
   Verify browser login at `https://<your-vercel-app>.vercel.app` executes `POST /api/auth/sync` with `HTTP 200` and zero CORS console errors.
4. **Empty Initial Production State Check:**
   With `ENABLE_DEMO_SEED="false"`, verify Dashboard opens cleanly with an empty dataset context rather than fabricated demo KPIs.
5. **Cold Start Note (Render Free Plan):**
   Render `free` tier services spin down after inactivity; the first API call after idle sleep may take 30–60 seconds while Uvicorn boots. Consider upgrading to an always-on Render plan for live shift floor operations.

---

## 7. Common Production Deployment Issues

| Issue | Probable Cause | Fix |
| --- | --- | --- |
| Browser shows `CORS policy: No 'Access-Control-Allow-Origin'` | Vercel URL missing from `CORS_ORIGINS` / `CORS_ORIGIN_REGEX`, or `APP_ENV=production` removed localhost origin. | Add exact `https://...` frontend origin (no trailing slash) to Render `CORS_ORIGINS` and redeploy. |
| Frontend requests hit Vercel domain `/api/...` (404 HTML) | `VITE_API_BASE_URL` was missing when Vercel ran `npm run build`. | Set `VITE_API_BASE_URL` in Vercel Env Vars and trigger a fresh **Redeploy** (Vite bakes `VITE_*` at build time). |
| Render startup fails with `Can't locate revision identified by '0004_notification_settings'` | Live Supabase `alembic_version` still references the pre-consolidation revision ID from the old 5-file chain. | Verify the baseline tables exist in Supabase SQL Editor, update `alembic_version` to `'0001_initial_migration'` (or run `alembic stamp 0001_initial_migration` locally), and redeploy Render so `alembic upgrade head` executes `0002_reconcile_roles` and `0003_drop_maintenance_table` safely. |
| Render startup fails on `alembic upgrade head` | Bad `DATABASE_URL`, missing `?sslmode=require`, or wrong PgBouncer username format (`postgres.<ref>`). | Verify pooler DSN format in Supabase Connect panel and test connection. |
| `401` immediately after signing in | `SUPABASE_URL` mismatch between Render and Vercel, or `SUPABASE_JWT_SECRET` required for HS256 project. | Ensure `SUPABASE_URL` == `VITE_SUPABASE_URL` and configure `SUPABASE_JWT_SECRET` if JWT header `alg` is `HS256`. |
| Original uploaded CSV/XLSX returns `404` after restart | Render free ephemeral filesystem wiped `database/uploads/` on container restart. | Mount a Render Persistent Disk to `database/uploads` or move raw file archiving to object storage. |
