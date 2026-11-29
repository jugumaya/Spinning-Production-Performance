# Windows VS Code Local Developer Guide (`VS_CODE.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Target OS & IDE:** Windows 10/11 + Visual Studio Code + PowerShell Integrated Terminal (`Ctrl + ~`)  
**Companion Runbook:** [COMMANDS.md](../COMMANDS.md) · **Database Guide:** [SUPABASE.md](./SUPABASE.md)

---

## 1. Prerequisites Verification

Before opening the workspace, install:
1. **Visual Studio Code** (latest stable)
2. **Node.js 20 LTS or newer** (includes `npm 10+`)
3. **Python 3.11.x – 3.14.x** (checked **"Add python.exe to PATH"** during setup; `3.11.9` matches `render.yaml`)
4. **Git for Windows**

Verify versions inside a VS Code PowerShell terminal (`Terminal -> New Terminal`):

```powershell
node --version
npm --version
python --version
pip --version
git --version
```

---

## 2. Recommended VS Code Extensions & Workspace CSS Tip

Install these VS Code extensions for full Python, TypeScript, Tailwind CSS v4, and Mermaid support:
- **Python** (`ms-python.python`) & **Pylance** (`ms-python.vscode-pylance`)
- **Tailwind CSS IntelliSense** (`bradlc.vscode-tailwindcss`)
- **ESLint / TypeScript** built-in VS Code support
- **Markdown Preview Mermaid Support** (`bierner.markdown-mermaid`)

### Fixing `@apply` / `@import "tailwindcss"` Warnings in `frontend/src/index.css`
Because this project uses **Tailwind CSS v4** (`@import "tailwindcss";` and `@theme` / `@apply` directives in `frontend/src/index.css`), VS Code's built-in CSS validator may underline `@apply` or `@theme` as *"Unknown at rule"*.

Fix this in VS Code User or Workspace Settings (`Ctrl + ,` -> open `settings.json`):

```json
{
  "files.associations": {
    "*.css": "tailwindcss"
  }
}
```

- **Key (`"files.associations"` / `"*.css"`):** Instructs VS Code to associate every `.css` file with a specific language mode instead of the default `css` parser.
- **Value (`"tailwindcss"`):** Switches those `.css` files to the **Tailwind CSS** language server (provided by `bradlc.vscode-tailwindcss`), enabling syntax recognition and IntelliSense for Tailwind v4 directives such as `@import "tailwindcss";` and `@apply`.

---

## 3. Folder Structure Verification

Open the **repository root** folder in VS Code (`File -> Open Folder...`), **not** `frontend/` or `backend/` alone, because `package.json`, `vite.config.ts`, `tsconfig.json`, and `alembic.ini` all live at the root.

Run this verification block in PowerShell:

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

Every `Test-Path` line must return `True`.

---

## 4. Environment Configuration (`.env`)

Create the root `.env` file from `.env.example` (never commit `.env`):

```powershell
if (-not (Test-Path .\.env)) { Copy-Item .\.env.example .\.env }
```

Open `.env` in VS Code and replace placeholders (`[YOUR-SUPABASE-DB-PASSWORD]`, `<your-project-ref>`, `<your-supabase-anon-key>`) with your Supabase values:

```env
APP_ENV="development"
FASTAPI_HOST="127.0.0.1"
FASTAPI_PORT="8000"

DATABASE_URL="postgresql+psycopg://postgres.<your-project-ref>:[YOUR-SUPABASE-DB-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require"

SUPABASE_URL="https://<your-project-ref>.supabase.co"
SUPABASE_JWT_SECRET=""
SUPABASE_JWT_AUDIENCE="authenticated"

CORS_ORIGINS="http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173"

ENABLE_DEMO_SEED="false"
ENABLE_DEMO_RESET="false"
ENABLE_QA_IMPORT_TESTS="false"

VITE_API_BASE_URL="http://127.0.0.1:8000"
VITE_SUPABASE_URL="https://<your-project-ref>.supabase.co"
VITE_SUPABASE_ANON_KEY="<your-supabase-anon-key>"
```

*(Never place your Supabase `service_role` key in `.env` or any `VITE_*` variable.)*

---

## 5. Python Virtual Environment (`.venv`) Setup

Create and activate `.venv` in PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

If PowerShell blocks `Activate.ps1` with *"running scripts is disabled on this system"*, allow signed/local scripts for your Windows user account once:

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
.\.venv\Scripts\Activate.ps1
```

Then install backend packages and verify consistency:

```powershell
python -m pip install --upgrade pip
pip install -r backend\requirements.txt
pip check
```

In VS Code (`Ctrl + Shift + P` -> **Python: Select Interpreter**), pick `.\.venv\Scripts\python.exe` so Pylance resolves FastAPI, SQLAlchemy, and Pydantic imports cleanly.

---

## 6. Node.js Dependencies Installation

Install frontend packages defined in root `package.json`:

```powershell
npm install
```

---

## 7. Supabase PostgreSQL Check & Alembic Migration

Before starting the servers, confirm PostgreSQL connectivity and migrate to Alembic `head` (`0001_initial_migration`):

```powershell
.\.venv\Scripts\Activate.ps1

# 1. Check sanitized DB config source (does not print password)
python -c "from urllib.parse import urlparse; from backend.app.core.config import settings; u = urlparse(settings.require_database_url()); print({'scheme': u.scheme, 'host': u.hostname, 'port': u.port, 'db': u.path.lstrip('/'), 'source': settings.DB_CONFIG_SOURCE, 'pooler': settings.IS_SUPABASE_POOLER})"

# 2. Test live PostgreSQL SELECT 1
python -c "from backend.app.database.connection import check_database_connection; print('DB OK:', check_database_connection())"

# 3. Inspect and upgrade schema
alembic current
alembic upgrade head
alembic current
```

---

## 8. Two-Terminal Local Launch (`Ctrl + Shift + 5` Split Terminal)

Because `vite.config.ts` does not configure a Vite `/api` proxy, run FastAPI and Vite simultaneously in **two split VS Code terminals**:

### Terminal 1 — FastAPI Backend (`http://127.0.0.1:8000`)
```powershell
.\.venv\Scripts\Activate.ps1
uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

### Terminal 2 — Vite React SPA (`http://localhost:3000`)
```powershell
npm run dev
```

Open:
- **Application UI:** `http://localhost:3000`
- **Swagger / OpenAPI Docs:** `http://127.0.0.1:8000/docs`
- **Backend Health Check:** `http://127.0.0.1:8000/api/health`

---

## 9. Verification & Testing Commands

```powershell
# Frontend TypeScript static check & production bundle
npm run lint
npm run build

# Backend Python bytecode syntax check
.\.venv\Scripts\Activate.ps1
python -m compileall -q backend alembic

# Full PostgreSQL + FastAPI integration test suite (requires live DB in .env)
pytest backend/tests/test_api.py -v
```

---

## 10. Start, Stop, Restart & Common Windows Troubleshooting

### Start / Stop / Restart
- **Stop either server cleanly:** Focus its terminal pane and press `Ctrl + C` (type `Y` if prompted to terminate batch job).
- **Restart after `.env` changes:** Always stop and restart **both** `uvicorn` and `npm run dev` (`VITE_*` variables are read when Vite boots).
- **Free a stuck port (`8000` or `3000`) in PowerShell:**
  ```powershell
  Get-NetTCPConnection -LocalPort 8000,3000 -ErrorAction SilentlyContinue | Select-Object LocalPort, OwningProcess
  # Stop a specific PID if stale:
  # Stop-Process -Id <PID> -Force
  ```

### Common Windows Errors
| Error | Cause | Fix |
| :--- | :--- | :--- |
| `Activate.ps1 cannot be loaded because running scripts is disabled` | Windows default `Restricted` execution policy | Run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` |
| `RuntimeError: Supabase PostgreSQL is not configured` | Missing `.env` or `[YOUR-SUPABASE-DB-PASSWORD]` untouched | Copy `.env.example` to `.env` and fill real `DATABASE_URL` password |
| `ValueError: SQLite is not supported` | `sqlite:///` URL in environment | Replace with Supabase `postgresql+psycopg://` URI |
| `uvicorn : The term 'uvicorn' is not recognized` | `.venv` not activated in that terminal pane | Run `.\.venv\Scripts\Activate.ps1` first |
| `@apply` / `@theme` warning in `index.css` | VS Code parsing Tailwind v4 CSS as plain CSS | Add `"files.associations": { "*.css": "tailwindcss" }` and install Tailwind CSS IntelliSense |
| Frontend login fails on recovery redirect | `http://localhost:3000` missing from Supabase Auth Redirect URLs | Add `http://localhost:3000` and `http://127.0.0.1:3000` in Supabase Auth URL Configuration |
