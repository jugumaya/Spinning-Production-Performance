# Installation, Environment & Deployment Guide (`DEPLOYMENT_GUIDE.md`)

**Production Topology:**
- **Frontend SPA:** Vercel Static Vite Hosting (`vercel.json` -> `npm run build` -> `dist/`)
- **Backend API:** Render Web Service (`render.yaml` -> `alembic upgrade head && uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT`)
- **Database & Auth:** Managed Supabase PostgreSQL `15+` (PgBouncer Pooler / SSL) + Supabase GoTrue Auth

*(For full PowerShell/Bash CLI snippets, see [`COMMANDS.md`](../COMMANDS.md).)*

---

## 1. Prerequisites

- **Node.js 20 LTS+** and **npm**
- **Python 3.11+** (`3.11.9` configured in `render.yaml`; tested through `3.14.x`)
- **Git**
- **Supabase Project** providing a PostgreSQL `15+` URI (`pooler.supabase.com:5432` or `6543` with `sslmode=require`), Project URL (`https://<project-ref>.supabase.co`), and public **anon key**.

---

## 2. Environment Configuration (`.env.example` & `backend/.env.example`)

`backend/app/core/config.py` resolves variables in order: OS environment -> root `.env` -> `backend/.env`. Vite reads `VITE_*` variables strictly from root `.env`. Keep real credentials strictly out of Git.

| Variable | Scope | Purpose & Format |
| :--- | :--- | :--- |
| `APP_ENV` | Backend | `development` locally or `production` in cloud deployments |
| `FASTAPI_HOST` / `FASTAPI_PORT` | Backend | Local binding (`127.0.0.1` / `8000`; Render injects `$PORT`) |
| `DATABASE_URL` | Backend / Alembic (Secret) | `postgresql+psycopg://postgres.<ref>:<password>@<host>:5432/postgres?sslmode=require` (or leave unset and define `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`) |
| `SUPABASE_URL` | Backend | Project base URL (`https://<ref>.supabase.co`) for JWKS & issuer verification |
| `SUPABASE_JWT_SECRET` | Backend (Secret) | Optional legacy HS256 secret (leave blank when using asymmetric JWKS) |
| `SUPABASE_JWT_AUDIENCE` | Backend | Default `authenticated` |
| `CORS_ORIGINS` | Backend | Comma-separated allowed origins (e.g., `http://localhost:3000` locally or production Vercel URL) |
| `CORS_ORIGIN_REGEX` | Backend | Optional regex (`""` locally; `^https://.*\.vercel\.app$` in `render.yaml`) |
| `VITE_API_BASE_URL` | Frontend (Public) | FastAPI URL (`http://127.0.0.1:8000` locally or Render public URL) |
| `VITE_SUPABASE_URL` | Frontend (Public) | Same Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Frontend (Public) | Public Supabase `anon` key only (never place `service_role` in frontend) |

---

## 3. Local Installation & Database Initialization

1. **Copy Environment Templates:**
   ```bash
   cp .env.example .env
   cp backend/.env.example backend/.env
   ```
2. **Install Frontend & Python Dependencies:**
   ```bash
   npm install
   python3 -m venv .venv
   source .venv/bin/activate   # PowerShell: .\.venv\Scripts\Activate.ps1
   pip install -r backend/requirements.txt
   ```
3. **Apply Single Consolidated Schema (`alembic/versions/0001_initial_migration.py`):**
   ```bash
   alembic heads          # Confirm single head: 0001_initial_migration (head)
   alembic upgrade head   # Creates 9 tables, 163 columns, 13 indexes, chk_users_role_allowed
   ```
   *(On an existing populated database that already matches the final schema, reconcile tracking safely with `alembic stamp 0001_initial_migration` rather than dropping tables. Never run `alembic downgrade base` on live databases.)*
   - *(Optional)* Execute `database/seed_data.sql` or Section 11 (`trg_prevent_mutation_system_audit_logs`) of `database/supabase_schema.sql` in the Supabase SQL Editor.
4. **Provision First Admin Account:** Create an email/password account inside **Supabase Auth -> Users**, then insert a matching row in PostgreSQL `users` with `role = 'admin'` and `is_active = true`. On first sign-in via `LoginPage.tsx`, `POST /api/auth/sync` binds `supabase_user_id` cleanly. Subsequent users are authorized directly inside the Admin UI (`Audit Tracker -> User & Role Governance`).
5. **Start Backend & Frontend Simultaneously:**
   ```bash
   uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
   npm run dev   # Port 3000
   ```

---

## 4. Cloud Deployment Architecture (`vercel.json` & `render.yaml`)

- **Backend Deployment (Render.com — `render.yaml`):**
  - `PYTHON_VERSION=3.11.9`, `APP_ENV=production`
  - Build command: `pip install -r backend/requirements.txt`
  - Start command: `alembic upgrade head && uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT`
  - Health probe: `GET /api/health`
  - Configure `DATABASE_URL`, `SUPABASE_URL`, `CORS_ORIGINS`, and `CORS_ORIGIN_REGEX` in Render dashboard secrets.
- **Frontend Deployment (Vercel — `vercel.json`):**
  - Framework: `vite` | Build: `npm run build` | Output: `dist/`
  - SPA fallback rewrite routes non-asset paths `/((?!assets/).*)` -> `/index.html`.
  - Set `VITE_API_BASE_URL` (pointing to Render backend), `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.
- **Database Configuration (Supabase Cloud):**
  - Connect via Session/Transaction Pooler (`sslmode=require`). `backend/app/database/supabase_client.py` applies `prepare_threshold=None` automatically when `pooler.supabase.com` is detected.

---

## 5. Troubleshooting Reference

| Symptom | Cause | Resolution |
| :--- | :--- | :--- |
| `Activate.ps1 cannot be loaded` | Restricted Windows PowerShell execution policy | Run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` and reactivate `.venv`. |
| `ModuleNotFoundError: fastapi` / `psycopg` | `.venv` inactive or Python packages missing | Activate `.venv` and run `pip install -r backend/requirements.txt`. |
| `DuplicatePreparedStatement` | PgBouncer transaction pooler conflict | Ensure `pooler.supabase.com` is targeted so `supabase_client.py` sets `prepare_threshold=None`. |
| `password authentication failed` | Placeholder or wrong DB password in `.env` | Set real DB password in `.env` `DATABASE_URL` with `?sslmode=require`. |
| `HTTP 401 Invalid token` | `SUPABASE_URL` or audience mismatch | Match `SUPABASE_URL` to your Supabase project (`https://<ref>.supabase.co`) and confirm `SUPABASE_JWT_AUDIENCE="authenticated"`. |
| `HTTP 403` right after login | Account not pre-authorized in PostgreSQL `users` | Have an Admin authorize the email + role (`admin` or `production_manager`) via `/api/users`. |
| `HTTP 409` on clean CSV/XLSX export | Active batch still contains unresolved critical defects | Open **Validation Lab**, **Edit** or **Soft Delete** errors, click **Revalidate**, and re-export. |
| Port `8000` or `3000` already in use | Lingering local process | Terminate conflicting process or specify alternate port during local testing. |
