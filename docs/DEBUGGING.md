# Debugging & Troubleshooting Playbook (`DEBUGGING.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System

---

## 1. Backend & Database Startup Errors

| Symptom / Log | Root Cause | Diagnostic & Fix |
| :--- | :--- | :--- |
| `RuntimeError: Supabase PostgreSQL is not configured` | Missing `.env` or `[YOUR-SUPABASE-DB-PASSWORD]` placeholder left unedited | Copy `.env.example` to `.env`, set real `DATABASE_URL` password, verify with `settings.require_database_url()`. |
| `ValueError: SQLite is not supported` | `DATABASE_URL` starts with `sqlite://` | Replace with valid `postgresql+psycopg://` Supabase PostgreSQL URI. |
| `DuplicatePreparedStatement` (PgBouncer / pooler `6543` or `5432`) | Psycopg 3 server-side prepared statements reused across pooled connections | Verify `pooler.supabase.com` is in `DATABASE_URL` or set `DB_DISABLE_PREPARED_STATEMENTS=true` (`supabase_client.py` forces `prepare_threshold=None`). |
| `connection requires SSL` / `SSL SYSCALL error` | Non-local host queried without TLS | Ensure `?sslmode=require` is preserved (`config.py` injects it automatically for remote hosts). |
| `UndefinedColumn` on `selected_scope_json` or `notification_settings_json` | Database schema behind Alembic `head` (`0001_initial_migration`) | Run `alembic current` then `alembic upgrade head` (or `alembic stamp 0001_initial_migration` on an existing verified schema after running compatibility checks). |

---

## 2. Authentication & RBAC Failures (`401` / `403`)

| Symptom | Root Cause | Fix |
| :--- | :--- | :--- |
| `HTTP 401` on all API calls | Missing/expired Bearer token, `SUPABASE_URL` mismatch with `VITE_SUPABASE_URL`, or Supabase `anon` token sent directly | Confirm both URLs match the same Supabase project; check `SUPABASE_JWT_AUDIENCE="authenticated"`; if project uses legacy `HS256`, set `SUPABASE_JWT_SECRET`. |
| `HTTP 403` on Validation Lab edits, Rules save, or Exports | Authenticated user has `role="operator"` in PostgreSQL `users` table (or `is_active=false`) | Inspect `SELECT id, email, role, is_active FROM users;` in Supabase SQL Editor and update role if authorized. |
| `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED` | Client attempted `PUT`/`PATCH`/`DELETE /api/audit-events/{id}` | Expected behavior—audit rows are strictly append-only. |
| Password recovery email opens wrong domain or blank state | Redirect origin missing in Supabase Auth settings | Add `http://localhost:3000`, `http://127.0.0.1:3000`, and Vercel URL under **Supabase Auth -> URL Configuration -> Redirect URLs**. |

---

## 3. Data Import, Validation Lab & KPI Scope Issues

| Symptom | Root Cause | Fix |
| :--- | :--- | :--- |
| Uploaded file missing from Dashboard KPIs | Batch landed in `status="validation_required"` due to Tier 1/Tier 2 errors, or `is_active_scope=false` | Open **Validation Lab**, fix or soft-delete invalid cells, click **Revalidate**, then **Release to KPI Engine** (or click **Activate** in **Data Import**). |
| `HTTP 400` on `POST /api/validation/release-kpi` | Unresolved `critical` issues remain in `validation_quarantine_log` (`invalid_rows > 0`) or batch is `BATCH-TEST-*` | Resolve/soft-delete all critical rows first; QA sandbox batches cannot be released to plant KPIs. |
| Dashboard shows `"No Data Available"` | Zero active valid records in selected batch/date filter (`Sum(Target) == 0` or `Sum(Input) == 0`) | Check `ActiveDatasetBar` scope and `DateRangeFilter` bounds (`start_date <= end_date`). |
| `HTTP 404` on `/api/import/test-action` or `/api/reset-sample` | Feature flags disabled (`ENABLE_QA_IMPORT_TESTS=false`, `ENABLE_DEMO_RESET=false`) | Enable explicitly in `.env` **only** in local QA/dev environments and restart `uvicorn`. |

---

## 4. Frontend Vite, CSS & CORS Issues

| Symptom | Root Cause | Fix |
| :--- | :--- | :--- |
| CORS error from `http://localhost:3000` -> `http://127.0.0.1:8000` | `APP_ENV=production` without local origin in `CORS_ORIGINS`, or wrong `VITE_API_BASE_URL` | Set `CORS_ORIGINS` explicitly in `.env` and restart both servers. |
| VS Code underlines `@apply` / `@theme` in `frontend/src/index.css` | VS Code treating Tailwind v4 CSS with legacy CSS validator | Add `"files.associations": { "*.css": "tailwindcss" }` in VS Code `settings.json` ([VS_CODE.md](./VS_CODE.md)). |
| React error referencing stale `VITE_*` value | `.env` edited while `npm run dev` was already running | Stop Vite (`Ctrl + C`) and restart `npm run dev`. |
