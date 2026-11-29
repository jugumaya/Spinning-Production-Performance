# MVC Architecture Analysis & Design Blueprint

**Project:** Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Organization:** Euro Bangla IT — Spinning Division  
**Document Purpose:** Architectural audit of the existing codebase and a practical, non-destructive **Model-View-Controller (MVC)** alignment blueprint tailored to the project's actual FastAPI + React + Supabase PostgreSQL stack.  
**Implementation Status:** **Backend Layer Refactor Complete; Frontend MVC Hook Refactor Proposal Only** — Backend already uses 11 modular routers + 14 domain services + 9 model files + 7 schema files (`backend/app/`). Frontend MVC hook extraction from `App.tsx` and View components remains a design proposal.

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Current Architecture Audit](#2-current-architecture-audit)
   - [2.1 Actual Technology Stack](#21-actual-technology-stack)
   - [2.2 Backend Architecture Reality](#22-backend-architecture-reality)
   - [2.3 Frontend Architecture Reality](#23-frontend-architecture-reality)
   - [2.4 Database & Auth Integration Reality](#24-database--auth-integration-reality)
   - [2.5 How Existing Layers Currently Communicate (As-Is)](#25-how-existing-layers-currently-communicate-as-is)
3. [Applying MVC Architecture to This Project](#3-applying-mvc-architecture-to-this-project)
   - [3.1 What MVC Means in a FastAPI + React SPA](#31-what-mvc-means-in-a-fastapi--react-spa)
   - [3.2 Responsibilities of Model, View, and Controller](#32-responsibilities-of-model-view-and-controller)
   - [3.3 MVC Architecture Topology](#33-mvc-architecture-topology)
4. [Complete Mapping of Existing Files & Folders to MVC](#4-complete-mapping-of-existing-files--folders-to-mvc)
   - [4.1 Backend Files Mapped to MVC](#41-backend-files-mapped-to-mvc)
   - [4.2 Frontend Files Mapped to MVC](#42-frontend-files-mapped-to-mvc)
   - [4.3 Files Outside Classic M / V / C (Supporting Layers)](#43-files-outside-classic-m--v--c-supporting-layers)
5. [MVC Readiness Audit: Compliant vs. Needs Restructuring](#5-mvc-readiness-audit-compliant-vs-needs-restructuring)
   - [5.1 Files Already Aligned with MVC Principles](#51-files-already-aligned-with-mvc-principles)
   - [5.2 Files & Patterns Requiring Frontend Restructuring](#52-files--patterns-requiring-frontend-restructuring)
6. [Proposed MVC-Based Folder Structure](#6-proposed-mvc-based-folder-structure)
   - [6.1 Current Modular Backend Structure (Already Implemented)](#61-current-modular-backend-structure-already-implemented)
   - [6.2 Proposed Frontend Structure (React View + Controller Hooks + Client Models)](#62-proposed-frontend-structure-react-view--controller-hooks--client-models)
7. [End-to-End Data Flow Under MVC](#7-end-to-end-data-flow-under-mvc)
   - [7.1 Pipeline Overview Diagram](#71-pipeline-overview-diagram)
   - [7.2 Request-to-Render Sequence Diagram](#72-request-to-render-sequence-diagram)
   - [7.3 Step-by-Step Lifecycle Walkthrough](#73-step-by-step-lifecycle-walkthrough)
8. [Module-by-Module MVC Breakdown (All 8 Modules)](#8-module-by-module-mvc-breakdown-all-8-modules)
   - [8.1 Module 1: Data Import](#81-module-1-data-import)
   - [8.2 Module 2: Validation Lab](#82-module-2-validation-lab)
   - [8.3 Module 3: KPI Calculation and Analysis](#83-module-3-kpi-calculation-and-analysis)
   - [8.4 Module 4: Threshold Configuration](#84-module-4-threshold-configuration)
   - [8.5 Module 5: Exception Detection](#85-module-5-exception-detection)
   - [8.6 Module 6: Machine Analysis](#86-module-6-machine-analysis)
   - [8.7 Module 7: Audit Tracker and Alerts](#87-module-7-audit-tracker-and-alerts)
   - [8.8 Module 8: Reports and Dashboard](#88-module-8-reports-and-dashboard)
9. [MVC vs. Current FastAPI Layered Architecture](#9-mvc-vs-current-fastapi-layered-architecture)
   - [9.1 Side-by-Side Comparison](#91-side-by-side-comparison)
   - [9.2 Why Service-Backed MVC Fits This Project Best](#92-why-service-backed-mvc-fits-this-project-best)
10. [Safe Incremental Migration Roadmap](#10-safe-incremental-migration-roadmap)

---

## 1. Executive Summary

The **Spinning Production Performance Monitoring, Analysis and Exception Detection System** operates as a standalone analytical companion alongside Euro Bangla IT's existing Spinning ERP. Finalized ERP production logs (CSV/XLSX) are imported, validated through a two-tier quality gate, evaluated using deterministic spinning KPI formulas and configurable stage/machine thresholds, audited for exceptions and downtime maintenance incidents, and surfaced via interactive dashboards and executive reports.

A complete repository audit (**~10,500 lines** of Python across `backend/app/` and **~28,350 lines** of TypeScript/TSX across `frontend/src/`) shows a clean split between the **already-modularized backend** and the **frontend SPA**:

- **Backend (`backend/app/`):** Implements a **Layer-Based Modular Architecture** (`API Routers (11) -> Services (14) -> ORM Models (9 files / 10 tables) & Pydantic Schemas (7 files) -> Supabase PostgreSQL`), keeping HTTP routing thin in `backend/app/api/*.py` (`58–311` lines each) and isolating business logic cleanly inside `backend/app/services/*.py` and `backend/app/utils/*.py`.
- **Frontend (`frontend/src/`):** Uses a **monolithic root state container (`App.tsx`, 1,581 lines)** paired with a flat `components/` folder (`22` files) and a client-side analytical engine (`utils/engine.ts`, **1,221 lines** + `utils/machineComparison.ts`, **693 lines**). Six View components bypass the central controller to make direct `apiFetch` calls, while analytical Views import helper projections inside JSX render scopes.

This document records the verified current architecture and defines how to evolve the remaining frontend layer into a **pragmatic, clean MVC architecture**—preserving every existing technology, database schema, ERP import contract, and feature—without rewriting the application or introducing unnecessary framework churn.

---

## 2. Current Architecture Audit

### 2.1 Actual Technology Stack

An inspection of `package.json`, `vite.config.ts`, `tsconfig.json`, `backend/requirements.txt`, `alembic/`, and `backend/app/main.py` confirms the exact runtime stack:

| Layer | Stated Overview | Verified Implementation in Codebase |
| :--- | :--- | :--- |
| **Backend Framework** | Python, FastAPI | Python `3.11+` (`backend/requirements.txt`), **FastAPI** (`>=0.110.0,<0.163.0`), **Uvicorn** (`>=0.27.0,<0.35.0`), `python-multipart` |
| **Data Processing & Exports** | Pandas | **Pandas** (`>=2.2.0,<3.0.0`), **NumPy** (`>=1.26.0,<2.3.0`), **OpenPyXL**, **xlrd**, plus a pure-Python vector PDF generator (`_BlueWhitePdfDocument` in `report_service.py`) |
| **ORM & Database** | Supabase PostgreSQL | **SQLAlchemy 2.x** (synchronous `SessionLocal` in `supabase_client.py`), **Psycopg 3** (`psycopg[binary]`), **Alembic** (`0001_initial_migration`), **Supabase PostgreSQL** (`10` tables, `181` columns, `14` indexes) |
| **Authentication & RBAC** | — | **Supabase Auth** (`@supabase/supabase-js` on client, JWKS `ES256`/`RS256` + `HS256` verification in `core/security.py`) + **FastAPI DB-backed RBAC** (`operator`, `production_manager`, `admin`) |
| **Frontend Framework** | React.js, JavaScript | **React 19.0.1** with **TypeScript** (`.tsx` / `.ts` files compiled by **Vite 8**; `tsconfig.json` has `allowJs: true`) |
| **Styling** | Tailwind CSS | **Tailwind CSS v4** (`@tailwindcss/vite`, `@import "tailwindcss";` in `frontend/src/index.css`) + `lucide-react` icons |
| **Charting & Client Export** | Chart.js | **Chart.js 4.6.1** via `react-chartjs-2` (`5.3.1`), plus client-side `jspdf` / `jspdf-autotable` and SheetJS `xlsx` |

> **Important Note on TypeScript vs. JavaScript:** Although the project brief refers to JavaScript, the active frontend is 100% written in **TypeScript** (`~28,350` lines across `.ts`/`.tsx` files). Any MVC reorganization should preserve TypeScript types (`frontend/src/types/index.ts`) rather than downgrading `.tsx` files to `.js`.

---

### 2.2 Backend Architecture Reality

The backend entry point (`backend/app/main.py`, `116` lines) configures CORS, global exception handlers, and lifespan startup (`bootstrap_service.init_database_defaults()`), then mounts **11 thin FastAPI routers** (`56` handler functions / `62` HTTP route bindings) registered via `ALL_ROUTERS` in `backend/app/api/__init__.py`:

1. `health.py` (`58L`) — `/api/health`
2. `auth.py` (`116L`) — `/api/auth/*`
3. `dashboard.py` (`74L`) — `/api/summary`, `/api/records`
4. `data_import.py` (`311L`) — `/api/import/*`, `/api/upload*`, `/api/imports*`, `/api/datasets/deactivate`, `/api/reset-sample`
5. `validation.py` (`259L`) — `/api/records/edit`, `/api/records/by-index/*`, `/api/validation*`, `/api/export*`
6. `exception.py` (`95L`) — `/api/exceptions*`
7. `threshold.py` (`139L`) — `/api/rules*`, `/api/threshold-requests*`
8. `maintenance.py` (`112L`) — `/api/maintenance*`
9. `notification.py` (`135L`) — `/api/notifications*`
10. `audit.py` (`109L`) — `/api/audit-events*`
11. `reports.py` (`174L`) — `/api/reports/preview/*`, `/api/reports/export/*`, `/api/reports/csv`

Supporting modules under `backend/app/`:
- `models/` (`9` files, `10` ORM classes): `base.py` (`Base`, `FlexibleUTCDateTime`), `user.py` (`DBUser`), `production.py` (`DBProductionRecord`), `batch.py` (`DBImportBatch`, `DBValidationError`), `exception.py` (`DBPerformanceException`), `threshold.py` (`DBConfigRule`, `DBThresholdApprovalRequest`), `maintenance.py` (`DBMaintenanceIncident`), `notification.py` (`DBAppNotification`), `audit.py` (`DBAuditEvent`).
- `schemas/` (`7` files): `audit.py`, `data_import.py`, `exception.py`, `notification.py`, `production.py`, `threshold.py`, `validation.py`.
- `services/` (`14` modules): `audit_service.py`, `auth_service.py`, `bootstrap_service.py`, `dashboard_service.py`, `data_import_service.py`, `exception_service.py`, `kpi_service.py`, `maintenance_service.py`, `notification_service.py`, `production_service.py`, `report_service.py`, `threshold_service.py`, `validation_service.py`, `validation_workflow_service.py`.
- `core/`: `config.py` (`322L`), `security.py` (`196L`), `dependencies.py` (`234L`).
- `database/`: `supabase_client.py` (`69L`).
- `utils/`: `constants.py` (`193L`), `dataset_scope.py` (`131L`), `date_range.py` (`15L`), `datetime_utils.py` (`42L`), `erp_headers.py` (`288L`), `spreadsheet_parser.py` (`252L`), `upload_storage.py` (`49L`).

**Key Backend Structural Finding:**  
The backend has already been cleanly refactored into a unidirectional layered architecture (`API -> Services -> Models / Database`), keeping every router concise (`58–311` lines) and isolating business rules, parsing, KPIs, and exports inside domain services and utilities.

---

### 2.3 Frontend Architecture Reality

The frontend entry point (`frontend/src/main.tsx`, `8` lines) mounts `frontend/src/App.tsx` (**1,581 lines**), which simultaneously acts as:
- **Client-side Router:** Tab state (`activeTab`), view gate (`landing` / `login` / `app`), and URL query parameter syncing (`?tab=...`).
- **Authentication Coordinator:** Supabase session restoration, password recovery URL detection, `/api/auth/me` profile hydration, and logout handlers.
- **Global State Store:** ~30 `useState` hooks storing `records`, `validationRecords`, `validationErrors`, `exceptions`, `rules`, `importHistory`, `auditEvents`, `notifications`, `notificationSettings`, `thresholdApprovalRequests`, `maintenanceIncidents`, `aggregates`, `stagesData`, `shiftsData`, `machinesData`, and `datesData`.
- **API Orchestrator:** `loadAllData()` issues parallel `apiFetch` calls across 10+ backend endpoints, plus mutation handlers (`handleIngestRecords`, `handleEditRecord`, `handleDeleteRecord`, `handleResolveValidationIssue`, `handleSaveRules`, `handleUpdateExceptionStatus`, maintenance CRUD, notification actions).

Meanwhile, the 22 components under `frontend/src/components/` are a mix of:
- **Pure Presentational Views (12 files):** Receive props and trigger callbacks (`Header.tsx`, `Sidebar.tsx`, `AppFooter.tsx`, `BrandLogo.tsx`, `ExceptionDetailModal.tsx`, `NotificationModal.tsx`, `ExceptionTrackerView.tsx`, `MaintenanceView.tsx`, `PublicLandingView.tsx`, `ActiveDatasetBar.tsx`, `DateRangeFilter.tsx`, `MultiSelectStageFilter.tsx`).
- **View + Direct Controller Mixing (6 files):** Components directly calling `apiFetch()` or `supabase` (`DataImportView.tsx`, `DataValidationView.tsx`, `ReportsView.tsx`, `RulesConfigView.tsx`, `LoginPage.tsx`, `AuditTrackerView.tsx`).
- **View + Client-Side Model Mixing (4 files):** Components importing calculation/validation rules from `utils/engine.ts` (`1,221L`) and `utils/machineComparison.ts` (`693L`) (`DashboardView.tsx`, `PerformanceAnalysisView.tsx`, `ProductionPerformanceTrends.tsx`, `MachineComparisonSection.tsx`), plus client-side Excel/PDF generation in `ProductionPerformanceTrends.tsx` and `ReportsView.tsx`.

---

### 2.4 Database & Auth Integration Reality

- **Supabase PostgreSQL (`database/supabase_schema.sql` & `alembic/versions/`):** Stores batches, production rows, validation errors, threshold rules, threshold approval requests, exceptions, audit events, notifications, notification settings, maintenance incidents, and user profiles. Note that the schema deliberately relies on application-managed `batch_id` / `record_id` / `user_id` identifiers (**0 SQL foreign keys**), making Model/Service-level referential integrity in the backend especially important.
- **Hybrid Auth Flow:** The React frontend authenticates users directly with Supabase Auth (`supabaseClient.ts`), obtains a JWT, attaches `Authorization: Bearer <token>` in `utils/api.ts`, and the FastAPI backend verifies the JWT (`core/security.py`) and maps `sub` / `email` to `UserProfile` RBAC permissions (`core/dependencies.py`).

---

### 2.5 How Existing Layers Currently Communicate (As-Is)

Understanding how requests and state currently travel across files explains why certain components are tightly coupled today:

```mermaid
flowchart LR
    subgraph CurrentFE["Current Frontend (React + TypeScript)"]
        ViewsClean["12 Pure Views<br/>(Dashboard/Exceptions/Maintenance/Modals)"]
        ViewsRogue["6 Direct-API Views<br/>(Import, Validation, Reports, Rules, Login, Audit)"]
        AppTSX["App.tsx (1,581L)<br/>State Store + loadAllData() + Handlers"]
        EngineTS["utils/engine.ts & machineComparison.ts<br/>Client Validation/KPI/Status Duplication"]
        ApiTS["utils/api.ts (apiFetch)<br/>+ supabaseClient.ts"]
    end

    subgraph CurrentBE["Current Backend (FastAPI Layered Modular)"]
        ThinRoutes["11 Thin Routers (backend/app/api/)<br/>(health, auth, dashboard, data_import, validation,<br/>exception, threshold, maintenance, notification, audit, reports)"]
        Services["14 Domain Services (backend/app/services/)<br/>(import, validation, workflow, kpi, threshold, exception,<br/>maintenance, notification, audit, report, bootstrap)"]
        Schemas["7 Schema Files (backend/app/schemas/)"]
        Models["9 Model Files (backend/app/models/)"]
    end

    DB[("Supabase PostgreSQL")]

    ViewsClean -->|"Props & Callbacks"| AppTSX
    ViewsClean -->|"Imports KPI/Status Math"| EngineTS
    ViewsRogue -->|"Direct apiFetch() / supabase"| ApiTS
    AppTSX -->|"10+ Parallel apiFetch() Calls"| ApiTS
    ApiTS -->|"HTTP + Bearer JWT"| ThinRoutes
    ThinRoutes -->|"Validate DTOs"| Schemas
    ThinRoutes -->|"Delegate Logic"| Services
    Services -->|"ORM Queries"| Models
    Models <-->|"SQLAlchemy SessionLocal (Psycopg 3)"| DB
```

1. **Frontend → Backend Transport:** Both `App.tsx` (via `loadAllData()` and central mutation callbacks) and 6 individual View components (`DataImportView.tsx`, `DataValidationView.tsx`, `ReportsView.tsx`, `RulesConfigView.tsx`, `LoginPage.tsx`, `AuditTrackerView.tsx`) call `apiFetch()` in `frontend/src/utils/api.ts` (or `supabaseClient.ts` directly). `apiFetch()` attaches the Supabase JWT `Authorization: Bearer <token>` header and retries once on `401` after refreshing the session.
2. **Backend Request Entry & Auth Guard:** In development, Vite (`vite.config.ts`) proxies `/api/*` to FastAPI on port `8000`; in production, requests hit `backend/app/main.py` directly. FastAPI routes inject `get_db()` and `get_current_user()` / `require_production_manager_or_admin()` / `require_admin()` from `core/dependencies.py` and validate payloads via `backend/app/schemas/*.py`.
3. **Router → Service → Model Separation:** All 11 FastAPI routers in `backend/app/api/` delegate domain calculations, Two-Tier validation, threshold evaluation, maintenance MTTR, and report building strictly to the 14 service modules in `backend/app/services/`, which query PostgreSQL through the 9 modular SQLAlchemy files in `backend/app/models/`.
4. **Backend → Frontend State Synchronization:** After mutations (upload, edit, revalidate, rule update), `App.tsx` triggers `loadAllData()` to re-fetch `/api/summary`, `/api/records`, `/api/validation-errors`, `/api/exceptions`, `/api/rules`, `/api/imports`, `/api/audit-events`, `/api/notifications`, `/api/threshold-requests`, and `/api/maintenance`, then passes slices down as props—while analytical views (`DashboardView`, `PerformanceAnalysisView`, `ProductionPerformanceTrends`, `ReportsView`) additionally pass `records` through `utils/engine.ts` and `utils/machineComparison.ts` during render.

---

## 3. Applying MVC Architecture to This Project

### 3.1 What MVC Means in a FastAPI + React SPA

Classical textbook MVC (such as Django MVT or server-rendered Rails/ASP.NET) renders HTML templates directly on the backend. Because Euro Bangla IT's system is a **decoupled REST API (FastAPI) + Single-Page Application (React + TypeScript)**, MVC applies across **two synchronized tiers** rather than forcing HTML rendering onto Python:

1. **Backend MVC (System of Record & Authoritative Business Tier):**
   - **Model:** SQLAlchemy ORM entities + Domain Services (ERP ingestion parsing, Two-Tier validation rules, spinning KPI calculations, threshold rule evaluation, exception generation, maintenance downtime reconciliation, report data assembly).
   - **Controller:** FastAPI APIRouters (`backend/app/api/*.py`)—strictly responsible for HTTP request parsing, Pydantic input validation, RBAC dependency checks, invoking Model/Service methods, transaction commit/rollback boundaries, and returning JSON/file responses.
   - **View (Backend Representation):** Pydantic Response Schemas (`schemas/`) and binary/tabular Renderers (PDF vector builder, XLSX/CSV serializers) that serialize Model data for API consumers.

2. **Frontend MVC (Interactive Presentation & Client Workflow Tier):**
   - **Model (Client State & Domain Contracts):** TypeScript domain interfaces (`types/`), centralized API state repositories/stores, and pure client-side view-projection helpers (e.g., same-stage machine pairing and date-window slicing—without duplicating authoritative server KPI/exception mutations).
   - **View (UI Components):** Stateless or UI-only-state React `.tsx` components, Tailwind layouts, and Chart.js `<Bar />` / `<Line />` / `<Doughnut />` canvases that strictly render props and emit user intent events.
   - **Controller (Frontend Controllers / Custom Hooks):** `useAuthController`, `useDatasetController`, `useValidationController`, `useAnalyticsController`, `useRulesController`, `useExceptionsController`, `useMaintenanceController`, `useAuditNotificationsController`, `useReportsController`—handling `apiFetch` calls, optimistic/loading states, navigation transitions, and error handling outside `.tsx` view markup.

---

### 3.2 Responsibilities of Model, View, and Controller

| MVC Layer | Strict Responsibilities in Euro Bangla IT System | What Must NEVER Live Here |
| :--- | :--- | :--- |
| **Model** *(Backend ORM + Domain Services; Frontend Types + State Stores)* | • Database table definitions (`Spinning` ORM entities) and queries.<br>• ERP CSV/XLSX column mapping & sanitization.<br>• Two-Tier data validation (`validate_row_two_tier`).<br>• Spinning KPI formulas (Target Achievement %, Net Wastage kg, Wastage %, Yield %, Total Downtime).<br>• Threshold rule matching & Exception creation.<br>• Machine benchmarking & Maintenance reconciliation.<br>• Audit log recording & Notification creation.<br>• Report aggregation datasets. | • FastAPI `HTTPException`, `Request`, `Response`, status codes.<br>• JSX markup, Tailwind CSS classes, Chart.js canvas config.<br>• Direct DOM manipulation or `window.history`. |
| **View** *(React `.tsx` UI Components + Backend PDF/XLSX/JSON Serializers)* | • Rendering dashboards, tables, filters, forms, modals, and Chart.js charts.<br>• Formatting numbers, dates, severity badges, and printable layouts.<br>• Capturing user actions (file drop, inline edit save, threshold slider/input, status change) and calling Controller callbacks.<br>• Managing ephemeral UI-only state (modal open/close, active sub-tab, search text, dropdown toggle).<br>• Backend: Pydantic response DTOs & PDF/XLSX byte stream formatting. | • Direct `apiFetch()` / `fetch()` / `supabase` network calls inside page JSX.<br>• Re-implementing authoritative KPI or exception detection rules.<br>• Raw SQL queries or database session handling. |
| **Controller** *(FastAPI Route Handlers + React Controller Hooks)* | • **Backend:** Receiving HTTP requests, enforcing RBAC (`get_current_user`, `require_production_manager_or_admin`, `require_admin`), validating payloads via Pydantic, orchestrating Model/Service calls, managing DB `commit()`/`rollback()`, returning HTTP responses.<br>• **Frontend:** Coordinating `apiFetch` calls, managing domain loading/error states, synchronizing active `batch_id` scope, handling auth lifecycle & tab navigation, passing clean state + handlers into Views. | • **Backend:** Multi-hundred-line Pandas loops, business threshold math, or raw SQL aggregations inline inside `@router` functions.<br>• **Frontend:** Monolithic 1,581-line `App.tsx` containing all 8 modules' `fetch` and `useState` logic together. |

---

### 3.3 MVC Architecture Topology

```mermaid
flowchart TB
    subgraph Client["Frontend Tier (React 19 + TypeScript + Chart.js)"]
        V["VIEW Layer<br/>Pure UI Components (.tsx), Chart.js Canvases, Modals, Tables"]
        FC["FRONTEND CONTROLLER Layer<br/>Custom Controller Hooks (useImport, useValidation, useRules, useReports...)"]
        FM["CLIENT MODEL Layer<br/>TypeScript Types, Active Dataset State, View Projections"]
    end

    subgraph Network["HTTP / REST + JWT Bearer Boundary"]
        API["apiFetch() + Supabase JWT + Pydantic JSON / Binary Streams"]
    end

    subgraph Server["Backend Tier (Python FastAPI)"]
        BC["BACKEND CONTROLLER Layer<br/>Thin FastAPI Routers + RBAC Dependencies"]
        BM["MODEL Layer (Domain Services + ORM)<br/>data_import_service, validation_service, validation_workflow_service,<br/>kpi_service, threshold_service, exception_service, report_service<br/>+ SQLAlchemy 2.x Models"]
        RV["RESPONSE VIEW / SERIALIZER Layer<br/>Pydantic Output Schemas + PDF / XLSX / CSV Builders"]
    end

    subgraph Data["External & Persistence Tier"]
        ERP["Spinning ERP<br/>CSV / Excel Export"]
        DB[("Supabase PostgreSQL<br/>10 Tables + Alembic")]
        AUTH["Supabase Auth<br/>JWT / JWKS"]
    end

    ERP -->|"Manual File Export"| V
    V -->|"User Events (onUpload, onEdit, onFilter)"| FC
    FC -->|"Updates State"| FM
    FM -->|"Props & Derived View Data"| V
    FC <-->|"REST JSON / File Upload & Download"| API
    API <--> BC
    BC -->|"Validates Auth via"| AUTH
    BC -->|"Delegates Business Logic"| BM
    BM <-->|"SQLAlchemy ORM (Psycopg 3)"| DB
    BM -->|"Domain Results"| RV
    RV -->|"JSON / PDF / XLSX"| BC
```

---

## 4. Complete Mapping of Existing Files & Folders to MVC

Because real-world FastAPI + React systems include infrastructure, configuration, and security utilities that predate or sit outside strict M/V/C buckets, every existing file is categorized explicitly below.

### 4.1 Backend Files Mapped to MVC

| Existing File Path | Lines | Current Role | Target MVC Classification | Restructuring Needed? |
| :--- | :---: | :--- | :--- | :--- |
| `backend/app/models/*.py` (`9` files + `__init__.py`) | 354 | Modular SQLAlchemy 2.x ORM table models (`audit`, `base`, `batch`, `exception`, `maintenance`, `notification`, `production`, `threshold`, `user`) | **Model (Persistence Data Entities)** | Completed — cleanly split by entity |
| `backend/app/schemas/*.py` (`7` files + `__init__.py`) | 321 | Modular Pydantic v2 request/response validation contracts | **Model / Serialization Contract (API DTOs)** | Completed — cleanly split by domain |
| `backend/app/services/data_import_service.py` | 1,031 | ERP file staging, ingestion, batch switching, deletion, reset | **Model (Domain Service)** | Completed |
| `backend/app/services/validation_service.py` & `validation_workflow_service.py` | 547 / 1,016 | Two-Tier validation engine & Validation Lab edit/revalidation/release workflows | **Model (Domain Service)** | Completed |
| `backend/app/services/kpi_service.py` & `production_service.py` | 186 / 1,100 | Ratio-of-sums KPI formulas, breakdown matrices, recomputation helpers | **Model (Domain Service)** | Completed |
| `backend/app/services/threshold_service.py` & `exception_service.py` | 834 / 238 | Global/stage/machine thresholds, approval flow, exception lifecycle | **Model (Domain Service)** | Completed |
| `backend/app/services/maintenance_service.py`, `notification_service.py`, `audit_service.py`, `auth_service.py`, `dashboard_service.py`, `bootstrap_service.py` | 1,352 total | Maintenance MTTR/sync, notifications, audit immutability, auth sync, summary, startup defaults | **Model (Domain Service)** | Completed |
| `backend/app/services/report_service.py` | 1,739 | Report datasets + pure-Python PDF (`_BlueWhitePdfDocument`) & XLSX/CSV generation | **Model (Report Data)** + **View (PDF/XLSX Renderers)** | Optional split: separate data builders from renderers if desired |
| `backend/app/api/*.py` (`11` thin routers) | 58–311 | `health`, `auth`, `dashboard`, `data_import`, `validation`, `exception`, `threshold`, `maintenance`, `notification`, `audit`, `reports` | **Controller** | Completed — all routers are thin HTTP + RBAC coordinators |

---

### 4.2 Frontend Files Mapped to MVC

| Existing File Path | Lines | Current Role | Target MVC Classification | Restructuring Needed? |
| :--- | :---: | :--- | :--- | :--- |
| `frontend/src/types/index.ts` | 626 | All TypeScript interfaces (`ProductionRecord`, `PerformanceException`, `ThresholdRules`, etc.) | **Model (Data Contracts)** | Split optionally into `types/` module files once refactored |
| `frontend/src/App.tsx` | 1,581 | Root state container, auth lifecycle, tab routing, 10-endpoint `loadAllData()`, all handlers | **God-Controller + Global Store** | **Yes (High Priority)** — extract domain hooks (`controllers/`) and keep `App.tsx` as thin App Shell + View Switcher |
| `frontend/src/utils/engine.ts` | 1,221 | Client KPI math, Two-Tier validation, machine status evaluation, exception rules | **Client Model (Duplicated Domain Logic)** | **Yes** — separate pure display helpers from authoritative rules that belong on backend `Model` |
| `frontend/src/utils/machineComparison.ts` | 693 | Same-stage machine pairing, shift breakdown, maintenance reconciliation | **Client Model (Analytical Projection)** | Move to `frontend/src/models/machineComparison.ts` (keep pure, remove duplicate validation checks) |
| `frontend/src/components/DataValidationView.tsx` | 3,485 | Validation UI + direct `apiFetch` calls + XLSX export | **View + Embedded Controller + Export Logic** | **Yes** — extract `apiFetch` calls into `useValidationController` |
| `frontend/src/components/PerformanceAnalysisView.tsx` | 2,888 | KPI Analysis UI + Chart.js + imports `engine.ts` status/KPI functions | **View + Embedded Client Model** | **Yes** — compute/receive status projections via controller/model hook |
| `frontend/src/components/DataImportView.tsx` | 2,158 | Upload UI + direct `apiFetch`/XHR calls + client XLSX parsing | **View + Embedded Controller** | **Yes** — move `/api/import/*` & `/api/imports/*` calls into `useImportController` |
| `frontend/src/components/ReportsView.tsx` | 2,151 | Report preview/export UI + Chart.js + 3 `apiFetch` calls + `engine.ts` | **View + Embedded Controller + Model** | **Yes** — move report fetch/download calls into `useReportsController` |
| `frontend/src/components/ProductionPerformanceTrends.tsx` | 1,545 | Unified trend Chart.js panel + `jsPDF` + `XLSX` + `engine.ts` | **View + Client Export Utility** | **Yes** — extract `jsPDF`/`XLSX` builders to `utils/exportBuilders.ts` |
| `frontend/src/components/RulesConfigView.tsx` | 1,381 | Rules configuration UI + direct `/api/rules/machines` `apiFetch` + `engine.ts` | **View + Embedded Controller** | **Yes** — move `/api/rules/machines` fetch into `useRulesController` |
| `frontend/src/components/DashboardView.tsx` | 1,116 | Executive KPI dashboard UI + imports `engine.ts` & `machineComparison.ts` | **View + Light Projection** | Minor — pass precomputed metrics via `useDashboardController` |
| `frontend/src/components/LoginPage.tsx` | 781 | Auth UI + direct `supabase.auth.*` + `/api/auth/sync` `apiFetch` | **View + Embedded Auth Controller** | **Yes** — extract sign-in/reset/sync flow to `useAuthController` |
| `frontend/src/components/AuditTrackerView.tsx` | 1,308 | Audit log + alert center UI + direct `supabase` import | **View + Minor Auth Check** | Minor — remove direct `supabase` dependency via `useAuthController` |
| `frontend/src/components/MaintenanceView.tsx` | 1,529 | Maintenance log CRUD UI + Chart.js charts (all mutations via props) | **View** | No — already clean props-driven View |
| `frontend/src/components/NotificationModal.tsx` | 1,437 | Notification hub, alert acknowledgement, threshold approvals modal | **View** | No — pure props-driven View |
| `frontend/src/components/ExceptionTrackerView.tsx` | 1,032 | Exception triage table, severity filters, bulk status actions | **View** | No — pure props-driven View |
| `frontend/src/components/MachineComparisonSection.tsx` | 322 | Side-by-side same-stage machine comparison + Chart.js | **View** | Minor — receive computed comparison metrics from `useMachineAnalysisController` |
| `frontend/src/components/PublicLandingView.tsx` | 590 | Public overview landing page | **View** | No |
| `frontend/src/components/ActiveDatasetBar.tsx` | 339 | Active batch switcher bar | **View** | No |
| `frontend/src/components/DateRangeFilter.tsx` | 293 | Reusable date window picker UI | **View** | No |
| `frontend/src/components/MultiSelectStageFilter.tsx` | 214 | Multi-stage dropdown filter UI | **View** | No |
| `frontend/src/components/Sidebar.tsx` | 279 | Dark navy navigation sidebar | **View** | No |
| `frontend/src/components/Header.tsx` | 226 | Top navigation bar & user profile menu | **View** | No |
| `frontend/src/components/ExceptionDetailModal.tsx` | 238 | Exception inspection & status transition modal | **View** | No |
| `frontend/src/components/BrandLogo.tsx` | 58 | SVG/brand emblem component | **View** | No |
| `frontend/src/components/AppFooter.tsx` | 54 | Global application footer | **View** | No |

---

### 4.3 Files Outside Classic M / V / C (Supporting Layers)

Not every file in a production FastAPI + React + Supabase project fits into Model, View, or Controller. Trying to force these into `models/`, `views/`, or `controllers/` creates awkward coupling. They belong in explicit **Infrastructure / Cross-Cutting / Configuration** layers:

| File / Folder | Purpose | Why It Sits Outside Classic M/V/C |
| :--- | :--- | :--- |
| `backend/app/main.py` (`116L`), `backend.py`, `backend/backend.py` | ASGI FastAPI bootstrap, lifespan hook, CORS, global error middleware | **Application Composition Root & HTTP Middleware** (wires Controllers together) |
| `backend/app/core/config.py` (`322L`) | `Settings` dataclass, environment variables, CORS origins, Supabase/PostgreSQL URL resolution | **Configuration Layer** (environment wiring shared by DB, Security, and Controllers) |
| `backend/app/core/security.py` (`196L`) | Supabase JWKS (`ES256`/`RS256`) + `HS256` JWT decoding & signature verification | **Security / Authentication Infrastructure** |
| `backend/app/core/dependencies.py` (`234L`) | `get_db()`, `get_current_user()`, `require_production_manager_or_admin()`, `require_admin()`, `require_audit_reader()` | **Dependency Injection & RBAC Guards** (FastAPI middleware/guards injected into Controllers) |
| `backend/app/database/supabase_client.py` (`69L`) | SQLAlchemy `create_engine`, `SessionLocal`, connection pooling | **Database Infrastructure Adapter** |
| `backend/app/schemas/*.py` (`7` files) | Pydantic v2 request/response contracts | **API Serialization & Boundary DTOs** (validates inputs entering Controllers and shapes JSON exiting Views) |
| `backend/app/utils/*` (`constants.py`, `dataset_scope.py`, `date_range.py`, `datetime_utils.py`, `erp_headers.py`, `spreadsheet_parser.py`, `upload_storage.py`) | Shared spinning stage constants, `resolve_dataset_scope()`, ISO date helpers, ERP alias mapping, spreadsheet sanitization | **Shared Cross-Layer Utilities** |
| `alembic/` (`env.py`, `0001_initial_migration.py`) & `alembic.ini` | Consolidated DDL baseline schema migration | **Database Migration Tooling** (dev/ops lifecycle, not runtime MVC) |
| `database/supabase.sql`, `database/supabase_schema.sql`, `database/seed_data.sql` | Reference SQL DDL and optional seed SQL | **Database Provisioning Scripts** |
| `backend/tests/test_api.py` & `pytest.ini` | Automated API integration/unit tests (`17` tests) | **Test Suite** |
| `frontend/src/utils/api.ts` (`75L`) | `apiFetch()` wrapper injecting Supabase Bearer token & handling 401 refresh retry | **HTTP Transport Client** |
| `frontend/src/utils/supabaseClient.ts` (`128L`) | Supabase Auth SDK singleton + Remember Me persistence | **External Auth SDK Adapter** |
| `frontend/src/utils/dateRange.ts`, `download.ts`, `spinningConstants.ts`, `maintenanceConstants.ts` | Static domain lookup lists, sanitized export helpers & date formatting utilities | **Shared Constants & Pure Formatting Utilities** |
| `frontend/src/main.tsx` (`8L`), `frontend/src/index.css`, `index.html` | React DOM mount, Tailwind CSS v4 entry, HTML shell | **Frontend Entry & Styling Root** |
| `frontend/src/assets/images/*` & `public/*` | Mill photography, brand logos (`eurobangla-logo.png`), and sample ERP CSV fixtures | **Static View Assets & Sample Test Fixtures** |
| `package.json`, `vite.config.ts`, `tsconfig.json`, `render.yaml`, `vercel.json`, `.env.example` | Build, proxy (`/api -> :8000`), TypeScript, and deployment manifests | **Build & Deployment Configuration** |
| `README.md`, `FILE_STRUCTURE_DOCUMENTATION.md`, `COMMANDS.md`, `MVC.md`, `docs/*` | Technical documentation | **Documentation** |

---

## 5. MVC Readiness Audit: Compliant vs. Needs Restructuring

### 5.1 Files Already Aligned with MVC Principles

1. **ORM Data Layer (`backend/app/models/*.py` — 9 files):** Pure SQLAlchemy 2.x table mappings with zero HTTP or UI coupling.
2. **Backend Domain Services (`backend/app/services/*.py` — 14 files):** Clean Python modules isolating import, validation, KPI ratios, thresholds, exceptions, maintenance, notifications, audit, bootstrap, and report builders.
3. **Thin Backend Controllers (`backend/app/api/*.py` — 11 routers):** All routers stay concise (`58–311` lines), enforce RBAC via `Depends(...)`, validate payloads with Pydantic schemas, and delegate business workflows cleanly.
4. **Props-Driven React Views (`Sidebar.tsx`, `Header.tsx`, `AppFooter.tsx`, `BrandLogo.tsx`, `ExceptionDetailModal.tsx`, `NotificationModal.tsx`, `ExceptionTrackerView.tsx`, `MaintenanceView.tsx`, `PublicLandingView.tsx`, `ActiveDatasetBar.tsx`, `DateRangeFilter.tsx`, `MultiSelectStageFilter.tsx`):** Zero direct `apiFetch` calls; all domain data arrives via props and user intents bubble up via callbacks.

---

### 5.2 Files & Patterns Requiring Frontend Restructuring

| Refactoring Target | Severity | Concrete Violation Observed in Codebase | Recommended MVC Fix |
| :--- | :---: | :--- | :--- |
| **`frontend/src/App.tsx` (`1,581L`)** | **Critical** | Acts as both Router/View shell and monolithic Controller managing ~30 state variables, auth bootstrapping, 10 parallel API fetches (`loadAllData`), and mutation handlers across all 8 modules. | Extract domain-specific Controller hooks (`useAuthController`, `useDatasetController`, `useValidationController`, `useRulesController`, `useExceptionsController`, `useMaintenanceController`, `useAuditAlertsController`), leaving `App.tsx` (<250 lines) to compose layout + route Views. |
| **`frontend/src/utils/engine.ts` (`1,221L`)** | **High** | Duplicates authoritative backend logic in the browser (`processRawDataset` Two-Tier validation, `evaluateMachinePerformanceStatus`, `detectExceptions`, `computeAggregates`). Risk of frontend/backend rule drift. | Rely on backend **Model/Services** as the single source of truth for validation, KPIs, and exception detection; trim `engine.ts` down to lightweight client-side preview/UI projection helpers (`frontend/src/models/`). |
| **Direct `apiFetch` in 6 View Components** | **High** | `DataImportView.tsx`, `DataValidationView.tsx`, `ReportsView.tsx`, `RulesConfigView.tsx`, `LoginPage.tsx`, and `AuditTrackerView.tsx` bypass `App.tsx` and mix network I/O with JSX. | Move all `apiFetch` and `supabase` calls out of `.tsx` Views into their corresponding Frontend Controller hooks/services. |
| **Client Export Code in Views (`ProductionPerformanceTrends.tsx`, `ReportsView.tsx`, `DataValidationView.tsx`)** | **Medium** | Inline SheetJS (`XLSX`) workbook builders and `jsPDF` table coordinate scripts sit inside React components. | Extract client export formatting into `frontend/src/views/renderers/` or `frontend/src/utils/exportFormatters.ts`, or rely on backend `/api/reports/export/*` where identical. |

---

## 6. Proposed MVC-Based Folder Structure

The structure below evolves the **existing** FastAPI + React + TypeScript layout incrementally—avoiding unnecessary directory bloat or breaking Vite/FastAPI conventions.

### 6.1 Current Modular Backend Structure (Already Implemented)

```text
backend/
├── backend.py                         # Uvicorn runner entry point
├── requirements.txt
├── tests/
│   └── test_api.py
└── app/
    ├── main.py                        # FastAPI composition root, CORS, lifespan, error handlers
    ├── core/                          # [Infrastructure] Config, JWT security, RBAC dependencies
    │   ├── config.py
    │   ├── security.py
    │   └── dependencies.py
    ├── database/                      # [Infrastructure] SQLAlchemy engine & SessionLocal
    │   └── supabase_client.py
    ├── models/                        # [MODEL - Persistence Layer] Modular SQLAlchemy 2.x ORM Entities
    │   ├── __init__.py
    │   ├── audit.py
    │   ├── base.py
    │   ├── batch.py
    │   ├── exception.py
    │   ├── maintenance.py
    │   ├── notification.py
    │   ├── production.py
    │   ├── threshold.py
    │   └── user.py
    ├── services/                      # [MODEL - Domain & Business Logic Layer] (14 services)
    │   ├── __init__.py
    │   ├── audit_service.py
    │   ├── auth_service.py
    │   ├── bootstrap_service.py
    │   ├── dashboard_service.py
    │   ├── data_import_service.py
    │   ├── exception_service.py
    │   ├── kpi_service.py
    │   ├── maintenance_service.py
    │   ├── notification_service.py
    │   ├── production_service.py
    │   ├── report_service.py          # Data aggregation + pure-Python PDF / OpenPyXL / CSV renderers
    │   ├── threshold_service.py
    │   ├── validation_service.py
    │   └── validation_workflow_service.py
    ├── schemas/                       # [VIEW / CONTRACT - API DTOs] Modular Pydantic v2 Schemas (7 files)
    │   ├── __init__.py
    │   ├── audit.py
    │   ├── data_import.py
    │   ├── exception.py
    │   ├── notification.py
    │   ├── production.py
    │   ├── threshold.py
    │   └── validation.py
    ├── api/                           # [CONTROLLER - HTTP Handlers] (11 thin routers)
    │   ├── __init__.py
    │   ├── audit.py
    │   ├── auth.py
    │   ├── dashboard.py
    │   ├── data_import.py
    │   ├── exception.py
    │   ├── health.py
    │   ├── maintenance.py
    │   ├── notification.py
    │   ├── reports.py
    │   ├── threshold.py
    │   └── validation.py
    └── utils/                         # [Shared Utilities] Constants, dataset_scope, date_range, datetime_utils, erp_headers, spreadsheet_parser, upload_storage
```

---

### 6.2 Proposed Frontend Structure (React View + Controller Hooks + Client Models)

```text
frontend/src/
├── main.tsx                           # React root mount
├── index.css                          # Tailwind CSS v4 global stylesheet
├── App.tsx                            # Thin App Shell (Routing gate + Layout + Controller wiring, <250L)
├── types/                             # [MODEL - Domain Contracts]
│   └── index.ts
├── models/                            # [MODEL - Client State Projections & Domain Constants]
│   ├── kpiCalculations.ts             # Pure safe formatting & local chart-series projections (trimmed from engine.ts)
│   ├── machineComparison.ts           # Moved from utils/: same-stage pairing & downtime reconciliation
│   ├── spinningConstants.ts           # Moved from utils/: canonical stages, machines, shifts
│   └── maintenanceConstants.ts        # Moved from utils/: downtime reason taxonomy
├── controllers/                       # [CONTROLLER - React Hooks + API Coordinators]
│   ├── useAuthController.ts           # Supabase Auth session, recovery, /api/auth/sync, logout
│   ├── useDatasetController.ts        # Active batch scope, loadAllData orchestration, dataset switching
│   ├── useImportController.ts         # ERP upload, staging, spec/template fetch, batch delete
│   ├── useValidationController.ts     # Inline edit, error resolution, revalidate, KPI release, clean export
│   ├── useRulesController.ts          # Threshold rules CRUD, machine-scoped rules fetch, approval requests
│   ├── useExceptionsController.ts     # Exception modal, quick/bulk status updates
│   ├── useMaintenanceController.ts    # Maintenance incident CRUD
│   ├── useAuditAlertsController.ts    # Audit log refresh, notification read/ack, settings
│   └── useReportsController.ts        # Backend report preview & PDF/XLSX/CSV download triggers
├── views/                             # [VIEW - Pure Presentation Components] (or structured subfolders under components/)
│   ├── layout/                        # Header, Sidebar, AppFooter, BrandLogo, ActiveDatasetBar
│   ├── auth/                          # PublicLandingView, LoginPage
│   ├── dashboard/                     # DashboardView, ProductionPerformanceTrends
│   ├── import/                        # DataImportView
│   ├── validation/                    # DataValidationView
│   ├── analysis/                      # PerformanceAnalysisView, MachineComparisonSection
│   ├── rules/                         # RulesConfigView
│   ├── exceptions/                    # ExceptionTrackerView, ExceptionDetailModal
│   ├── maintenance/                   # MaintenanceView
│   ├── audit/                         # AuditTrackerView, NotificationModal
│   ├── reports/                       # ReportsView
│   └── shared/                        # DateRangeFilter, MultiSelectStageFilter
└── utils/                             # [Infrastructure & Pure Transport/Format Helpers]
    ├── api.ts                         # apiFetch() with JWT Bearer injection & 401 refresh
    ├── supabaseClient.ts              # Supabase SDK client & Remember Me helpers
    ├── dateRange.ts                   # ISO date range helpers
    └── exportFormatters.ts            # Extracted client-side jsPDF/XLSX export helpers (optional)
```

---

## 7. End-to-End Data Flow Under MVC

### 7.1 Pipeline Overview Diagram

```mermaid
flowchart LR
    ERP["1. ERP CSV / Excel Export"] --> IV["2. Data Import View<br/>(Dropzone & Preview)"]
    IV -->|"Multipart File / Rows"| IC["3. Import & Validation Controller<br/>(Proposed useImportController -> backend/app/api/data_import.py)"]
    IC -->|"Invoke Domain Logic"| IM["4. Import & Validation Model<br/>(data_import_service + validation_service)"]
    IM -->|"Tier 1 & Tier 2 Checks"| VL["5. Validation Lab<br/>(Valid vs Invalid Quarantine)"]
    VL -->|"Release Gate /api/validation/release-kpi"| KM["6. KPI Calculation Model<br/>(kpi_service: Yield, Wastage, Achievement %)"]
    KM -->|"Evaluates Active Rules"| RM["7. Threshold & Exception Model<br/>(threshold_service + exception_service)"]
    RM -->|"Persists Alerts & Audit Trail"| DB[("Supabase PostgreSQL")]
    DB -->|"Aggregated Payloads"| AC["8. Analytics & Reports Controllers<br/>(dashboard.py, reports.py: /api/summary, /api/reports/*)"]
    AC -->|"Props & Chart Datasets"| DV["9. Machine Analysis, Dashboard & Reports Views<br/>(Chart.js + PDF / XLSX)"]
```

---

### 7.2 Request-to-Render Sequence Diagram

```mermaid
sequenceDiagram
    actor User as Production Manager / Operator
    participant View as React Views (Import / Validation / Dashboard)
    participant FC as Frontend Controllers (Proposed Hooks)
    participant API as Backend Controllers (backend/app/api/*.py)
    participant Model as Backend Model (backend/app/services/*.py + ORM)
    participant DB as Supabase PostgreSQL

    User->>View: Upload ERP CSV / XLSX export
    View->>FC: onUploadFile(file, append)
    FC->>API: POST /api/upload-file/stage (Bearer JWT)
    API->>API: Verify JWT + RBAC (dependencies.py)
    API->>Model: data_import_service.stage_erp_file(...)
    Model-->>API: Detected columns & staged preview rows
    API-->>FC: JSON StagedBatchPreview
    FC-->>View: Navigate to Validation Lab with staged preview

    User->>View: Confirm & Run Two-Tier Validation
    View->>FC: onProcessStagedImport()
    FC->>API: POST /api/upload
    API->>Model: validation_service.validate_row_two_tier()
    Model->>Model: kpi_service.calculate_row_kpis()
    Model->>Model: exception_service.evaluate_and_create_exceptions(rules)
    Model->>DB: Insert DBImportBatch, DBProductionRecord, DBValidationError, DBPerformanceException, DBAuditEvent
    DB-->>Model: Committed Batch ID
    API-->>FC: Batch summary & counts
    FC->>API: GET /api/summary, /api/records, /api/exceptions, /api/imports
    API->>Model: Query scoped batch & compute aggregates
    Model->>DB: SELECT scoped records & exceptions
    DB-->>Model: Rows
    Model-->>API: Summary & KPI breakdown DTOs
    API-->>FC: JSON Responses
    FC-->>View: Render Dashboard KPIs, Chart.js Graphs & Exception Alerts
```

---

### 7.3 Step-by-Step Lifecycle Walkthrough

1. **ERP CSV/Excel Export:** External Spinning ERP exports shift-wise production logs (`log_date`, `stage_name`, `machine_id`, `shift_name`, `production_order_id`, `input_qty_kg`, `output_qty_kg`, `target_qty_kg`, `downtime_mins`, `operator_name`). The system treats ERP exports as **read-only external inputs** (zero ERP writeback).
2. **Data Import (View → Controller → Model):** `DataImportView` captures the file and (under the proposed hook split) delegates via `useImportController` to `backend/app/api/data_import.py` (`POST /api/upload-file/stage` or `/api/upload-file`). `data_import_service.py` normalizes header aliases via `erp_headers.py` (`COLUMN_ALIASES`) and records batch metadata and raw upload storage snapshots in `DBImportBatch`.
3. **Validation (Model → Validation Lab View):** `validation_service.py` enforces **Tier 1 Critical Schema Integrity** (missing required fields, invalid machine IDs, negative quantities, malformed dates) and **Tier 2 Operational Quality Rules** (output > input physical impossibility, target = 0 with output > 0, excessive shift downtime). Invalid rows are flagged in `DBValidationError` (`is_valid = False`) and quarantined from KPI totals until corrected in `DataValidationView`.
4. **KPI Calculation (Model):** Once corrected or released via `POST /api/validation/release-kpi` (`validation.py` + `validation_workflow_service.py`), `kpi_service.py` calculates row-level and ratio-of-sums global/stage/shift/machine KPIs:
   - `Target Achievement % = (Total Output / Total Target) * 100`
   - `Net Wastage (kg) = Total Input - Total Output`
   - `Wastage % = (Net Wastage / Total Input) * 100`
   - `Spinning Yield % = (Total Output / Total Input) * 100`
5. **Threshold Checking & Exception Detection (Model):** `threshold_service.py` resolves the most specific active `DBConfigRule` (**Machine-scoped → Stage-scoped → Global default**). `exception_service.py` compares each valid `DBProductionRecord` against `min_target_achievement_pct`, `max_wastage_pct`, `max_downtime_warning_mins`, and `max_downtime_critical_mins`, generating `DBPerformanceException` records and high-severity `DBNotification` alerts.
6. **Machine Analysis, Dashboard & Reports (Controller → View):** `dashboard.py`, `maintenance.py`, and `reports.py` (backed by `dashboard_service.py`, `production_service.py`, `maintenance_service.py`, and `report_service.py`) query scoped PostgreSQL data, compute stage/shift/machine breakdowns and downtime reconciliation, and pass structured DTOs to `DashboardView`, `PerformanceAnalysisView`, `MachineComparisonSection`, and `ReportsView` for Chart.js visualization and PDF/XLSX/CSV export.

---

## 8. Module-by-Module MVC Breakdown (All 8 Modules)

### 8.1 Module 1: Data Import

| Dimension | Details |
| :--- | :--- |
| **Current Files** | `DataImportView.tsx` (`2,158L`), `ActiveDatasetBar.tsx` (`339L`), `App.tsx` (`handleIngestRecords`, `handleSwitchActiveDataset`, `handleDeleteDataset`), `data_import.py` (`311L`), `data_import_service.py` (`1,031L`), `validation_service.py` |
| **Model** | • **Entities:** `DBImportBatch`, `DBAuditEvent`.<br>• **Domain Service (`data_import_service.py`):** CSV/XLSX decoding (Pandas/OpenPyXL), `erp_headers.py` detection, batch checksum/duplicate-file detection, batch activation state (`is_active_scope`), sample reset seeding. |
| **View** | • `DataImportView.tsx`: File dropzone, column specification drawer, dataset history table, staged preview trigger.<br>• `ActiveDatasetBar.tsx`: Global active batch selector. |
| **Controller** | • **Backend (`data_import.py`):** Thin HTTP endpoints + RBAC enforcement (`GET /api/import/specification`, `GET /api/import/template`, `POST /api/upload-file/stage`, `POST /api/upload`, `GET /api/imports`, `POST /api/imports/{id}/activate`, `DELETE /api/imports/{id}`).<br>• **Proposed Frontend (`useImportController.ts`):** Extract direct `apiFetch`/XHR calls out of `DataImportView.tsx`. |

---

### 8.2 Module 2: Validation Lab

| Dimension | Details |
| :--- | :--- |
| **Current Files** | `DataValidationView.tsx` (`3,485L`), `App.tsx` (`handleEditRecord`, `handleDeleteRecord`, `handleResolveValidationIssue`, `handleRevalidateBatch`, `handleReleaseBatchToKpi`), `validation.py` (`259L`), `validation_workflow_service.py` (`1,016L`), `validation_service.py` (`547L`) |
| **Model** | • **Entities:** `DBProductionRecord` (`is_valid`, `is_deleted`), `DBValidationError` (`error_type`, `severity`, `is_resolved`), `DBImportBatch` (`status`).<br>• **Domain Services (`validation_service.py`, `validation_workflow_service.py`):** Two-Tier validation engine, row correction re-scoring, batch counter reconciliation, KPI release gate. |
| **View** | • `DataValidationView.tsx`: Clean vs. quarantined row tabs, inline cell editor modal, issue resolution controls, clean-export triggers. |
| **Controller** | • **Backend (`validation.py`):** Thin HTTP endpoints calling `validation_workflow_service`.<br>• **Proposed Frontend (`useValidationController.ts`):** Extract `/api/validation-errors`, `/api/records/edit`, `/api/records/by-index/{row_index}`, `/api/validation/*`, and clean-export triggers out of `DataValidationView.tsx`. |

---

### 8.3 Module 3: KPI Calculation and Analysis

| Dimension | Details |
| :--- | :--- |
| **Current Files** | `PerformanceAnalysisView.tsx` (`2,888L`), `App.tsx` (`aggregates`, `stagesData`, `shiftsData`, `datesData`), `dashboard.py` (`74L`), `dashboard_service.py` (`198L`), `kpi_service.py` (`186L`), `production_service.py` (`1,100L`), `engine.ts` |
| **Model** | • **Entities:** `DBProductionRecord` (validated subset where `is_valid=True` & `is_deleted=False`).<br>• **Domain Service (`kpi_service.py`, `production_service.py`):** Authoritative row KPI enrichment (`_recompute_records_and_exceptions`), ratio-of-sums global KPIs (`compute_aggregates_from_records`), stage-wise, shift-wise, and daily trend matrices. |
| **View** | • `PerformanceAnalysisView.tsx`: Stage cards, shift breakdown tables, Chart.js stage/shift performance graphs, record drill-down table. |
| **Controller** | • **Backend (`dashboard.py`):** Reads query filters (`batch_id`, `start_date`, `end_date`) via `resolve_dataset_scope()` and delegates to `dashboard_service` / `kpi_service`.<br>• **Proposed Frontend (`useAnalyticsController.ts` / `useDatasetController.ts`):** Fetch `/api/summary` and `/api/records` and pass slim view projections into `PerformanceAnalysisView.tsx`. |

---

### 8.4 Module 4: Threshold Configuration

| Dimension | Details |
| :--- | :--- |
| **Current Files** | `RulesConfigView.tsx` (`1,381L`), `NotificationModal.tsx` (approval tab), `App.tsx` (`handleSaveRules`, `handleSubmitThresholdRequest`, `handleReviewThresholdRequest`), `threshold.py` (`139L`), `threshold_service.py` (`834L`) |
| **Model** | • **Entities:** `DBConfigRule`, `DBThresholdApprovalRequest`.<br>• **Domain Service (`threshold_service.py`):** Effective-rule hierarchy resolver (Scoped `Stage||Shift||Machine` -> Global/Stage defaults), Production Manager request / Admin approval state machine, and `_recompute_records_and_exceptions` refresh trigger. |
| **View** | • `RulesConfigView.tsx`: Global, Stage, and Machine threshold editor forms (editable by Admin; read-only monitoring for Production Manager), reset-to-defaults action, pending approval badge.<br>• `NotificationModal.tsx`: Production Manager threshold request submission & Admin approve/reject workflow UI. |
| **Controller** | • **Backend (`threshold.py`):** Validates threshold payloads, enforces Admin permissions (`require_admin`) for rule saves and approval decisions while permitting Production Manager requests (`require_production_manager_or_admin`), invokes `threshold_service`.<br>• **Proposed Frontend (`useRulesController.ts`):** Extract `/api/rules/machines` `apiFetch` out of `RulesConfigView.tsx`. |

---

### 8.5 Module 5: Exception Detection

| Dimension | Details |
| :--- | :--- |
| **Current Files** | `ExceptionTrackerView.tsx` (`1,032L`), `ExceptionDetailModal.tsx` (`238L`), `exception.py` (`95L`), `exception_service.py` (`238L`), `production_service.py`, `engine.ts` |
| **Model** | • **Entities:** `DBPerformanceException` (`severity`: `critical`/`warning`, `status`: `New Alert`/`Under Investigation`/`Action Taken`/`Resolved`, `review_notes_json`).<br>• **Domain Services (`exception_service.py`, `production_service.py`):** Deterministic rule checks (`PRF-01/02`, `WST-01/02`, `DWN-01/02`), exception lifecycle transitions, review note appending, and critical alert dispatch. |
| **View** | • `ExceptionTrackerView.tsx`: Clean props-driven alert triage table, bulk selection bar, status/severity filters.<br>• `ExceptionDetailModal.tsx`: Clean props-driven inspection & note entry modal. |
| **Controller** | • **Backend (`exception.py`):** Enforces `get_current_user` (read) and `require_production_manager_or_admin` (updates) role checks and delegates updates + audit logging to `exception_service`.<br>• **Proposed Frontend (`useExceptionsController.ts`):** Handles `GET /api/exceptions`, `PATCH /api/exceptions/{id}`, `POST /api/exceptions/bulk-status`. |

---

### 8.6 Module 6: Machine Analysis

| Dimension | Details |
| :--- | :--- |
| **Current Files** | `MachineComparisonSection.tsx` (`322L`), `MaintenanceView.tsx` (`1,529L`), `utils/machineComparison.ts` (`693L`), `maintenance.py` (`112L`), `maintenance_service.py` (`333L`), `dashboard.py` (`/api/summary` `machinesData`) |
| **Model** | • **Entities:** `DBProductionRecord` (grouped by `machine_id`), `DBMaintenanceIncident` (`scheduled` vs. `unscheduled` downtime, reason codes).<br>• **Domain Services:** `kpi_service.py` (machine KPIs), `maintenance_service.py` (downtime summary by stage/reason & `MAINT-PROD-*` sync), `utils/machineComparison.ts` (same-stage comparison, shift breakdowns, downtime reconciliation). |
| **View** | • `MachineComparisonSection.tsx`: Same-stage machine A vs. B selector, KPI variance cards, Chart.js grouped bar chart.<br>• `MaintenanceView.tsx`: Incident log form/table, Chart.js stacked bar & reason doughnut charts. |
| **Controller** | • **Backend (`maintenance.py`, `dashboard.py`):** Machine metrics and incident CRUD endpoints.<br>• **Proposed Frontend (`useMaintenanceController.ts`):** Manages `/api/maintenance*` CRUD and prepares Machine A vs. B comparison objects. |

---

### 8.7 Module 7: Audit Tracker and Alerts

| Dimension | Details |
| :--- | :--- |
| **Current Files** | `AuditTrackerView.tsx` (`1,308L`), `NotificationModal.tsx` (`1,437L`), `audit.py` (`109L`), `audit_service.py` (`132L`), `notification.py` (`135L`), `notification_service.py` (`330L`), `auth.py` (`116L`), `auth_service.py` (`143L`) |
| **Model** | • **Entities:** `DBAuditEvent` (immutable append-only trail; `DELETE`/`PUT`/`PATCH` blocked with HTTP `403 AUDIT_IMMUTABILITY_ENFORCED`), `DBAppNotification`, `DBUser`.<br>• **Domain Services (`audit_service.py`, `notification_service.py`, `auth_service.py`):** Standardized event recording for uploads, edits, rule saves, status transitions, and auth security events; notification preference persistence (`threshold_rules.notification_settings_json`). |
| **View** | • `AuditTrackerView.tsx`: Unified Audit Log view with category/status/user/date filtering and exports.<br>• `NotificationModal.tsx`: Quick bell drawer for unread alerts, preferences, and approval actions. |
| **Controller** | • **Backend (`audit.py`, `notification.py`, `auth.py`):** Enforces immutable audit guarantees and user/role-scoped notification reads.<br>• **Proposed Frontend (`useAuditAlertsController.ts` + `useAuthController.ts`):** Coordinates `/api/audit-events`, `/api/notifications*`, `/api/auth/simulate-failure`, `/api/auth/logout` and removes direct `supabase` import from `AuditTrackerView.tsx`. |

---

### 8.8 Module 8: Reports and Dashboard

| Dimension | Details |
| :--- | :--- |
| **Current Files** | `DashboardView.tsx` (`1,116L`), `ProductionPerformanceTrends.tsx` (`1,545L`), `ReportsView.tsx` (`2,151L`), `reports.py` (`174L`), `report_service.py` (`1,739L`) |
| **Model** | • **Entities:** Cross-module read models combining `DBImportBatch`, `DBProductionRecord`, `DBPerformanceException`, `DBConfigRule`, `DBAuditEvent`, `DBMaintenanceIncident`.<br>• **Domain Service (`report_service.py`):** Builds 10 filtered analytical report datasets plus `_BlueWhitePdfDocument` PDF generation and OpenPyXL/CSV serializers. |
| **View** | • `DashboardView.tsx`: KPI cards, stage pipeline health, Chart.js trend & machine benchmarks.<br>• `ProductionPerformanceTrends.tsx`: Daily/weekly/monthly trend Chart.js canvas + client export.<br>• `ReportsView.tsx`: Report preview tables, Chart.js stage comparison, export buttons. |
| **Controller** | • **Backend (`reports.py`):** Validates report type, date window, batch scope, and export permissions.<br>• **Proposed Frontend (`useReportsController.ts` + `useDatasetController.ts`):** Extracts direct `apiFetch` calls from `ReportsView.tsx` and extracts `jsPDF`/`XLSX` builders from `ProductionPerformanceTrends.tsx`. |

---

## 9. MVC vs. Current FastAPI Layered Architecture

### 9.1 Side-by-Side Comparison

| Architectural Dimension | Current Codebase (Backend Refactored / Frontend Monolithic Shell) | Full Service-Backed MVC Target (Frontend Evolved) |
| :--- | :--- | :--- |
| **Primary Organizing Axis** | **Modular layer-based backend** (`api -> services -> models/schemas -> database`); monolithic `App.tsx` + flat `components/` on frontend. | **M / V / C separation aligned by domain module** across both FastAPI and React. |
| **Where Business Logic Lives** | Authoritative backend rules live cleanly in `backend/app/services/*`; some presentation/preview helpers remain duplicated in frontend `utils/engine.ts` (`1,221L`). | **Strictly inside Backend Model/Services** (`data_import_service`, `validation_service`, `validation_workflow_service`, `kpi_service`, `threshold_service`, `exception_service`, `report_service`); frontend only holds lightweight UI projections. |
| **Controller Thinness** | All **11 FastAPI routers** (`backend/app/api/*.py`) are thin coordinators (`58–311L`). Frontend has one 1,581L root orchestrator (`App.tsx`) plus 6 Views making direct `apiFetch` calls. | **All Controllers are thin coordinators**: FastAPI routers parse/authorize/delegate/respond; React Views contain **zero** `apiFetch` calls and delegate to modular `controllers/` hooks. |
| **View Purity** | 12 React components are pure Views; 10 components mix UI rendering with API calls, XLSX/PDF exports, or KPI/status calculations. | **100% of `.tsx` components are pure Views** (UI rendering + Chart.js + event callbacks); PDF/XLSX serialization lives in dedicated renderer/formatter modules. |
| **Testability** | Backend services test cleanly with DB sessions; frontend Views/hooks remain coupled to `App.tsx` state. | High testability across both tiers: Frontend `controllers/` hooks test independently of JSX; Views test with static props. |

---

### 9.2 Why Service-Backed MVC Fits This Project Best

Forcing a pure textbook "Fat ORM Model + Controller + HTML View" pattern (such as Django templates or placing 1,000 lines of Pandas/PDF code inside SQLAlchemy `backend/app/models/*.py`) would harm maintainability in FastAPI + React. Instead, **Service-Backed MVC** is the idiomatic industry adaptation for this stack:

1. **Persistence Models (`backend/app/models/*.py`)** stay focused on SQLAlchemy table schemas and relationships.
2. **Domain Model Services (`backend/app/services/*.py`)** hold Pandas ingestion, Two-Tier validation, KPI math, threshold resolution, and exception rules—satisfying MVC's **Model** responsibility without bloating ORM table classes.
3. **FastAPI Routers (`backend/app/api/*.py`) & React Hooks (`frontend/src/controllers/`)** act as clean **Controllers**, keeping HTTP/RBAC and client API coordination separate from both UI markup and domain calculations.
4. **React Components (`components/`) + Backend DTOs/Renderers (`schemas/`, `report_service.py`)** act as clean **Views** across JSON, interactive charts, and downloadable executive documents.

---

## 10. Safe Incremental Frontend Migration Roadmap

Backend modularization (`api/`, `services/`, `models/`, `schemas/`, `database/supabase_client.py`) is **already complete**. Any remaining frontend MVC refactoring should proceed in **3 low-risk, verifiable phases** without changing database schemas, ERP CSV/XLSX contracts, API URLs, or UI behavior:

| Phase | Scope | Key Actions | Verification Gate |
| :--- | :--- | :--- | :--- |
| **Phase 1: Frontend Controller Hook Extraction** | `App.tsx` + 6 API-calling Views | 1. Split `App.tsx` (`1,581L`) into modular controller hooks (`useAuthController`, `useDatasetController`, `useValidationController`, `useRulesController`, `useExceptionsController`, `useMaintenanceController`, `useAuditAlertsController`).<br>2. Remove direct `apiFetch` and `supabase` calls from `DataImportView.tsx`, `DataValidationView.tsx`, `ReportsView.tsx`, `RulesConfigView.tsx`, `LoginPage.tsx`, and `AuditTrackerView.tsx`. | `npm run build` + `tsc --noEmit` + end-to-end UI flow test |
| **Phase 2: Eliminate Duplicated Client Business Logic** | `engine.ts` + analytical Views | 1. Ensure backend APIs serve authoritative KPI/status/exception flags.<br>2. Slim `engine.ts` (`1,221L`) down to display formatting and preview projections under `frontend/src/models/`.<br>3. Extract `jsPDF`/`XLSX` builders out of `ProductionPerformanceTrends.tsx` & `ReportsView.tsx`. | Compare frontend KPI/exception displays against backend `/api/summary` & `/api/reports/preview/*` outputs |
| **Phase 3: Folder Tidy-Up & Documentation Sync** | Folder layout + docs | Organize `frontend/src/components/` into module subfolders (if desired) and update `FILE_STRUCTURE_DOCUMENTATION.md` & `MVC.md`. | Full build, lint, backend test suite, and live UI smoke walkthrough |

---

**Summary:** The Python FastAPI backend (`backend/app/`) is already refactored into a clean layer-based architecture (`11` thin routers, `14` domain services, `9` ORM model files, `7` schema files, `supabase_client.py`). The React SPA remains ready for optional hook extraction under the 3-phase frontend roadmap above.
