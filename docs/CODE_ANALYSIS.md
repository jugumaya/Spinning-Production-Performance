# Static Code Analysis & Documentation Index (`CODE_ANALYSIS.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Commenting Standard:** Plain-English, business-logic-first inline annotations (`//` or `#` banners above imports, types, constants, hooks, handlers, and business-logic gates; `{/* ... */}` JSX section banners).

---

## 1. Static Codebase & Dependency Audit Summary

Automated verification across the entire workspace confirms clean static hygiene without unused dependencies or dead runtime modules:

| Verification Dimension | Method / Command | Result | Findings |
| :--- | :--- | :---: | :--- |
| **TypeScript Strict Compile** | `npm run lint` (`tsc --noEmit`) | **PASSED** | `0` type errors across `frontend/src/` |
| **TypeScript Unused Symbols** | `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` | **PASSED** | `0` unused locals or parameters |
| **Vite Production Bundle** | `npm run build` (`vite build`) | **PASSED** | Emits clean production assets into `dist/` |
| **Python Bytecode Compile** | `python3 -m compileall -q backend alembic backend.py` | **PASSED** | `0` syntax errors across `backend/` & `alembic/` |
| **Python AST Unused Scan** | Python AST inspection across `backend/`, `alembic/`, `backend.py` | **PASSED** | `0` unused imports, `0` dead Python functions/classes, `0` unused Pydantic schemas (`downgrade()` in `0001_initial_migration.py` is required by Alembic) |
| **npm Dependency Audit** | Inspection against `package.json` & all imports | **PASSED** | All runtime & dev dependencies actively referenced (`@supabase/supabase-js`, `chart.js`, `react-chartjs-2`, `jspdf`, `jspdf-autotable`, `lucide-react`, `xlsx`, `react`, `react-dom`, `vite`, `@tailwindcss/vite`, `tailwindcss`, `typescript`, `@types/node`, `@types/react`, `@types/react-dom`) |
| **Static Assets Audit** | Inspection of `frontend/src/assets/images/` & `public/` | **PASSED** | All 3 `.jpg` brand assets (`frontend/src/assets/images/`), `public/assets/eurobangla-logo.png`, and 2 sample QA CSVs (`public/EuroBangla_*.csv`) actively referenced/documented |
| **IP Privacy & Obsolete Artifacts** | Codebase & SQL inspection | **PASSED** | Zero `ip_address` collection, zero `maintenance_incidents` references, zero Express/Node `server.ts`, zero demo seed accounts |

---

## 2. Annotated Module & File Inventory

### 2.1 Frontend (`frontend/src/`)
- **Core Entry, Types & Styling:**
  - `frontend/src/main.tsx` — React 19 root mount into `#root` and `index.css` import.
  - `frontend/src/App.tsx` (`1,464` lines) — Workspace shell managing Supabase session hydration, dataset scoping (`ALL`, `batch_id`, `__NONE__`), `VALID_TABS` (`10` keys -> `9` workspace views), shared date filtering, and modal orchestration. *(Legacy `MaintenanceView` removed cleanly; machine downtime lives in `production_records.downtime_mins`.)*
  - `frontend/src/types/index.ts` — Shared TypeScript interfaces aligned with FastAPI responses (no `ip_address` fields).
  - `frontend/src/index.css` — Tailwind CSS v4 `@theme` tokens, `.eb-*` utility classes, and `@media print` report rules.
- **21 Modular UI Components (`frontend/src/components/`):** `ActiveDatasetBar.tsx`, `AppFooter.tsx`, `AuditTrackerView.tsx` (including Admin **User & Role Governance**), `BrandLogo.tsx`, `DashboardView.tsx`, `DataImportView.tsx`, `DataValidationView.tsx`, `DateRangeFilter.tsx`, `ExceptionDetailModal.tsx`, `ExceptionTrackerView.tsx`, `Header.tsx`, `LoginPage.tsx`, `MachineComparisonSection.tsx`, `MultiSelectStageFilter.tsx`, `NotificationModal.tsx`, `PerformanceAnalysisView.tsx`, `ProductionPerformanceTrends.tsx`, `PublicLandingView.tsx`, `ReportsView.tsx`, `RulesConfigView.tsx`, `Sidebar.tsx`.
- **7 TypeScript Utilities (`frontend/src/utils/`):** `api.ts`, `dateRange.ts`, `download.ts`, `engine.ts`, `machineComparison.ts`, `spinningConstants.ts`, `supabaseClient.ts`.

### 2.2 Backend (`backend/` & Root `backend.py`)
- **Entry & Core (`backend/app/core/` & `database/`):** `backend.py`, `main.py`, `core/config.py`, `core/dependencies.py`, `core/security.py`, `database/supabase_client.py`.
- **11 FastAPI Routers (`backend/app/api/` — 57 Route Decorators):** `audit.py`, `auth.py`, `dashboard.py`, `data_import.py`, `exception.py`, `health.py`, `notification.py`, `reports.py`, `threshold.py`, `users.py`, `validation.py` (+ `__init__.py`).
- **8 SQLAlchemy ORM Modules (`backend/app/models/` — 9 Tables, 163 Columns):** `base.py`, `audit.py`, `batch.py`, `exception.py`, `notification.py`, `production.py`, `threshold.py`, `user.py` (+ `__init__.py`).
- **5 Pydantic v2 Schema Modules (`backend/app/schemas/`):** `exception.py`, `production.py`, `threshold.py`, `user.py`, `validation.py` (+ `__init__.py`).
- **14 Domain Services (`backend/app/services/`):** `audit_service.py`, `auth_service.py`, `bootstrap_service.py`, `dashboard_service.py`, `data_import_service.py`, `exception_service.py`, `kpi_service.py`, `notification_service.py`, `production_service.py`, `report_service.py`, `threshold_service.py`, `user_service.py`, `validation_service.py`, `validation_workflow_service.py` (+ `__init__.py`).
- **7 Utilities (`backend/app/utils/`):** `constants.py`, `dataset_scope.py`, `date_range.py`, `datetime_utils.py`, `erp_headers.py`, `spreadsheet_parser.py`, `upload_storage.py` (+ `__init__.py`).

### 2.3 Database, Migrations, Tests & Config
- **Database SQL (`database/`):** `supabase_schema.sql` (9 tables, 163 columns, 13 indexes, optional immutability trigger) & `seed_data.sql` (clean baseline defaults, zero pre-seeded users).
- **Migrations (`alembic/`):** Single consolidated revision `alembic/versions/0001_initial_migration.py` (`down_revision = None`), `alembic/env.py`, `alembic.ini`, `alembic/script.py.mako`.
- **Integration Suite (`backend/tests/test_api.py`):** 18 end-to-end PostgreSQL/FastAPI tests (`2,209` lines).
- **Configuration & Deployment:** `.env.example`, `backend/.env.example`, `backend/requirements.txt`, `package.json`, `tsconfig.json`, `vite.config.ts`, `pytest.ini`, `render.yaml`, `vercel.json`, `index.html`, `.gitignore`.
