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
   | `CORS_ORIGINS` | Backend | `http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173` |
   | `CORS_ORIGIN_REGEX` | Backend | Optional origin regex (`""` locally) |
   | `ENABLE_DEMO_SEED` | Backend | Keep `"false"` in production so operational tables stay empty until upload |
   | `ENABLE_DEMO_RESET` | Backend | Keep `"false"` in production |
   | `ENABLE_QA_IMPORT_TESTS` | Backend | Keep `"false"` in production; `"true"` enables isolated `BATCH-TEST-*` sandbox testing |
   | `VITE_API_BASE_URL` | Frontend | `http://127.0.0.1:8000` |
   | `VITE_SUPABASE_URL` | Frontend | Same Supabase Project URL (`https://<project-ref>.supabase.co`) |
   | `VITE_SUPABASE_ANON_KEY` | Frontend | Supabase **public anon key** (never use `service_role`) |

3. **Confirm `.env` files are ignored by Git** **[SAFE / READ-ONLY]**:
   ```powershell
   git check-ignore -v .env backend\.env
   ```

---

## 6. Supabase PostgreSQL Connection Verification

1. **Inspect resolved PostgreSQL target metadata (without printing passwords)** **[SAFE / READ-ONLY]**:
   ```powershell
   .\.venv\Scripts\Activate.ps1
   python -c "from urllib.parse import urlparse; from backend.app.core.config import settings; url = settings.require_database_url(); p = urlparse(url); print({'scheme': p.scheme, 'host': p.hostname, 'port': p.port, 'database': p.path.lstrip('/'), 'source': settings.DB_CONFIG_SOURCE, 'supabase_pooler': settings.IS_SUPABASE_POOLER})"
   ```

2. **Test live PostgreSQL `SELECT 1` connectivity** **[SAFE / READ-ONLY]**:
   ```powershell
   python -c "from backend.app.database.supabase_client import check_database_connection; print('PostgreSQL connection OK:', check_database_connection())"
   ```
   Expect `PostgreSQL connection OK: True`.

---

## 7. Alembic Database Migrations

> **DATABASE SAFETY WARNING:** Always verify `host` and `database` before running `alembic upgrade head`. Never run destructive commands (`alembic downgrade base`, `DROP SCHEMA`, `DROP TABLE`) on a shared or production Supabase database.

1. **Inspect current migrations (`0001_initial_migration` -> `0002_reconcile_roles` -> `0003_drop_maintenance_table`)** **[SAFE / READ-ONLY]**:
   ```powershell
   Get-ChildItem .\alembic\versions\*.py -Name
   alembic current
   alembic history --verbose
   ```
   Expected chain: `0001_initial_migration` (`down_revision = None`) -> `0002_reconcile_roles` -> `0003_drop_maintenance_table (head)`.

2. **Preview generated SQL offline (optional)** **[SAFE / READ-ONLY]**:
   ```powershell
   alembic upgrade head --sql
   ```

3. **Fresh database: apply baseline, reconciliation, and cleanup migrations to Supabase PostgreSQL** **[MODIFIES DATABASE]**:
   ```powershell
   alembic upgrade head
   alembic current
   ```
   Expect `0003_drop_maintenance_table (head)`.

4. **Existing already-initialized database transitioning from legacy revisions (e.g., `0004_notification_settings`)** **[RECONCILES `alembic_version` & UPGRADES SAFELY]**:
   First verify the baseline tables exist in PostgreSQL (`information_schema.tables`), then stamp **only** the consolidated baseline (do **not** blindly stamp `head`) and run `alembic upgrade head` so `0002_reconcile_roles` verifies/applies `0005_production_manager_role` roles, constraints, defaults, and indexes, and `0003_drop_maintenance_table` drops only the unused `maintenance_incidents` table without altering production data:
   ```powershell
   alembic stamp 0001_initial_migration
   alembic upgrade head
   alembic current
   ```
   Expect `0003_drop_maintenance_table (head)` with all production records, user accounts, and configurations preserved.

---

## 8. Backend Execution & Automated Tests

1. **Compile-check all Python modules** **[SAFE / READ-ONLY]**:
   ```powershell
   python -m compileall -q backend alembic
   python -c "from backend.app.main import app; print('FastAPI app loaded:', app.title, '| Version:', app.version)"
   ```

2. **Run backend pytest suite (`backend/tests/test_api.py`)** **[MODIFIES TEST SCHEMA IN POSTGRESQL]**:
   > Uses `TEST_DATABASE_URL` (or falls back to `DATABASE_URL`) with isolated temporary schema `test_eb_<uuid>` that cleans up automatically.
   ```powershell
   pytest backend\tests\test_api.py -v
   ```

3. **Start FastAPI backend via Uvicorn (port `8000`)** **[LOCAL ENV / BUILD]**:
   ```powershell
   uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
   ```
   *(Equivalent root/module entrypoints `backend.py` and `backend/backend.py` also expose `app`.)*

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

   # Operator RBAC check against production_manager/admin endpoint (expect 403)
   $Token = Read-Host -Prompt "Paste temporary Operator access_token" -AsSecureString
   $PlainToken = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($Token))
   try { Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/audit-events" -Headers @{ Authorization = "Bearer $PlainToken" } } catch { Write-Host "Operator Status:" $_.Exception.Response.StatusCode.value__ }
   Remove-Variable PlainToken, Token -ErrorAction SilentlyContinue
   ```

---

## 11. End-to-End ERP Workflow & Report Verification

1. **Sample Files**:
   - `public/EuroBangla_Clean_Production_Benchmark.csv` — clean 6-stage spinning dataset.
   - `public/EuroBangla_Validation_Test_Sample.csv` — sample file containing intentional Tier 2 errors.
2. **QA Sandbox (`BATCH-TEST-*`)**: Enable `ENABLE_QA_IMPORT_TESTS="true"` and `VITE_ENABLE_QA_IMPORT_TESTS="true"` locally to test `POST /api/import/test-action` without touching production active scope.
3. **Full Import -> Quarantine -> Release Flow**:
   - Upload CSV/XLS/XLSX in **Data Import** (`/api/upload-file/stage` -> `/api/upload`).
   - Open **Validation Lab**, apply **Fix**, **Edit**, or soft **Delete** with mandatory justification, run **Revalidate**, and click **Release to KPI Engine** (`/api/validation/release-kpi`).
   - Verify KPIs, multi-stage filtering, all 16 plant machines, production downtime metrics, and **Reports & Export** previews/downloads (`PDF`, `.xlsx`, `CSV`).

---

## 12. Security Audit Commands **[SAFE / READ-ONLY]**

```powershell
# Confirm zero SQLite drivers/fallbacks in runtime code (only explicit rejection guard in config.py)
Get-ChildItem -Path .\backend, .\alembic -Recurse -Include *.py | Select-String -Pattern "sqlite|aiosqlite"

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
