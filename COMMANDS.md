# Complete Step-by-Step Setup, Execution & Verification Guide (`COMMANDS.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Architecture:** React 19 + TypeScript + Vite (Frontend) · Supabase Auth (Authentication) · Python + FastAPI + Uvicorn (Backend & RBAC) · SQLAlchemy + Alembic + Psycopg 3 (ORM & Migrations) · Supabase PostgreSQL ONLY (Database)  
**Primary Shell:** Windows PowerShell inside Visual Studio Code Integrated Terminal (`Ctrl + ~`) *(Linux/macOS bash equivalents noted where different)*

> **Command Safety Legend**
> - **[SAFE / READ-ONLY]** — Inspects versions, files, syntax, configuration, or connection health without modifying code or database state.
> - **[LOCAL ENV / BUILD]** — Installs dependencies, builds bundles, or runs local dev servers/tests in your workspace.
> - **[MODIFIES DATABASE]** — Executes schema migrations or writes test records to the target PostgreSQL database. Verify your target DB before running.

---

## 1. Prerequisites

Open VS Code's integrated **PowerShell** terminal (`Ctrl + ~`) and confirm required tool versions:

1. **Check Node.js and npm** **[SAFE / READ-ONLY]**:
   ```powershell
   node --version
   npm --version
   ```
   *Recommended:* **Node.js 20 LTS or newer**.

2. **Check Python and pip** **[SAFE / READ-ONLY]**:
   ```powershell
   python --version
   pip --version
   ```
   *Supported Python Versions:* **Python 3.11.x through 3.14.x** (matching `backend/requirements.txt`). Ensure **"Add Python to PATH"** is checked on Windows.

3. **Check Git** **[SAFE / READ-ONLY]**:
   ```powershell
   git --version
   ```

4. **Required External Services**:
   - **Supabase PostgreSQL** connection URI or pooler credentials (`pooler.supabase.com:5432`, SSL `sslmode=require`).
   - **Supabase Auth** enabled with Project URL (`https://<project-ref>.supabase.co`) and public **anon key** (`VITE_SUPABASE_ANON_KEY`).

---

## 2. Project Directory Verification

Verify your terminal is at the repository root before executing commands:

1. **Check working directory & key project files** **[SAFE / READ-ONLY]**:
   ```powershell
   Get-Location
   Test-Path .\frontend\src\App.tsx
   Test-Path .\backend\app\main.py
   Test-Path .\backend\requirements.txt
   Test-Path .\alembic.ini
   ```
   All four `Test-Path` checks must return `True`.

---

## 3. Frontend Setup & Build Commands

All frontend scripts come from `/package.json` (`dev`, `build`, `preview`, `clean`, `lint`):

1. **Install npm dependencies** **[LOCAL ENV / BUILD]**:
   ```powershell
   npm install
   ```

2. **Inspect installed top-level dependencies** **[SAFE / READ-ONLY]**:
   ```powershell
   npm ls --depth=0
   ```

3. **Run TypeScript type-checking (`tsc --noEmit`)** **[SAFE / READ-ONLY]**:
   ```powershell
   npm run lint
   ```

4. **Run production Vite build (`vite build` → `dist/`)** **[LOCAL ENV / BUILD]**:
   ```powershell
   npm run build
   ```

5. **Preview built production bundle (`vite preview`)** **[LOCAL ENV / BUILD]**:
   ```powershell
   npm run preview
   ```

6. **Start Vite development server (port `3000`)** **[LOCAL ENV / BUILD]**:
   ```powershell
   npm run dev
   ```

---

## 4. Python Virtual Environment Setup

Run from the **project root**:

### Windows PowerShell
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r backend\requirements.txt
pip check
```
> If PowerShell blocks script execution (`running scripts is disabled on this system`):
> ```powershell
> Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
> .\.venv\Scripts\Activate.ps1
> ```

### Linux / macOS (Bash)
```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r backend/requirements.txt
pip check
```

---

## 5. Environment Configuration (`.env`)

`backend/app/core/config.py` loads environment variables in order: OS environment -> root `.env` -> `backend/.env` -> CWD `.env`. Vite reads `VITE_*` variables strictly from root `.env`.

1. **Create `.env` files from sanitized templates** **[LOCAL ENV / BUILD]**:
   ```powershell
   if (-not (Test-Path .\.env)) { Copy-Item .\.env.example .\.env }
   if (-not (Test-Path .\backend\.env)) { Copy-Item .\backend\.env.example .\backend\.env }
   ```

2. **Configure variables in `.env`** (never commit `.env` or expose real secrets):

   | Variable | Scope | Description |
   | :--- | :--- | :--- |
   | `APP_ENV` | Backend | `development` locally, `production` when deployed |
   | `FASTAPI_HOST` | Backend | `127.0.0.1` for local development |
   | `FASTAPI_PORT` | Backend | `8000` |
   | `DATABASE_URL` | Backend / Alembic | `postgresql+psycopg://postgres.<ref>:<DB_PASSWORD>@<host>:5432/postgres?sslmode=require` (or leave blank and set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`) |
   | `SUPABASE_URL` | Backend | `https://<project-ref>.supabase.co` (used for JWKS `ES256`/`RS256` & JWT issuer verification) |
   | `SUPABASE_JWT_SECRET` | Backend | Optional legacy HS256 JWT secret (leave blank if using JWKS) |
   | `SUPABASE_JWT_AUDIENCE` | Backend | Default `authenticated` |
   | `CORS_ORIGINS` | Backend | `http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173` (set your public Vercel URL in production) |
   | `CORS_ORIGIN_REGEX` | Backend | Optional origin regex (`""` locally; `^https://.*\.vercel\.app$` on Render) |
   | `VITE_API_BASE_URL` | Frontend | `http://127.0.0.1:8000` |
   | `VITE_SUPABASE_URL` | Frontend | Same Supabase Project URL (`https://<project-ref>.supabase.co`) |
   | `VITE_SUPABASE_ANON_KEY` | Frontend | Supabase **public anon key** (never use `service_role`) |

3. **Confirm `.env` files are ignored by Git** **[SAFE / READ-ONLY]**:
   ```powershell
   git check-ignore -v .env backend\.env
   ```

---

## 6. Fresh Supabase PostgreSQL Setup & Connection Verification

> **DATA SAFETY RULE:** Never overwrite or drop your old populated Supabase project. Create a **new, empty Supabase project** in the Supabase Dashboard, copy its **Session Pooler** (or Direct IPv6) PostgreSQL connection URI into `DATABASE_URL` in `.env` (and `backend/.env` if used), and update `SUPABASE_URL` / `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` to match the new project.

1. **Inspect resolved PostgreSQL target metadata (without printing passwords)** **[SAFE / READ-ONLY]**:
   ```powershell
   .\.venv\Scripts\Activate.ps1
   python -c "from urllib.parse import urlparse; from backend.app.core.config import settings; url = settings.require_database_url(); p = urlparse(url); print({'scheme': p.scheme, 'host': p.hostname, 'port': p.port, 'database': p.path.lstrip('/'), 'source': settings.DB_CONFIG_SOURCE, 'supabase_pooler': settings.IS_SUPABASE_POOLER})"
   ```
   Confirm `host` matches your **new** Supabase project before running any migration.

2. **Test live PostgreSQL `SELECT 1` connectivity** **[SAFE / READ-ONLY]**:
   ```powershell
   python -c "from backend.app.database.supabase_client import check_database_connection; print('PostgreSQL connection OK:', check_database_connection())"
   ```
   Expect `PostgreSQL connection OK: True`.

3. **Inspect existing tables, `alembic_version`, `ip_address`, and `chk_users_role_allowed`** **[SAFE / READ-ONLY]**:
   ```powershell
   python -c "
   from sqlalchemy import inspect, text
   from backend.app.database.supabase_client import get_active_engine
   eng = get_active_engine()
   insp = inspect(eng)
   tables = sorted(insp.get_table_names(schema='public'))
   print('existing_tables:', tables)
   if 'alembic_version' in tables:
       with eng.connect() as conn:
           print('alembic_version:', conn.execute(text('SELECT version_num FROM alembic_version')).scalars().all())
   if 'system_audit_logs' in tables:
       print('ip_address_present:', any(c['name'] == 'ip_address' for c in insp.get_columns('system_audit_logs')))
   if 'users' in tables:
       print('users_checks:', [(c['name'], c['sqltext']) for c in insp.get_check_constraints('users')])
   "
   ```
   - On a **brand-new empty database**, expect `existing_tables: []` before running `alembic upgrade head`.
   - On an **existing Supabase database**, **do not blindly reset or run DDL**. Verify whether `ip_address_present` is already `False` and `chk_users_role_allowed` already restricts `role IN ('admin', 'production_manager')`.

---

## 7. Single Consolidated Alembic Migration (`0001_initial_migration`)

> **DATABASE SAFETY WARNING:** Never run `alembic downgrade base`, `DROP SCHEMA`, or `DROP TABLE` on a production database. Keep `backend/requirements.txt` strictly separate from `alembic/versions/`.

1. **Verify single Alembic head** **[SAFE / READ-ONLY]**:
   ```powershell
   Get-ChildItem .\alembic\versions\*.py -Name
   Test-Path .\backend\requirements.txt
   alembic heads
   alembic history --verbose
   ```
   Expected output:
   - `Get-ChildItem .\alembic\versions\*.py -Name` -> `0001_initial_migration.py` (exact single migration file)
   - `Test-Path .\backend\requirements.txt` -> `True`
   - `alembic heads` -> `0001_initial_migration (head)`

2. **Reconcile an existing Supabase database safely (only when tables already exist)** **[SAFE RECONCILIATION]**:
   - **Case A — Database already has the final schema (`ip_address_present == False` and `chk_users_role_allowed` allows only `admin` & `production_manager`):**
     - If `alembic_version` is already `['0001_initial_migration']`, **no schema or Alembic action is needed**.
     - If `alembic_version` is empty or references a different/retired revision ID, reconcile tracking without executing DDL:
       ```powershell
       alembic stamp 0001_initial_migration
       alembic current
       ```
   - **Case B — Existing database still contains `ip_address` or `'operator'` in `chk_users_role_allowed`:**
     - Run the safe non-destructive schema reconciliation (preserves all tables and production data; never drops tables):
       ```powershell
       python -c "from backend.app.services.bootstrap_service import ensure_schema_compatibility; ensure_schema_compatibility()"
       ```
       Then drop `ip_address` on `system_audit_logs` only if still present (`ALTER TABLE system_audit_logs DROP COLUMN IF EXISTS ip_address;`) and reconcile Alembic tracking without resetting:
       ```powershell
       alembic stamp 0001_initial_migration
       alembic current
       ```

3. **Apply initial migration on a fresh empty Supabase PostgreSQL database** **[MODIFIES EMPTY DATABASE]**:
   ```powershell
   alembic upgrade head --sql   # optional read-only preview
   alembic upgrade head
   alembic current
   ```
   Expect `0001_initial_migration (head)`.

4. **Verify tables, 13 indexes, two-role constraint, SQLAlchemy parity, and zero IP columns** **[SAFE / READ-ONLY]**:
   ```powershell
   python -c "
   from sqlalchemy import inspect
   from backend.app.database.supabase_client import get_active_engine
   from backend.app.models import Base

   engine = get_active_engine()
   insp = inspect(engine)
   db_tables = sorted(insp.get_table_names())
   model_tables = sorted(Base.metadata.tables.keys())
   print('db_tables:', db_tables)
   print('models_match_db:', set(model_tables).issubset(set(db_tables)))
   print('maintenance_incidents_absent:', not insp.has_table('maintenance_incidents'))
   audit_cols = [c['name'] for c in insp.get_columns('system_audit_logs')]
   print('ip_address_absent:', 'ip_address' not in audit_cols)
   idx_count = sum(len(insp.get_indexes(t)) for t in model_tables)
   print('total_model_indexes_in_db:', idx_count)
   print('users_check_constraints:', [(c['name'], c['sqltext']) for c in insp.get_check_constraints('users')])
   "
   ```
   Expected result:
   - `db_tables`: 9 application tables + `alembic_version` (10 total)
   - `models_match_db: True`
   - `maintenance_incidents_absent: True`
   - `ip_address_absent: True`
   - `total_model_indexes_in_db: 13`
   - `users_check_constraints`: `'chk_users_role_allowed'` enforcing `role IN ('admin', 'production_manager')`

---

## 8. Backend Execution & Automated Tests

1. **Compile-check all Python modules** **[SAFE / READ-ONLY]**:
   ```powershell
   python -m compileall -q backend alembic
   python -c "from backend.app.main import app; print('FastAPI app loaded:', app.title, '| Version:', app.version)"
   ```

2. **Run backend integration test suite (`test_api.py`)** **[MODIFIES TEST SCHEMA IN POSTGRESQL]**:
   > `test_api.py` uses `TEST_DATABASE_URL` (or falls back to `DATABASE_URL`) with isolated temporary schema `test_eb_<uuid>` that cleans up automatically.
   ```powershell
   pytest backend\tests\test_api.py -v
   ```

3. **Start FastAPI backend via Uvicorn (port `8000`)** **[LOCAL ENV / BUILD]**:
   ```powershell
   uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
   ```
   *(Equivalent root entrypoint `backend.py` also exposes `app`.)*

4. **Check live backend health & Swagger UI** **[SAFE / READ-ONLY]**:
   ```powershell
   Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health" -Method Get
   ```
   Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`

---

## 9. Running Frontend & Backend Simultaneously

Open **two VS Code PowerShell terminals** at the project root:

- **Terminal 1 (FastAPI Backend — Port `8000`)**:
  ```powershell
  .\.venv\Scripts\Activate.ps1
  uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
  ```
- **Terminal 2 (Vite SPA — Port `3000`)**:
  ```powershell
  npm run dev
  ```
Open `http://localhost:3000`. React communicates directly with FastAPI via `VITE_API_BASE_URL` using Supabase Bearer JWTs.

---

## 10. Authentication & RBAC Verification

1. **Browser Flows (`http://localhost:3000`)**:
   - **Login**: Verify `POST .../auth/v1/token` (`200`) -> `POST http://127.0.0.1:8000/api/auth/sync` (`200`) returning DB-backed `role` & `permissions`.
   - **Remember Me**: Confirm `localStorage.getItem('eurobangla-remember-me')` and `sessionStorage.getItem('eurobangla-session-alive')`.
   - **Reload Persistence**: Press `F5`; session restores via `GET /api/auth/session`.
   - **Password Reset**: Test **Forgot password?** -> email link -> `updateUser`.
   - **Logout**: Click **Logout** -> `POST /api/auth/logout` writes `USER_LOGOUT` to `system_audit_logs`.

2. **API JWT & RBAC Checks (PowerShell)** **[SAFE / READ-ONLY]**:
   ```powershell
   # Unauthenticated check (expect 401)
   try { Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/auth/me" } catch { Write-Host $_.Exception.Response.StatusCode.value__ }

   # Invalid JWT check (expect 401)
   try { Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/summary" -Headers @{ Authorization = "Bearer invalid.token" } } catch { Write-Host $_.Exception.Response.StatusCode.value__ }

   # Unrecognized / unauthorized Supabase Auth user check (expect 403) & Admin-only check for Production Manager (expect 403)
   $Token = Read-Host -Prompt "Paste Production Manager access_token" -AsSecureString
   $PlainToken = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($Token))
   try { Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/users" -Headers @{ Authorization = "Bearer $PlainToken" } } catch { Write-Host "Production Manager /api/users Status:" $_.Exception.Response.StatusCode.value__ }
   Remove-Variable PlainToken, Token -ErrorAction SilentlyContinue
   ```

---

## 11. End-to-End ERP Workflow & Report Verification

1. **Sample Files**:
   - `public/EuroBangla_Clean_Production_Benchmark.csv` — clean 6-stage spinning dataset.
   - `public/EuroBangla_Validation_Test_Sample.csv` — sample file containing intentional Tier 2 errors.
2. **Full Import -> Quarantine -> Release Flow**:
   - Upload CSV/XLS/XLSX in **Data Import** (`/api/upload-file/stage` -> `/api/upload`).
   - Open **Validation Lab**, apply **Edit** or soft **Delete** with mandatory justification, run **Revalidate**, and click **Release to KPI Engine** (`/api/validation/release-kpi`).
   - Verify KPIs, multi-stage filtering, all 16 plant machines, production downtime metrics, and **Reports & Export** previews/downloads (`PDF`, `.xlsx`, `CSV`).

---

## 12. Security Audit Commands **[SAFE / READ-ONLY]**

```powershell
# Confirm PostgreSQL connection configuration across backend and Alembic
Select-String -Path .\backend\app\core\config.py, .\backend\app\database\supabase_client.py -Pattern "postgresql\+psycopg|sslmode"

# Confirm zero Express gateway artifacts
Test-Path .\server.ts
Select-String -Path .\package.json, .\vite.config.ts, .\vercel.json, .\render.yaml -Pattern "express|server\.ts|tsx"

# Confirm .env files are untracked and zero service_role keys exist locally
git ls-files | Select-String -Pattern "^\.env$|^backend/\.env$"
if (Test-Path .\.env) { Select-String -Path .\.env -Pattern "service_role" }
```

---

## 13. Troubleshooting Reference

| Symptom | Cause | Resolution |
| :--- | :--- | :--- |
| `Activate.ps1 cannot be loaded` | Restricted Windows PowerShell policy | Run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` and reactivate `.venv`. |
| `ModuleNotFoundError: fastapi` / `psycopg` | `.venv` not active or dependencies uninstalled | Activate `.venv` and run `pip install -r backend\requirements.txt`. |
| `DuplicatePreparedStatement` | PgBouncer transaction pooler conflict | `backend/app/database/supabase_client.py` configures `prepare_threshold=None` automatically when using `pooler.supabase.com:5432`. |
| `password authentication failed` | Placeholder or wrong DB password in `.env` | Replace `[YOUR-SUPABASE-DB-PASSWORD]` in `.env` `DATABASE_URL` and include `?sslmode=require`. |
| `401 Invalid token` | `SUPABASE_URL` or clock mismatch | Match `SUPABASE_URL` to your Supabase project (`https://<ref>.supabase.co`) and confirm `SUPABASE_JWT_AUDIENCE="authenticated"`. |
| `422` upload rejection | Missing one of 8 mandatory ERP columns | Match required headers from **Data Import -> Download Template** (`/api/import/template`). |
| Port `8000` or `3000` in use | Lingering server process | `Get-NetTCPConnection -LocalPort 8000,3000 -State Listen` -> `Stop-Process -Id <PID> -Force`. |
