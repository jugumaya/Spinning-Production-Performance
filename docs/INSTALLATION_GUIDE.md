# Local Installation & Setup Guide

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Audience:** Developers, QA engineers, and production managers setting up a local development environment.  
**Primary Shell:** Windows PowerShell inside Visual Studio Code Integrated Terminal (`Ctrl + ~`), with macOS / Linux Bash equivalents noted alongside.  
**Related Guides:** [VS_CODE.md](./VS_CODE.md) · [SUPABASE.md](./SUPABASE.md) · [COMMANDS.md](../COMMANDS.md)

> **Security & Safety Notice**
> - Never commit `.env` or `backend/.env` to version control (`.gitignore` excludes both).
> - Always use secret placeholders (`[YOUR-SUPABASE-DB-PASSWORD]`, `<your-anon-key>`) in documentation and never expose your Supabase `service_role` key to the frontend or `.env` files.
> - Before running `alembic upgrade head`, verify that your `DATABASE_URL` points to your intended development or staging PostgreSQL instance—never run destructive commands against a production database.

---

## 1. Prerequisites & Required Tooling

Verify all local prerequisites before cloning or running setup commands.

### 1.1 Check Installed Versions

Run the following read-only checks from the project root:

```powershell
# Windows PowerShell
node --version      # Expected: Node.js 20 LTS or newer
npm --version       # Expected: npm 10+
python --version    # Expected: Python 3.11.x through 3.14.x (3.11.9 targeted in render.yaml)
pip --version
git --version
```

```bash
# macOS / Linux (Bash)
node --version
npm --version
python3 --version
pip3 --version
git --version
```

> **Windows Tip:** Ensure **"Add Python to PATH"** was selected during Python installation. Notice `backend/requirements.txt` supports Python `3.11.x` through `3.14.x`.

### 1.2 Required External Services (Supabase)

This application requires **Supabase PostgreSQL 15+** and **Supabase Auth** (SQLite is explicitly rejected at startup by `normalize_database_url()` in `backend/app/core/config.py`):

1. A Supabase project (`https://<your-project-ref>.supabase.co`).
2. Your Supabase **Database Connection String** (Transaction/Session Pooler `pooler.supabase.com:5432` or direct host with `?sslmode=require`).
3. Your Supabase **Project URL** (`VITE_SUPABASE_URL` / `SUPABASE_URL`) and public **anon key** (`VITE_SUPABASE_ANON_KEY`).
4. Optional: Your legacy **JWT Secret** (`SUPABASE_JWT_SECRET`) only if your Supabase project signs access tokens with `HS256` instead of `ES256`/`RS256` JWKS keys.

---

## 2. Verify Project Workspace Layout

From the repository root, confirm all core entrypoints and manifests exist:

```powershell
Get-Location
Test-Path .\package.json
Test-Path .\index.html
Test-Path .\vite.config.ts
Test-Path .\frontend\src\App.tsx
Test-Path .\backend\app\main.py
Test-Path .\backend\requirements.txt
Test-Path .\alembic.ini
```

Every `Test-Path` command above should return `True`. Note that Vite, TypeScript (`tsconfig.json`), and `package.json` reside at the repository **root** and build source files located inside `frontend/src/`.

---

## 3. Environment Configuration (`.env`)

`backend/app/core/config.py` loads environment variables in priority order: OS shell variables first, then root `.env`, then `backend/.env`, then `cwd/.env`. Vite reads `VITE_*` browser variables strictly from the root `.env` file.

### 3.1 Copy Template Files

```powershell
# Windows PowerShell
if (-not (Test-Path .\.env)) { Copy-Item .\.env.example .\.env }
```

```bash
# macOS / Linux (Bash)
cp -n .env.example .env
```

*(Optionally maintain `backend/.env` for standalone Alembic runs from `backend/`, or keep everything consolidated in the root `.env`.)*

### 3.2 Populate Required Environment Variables

Open `.env` and replace placeholder values with your real local/development Supabase credentials:

```env
# Runtime Mode & Server Binding
APP_ENV="development"
FASTAPI_HOST="127.0.0.1"
FASTAPI_PORT="8000"

# Supabase PostgreSQL Connection (Psycopg 3 + SSL required for remote hosts)
DATABASE_URL="postgresql+psycopg://postgres.<your-project-ref>:[YOUR-SUPABASE-DB-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require"

# Alternative discrete connection variables (used automatically if DATABASE_URL is omitted)
# DB_HOST="aws-0-<region>.pooler.supabase.com"
# DB_PORT="5432"
# DB_NAME="postgres"
# DB_USER="postgres.<your-project-ref>"
# DB_PASSWORD="[YOUR-SUPABASE-DB-PASSWORD]"

# Supabase Auth Verification (Backend)
SUPABASE_URL="https://<your-project-ref>.supabase.co"
# Optional: only required if Supabase signs JWTs with legacy HS256 instead of JWKS ES256/RS256
SUPABASE_JWT_SECRET=""
SUPABASE_JWT_AUDIENCE="authenticated"

# CORS Allowlist
CORS_ORIGINS="http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173"
CORS_ORIGIN_REGEX=""

# Operational Feature Flags (keep "false" in production)
ENABLE_DEMO_SEED="false"
ENABLE_DEMO_RESET="false"
ENABLE_QA_IMPORT_TESTS="false"

# Frontend Client Configuration (Vite public variables — anon key ONLY)
VITE_API_BASE_URL="http://127.0.0.1:8000"
VITE_SUPABASE_URL="https://<your-project-ref>.supabase.co"
VITE_SUPABASE_ANON_KEY="<your-supabase-anon-key>"
# Optional frontend toggle matching ENABLE_QA_IMPORT_TESTS when testing QA sandbox actions:
# VITE_ENABLE_QA_IMPORT_TESTS="false"
```

### 3.3 Confirm `.env` Is Git-Ignored

```powershell
git check-ignore -v .env
```

---

## 4. Backend Python Environment & Dependencies

Create an isolated virtual environment (`.venv`) at the repository root and install the backend stack from `backend/requirements.txt`.

### Windows PowerShell

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r backend\requirements.txt
pip check
```

If PowerShell blocks script execution (`running scripts is disabled on this system`), run once for the current user:

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
.\.venv\Scripts\Activate.ps1
```

### macOS / Linux (Bash)

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r backend/requirements.txt
pip check
```

---

## 5. Frontend Node.js Setup

Install all frontend dependencies defined in root `package.json` (`React 19`, `Vite 8`, `Tailwind CSS v4`, `Chart.js 4`, `@supabase/supabase-js`, `lucide-react`, `jspdf`, `jspdf-autotable`, `xlsx`):

```powershell
npm install
npm run lint
```

Expected result: `npm run lint` executes `tsc --noEmit` and exits with `0` errors.

---

## 6. Database Connectivity & Alembic Schema Migration

### 6.1 Verify Resolved Database Target (Without Exposing Password)

```powershell
.\.venv\Scripts\Activate.ps1
python -c "from urllib.parse import urlparse; from backend.app.core.config import settings; url = settings.require_database_url(); p = urlparse(url); print({'scheme': p.scheme, 'host': p.hostname, 'port': p.port, 'database': p.path.lstrip('/'), 'source': settings.DB_CONFIG_SOURCE, 'supabase_pooler': settings.IS_SUPABASE_POOLER})"
```

### 6.2 Test Live PostgreSQL `SELECT 1` Connectivity

```powershell
python -c "from backend.app.database.supabase_client import check_database_connection; print('PostgreSQL connection OK:', check_database_connection())"
```

Expected output: `PostgreSQL connection OK: True`.

### 6.3 Inspect & Apply Consolidated Alembic Baseline (`0001_initial_migration`)

Check the migration history first:

```powershell
alembic current
alembic history --verbose
```

On a **fresh database**, apply the consolidated baseline migration to reach `head` (`0001_initial_migration`):

```powershell
alembic upgrade head
alembic current
```

Expected revision: `0001_initial_migration (head)` (`down_revision = None`).

If your PostgreSQL database **already has the complete 10-table schema** from the previous multi-file migration chain, preserve all data and stamp `alembic_version` safely instead of recreating tables:

```powershell
alembic stamp 0001_initial_migration
alembic current
```

> **Optional Audit Immutability Trigger:** If you want PostgreSQL-level `BEFORE UPDATE OR DELETE` blocking on `system_audit_logs` in addition to the FastAPI HTTP `403` route gate, review and apply the trigger snippet from `database/supabase_schema.sql` inside the Supabase SQL Editor. See [DATABASE_TECHNICAL_DOCUMENTATION.md](../DATABASE_TECHNICAL_DOCUMENTATION.md) for details.

---

## 7. Supabase Auth User Setup

1. In your **Supabase Dashboard -> Authentication -> Users**, create test users (or enable email signup according to your team policy) for your development emails.
2. Under **Authentication -> URL Configuration**, add your local SPA origins to **Redirect URLs**:
   - `http://localhost:3000`
   - `http://127.0.0.1:3000`
   This ensures **Forgot Password** recovery links return cleanly to `LoginPage.tsx`.
3. Note how RBAC roles are linked automatically:
   - On first FastAPI API startup (`init_database_defaults()` in `backend/app/services/bootstrap_service.py`), 5 default profile records (`USR-QA-01`, `USR-GM-02`, `USR-SUP-03`, `USR-OP-04`, `USR-DEMO-DISHA`) are seeded in the PostgreSQL `users` table if empty.
   - When an existing seeded email authenticates via Supabase Auth for the first time, `get_current_user()` in `backend/app/core/dependencies.py` links their `supabase_user_id` automatically.
   - Any **new** unknown Supabase Auth email is auto-provisioned with strict least privilege (`role = "operator"`). Elevate roles only directly in the PostgreSQL `users` table.

---

## 8. Running Frontend & Backend Simultaneously

Because `vite.config.ts` does not define a dev proxy, run both servers concurrently in two separate terminals:

### Terminal 1 — FastAPI Backend (`http://127.0.0.1:8000`)

```powershell
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

```bash
# macOS / Linux
source .venv/bin/activate
uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

*(Alternatively, `python backend.py` or `uvicorn backend:app --reload --port 8000` expose the same `app` object.)*

### Terminal 2 — Vite React SPA (`http://localhost:3000`)

```powershell
npm run dev
```

Open **`http://localhost:3000`** in your browser. Interactive FastAPI OpenAPI documentation is available at **`http://127.0.0.1:8000/docs`**.

---

## 9. Local Smoke Checks & Test Execution

### 9.1 Health Endpoint Verification

```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health" -Method Get
```

```bash
curl -s http://127.0.0.1:8000/api/health
```

Expected response includes `"status": "healthy"`, `"is_postgres": true`, and `"zero_erp_mutation": true`.

### 9.2 Run Static Checks & Integration Tests

```powershell
# Frontend TypeScript check & production build verification
npm run lint
npm run build

# Backend syntax compile & full PostgreSQL/API pytest suite
python -m compileall -q backend alembic
pytest backend/tests/test_api.py -v
```

*(Note: `test_api.py` creates isolated temporary schemas `test_eb_<uuid>` inside `TEST_DATABASE_URL` or `DATABASE_URL` and tears them down automatically on completion. See [TESTING_DOCUMENTATION.md](./TESTING_DOCUMENTATION.md).)*

### 9.3 Sample Data Verification

Sample ERP CSV files are provided in `public/` for manual upload testing inside **Data Import**:
- `public/EuroBangla_Clean_Production_Benchmark.csv` — Valid 6-stage spinning production dataset.
- `public/EuroBangla_Validation_Test_Sample.csv` — Dataset with intentional Tier 2 defects to test the **Validation Lab** quarantine, repair, and KPI release workflow.

---

## 10. Common Local Troubleshooting

| Symptom | Root Cause | Resolution |
| --- | --- | --- |
| `RuntimeError: Supabase PostgreSQL is not configured` | Missing `.env` or `DATABASE_URL` still holds `[YOUR-SUPABASE-DB-PASSWORD]`. | Copy `.env.example` to `.env` and insert your actual Supabase PostgreSQL password. |
| `ValueError: SQLite is not supported` | `sqlite:///` URL provided in `DATABASE_URL`. | Replace with a valid `postgresql+psycopg://` Supabase PostgreSQL URI. |
| `DuplicatePreparedStatement` error | PgBouncer transaction pooler conflict with prepared statements. | Ensure URL uses `pooler.supabase.com` or set `DB_DISABLE_PREPARED_STATEMENTS=true`; `supabase_client.py` sets `prepare_threshold=None`. |
| Frontend displays `"Supabase authentication is not configured"` | `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` missing from root `.env`. | Populate both `VITE_*` variables in root `.env` and restart `npm run dev`. |
| `HTTP 401` on all API calls | Clock skew, wrong `SUPABASE_URL`, or expired token without refresh. | Verify `SUPABASE_URL` matches `VITE_SUPABASE_URL` and `SUPABASE_JWT_AUDIENCE="authenticated"`. |
| Uploaded file missing from Dashboard KPIs | Batch has unresolved critical errors (`status="validation_required"`). | Open **Validation Lab**, fix or soft-delete invalid rows, click **Revalidate**, then click **Release to KPI Engine**. |
| Port `8000` or `3000` already in use | Previous dev server process still bound. | Terminate the lingering Python/Node process and re-launch. |
