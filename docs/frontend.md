# Frontend Architecture & Technical Documentation

**Project:** Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Organization:** Euro Bangla IT – Spinning Division  
**Scope:** Complete React / TypeScript / Vite / Tailwind CSS v4 frontend codebase (`frontend/src/` and root web build configuration)

---

## Table of Contents

1. [Executive Summary & Tech Stack Verification](#1-executive-summary--tech-stack-verification)
2. [Frontend Architecture Overview](#2-frontend-architecture-overview)
3. [Actual Frontend Folder Structure & File Inventory](#3-actual-frontend-folder-structure--file-inventory)
4. [Website Page-by-Page Analysis (All 12 Views)](#4-website-page-by-page-analysis-all-12-views)
   - [4.1 Public Landing Page (`PublicLandingView`)](#41-public-landing-page-publiclandingview)
   - [4.2 Login & Password Recovery Page (`LoginPage`)](#42-login--password-recovery-page-loginpage)
   - [4.3 Executive Dashboard (`DashboardView` + `ProductionPerformanceTrends`)](#43-executive-dashboard-dashboardview--productionperformancetrends)
   - [4.4 Data Import Workspace (`DataImportView`)](#44-data-import-workspace-dataimportview)
   - [4.5 Data Validation Lab (`DataValidationView`)](#45-data-validation-lab-datavalidationview)
   - [4.6 KPI Calculation & Performance Analysis (`PerformanceAnalysisView`)](#46-kpi-calculation--performance-analysis-performanceanalysisview)
   - [4.7 Exception & Threshold Rules Configuration (`RulesConfigView`)](#47-exception--threshold-rules-configuration-rulesconfigview)
   - [4.8 Exception Detection & Workflow Tracker (`ExceptionTrackerView` + `ExceptionDetailModal`)](#48-exception-detection--workflow-tracker-exceptiontrackerview--exceptiondetailmodal)
   - [4.9 Machine Comparison & Shift Analytics (`MachineComparisonSection`)](#49-machine-comparison--shift-analytics-machinecomparisonsection)
   - [4.10 Maintenance & Downtime Analysis (`MaintenanceView`)](#410-maintenance--downtime-analysis-maintenanceview)
   - [4.11 Audit Tracker, Alerts & Operational Lineage (`AuditTrackerView` + `NotificationModal`)](#411-audit-tracker-alerts--operational-lineage-audittrackerview--notificationmodal)
   - [4.12 Executive Reports & Export Center (`ReportsView`)](#412-executive-reports--export-center-reportsview)
5. [Component Reference](#5-component-reference)
6. [API Integration & Authentication Layer](#6-api-integration--authentication-layer)
7. [Frontend Data Flow (End-to-End Workflows)](#7-frontend-data-flow-end-to-end-workflows)
8. [Styling, Layout & UI Design System](#8-styling-layout--ui-design-system)
9. [Dependencies, Environment Variables & Configuration](#9-dependencies-environment-variables--configuration)
10. [Frontend Execution, Build & Deployment](#10-frontend-execution-build--deployment)
11. [Code Quality & Technical Audit](#11-code-quality--technical-audit)

---

## 1. Executive Summary & Tech Stack Verification

The frontend of the **Spinning Production Performance Monitoring, Analysis and Exception Detection System** is a single-page application (SPA) engineered for **Euro Bangla IT – Spinning Division**. It provides administrators, production managers, and plant operators with an integrated workbench for uploading ERP production exports, validating and sanitizing rows, analyzing spinning KPIs across six manufacturing stages (`Blow Room` through `Cone Winding`), governing threshold rules, triaging automated exceptions, tracking machine downtime, auditing system actions, and exporting executive reports.

### Prompt Assumptions vs. Verified Codebase Reality

A direct inspection of `package.json`, `vite.config.ts`, `tsconfig.json`, and `frontend/src/` reveals several critical architectural facts that differ from common SPA templates:

| Dimension | Common Assumption | Verified Codebase Reality | Source Evidence |
| :--- | :--- | :--- | :--- |
| **Language** | Plain JavaScript (`.js`/`.jsx`) | **TypeScript** (`.ts`/`.tsx`) with `627` lines of domain interfaces in `types/index.ts` (though `tsconfig.json` permits `.js` and does not enable `strict: true`). | `tsconfig.json`, `frontend/src/types/index.ts` |
| **Routing** | `react-router-dom` | **No `react-router-dom` installed.** Routing is controlled by React state (`currentView` and `activeTab`) in `App.tsx`, initialized from `window.location.search` query params (`?view=`, `?tab=`, `?exceptionId=`). | `package.json`, `frontend/src/App.tsx:222-246` |
| **HTTP Client** | Axios | **No Axios installed.** All HTTP requests use a native `fetch()` wrapper (`apiFetch`) in `api.ts`, except file staging in `DataImportView.tsx` which uses native `XMLHttpRequest` for upload progress events. | `frontend/src/utils/api.ts`, `DataImportView.tsx:298` |
| **Dev API Proxy** | Vite `server.proxy` `/api` | **No `server.proxy` in `vite.config.ts`.** The browser calls FastAPI directly via `VITE_API_BASE_URL` (defaulting to `http://127.0.0.1:8000` in `DEV`), relying on FastAPI CORS middleware. | `vite.config.ts`, `frontend/src/utils/api.ts:10-12` |
| **State Store** | Redux / Zustand / Context | **Centralized `App.tsx` React state + props drilling**, plus one module-level `useSyncExternalStore` store in `DateRangeFilter.tsx` for shared date filtering. | `frontend/src/App.tsx`, `DateRangeFilter.tsx:41-61` |
| **UI Framework** | Tailwind CSS v3 + config JS | **Tailwind CSS v4 (`@tailwindcss/vite` v4.3.3)** using CSS-first `@import "tailwindcss";` and `@layer components` custom `.eb-*` classes (no `tailwind.config.js`). | `package.json`, `frontend/src/index.css` |
| **Page Count** | 11 named views | **12 distinct views/workspaces** in `VALID_TABS` plus public/auth views: `MaintenanceView.tsx` (`tab=maintenance`) is a full first-class module in the sidebar, alongside legacy alias redirects (`traceability`/`notifications` -> `audit`). | `frontend/src/App.tsx:100-112`, `Sidebar.tsx` |
| **Frontend Tests** | Jest / Vitest suite | **No frontend test runner or test files exist.** Only `npm run lint` (`tsc --noEmit`) is configured in `package.json`. | `package.json:6-10` |

### Core Verified Tech Stack

* **UI Runtime:** React `19.0.1`, ReactDOM `19.0.1`
* **Build & Compiler:** Vite `^8.3.0`, `@vitejs/plugin-react` `^6.1.1`, TypeScript `^7.0.2`
* **Styling:** Tailwind CSS `^4.3.3` via `@tailwindcss/vite` `^4.3.3`, Google Fonts (`Plus Jakarta Sans` & `JetBrains Mono`)
* **Authentication Client:** `@supabase/supabase-js` `^2.119.2` (authenticates users and issues JWTs attached as `Bearer` tokens to FastAPI requests)
* **Charts:** `chart.js` `^4.6.1`, `react-chartjs-2` `^5.3.1`
* **Client-Side Document Generation:** `xlsx` `^0.18.5` (client-side Excel fallbacks/downloads), `jspdf` `^4.2.1` + `jspdf-autotable` `^5.0.9` (PDF generation in `ProductionPerformanceTrends`)
* **Icons:** `lucide-react` `^0.546.0`
* **Total Frontend Source Volume:** `28,743` lines across `33` source/style files under `frontend/src/`

---

## 2. Frontend Architecture Overview

The frontend acts as a stateful orchestration shell (`App.tsx`) wrapped around 12 workspace views, 2 modals (`ExceptionDetailModal`, `NotificationModal`), and persistent chrome (`Header`, `Sidebar`, `ActiveDatasetBar`, `AppFooter`).

```mermaid
graph TB
    Entry["index.html + main.tsx"] --> App["App.tsx (Central Orchestrator: 1,701L)"]
    
    subgraph Auth_Views["Unauthenticated / Auth Entry Views"]
        Landing["PublicLandingView.tsx (?view=landing)"]
        Login["LoginPage.tsx (?view=login)"]
    end

    subgraph App_Chrome["Authenticated Shell Chrome"]
        Header["Header.tsx (Top Bar, Bell, User Menu)"]
        Sidebar["Sidebar.tsx (6-Group Navigation & Role Badge)"]
        DatasetBar["ActiveDatasetBar.tsx (Active Batch Banner & Switcher)"]
        Footer["AppFooter.tsx"]
    end

    subgraph Workspaces["Workspace Views (activeTab Switcher)"]
        Dash["DashboardView.tsx + ProductionPerformanceTrends.tsx"]
        Import["DataImportView.tsx"]
        Valid["DataValidationView.tsx"]
        Perf["PerformanceAnalysisView.tsx"]
        Rules["RulesConfigView.tsx"]
        Ex["ExceptionTrackerView.tsx"]
        Comp["MachineComparisonSection.tsx"]
        Maint["MaintenanceView.tsx"]
        Audit["AuditTrackerView.tsx"]
        Rep["ReportsView.tsx"]
    end

    subgraph Overlays["Global Overlays"]
        ExModal["ExceptionDetailModal.tsx"]
        NotifModal["NotificationModal.tsx"]
    end

    subgraph Services["Utilities & External Clients"]
        API["api.ts (apiFetch + 401 Refresh Retry)"]
        Supa["supabaseClient.ts (Supabase JS Auth)"]
        Engine["engine.ts / machineComparison.ts / Constants"]
    end

    App --> Landing
    App --> Login
    App --> App_Chrome
    App --> Workspaces
    App --> Overlays

    App --> API
    App --> Supa
    Login --> Supa
    Login --> API
    Import -. "Direct apiFetch + XHR" .-> API
    Valid -. "Direct apiFetch" .-> API
    Rules -. "Direct apiFetch" .-> API
    Rep -. "Direct apiFetch" .-> API
    Workspaces --> Engine
```

### Routing & View State Machine

Instead of URL path routing (`react-router-dom`), `App.tsx` maintains a two-layer state machine:
1. **`currentView`**: `'landing' | 'login' | 'app'`
2. **`activeTab`**: `'dashboard' | 'import' | 'validation' | 'analysis' | 'rules' | 'exceptions' | 'comparison' | 'maintenance' | 'reports' | 'audit' | 'security'`

On initial mount (`App.tsx:221-246`, `475-626`), the app inspects `window.location.search` and `window.location.hash`:
* `?view=landing|login|app` sets the initial screen mode.
* `?tab=<tabName>` pre-selects a workspace tab (normalizing legacy aliases `traceability` and `notifications` -> `audit`, and unknown values -> `dashboard`).
* `?exceptionId=<id>` queues `pendingDeepLinkExceptionId`, which auto-opens `ExceptionDetailModal` once `exceptions` finishes hydrating from FastAPI (`App.tsx:664-674`).
* `type=recovery` in URL search or hash triggers Supabase `PASSWORD_RECOVERY` mode inside `LoginPage.tsx`.

> **Architectural Limitation:** Clicking navigation links inside `Sidebar`, `Header`, or cross-view buttons calls `handleSelectTab(tab)` (`App.tsx:644-652`) and updates React state, **without calling `window.history.pushState`**. Consequently, browser Back/Forward buttons do not navigate between application tabs.

```mermaid
flowchart TD
    Boot["App Boot (main.tsx -> App.tsx)"] --> CheckURL["Parse ?view, ?tab, ?exceptionId & hash type=recovery"]
    CheckURL --> CheckSession{"Supabase Auth\nSession Present?"}
    CheckSession -- "No" --> ViewCheck{"requestedView === 'login'\nor recovery mode?"}
    ViewCheck -- "Yes" --> Login["Render LoginPage"]
    ViewCheck -- "No" --> Landing["Render PublicLandingView"]
    CheckSession -- "Yes" --> SyncAPI["GET /api/auth/session\n(Validate RBAC & Profile)"]
    SyncAPI -- "401 / 403 / Fail" --> SignOut["Clear Session + Show Auth Notice -> LoginPage"]
    SyncAPI -- "200 OK" --> LoadData["loadAllData(): Parallel Fetch 10 Endpoints"]
    LoadData --> AppShell["Render Header + Sidebar + ActiveDatasetBar + activeTab"]
    AppShell --> DeepLink{"pendingDeepLinkExceptionId?"}
    DeepLink -- "Matches Exception" --> OpenModal["Open ExceptionDetailModal"]
```

### Central State & Backend Hydration Flow

All shared domain collections live as `useState` hooks inside `App.tsx` (`App.tsx:114-219`):
* **Dataset Scope:** `activeBatchId` (server-wide active dataset), `selectedKpiBatchId` (local analytics scope used by `PerformanceAnalysisView`), `syncedValidationBatchId` (local scope used by `DataValidationView`), and `pendingStagedImport` (handoff payload from `DataImportView` to `DataValidationView`).
* **Core Collections:** `aggregates`, `stagesData`, `shiftsData`, `machinesData`, `datesData`, `records`, `validationRecords`, `validationErrors`, `exceptions`, `importHistory`, `rules`, `auditEvents`, `notifications`, `notificationActivities`, `thresholdApprovalRequests`, `notificationSettings`, `maintenanceIncidents`, `maintenanceSummary`, `maintenanceReasonCodes`.
* **Refresh Strategy:** Calling `loadAllData()` (`App.tsx:253-373`) fires **10 concurrent `Promise.all` requests** via `apiFetch()` whenever datasets are activated, records are edited, exceptions are updated, or maintenance incidents change.

---

## 3. Actual Frontend Folder Structure & File Inventory

Every file in the frontend build and source tree is verified below (`28,743` lines inside `frontend/src/`):

```text
/                                  # Repository root
├── .env.example                   # Environment template (includes VITE_API_BASE_URL, VITE_SUPABASE_*)
├── index.html                     # Vite SPA HTML shell (loads Google Fonts & /frontend/src/main.tsx)
├── package.json                   # Frontend dependencies & npm scripts (dev, build, preview, lint)
├── tsconfig.json                  # TypeScript compiler configuration
├── vercel.json                    # Vercel build command & SPA fallback rewrite
├── vite.config.ts                 # Vite bundler config (port 3000, React, Tailwind v4, @ alias)
└── frontend/
    └── src/
        ├── App.tsx                # (1,701L) Root state manager, auth bootstrap, API hydration, view router
        ├── index.css              # (440L) Tailwind v4 import, @theme tokens, .eb-* utilities, print CSS
        ├── main.tsx               # (9L) React 19 createRoot mount into #root
        ├── assets/
        │   └── images/
        │       ├── avatar_supervisor_1793045552534.jpg     # Production Manager testimonial avatar
        │       ├── cotton_yarn_cones_1793045552437.jpg     # Product/cone imagery on landing/login
        │       └── spinning_mill_facility_1793045552260.jpg # Hero mill photograph
        ├── types/
        │   └── index.ts           # (627L) Canonical TypeScript interfaces, enums & RBAC types
        ├── utils/
        │   ├── api.ts             # (76L) apiUrl() & apiFetch() with Supabase JWT + 401 refresh retry
        │   ├── dateRange.ts       # (200L) [UNUSED/ORPHANED] Legacy date filter helpers
        │   ├── engine.ts          # (1,223L) Pure KPI formulas (used) + legacy client ETL (unused)
        │   ├── machineComparison.ts # (694L) Machine normalization, shift/date filtering & variance helpers
        │   ├── maintenanceConstants.ts # (250L) Default downtime reason codes, categories & chart palette
        │   ├── spinningConstants.ts # (223L) 6 spinning stage specs, column metadata, shift order, defaults
        │   └── supabaseClient.ts  # (129L) Supabase client singleton, token caching & remember-me storage
        └── components/
            ├── ActiveDatasetBar.tsx            # (340L) Persistent active-batch strip & quick dataset switcher
            ├── AppFooter.tsx                   # (55L) Persistent division/system copyright footer
            ├── AuditTrackerView.tsx            # (1,343L) Audit ledger, alert history & lineage workspace
            ├── BrandLogo.tsx                   # (59L) Euro Bangla Spinning wordmark & crest SVG/image wrapper
            ├── DashboardView.tsx               # (1,132L) Executive KPI dashboard & operational snapshot
            ├── DataImportView.tsx              # (2,166L) ERP file staging, preview, spec & batch history
            ├── DataValidationView.tsx          # (3,529L) Quarantine lab, quick-fixes, row editing & KPI release
            ├── DateRangeFilter.tsx             # (300L) Calendar/preset popover + shared useSyncExternalStore
            ├── ExceptionDetailModal.tsx        # (226L) Modal dialog for single-exception inspection & comments
            ├── ExceptionTrackerView.tsx        # (1,041L) Exception lifecycle pipeline & status triage table
            ├── Header.tsx                      # (233L) Top app bar, view breadcrumb, notification bell & logout
            ├── LoginPage.tsx                   # (782L) Supabase login, password recovery & FastAPI RBAC sync
            ├── MachineComparisonSection.tsx    # (325L) Side-by-side machine comparison & Chart.js grouped bar
            ├── MaintenanceView.tsx             # (1,551L) Downtime KPIs, dual Chart.js charts & incident CRUD
            ├── MultiSelectStageFilter.tsx      # (215L) Reusable dropdown multi-selector for 6 spinning stages
            ├── NotificationModal.tsx           # (1,444L) Multi-tab alert hub, threshold approvals & preferences
            ├── PerformanceAnalysisView.tsx     # (2,888L) Deep KPI analytics, stage/shift/machine breakdowns
            ├── ProductionPerformanceTrends.tsx # (1,603L) Combined multi-axis Chart.js trend & machine bar chart
            ├── PublicLandingView.tsx           # (592L) External showcase landing page before login
            ├── ReportsView.tsx                 # (2,157L) 5-tab executive report previews & PDF/XLSX/CSV export
            ├── RulesConfigView.tsx             # (1,382L) Global & scoped KPI/wastage/downtime threshold rules
            └── Sidebar.tsx                     # (280L) Collapsible 6-section left navigation & mobile drawer
```

---

## 4. Website Page-by-Page Analysis (All 12 Views)

### 4.1 Public Landing Page (`PublicLandingView`)

* **Purpose & Role:** Serves as the unauthenticated entry portal introducing the Euro Bangla Spinning Monitoring System to visitors and plant executives (`?view=landing`).
* **UI Sections & Visual Components:**
  * Sticky top navigation bar with `BrandLogo`, anchor links (`#capabilities`, `#pipeline`, `#outcomes`, `#specs`), `Sign In` button, and conditional `Open Dashboard` shortcut if already authenticated.
  * Split Hero Section with mill headline, operational badges (`Blow Room -> Cone Winding`), CTA buttons (`Access Control Center`, `Explore System Pipeline`), and high-resolution facility imagery (`spinning_mill_facility_1793045552260.jpg`).
  * Capabilities Grid (6 spinning process stages + exception governance highlights).
  * End-to-End ERP Data Pipeline Showcase (Import -> Validation -> KPI Release -> Exception Triage -> Audit).
  * Quality & Cone Output Showcase featuring `cotton_yarn_cones_1793045552437.jpg` and Production Manager testimonial with `avatar_supervisor_1793045552534.jpg`.
  * System Specifications strip and `AppFooter`.
* **Component Hierarchy:** `App` -> `PublicLandingView` -> `BrandLogo`, `AppFooter`.
* **User Interactions & Handlers:** Anchor smooth-scrolling, `onGoToLogin()` transitioning `currentView` to `'login'`, and `onAccessDashboard()` (when provided in authenticated return visits) returning straight to `'app'`.
* **Data Displayed:** Static domain copy, 6 stage definitions, and bundled photographic assets. No dynamic backend fetch.
* **Backend API Endpoints Used:** None.
* **Forms, Buttons & Modals:** Navigation CTAs (`Sign In`, `Access Control Center`, `Explore System Pipeline`). No forms or modals.
* **Navigation & Routing:** Accessible when logged out or via `Header` -> `Public Overview` (`onGoToPublicLanding`).
* **Related Files:** `frontend/src/components/PublicLandingView.tsx` (`592L`), `frontend/src/assets/images/*`.

---

### 4.2 Login & Password Recovery Page (`LoginPage`)

* **Purpose & Role:** Authenticates plant personnel against Supabase Auth, synchronizes RBAC role assignments with FastAPI, and supports self-service password reset & recovery (`?view=login` or `type=recovery`).
* **UI Sections & Visual Components:**
  * Two-column responsive layout: left brand/facility panel (`BrandLogo`, `spinning_mill_facility_1793045552260.jpg`, role access summary); right authentication card switching between **Sign In**, **Forgot Password**, and **Update Password (Recovery)** modes.
  * Inline error banners (`errorMessage`, `supabaseConfigError`) and password-reset confirmation alerts (`infoMessage`).
* **Component Hierarchy:** `App` -> `LoginPage` -> `BrandLogo`, `AppFooter`.
* **User Interactions & Handlers:**
  * `handleLoginSubmit`: Validates non-empty email/password -> calls `supabase.auth.signInWithPassword` -> sets `rememberMe` storage flag (`localStorage` vs `sessionStorage` tab marker) -> invokes `syncWithFastApi(accessToken)`.
  * `handleForgotPasswordSubmit`: Calls `supabase.auth.resetPasswordForEmail` with `redirectTo = window.location.origin + '?view=login'`.
  * `handlePasswordUpdateSubmit`: Validates new password confirmation -> calls `supabase.auth.updateUser({ password })` -> re-syncs with FastAPI via `syncWithFastApi()`.
  * `onBackToLanding`: Returns `currentView` to `'landing'`.
* **Data Displayed:** Form state, show/hide password toggle, loading spinners, RBAC error notices passed via `initialErrorMessage`.
* **Backend API Endpoints Used:**
  * Supabase Auth SDK: `signInWithPassword`, `resetPasswordForEmail`, `updateUser`, `getSession`, `signOut`.
  * FastAPI: `POST /api/auth/sync` (with `{ recordLoginEvent: true }` and `Bearer` header).
* **Data Fetch, Transform & Display:** `syncWithFastApi` sends the Supabase JWT to `POST /api/auth/sync`; FastAPI returns `{ user: { name, role, email, roleLabel, ... } }` which constructs the `UserSession` passed to `onLoginSuccess`. If FastAPI rejects with 403/network error, the client calls `supabase.auth.signOut()` to prevent orphaned sessions.
* **Forms, Buttons & Modals:** Email input, masked password input with visibility toggle, `Remember this device` checkbox, `Sign In` submit button, `Forgot password?` mode link, recovery password + confirm inputs, `Back to Overview` button.
* **Navigation & Routing:** Successful login transitions `App.tsx` `currentView` -> `'app'` and immediately triggers `loadAllData()`.
* **Related Files:** `frontend/src/components/LoginPage.tsx` (`782L`), `frontend/src/utils/supabaseClient.ts`, `frontend/src/utils/api.ts`.

---

### 4.3 Executive Dashboard (`DashboardView` + `ProductionPerformanceTrends`)

* **Purpose & Role:** Provides a real-time executive cockpit of active mill performance, KPI health, recent exceptions, batch workflow status, and interactive trend/machine visualizations (`activeTab === 'dashboard'`).
* **UI Sections & Visual Components:**
  * **Header & Quick Refresh Strip:** Batch context badge, `lastUpdatedAt` timestamp, refresh button, and navigation shortcuts (`Upload ERP File`, `Open Reports`).
  * **Workflow Readiness / Empty-State Banner:** Prompts users when no active batch is loaded or when staged/quarantined batches await validation.
  * **Core KPI Summary Cards:** Total Production (`kg`), Target Achievement (`%`), Fiber Wastage (`%` & net `kg`), Spinning Yield (`%`), Active Exceptions count, and Downtime summary.
  * **Unified `ProductionPerformanceTrends` Workspace:** Combines a 3-card scoped KPI strip (`Total Target Production`, `Average Production Efficiency`, `Average Waste Rate (%)`), a multi-series **Chart.js Line/Bar Trend Chart** (Actual/Target kg, Production Efficiency %, and Waste Rate % over selected date/granularity ranges), a **Horizontal Grouped Bar Machine-Wise Comparison Chart**, and a shared controls footer.
  * **Stage-Wise Summary Strip (6 Stages):** Interactive cards per stage (`Blow Room` -> `Cone Winding`) allowing one-click drill-down (`onSelectStage`).
  * **Shift Performance Comparison (Shift A / B / C)** and **Priority Exception Feed** (clickable rows opening `ExceptionDetailModal`).
  * **Recent Ingestion & Governance Mini-Panels:** Shows recent batches, pending threshold approvals count, and recent maintenance downtime.
* **Component Hierarchy:** `DashboardView` -> `ProductionPerformanceTrends` -> `DateRangeFilter`, `MultiSelectStageFilter`, Chart.js `<Chart>` & `<Bar>`.
* **User Interactions & Handlers:**
  * Clicking a stage card -> `onSelectStage(stage)` sets `selectedPerformanceStage` and navigates to `analysis`.
  * Clicking an exception row -> `onSelectException(ex)` opens `ExceptionDetailModal`.
  * Clicking `Refresh` -> `onRefreshData()` re-runs `App.tsx` `loadAllData()`.
  * Inside `ProductionPerformanceTrends`: `useSharedDateRange()` (`DateRangeFilter`), granularity switch (`daily`/`weekly`), metric visibility checkboxes (`achievement`, `wastage`, `output`), machine view mode (`grouped`/`top`/`bottom`), shift filter, and multi-format export dropdown (`handleExportExcel`, `handleExportPDF`, `handleExportCSV`, `handleExportJSON`).
* **Data Displayed & Client Transforms:** Uses FastAPI-hydrated `aggregates`, `stagesData`, `shiftsData`, `machinesData`, `datesData`, `exceptions`, `records`, `maintenanceIncidents`, and `thresholdApprovalRequests`. Also computes client-side filtered aggregates in `useMemo` using `calculateTargetAchievementPct`, `calculateWastagePct`, `calculateNetWastageKg`, and `calculateSpinningYieldPct` from `utils/engine.ts` when `ProductionPerformanceTrends` filters trends by stage/date.
* **Backend API Endpoints Used:** Read-only consumer of `App.tsx` `loadAllData()` (`GET /api/summary`, `/api/records`, `/api/exceptions`, `/api/rules`, `/api/imports`, `/api/notifications`, `/api/maintenance`, `/api/audit-events`). No direct `apiFetch` inside `DashboardView` or `ProductionPerformanceTrends`.
* **Forms, Buttons & Modals:** Date range popover (`DateRangeFilter`), trend granularity buttons, chart stage filter (inside `ProductionPerformanceTrends`), chart export dropdown (client-side `xlsx` and `jsPDF` + `jspdf-autotable` exports), refresh button, and modal triggers for exceptions/notifications.
* **Navigation & Routing:** Default authenticated landing tab (`dashboard`). Cross-navigates to `import`, `validation`, `analysis`, `exceptions`, `maintenance`, `reports`, and `audit`.
* **Related Files:** `DashboardView.tsx`, `ProductionPerformanceTrends.tsx`, `DateRangeFilter.tsx`, `MultiSelectStageFilter.tsx` (used in `ProductionPerformanceTrends`), `utils/engine.ts`, `utils/machineComparison.ts`.

---

### 4.4 Data Import Workspace (`DataImportView`)

* **Purpose & Role:** Manages Step 1 of the ERP workflow—uploading CSV/Excel production exports from the spinning ERP, validating structural schemas against specification, staging batches, previewing rows, and managing historical ingestion batches (`activeTab === 'import'`).
* **UI Sections & Visual Components:**
  1. **Page Header & 4-Step Production Workflow Stepper:** Visual progress indicator (`1. Upload ERP File` -> `2. Structural Check` -> `3. Validation Lab` -> `4. KPI Analysis`).
  2. **Left Column (6 cols) – ERP File Upload Card:** Drag-and-drop file dropzone (`.csv`, `.xlsx`, `.xls`), real-time upload progress bar (`uploadProgress` 0–100%), staging feedback banner, **Staged File Structural Audit** (required column chips + optional 5-row staged preview table), `Replace vs. Append` ingestion mode toggle, and explicit `Proceed to Structural Validation` / `Ingest` actions.
  3. **Right Column (6 cols) – Testing Options & ERP Export Specification Card:**
     * *QA Testing Options* (gated behind `VITE_ENABLE_QA_IMPORT_TESTS === 'true'`): `Load Sample Run`, `Load Test Errors`, `Test Failed Upload`.
     * *ERP Export Specification:* Dynamic list of `requiredSpecs`, `optionalSpecs`, `specValidationRules`, and `Download ERP CSV Template` button.
  4. **Full-Width Batch Management Table (`Recent Ingestion Batches`):** Filter toolbar (keyword search, status filter, active-scope filter, show-all toggle) + 10-column batch history table with per-batch actions (`Inspect`, `Activate`, `Resume Staged`, `Download Original`, `Delete`).
  5. **Batch Details Inspection Modal:** Metadata grid, quarantined validation errors inside the batch, and batch-level audit trail.
* **Component Hierarchy:** `DataImportView` (custom inline drag-drop, batch table & modal markup).
* **User Interactions & Handlers:**
  * `handleFileInputChange` / `handleDrop`: Streams selected file to FastAPI staging endpoint via `XMLHttpRequest` to track byte-level upload progress (`onprogress`).
  * `handleRunStructuralValidation`: Sends staged data to `onStagedUpload` / `onIngestRecords` and transitions into `DataValidationView`.
  * `handleDownloadTemplate`: Calls `GET /api/import/template` and downloads CSV blob.
  * `handleViewBatchDetails`: Fetches `GET /api/imports/{id}` to populate Batch Details Modal.
  * `handleResumeStagedBatch`: Fetches `GET /api/imports/{id}/staged-data` to resume validation on an uncompleted batch.
  * `handleDownloadOriginalFile`: Fetches binary stream from `GET /api/imports/{id}/original-file`.
  * `handleExecuteTestOption` (QA mode): Calls `POST /api/import/test-action`.
* **Backend API Endpoints Used:**
  * Direct calls: `GET /api/import/specification`, `POST /api/upload-file/stage` (via `XMLHttpRequest` with Bearer token), `POST /api/import/test-action`, `GET /api/import/template`, `GET /api/imports/{id}`, `GET /api/imports/{id}/staged-data`, `GET /api/imports/{id}/original-file`.
  * Delegated via `App.tsx` callbacks: `POST /api/upload`, `POST /api/imports/{id}/activate`, `DELETE /api/imports/{id}`.
* **Forms, Buttons & Modals:** Drag/drop `<input type="file">`, append/replace mode toggle, batch search/filter `<select>`s, inline two-step delete confirmation (`confirmDeleteBatchId`), and `Batch Details Inspection Modal`.
* **Navigation & Routing:** `Send to Validation Lab` -> switches `activeTab` to `'validation'`; `Continue to KPI` -> switches `activeTab` to `'analysis'`.
* **Related Files:** `DataImportView.tsx` (`2,166L`), `App.tsx:850-949`, `utils/spinningConstants.ts`.

---

### 4.5 Data Validation Lab (`DataValidationView`)

* **Purpose & Role:** The largest module in the application (`3,529L`), acting as the ERP quarantine triage and data-cleaning workbench (`activeTab === 'validation'`). Users inspect structural column checks, review dataset health scores, fix malformed rows deterministically or manually, soft-delete unrecoverable rows with audit reasons, revalidate batches, and explicitly **Release to KPI Analysis**.
* **UI Sections & Visual Components:**
  1. **Page Header & ERP Export Structure Check:** Displays required vs. unexpected/duplicate ERP columns for the selected batch.
  2. **Production Workflow Stepper & Selected Batch Information Card:** Batch selector dropdown (`selectedBatchId`), staged-import handoff banner (`Process Staged Import`), and release status badges.
  3. **Dataset Health Score & 8-Metric Validation Summary:** Authoritative pass-rate score, valid vs. quarantined counts, and 8 rule-level error breakdowns (missing fields, invalid dates, negative values, stage/shift mismatches, duplicates, anomalies).
  4. **Quarantine Error Log Table:** Paginated issue table with integrated toolbar (`selectedCategory`, `selectedSeverity`, `MultiSelectStageFilter`, `selectedShift`, keyword search) and per-row action buttons (`Quick Fix`, `Edit Row`, `Resolve Issue`, `Soft Delete`).
  5. **Integrated Batch Correction History & Soft-Deleted Audit Footer:** Fetches and displays batch-level edit/deletion audit history (`batchAuditHistory`, `batchDeletedRecords`).
  6. **Download Options Card:** Export corrected Excel (`.xlsx`), clean CSV (`.csv`), quarantine error log CSV, or original/template files.
  7. **Three Action Modals:**
     * *Safe Deterministic Quick-Fix Modal:* Handles unambiguous date standardization, negative quantity sign reversal (non-zero real magnitude), and side-by-side duplicate resolution without fabricating missing production numbers.
     * *Single-Record Correction & Revalidation Modal:* Full 11+ field row editor with baseline diff tracking and mandatory `editAuditNote`.
     * *Soft Delete Confirmation Modal:* Requires `deletionReason` before marking a row soft-deleted.
* **Component Hierarchy:** `DataValidationView` -> `MultiSelectStageFilter`.
* **User Interactions & Handlers:** `handleProcessStagedImport`, `handleOpenQuickFixModal` & `handleApplyQuickFixPatch`, `handleOpenEditModal` & `handleSubmitEdit`, `handleConfirmSoftDelete`, `handleResolveIssue`, `handleRevalidateBatch`, `handleReleaseAndContinueToKpi`, `handleDownloadCorrectedExcel`, `handleDownloadCorrectedCSV`, `handleDownloadQuarantineErrorsCSV`.
* **Backend API Endpoints Used:**
  * Direct calls: `GET /api/imports/{id}` (audit history/soft-deleted records), `POST /api/validation/revalidate`, `POST /api/validation/release-kpi`, `GET /api/validation/export-xlsx`, `GET /api/export-clean`, plus `handleAuthenticatedFileDownload` helper.
  * Delegated via `App.tsx`: `PUT /api/records/edit`, `DELETE /api/records/by-index/{row_index}`, `POST /api/validation/resolve-issue`, `POST /api/upload`.
* **Forms, Buttons & Modals:** Filter controls, pagination controls, 3 inline modals with validation feedback banners, and `Release & Continue to KPI` CTA.
* **Navigation & Routing:** Releasing KPI calls `onContinueToKpi(batchId)` -> navigates to `'analysis'` scoped to that batch.
* **Related Files:** `DataValidationView.tsx` (`3,529L`), `App.tsx:1058-1223`, `MultiSelectStageFilter.tsx`.

---

### 4.6 KPI Calculation & Performance Analysis (`PerformanceAnalysisView`)

* **Purpose & Role:** Deep-dive analytical workspace computing and visualizing production output, target achievement, fiber wastage, spinning yield, downtime, stage performance, shift comparisons, and machine-level KPI rankings (`activeTab === 'analysis'`).
* **UI Sections & Visual Components:**
  1. **Page Header & Batch Scope Card:** Displays currently inspected batch (`localBatchId`), batch switcher dropdown, clear-batch-filter button, and refresh trigger.
  2. **Collapsible Left Advanced Filter Sidebar:** Multi-select **Production Stages** (`Blow Room`..`Cone Winding`), **Shift Rotations** (`Shift A`/`B`/`C`), searchable **Specific Machines** checklist, and **Production Date** filter + shared `DateRangeFilter`.
  3. **6-Card KPI Summary Grid:** Total Output (`kg`), Target Achievement (`%`), Fiber Wastage (`%` & `kg`), Spinning Yield (`%`), Total Downtime (`minutes`), Active Machines & Coverage.
  4. **Production Performance Trends (7D / 14D / 30D):** Tabbed Chart.js `<Line>` charts (`Both` / `Target Achievement %` / `Fiber Wastage %`) with toggleable `showThresholdGuides` reference lines.
  5. **Stage-Wise KPI Analysis (6 Spinning Stages):** Chart.js `<Bar>` comparison + detailed stage summary cards.
  6. **Shift-Wise Performance Analysis (Shift A / B / C):** Comparative shift cards across output, wastage, and target achievement.
  7. **Machine-Wise KPI Ranking & Performance Status Table:** Sortable (`sortBy`, `sortOrder`) and status-filterable (`Optimal`/`Warning`/`Critical`) table of all spinning units, plus **Explore Further Analysis** navigation shortcuts and **Collapsible KPI Calculation Formula Details** (`isFormulaDetailsOpen`).
* **Component Hierarchy:** `PerformanceAnalysisView` -> `DateRangeFilter` (chart/trend libraries: Chart.js `Line`, `Bar`).
* **User Interactions & Handlers:** `handleBatchSelectionChange`, `handleRefresh`, sidebar filter toggles, chart tab switcher (`both` | `achievement` | `wastage`), threshold-guide toggle, table sort controls, and navigation links to `rules`, `exceptions`, and `comparison`.
* **Data Displayed & Client Transforms:** Filters `records` and `exceptions` in `useMemo`, computing KPI percentages and machine statuses (`Optimal`/`Warning`/`Critical`) using `calculateTargetAchievementPct`, `calculateWastagePct`, `calculateNetWastageKg`, `calculateSpinningYieldPct`, and `evaluateMachinePerformanceStatus` from `utils/engine.ts` combined with active `rules`.
* **Backend API Endpoints Used:** Consumes `records`, `rules`, `exceptions`, `importHistory` hydrated by `App.tsx` (`GET /api/records`, `/api/rules`, `/api/exceptions`, `/api/imports`).
* **Forms, Buttons & Modals:** Sidebar checkboxes, machine search input, date selector, chart tab pills, sort controls, formula accordion. No modals.
* **Navigation & Routing:** Reached via sidebar (`KPI Calculation & Analysis`), landing from `DataValidationView` (`Continue to KPI`), or clicking stage cards on `DashboardView` (`initialStage` prop).
* **Related Files:** `PerformanceAnalysisView.tsx` (`2,888L`), `utils/engine.ts`, `utils/spinningConstants.ts`.

---

### 4.7 Exception & Threshold Rules Configuration (`RulesConfigView`)

* **Purpose & Role:** Allows Administrators to configure both **plant-wide global rules** and **scoped overrides** (targeted by multi-selected Production Stage, Shift, and Machine IDs) governing KPI exception triggers, wastage ceilings, and downtime thresholds, while allowing Production Managers to monitor thresholds (read-only) and submit threshold change requests (`activeTab === 'rules'`).
* **UI Sections & Visual Components:**
  1. **Page Header & RBAC/Approval Banner:** Displays user edit permissions; if Production Manager (read-only on direct rule writes), surfaces shortcut to submit a **Threshold Change Approval Request** inside `NotificationModal` (`onOpenThresholdApprovals`, `pendingApprovalsCount`).
  2. **Scope Targeting Builder (3 Multi-Select Panels):**
     * *1. Production Stage Selector* (Select All / Clear)
     * *2. Shift Selector* (Shift A / B / C)
     * *3. Dynamic Machine Selector* (fetched live from FastAPI `GET /api/rules/machines` based on selected stage/batch)
  3. **Three Threshold Form Groups:**
     * *Target Achievement (%) Trigger Thresholds:* Warning floor and critical floor percentages.
     * *Stage-Specific Fiber Wastage (%) Ceilings:* Warning and critical ceilings per spinning stage.
     * *Machine Stoppage & Data Quality Flags:* Max downtime warning/critical minutes and zero-production alert rules.
  4. **Persisted Scoped Threshold Overrides Summary Table:** Lists active `rules.scoped_rules` with buttons to load into editor (`handleLoadScopedRule`) or revert/delete single scope (`handleRevertSingleScope`).
  5. **Sticky Save Bar:** `Save Threshold Rules` (`handleSubmit`) and `Reset to Factory Defaults` (`handleResetToDefault`).
* **Component Hierarchy:** `RulesConfigView` (standalone view using Lucide icons).
* **User Interactions & Handlers:** `handleSelectAllStages`, `handleClearStages`, `handleSelectAllShifts`, `handleDeselectAllShifts`, `handleSelectAllMachines`, `handleDeselectAllMachines`, `handleStageChange`, `handleSubmit` (calls `onSaveRules`), `handleResetToDefault` (calls `onResetRules`), `handleLoadScopedRule`, `handleRevertSingleScope`.
* **Data Displayed & Client Transforms:** Uses `buildScopeKey` (`utils/engine.ts`) to match or upsert scoped override keys into `ConfigurableRules.scoped_rules`, merging live machines returned by `/api/rules/machines`.
* **Backend API Endpoints Used:**
  * Direct call: `GET /api/rules/machines` (scoped by stage/batch query params, guarded by `machineFetchIdRef` to avoid race conditions).
  * Delegated via `App.tsx`: `PUT /api/rules` (`handleUpdateRules`).
* **Forms, Buttons & Modals:** Multi-select scope chips, numeric `<input type="number">` threshold fields, dirty-state tracking (`hasEditedValues`), save/reset buttons.
* **Navigation & Routing:** Accessible from Sidebar (`Threshold Rules`), `PerformanceAnalysisView`, and `NotificationModal` (`Manage Threshold Rules`).
* **Related Files:** `RulesConfigView.tsx` (`1,382L`), `App.tsx:1031-1055`, `utils/engine.ts`.

---

### 4.8 Exception Detection & Workflow Tracker (`ExceptionTrackerView` + `ExceptionDetailModal`)

* **Purpose & Role:** Tracks automatically detected KPI/downtime anomalies across a 4-stage resolution lifecycle (`New Alert` -> `Under Investigation` -> `Action Taken` -> `Resolved`), providing severity/stage/shift filtering, bulk resolution, RBAC feedback, and deep-linked inspection (`activeTab === 'exceptions'`).
* **UI Sections & Visual Components:**
  1. **Header Banner & RBAC Role Controls:** Role badge, quick actions (`Resolve All Open Exceptions` / `Reset Workflow` where permitted), and `Open Notification Hub` shortcut.
  2. **5 Severity Metric Cards (`Section 1`):** Compares *Active* vs. *Total Historical Baseline* (`Total Historical`, `Active Critical`, `Active Warning`, `Total Critical`, `Total Warning`—preserving original severity baselines even after resolution).
  3. **4-Stage Workflow Status Pipeline (`Section 2`):** Clickable pipeline cards showing counts in `New Alert`, `Under Investigation`, `Action Taken`, and `Resolved`.
  4. **Filter & Search Toolbar:** Severity filter, Status filter, `MultiSelectStageFilter`, Shift filter, keyword search, plus shared `DateRangeFilter`.
  5. **Exceptions Data Table:** Shows Severity pill, Exception ID, Machine & Stage, Shift & Date, KPI Name & Applied Threshold, Actual Value, Reason, Status dropdown/transition, quick action buttons (`Acknowledge`, `Resolve`), and `Details` button.
  6. **`ExceptionDetailModal` (Overlay):** Displays full exception metadata, resolution timeline comments (`comments[]`), status progression `<select>`, assignee input, and resolution note submission (`onUpdateStatus`).
* **Component Hierarchy:** `ExceptionTrackerView` -> `MultiSelectStageFilter`, `DateRangeFilter`; `App` -> `ExceptionDetailModal`.
* **User Interactions & Handlers:** `handleStatusChange`, `handleAcknowledge`, `handleQuickResolve`, `handleResolveAllExceptions` (bulk), `handleResetWorkflow`, `onSelectException(ex)` opening `ExceptionDetailModal`, and `handleSubmit` inside `ExceptionDetailModal`.
* **Data Displayed:** `exceptions: PerformanceException[]` hydrated from `App.tsx`, including `comments`, `resolvedAt`, `assignedTo`, `thresholdUsed`, and `actualValue`.
* **Backend API Endpoints Used:** Delegated via `App.tsx`: `PATCH /api/exceptions/{id}` (single status/note update) and `POST /api/exceptions/bulk-status` (bulk resolve/reset).
* **Forms, Buttons & Modals:** Filter dropdowns, search box, row-level quick status buttons, bulk workflow buttons, and `ExceptionDetailModal`.
* **Navigation & Routing:** Supports direct deep-linking via `?tab=exceptions&exceptionId=<id>` from alerts, dashboard rows, and audit logs.
* **Related Files:** `ExceptionTrackerView.tsx` (`1,041L`), `ExceptionDetailModal.tsx` (`226L`), `App.tsx:951-1029`.

---

### 4.9 Machine Comparison & Shift Analytics (`MachineComparisonSection`)

* **Purpose & Role:** Provides a dedicated side-by-side comparison studio for evaluating two spinning machines (same-stage presets or cross-machine custom pairs) across output, achievement, wastage, exceptions, and maintenance downtime (`activeTab === 'comparison'`).
* **UI Sections & Visual Components:**
  1. **Comparison Selector Header:** Machine A and Machine B dropdown selectors (auto-discovering machines from `records` and `machinesData`), same-stage quick preset buttons, `DateRangeFilter`, and optional `MultiSelectStageFilter`.
  2. **KPI Variance Comparison Cards:** Side-by-side metrics and delta indicators (`variance`) for Production Output, Target Achievement %, Fiber Wastage %, Active Exceptions, and Downtime Minutes.
  3. **Chart.js Horizontal/Grouped Bar Chart:** Visualizes Machine A vs. Machine B across core performance metrics using `react-chartjs-2` `<Bar>`.
  4. **Shift-by-Shift Breakdown (`Shift A / B / C`) & Linked Incidents/Exceptions Strip:** Allows clicking an exception to inspect it in `ExceptionDetailModal` or navigating directly to `MaintenanceView` or `PerformanceAnalysisView`.
* **Component Hierarchy:** `MachineComparisonSection` -> `DateRangeFilter`, `MultiSelectStageFilter`, Chart.js `<Bar>`.
* **User Interactions & Handlers:** Machine A/B swap & selection, same-stage pair preset click, date range updates via `useSharedDateRange()`, and `onSelectException`.
* **Data Displayed & Client Transforms:** Uses normalization and aggregation helpers in `utils/machineComparison.ts` across `records`, `machinesData`, `exceptions`, and `maintenanceIncidents`.
* **Backend API Endpoints Used:** Consumes `App.tsx`-hydrated collections (`GET /api/records`, `/api/summary`, `/api/exceptions`, `/api/maintenance`). No direct network calls.
* **Forms, Buttons & Modals:** Machine dropdown selectors, preset pair buttons, date/stage filters.
* **Navigation & Routing:** Accessed from Sidebar (`Machine Comparison`) or `PerformanceAnalysisView`.
* **Related Files:** `MachineComparisonSection.tsx` (`325L`), `utils/machineComparison.ts` (`694L`).

---

### 4.10 Maintenance & Downtime Analysis (`MaintenanceView`)

* **Purpose & Role:** Tracks scheduled preventive maintenance and unscheduled machine breakdowns across the mill, calculating downtime KPIs, categorizing root-cause reason codes, and supporting full CRUD incident logging (`activeTab === 'maintenance'`). *(Note: This 12th workspace view exists in the live app alongside the 11 views commonly listed in high-level briefs.)*
* **UI Sections & Visual Components:**
  1. **Maintenance Header Bar:** `Log Downtime Incident` CTA, `Reason Code Catalog` modal button, and CSV export (`handleExportMaintenanceCSV`).
  2. **4-Card KPI Metric Strip:** Total Downtime (`minutes/hours`), Scheduled Maintenance count/duration, Unscheduled Breakdowns, and MTTR / Top Affected Machine.
  3. **Dual Chart.js Visual Analytics:**
     * *Chart 1 (`<Bar>`):* Scheduled vs. Unscheduled Downtime by Spinning Stage.
     * *Chart 2 (`<Doughnut>`):* Downtime Distribution by Root-Cause Reason Category.
  4. **Interactive Filter Toolbar & Incidents Table:** Keyword search, Type filter (`Scheduled`/`Unscheduled`), Machine filter, Reason Category filter, Status filter, `MultiSelectStageFilter`, `DateRangeFilter`, and action columns.
  5. **Three Maintenance Modals:**
     * *Modal 1 – Log Downtime Incident Form Modal:* Type selector, Machine unit + auto-filled Stage, Date/Shift/Duration, Reason Code (with custom code fallback), Technician, Order Ref, Description, Corrective Action, Status.
     * *Modal 2 – Incident Detail & Root Cause Modal:* Full incident audit, status transition actions, and two-step delete confirmation.
     * *Modal 3 – Standard Downtime Reason Codes Catalog Modal:* Reference table of standard maintenance reason codes (`maintenanceConstants.ts` / backend `reasonCodes`).
* **Component Hierarchy:** `MaintenanceView` -> `MultiSelectStageFilter`, `DateRangeFilter`, Chart.js `<Bar>` & `<Doughnut>`.
* **User Interactions & Handlers:** `handleMachineSelect` (auto-infers spinning stage), `handleReasonCodeChange` (auto-populates category), `handleSubmitNewIncident` (`onLogIncident`), incident status updates (`onUpdateIncident`), deletion (`onDeleteIncident`), and client-side CSV export (`handleExportMaintenanceCSV`).
* **Data Displayed:** `incidents`, `summary`, `reasonCodes` from `App.tsx`, filtered client-side by date, stage, type, machine, category, and status.
* **Backend API Endpoints Used:** Delegated via `App.tsx`: `GET /api/maintenance` (hydrated in `loadAllData`), `POST /api/maintenance`, `PATCH /api/maintenance/{id}`, `DELETE /api/maintenance/{id}`.
* **Forms, Buttons & Modals:** Filter bar, 3 full-featured modals, CSV export button.
* **Navigation & Routing:** Sidebar (`Maintenance & Downtime`), cross-linked from `DashboardView` and `MachineComparisonSection`.
* **Related Files:** `MaintenanceView.tsx` (`1,551L`), `utils/maintenanceConstants.ts` (`250L`), `App.tsx:1239-1289`.

---

### 4.11 Audit Tracker, Alerts & Operational Lineage (`AuditTrackerView` + `NotificationModal`)

* **Purpose & Role:** Provides an immutable system audit ledger, in-app alert center, threshold approval workflow queue, and data provenance/lineage inspector (`activeTab === 'audit'` or `'security'`, plus global `NotificationModal` reachable from the header bell).
* **UI Sections & Visual Components (`AuditTrackerView`):**
  1. **Header Banner & 4 Stats Cards:** Total Audit Events, Authentication Events, Threshold & Triage Actions, In-App Alerts & Notifications.
  2. **Three Internal Sub-Tabs:**
     * *Tab 1 (`ledger`):* Filterable Application-Wide Activity Ledger (Category, User Identity, Status, Search, `DateRangeFilter`), CSV export, `Simulate Login Failure` test trigger, and immutable-ledger security badge (documenting HTTP 403 rejection of `PUT`/`PATCH`/`DELETE` on audit logs).
     * *Tab 2 (`notifications`):* Full-page In-App Notification & Alert Tracking table, Pending Threshold Requests Governance section (Approve / Reject / Request Info), and Notification Activity Log.
     * *Tab 3 (`lineage`):* Operational Lineage & Provenance visual summary tracing uploads -> validation edits -> rule snapshots -> KPI exports.
  3. **Two Inline Inspection Modals:** *Inspect Audit Event Detail Modal* and *Inline Notification Preview & Acknowledgment Modal*.
* **UI Sections & Visual Components (`NotificationModal`):**
  * 4-tab overlay hub accessible from `Header` bell icon (`center`, `approvals`, `history`, `settings`):
    * *Notification Center:* Split master-detail alert list + inspector with read/unread toggles, `Mark All Read`, `Acknowledge Alert` dialog, and deep-link navigation (`Go to Exception` / `Open Rules`).
    * *Threshold Approvals Tab:* Production Manager request submission form + Admin review decision modal (`approved` / `rejected` / `more_info_needed`).
    * *Activity History Tab:* Filterable audit log of notification actions.
    * *In-App Alert Preferences Tab:* Toggle switches & threshold settings saved to backend.
* **Component Hierarchy:** `App` -> `AuditTrackerView` -> `DateRangeFilter`; `App` -> `NotificationModal`.
* **Backend API Endpoints Used (Delegated via `App.tsx`):** `GET /api/audit-events`, `POST /api/audit-events`, `POST /api/auth/simulate-failure`, `GET /api/notifications`, `PATCH /api/notifications/{id}/read`, `POST /api/notifications/mark-all-read`, `PATCH /api/notifications/{id}/acknowledge`, `POST /api/threshold-requests`, `PATCH /api/threshold-requests/{id}`, `PUT /api/notifications/settings`.
* **Navigation & Routing:** Sidebar (`Audit & Traceability`, `System Alerts`), `Header` bell button (opens `NotificationModal`), and legacy tab redirects (`traceability`/`notifications` -> `audit`).
* **Related Files:** `AuditTrackerView.tsx` (`1,343L`), `NotificationModal.tsx` (`1,444L`), `App.tsx:381-451, 686-825`.

---

### 4.12 Executive Reports & Export Center (`ReportsView`)

* **Purpose & Role:** Generates formatted, printable executive documents across 5 report categories, combining backend snapshot previews with multi-format server/print exports (`activeTab === 'reports'`).
* **UI Sections & Visual Components:**
  1. **Top Header & Export Action Hub:** Export buttons (`Print / Save PDF`, `Download Excel (.xlsx)`, `Download CSV`), gated by `canExport` RBAC flag, plus export feedback banners (`downloadSuccessMsg`, `exportErrorMsg`).
  2. **5 Mandated Report Category Tabs:**
     * *1. Production Summary Report:* Stage output table, Chart.js `<Bar>` stage comparison, KPI headline grid, shift summary.
     * *2. KPI Performance Analysis:* Achievement, wastage, yield, and threshold benchmark tables + Chart.js `<Bar>`.
     * *3. Machine Performance Report:* Machine-level ranking, efficiency, and status table.
     * *4. Validation Summary Report:* Dataset health score, quarantine metrics, and resolved/error breakdowns.
     * *5. Exception Summary Report:* Active vs. resolved exception breakdown, severity totals, and exception log table.
  3. **Global Report Filters Toolbar:** `DateRangeFilter`, single date selector, `MultiSelectStageFilter`, Shift filter, keyword search, and pagination (`previewPage`).
  4. **Print-Ready Document Container:** Navy document banner header, dynamic sections, and official signature block formatted via `@media print` CSS (`index.css:353-440`).
* **Component Hierarchy:** `ReportsView` -> `DateRangeFilter`, `MultiSelectStageFilter`, Chart.js `<Bar>`.
* **User Interactions & Handlers:** `handleSelectReportTab`, `handleResetFilters`, `handleDownloadCSV`, `handleDownloadExcel`, `handleDownloadPDF` (triggers `window.print()` alongside `@media print` styling, or server download depending on action), plus out-of-order request guard on preview fetch.
* **Data Displayed & Backend API Endpoints Used:**
  * Direct calls: `GET /api/reports/preview/{reportApiType}?...` (hydrates `reportSnapshot`) and `GET /api/reports/export/{reportApiType}?format=...&...` (downloads backend-generated CSV/Excel/PDF). Also falls back gracefully or supplements with `App.tsx`-provided `aggregates`, `records`, `exceptions`, `stagesData`, `shiftsData`, `rules`, `importHistory`.
* **Navigation & Routing:** Sidebar (`Reports & Exports`), `DashboardView` (`onOpenReportSection(reportTab)` pre-selecting one of the 5 report tabs via `initialReportTab`).
* **Related Files:** `ReportsView.tsx` (`2,157L`), `frontend/src/index.css:353-440`.

---

## 5. Component Reference

| Component | Path | Purpose | Key Props | Local State & Major Handlers | Direct API Deps | Parent -> Child Relationships | Reuse Sites |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`App`** | `frontend/src/App.tsx` | Root shell, auth bootstrap, state hub, view/tab switcher | None (root) | `28+` states (`currentView`, `activeTab`, `activeBatchId`, collections, modals); `loadAllData`, `handleSelectTab`, `handleLogout` | `supabase.auth.*`, `10+` FastAPI GET/POST/PUT/PATCH/DELETE calls | Renders all 12 views, `Header`, `Sidebar`, `ActiveDatasetBar`, `AppFooter`, `ExceptionDetailModal`, `NotificationModal` | `main.tsx` |
| **`Header`** | `components/Header.tsx` | Top bar with page title, public link, notifications bell, user chip & logout | `activeTab`, `onOpenNotifications`, `notificationCount`, `currentUser`, `onLogout`, `onGoToPublicLanding`, `onToggleSidebar` (+ `5` unused legacy props) | Stateless presentation (`getTabTitle`, `getRoleStyle`) | None | `App` -> `Header` -> Lucide icons | `App.tsx` |
| **`Sidebar`** | `components/Sidebar.tsx` | Fixed desktop / drawer mobile nav across 6 workflow groups | `activeTab`, `setActiveTab`, `isOpen`, `onCloseMobile`, `currentUser`, `onLogout`, `unreadNotificationsCount` | Stateless presentation | None | `App` -> `Sidebar` -> `BrandLogo` | `App.tsx` |
| **`ActiveDatasetBar`** | `components/ActiveDatasetBar.tsx` | Shows active batch pill, record/error summary & fast dataset switcher | `importHistory`, `activeBatchId`, `isLoading`, `showUploadButton`, `onSwitchDataset`, `onUploadNewClick` | `useMemo` derived batch options (called after conditional return @L93) | None (callbacks to `App`) | `App` -> `ActiveDatasetBar` | `App.tsx` |
| **`BrandLogo`** | `components/BrandLogo.tsx` | Renders Euro Bangla Spinning crest & wordmark (`onDark`/`onLight`) | `size`, `variant`, `className`, `imgClassName`, `alt` | Stateless | None | Leaf component | `Sidebar`, `AppFooter`, `PublicLandingView`, `LoginPage` |
| **`AppFooter`** | `components/AppFooter.tsx` | Standard division & platform attribution footer | `id`, `className` | Stateless | None | `AppFooter` -> `BrandLogo` | `App`, `PublicLandingView`, `LoginPage` |
| **`DateRangeFilter`** | `components/DateRangeFilter.tsx` | Preset + custom date picker synced globally via `useSyncExternalStore` | `value`, `onChange`, `maxDate`, `className` | Exports `useSharedDateRange`, `isInDateRange`, `DATE_RANGE_DEFAULT`; popover `isOpen` state | None | Leaf shared primitive | `DashboardView`, `ProductionPerformanceTrends`, `PerformanceAnalysisView`, `ExceptionTrackerView`, `MachineComparisonSection`, `MaintenanceView`, `AuditTrackerView`, `ReportsView` |
| **`MultiSelectStageFilter`** | `components/MultiSelectStageFilter.tsx` | Multi-select dropdown for the 6 spinning stages with item counts | `stages`, `selectedStages`, `onChange`, `stageCounts`, `label`, `compact`, `align` | `isOpen` dropdown + outside-click ref | None | Leaf shared primitive | `DataValidationView`, `ProductionPerformanceTrends`, `ExceptionTrackerView`, `MachineComparisonSection`, `MaintenanceView`, `ReportsView` |
| **`ExceptionDetailModal`** | `components/ExceptionDetailModal.tsx` | Single-exception inspector, timeline notes & status editor | `exception`, `onClose`, `onUpdateStatus` | `4` `useState` hooks (`status`, `note`, `authorName` hardcoded, `isSubmitting`); `handleSubmit` | None (via `onUpdateStatus`) | `App` -> `ExceptionDetailModal` | `App.tsx` (deep-link + table/dashboard clicks) |
| **`NotificationModal`** | `components/NotificationModal.tsx` | 4-tab alert center, threshold request/approval hub, history & settings | `notifications`, `settings`, `isOpen`, `onClose`, `currentUser`, `thresholdRequests`, `activityLogs`, callbacks | `20` `useState` hooks; `7` handlers (`handleToggleReadStatus`, `handleSubmitNewRequest`, etc.) | None (delegated via `App`) | `App` -> `NotificationModal` | `App.tsx` |
| **`PublicLandingView`** | `components/PublicLandingView.tsx` | Unauthenticated marketing/architecture overview portal | `onGoToLogin`, `onAccessDashboard` | Minimal UI state | None | `App` -> `PublicLandingView` -> `BrandLogo`, `AppFooter` | `App.tsx` |
| **`LoginPage`** | `components/LoginPage.tsx` | Sign-in, forgot password, recovery password update & RBAC sync | `onLoginSuccess`, `onBackToLanding`, `initialErrorMessage`, `isPasswordRecoveryMode`, `onPasswordResetComplete` | Form fields (`email`, `password`, `rememberMe`, `mode`); `handleLoginSubmit`, `syncWithFastApi` | Supabase Auth SDK + `POST /api/auth/sync` | `App` -> `LoginPage` -> `BrandLogo`, `AppFooter` | `App.tsx` |
| **`DashboardView`** | `components/DashboardView.tsx` | Executive KPI cockpit, active workflow guidance & cross-module links | `aggregates`, `stagesData`, `shiftsData`, `machinesData`, `datesData`, `exceptions`, `records`, `rules`, `importHistory`, `maintenanceIncidents`, callbacks | Filter/local UI states + `useMemo` aggregations | None | `App` -> `DashboardView` -> `ProductionPerformanceTrends` | `App.tsx` (`tab=dashboard`) |
| **`ProductionPerformanceTrends`** | `components/ProductionPerformanceTrends.tsx` | 3-card trend KPI strip, dual Chart.js trend line + machine grouped bar chart & client PDF/XLSX/CSV export | `records`, `exceptions`, `dateRange`, `fromDate`, `toDate`, `granularity`, `selectedStages`, callbacks | `7` `useState` hooks; `7` handlers (`handleExportExcel`, `handleExportPDF`, etc.) | None | `DashboardView` -> `ProductionPerformanceTrends` -> `DateRangeFilter`, `MultiSelectStageFilter`, `<Chart>`, `<Bar>` | `DashboardView.tsx` |
| **`DataImportView`** | `components/DataImportView.tsx` | Drag-drop file staging, structural preview, ERP spec, QA tools & batch table | `onIngestRecords`, `importHistory`, `activeBatchId`, `onActivateDataset`, `onDeleteDataset`, `onSendToValidationLab`, `onStagedUpload`, `onContinueToKpi` | `28` `useState` hooks; `10` handlers (`handleDrop`, `handleRunStructuralValidation`, `handleViewBatchDetails`, etc.) | `GET /api/import/specification`, `POST /api/upload-file/stage` (`XHR`), `POST /api/import/test-action`, `GET /api/import/template`, `GET /api/imports/{id}*` | `App` -> `DataImportView` | `App.tsx` (`tab=import`) |
| **`DataValidationView`** | `components/DataValidationView.tsx` | Structure check, health score, quarantine log, deterministic/manual row fixes & KPI release | `records`, `errors`, `importHistory`, `auditEvents`, `selectedBatchId`, `pendingStagedImport`, edit/delete/resolve/release callbacks | `38` `useState` hooks; `15` handlers (`handleApplyQuickFixPatch`, `handleSubmitEdit`, `handleReleaseAndContinueToKpi`, etc.) | `GET /api/imports/{id}`, `POST /api/validation/revalidate`, `POST /api/validation/release-kpi`, `GET /api/validation/export-xlsx`, `GET /api/export-clean` | `App` -> `DataValidationView` -> `MultiSelectStageFilter` | `App.tsx` (`tab=validation`) |
| **`PerformanceAnalysisView`** | `components/PerformanceAnalysisView.tsx` | Multi-filter KPI workspace, 7D/14D/30D Chart.js trends, stage/shift/machine tables | `records`, `initialStage`, `rules`, `exceptions`, `selectedBatchId`, `activeBatchId`, `importHistory`, callbacks | `15` `useState` hooks; `handleBatchSelectionChange`, `handleRefresh` | None | `App` -> `PerformanceAnalysisView` -> `DateRangeFilter`, `<Line>`, `<Bar>` | `App.tsx` (`tab=analysis`) |
| **`RulesConfigView`** | `components/RulesConfigView.tsx` | Global & stage/shift/machine-scoped threshold rule editor | `rules`, `onSaveRules`, `onResetRules`, `records`, `activeBatchId`, `currentUser`, `onOpenThresholdApprovals`, `pendingApprovalsCount` | `12` `useState` hooks; `11` handlers (`handleSubmit`, `handleLoadScopedRule`, `handleRevertSingleScope`, etc.) | `GET /api/rules/machines` | `App` -> `RulesConfigView` | `App.tsx` (`tab=rules`) |
| **`ExceptionTrackerView`** | `components/ExceptionTrackerView.tsx` | 4-stage exception workflow pipeline, historical/active KPI cards & triage table | `exceptions`, `activeBatchId`, `onSelectException`, `onQuickUpdateStatus`, `onBulkUpdateStatus`, `currentUser` | `9` `useState` hooks; `7` handlers (`handleAcknowledge`, `handleQuickResolve`, `handleResolveAllExceptions`, etc.) | None (delegated via `App`) | `App` -> `ExceptionTrackerView` -> `DateRangeFilter`, `MultiSelectStageFilter` | `App.tsx` (`tab=exceptions`) |
| **`MachineComparisonSection`** | `components/MachineComparisonSection.tsx` | Side-by-side Machine A vs Machine B KPI & Chart.js grouped bar comparison | `records`, `machinesData`, `exceptions`, `maintenanceIncidents`, `activeBatchId`, `onNavigateTab`, `onSelectException` | Local machine selectors, preset pair state & Chart.js data memos | None | `App` -> `MachineComparisonSection` -> `DateRangeFilter`, `MultiSelectStageFilter`, `<Bar>` | `App.tsx` (`tab=comparison`) |
| **`MaintenanceView`** | `components/MaintenanceView.tsx` | Scheduled/unscheduled downtime KPIs, dual charts, incident CRUD & reason catalog | `incidents`, `summary`, `reasonCodes`, `activeBatchId`, `onLogIncident`, `onUpdateIncident`, `onDeleteIncident` | `29` `useState` hooks; `6` handlers (`handleSubmitNewIncident`, `handleExportMaintenanceCSV`, etc.) | None (delegated via `App`) | `App` -> `MaintenanceView` -> `DateRangeFilter`, `MultiSelectStageFilter`, `<Bar>`, `<Doughnut>` | `App.tsx` (`tab=maintenance`) |
| **`AuditTrackerView`** | `components/AuditTrackerView.tsx` | 3-tab audit ledger, notification tracking & operational lineage inspector | `auditEvents`, `notifications`, `notificationActivityLogs`, `thresholdRequests`, `currentUser`, callbacks, `initialSubTab` | `15` `useState` hooks; `3` handlers (`handleResetFilters`, `handleExportCSV`, `handleAcknowledgeSubmit`) | None (delegated via `App`) | `App` -> `AuditTrackerView` -> `DateRangeFilter` | `App.tsx` (`tab=audit` & `'security'`) |
| **`ReportsView`** | `components/ReportsView.tsx` | 5-tab executive report preview studio + CSV/Excel/Print-PDF export hub | `aggregates`, `records`, `exceptions`, `stagesData`, `shiftsData`, `rules`, `importHistory`, `initialReportTab`, `canExport` | `17` `useState` hooks; `6` handlers (`handleSelectReportTab`, `handleDownloadCSV`, `handleDownloadExcel`, `handleDownloadPDF`) | `GET /api/reports/preview/{type}`, `GET /api/reports/export/{type}` | `App` -> `ReportsView` -> `DateRangeFilter`, `MultiSelectStageFilter`, `<Bar>` | `App.tsx` (`tab=reports`) |

---

## 6. API Integration & Authentication Layer

### Base URL Resolution & Authentication Flow (`api.ts` & `supabaseClient.ts`)

1. **`apiUrl(path)` (`frontend/src/utils/api.ts:23-32`):**
   * Reads `import.meta.env.VITE_API_BASE_URL`.
   * In Vite development (`import.meta.env.DEV`), defaults to `http://127.0.0.1:8000` if `VITE_API_BASE_URL` is unset.
   * In production builds, falls back to `''` (same-origin) if `VITE_API_BASE_URL` is omitted, or prefixes the configured FastAPI host URL (e.g., Render backend).
2. **`apiFetch(path, init)` (`frontend/src/utils/api.ts:38-75`):**
   * Calls `getAccessToken()` from `supabaseClient.ts` to attach `Authorization: Bearer <jwt>` automatically (unless `Authorization` was explicitly provided).
   * If FastAPI returns `HTTP 401`, `apiFetch` calls `getAccessToken(true)` to refresh the Supabase session via a **deduplicated single-flight promise** (`inFlightRefreshPromise` in `supabaseClient.ts:88-128`) and retries the HTTP request once with the refreshed Bearer token.
3. **Remember-Me & Session Lifecycle (`supabaseClient.ts:23-77`):**
   * Persists `eb_remember_me` in `localStorage` and a live tab marker (`eb_session_alive`) in `sessionStorage`. If "Remember this device" was unchecked and the browser tab was closed/reopened, `App.tsx:467-473` automatically signs out the Supabase session on boot.
4. **Upload Progress Exception (`DataImportView.tsx:298-340`):**
   * File staging (`POST /api/upload-file/stage`) intentionally bypasses `fetch()` and uses `new XMLHttpRequest()` so `xhr.upload.onprogress` can animate the percentage progress bar during large Excel/CSV uploads, manually fetching `getAccessToken()` for the `Authorization` header.

```mermaid
sequenceDiagram
    participant Comp as Component / App.tsx
    participant API as utils/api.ts (apiFetch)
    participant Supa as utils/supabaseClient.ts
    participant FastAPI as FastAPI Backend (:8000)

    Comp->>API: apiFetch("/api/summary")
    API->>Supa: getAccessToken(forceRefresh=false)
    Supa-->>API: cached JWT access_token
    API->>FastAPI: GET /api/summary (Authorization: Bearer JWT)
    alt Token Expired (401 Unauthorized)
        FastAPI-->>API: 401 Unauthorized
        API->>Supa: getAccessToken(forceRefresh=true) [Single-flight refresh]
        Supa-->>API: Fresh JWT access_token
        API->>FastAPI: Retry GET /api/summary (Authorization: Bearer NewJWT)
    end
    FastAPI-->>API: 200 OK JSON Payload
    API-->>Comp: Response
```

### Complete Frontend-to-Backend API Endpoint Matrix

Every backend endpoint verified across `frontend/src/` is cataloged below:

| Frontend Page / Context | API Endpoint | HTTP Method | Purpose | Implementation File |
| :--- | :--- | :--- | :--- | :--- |
| **Login & Recovery** | `/api/auth/sync` | `POST` | Synchronize Supabase JWT user & RBAC role; optionally log login audit event | `LoginPage.tsx:92` |
| **App Boot & Session** | `/api/auth/session` | `GET` | Verify active session & RBAC user profile on boot/focus | `App.tsx:480` |
| **Header / Auth Test** | `/api/auth/logout` | `POST` | Record server-side logout audit event before signing out | `App.tsx:438, 455` |
| **Audit Tracker (Test)** | `/api/auth/simulate-failure` | `POST` | Log a simulated failed authentication audit event | `App.tsx:419` |
| **Global Hydration** | `/api/summary` | `GET` | Fetch KPI aggregates, stage/shift/machine/date summaries & active batch | `App.tsx:277` |
| **Global Hydration** | `/api/records` | `GET` | Fetch production records (`all=true` and `validation=true` variants) | `App.tsx:278-279` |
| **Global Hydration** | `/api/validation/errors` | `GET` | Fetch quarantined validation errors for active/selected batch | `App.tsx:280` |
| **Global Hydration** | `/api/exceptions` | `GET` | Fetch detected KPI/downtime exceptions | `App.tsx:281` |
| **Global Hydration** | `/api/rules` | `GET` | Fetch active global & scoped threshold configuration | `App.tsx:282` |
| **Global Hydration** | `/api/imports` | `GET` | Fetch historical ERP upload batches & statuses | `App.tsx:283` |
| **Global Hydration** | `/api/notifications` | `GET` | Fetch notifications, activity logs, threshold requests & alert settings | `App.tsx:287` |
| **Global Hydration** | `/api/maintenance` | `GET` | Fetch maintenance downtime incidents, summary & reason code catalog | `App.tsx:288` |
| **Global Hydration** | `/api/audit-events` | `GET` | Fetch immutable system audit ledger events | `App.tsx:289, 426, 442` |
| **Data Import** | `/api/import/specification` | `GET` | Fetch required/optional ERP column schema & validation rules | `DataImportView.tsx:218` |
| **Data Import** | `/api/upload-file/stage` | `POST` | Multipart binary file upload via `XMLHttpRequest` for staging & preview | `DataImportView.tsx:299` |
| **Data Import** | `/api/upload` | `POST` | Commit parsed/staged production records into an ingestion batch | `App.tsx:911` |
| **Data Import (QA)** | `/api/import/test-action` | `POST` | Trigger server-side QA sample/error/failure test dataset flows | `DataImportView.tsx:500` |
| **Data Import** | `/api/import/template` | `GET` | Download canonical ERP CSV import template | `DataImportView.tsx:604` |
| **Data Import & Validation** | `/api/imports/{batch_id}` | `GET` | Inspect batch metadata, validation errors & batch audit history | `DataImportView.tsx:641`, `DataValidationView.tsx:489` |
| **Data Import** | `/api/imports/{batch_id}/staged-data` | `GET` | Load staged rows for resuming an incomplete validation workflow | `DataImportView.tsx:661` |
| **Data Import** | `/api/imports/{batch_id}/original-file` | `GET` | Download raw uploaded Excel/CSV archive for a batch | `DataImportView.tsx:704` |
| **Data Import & Dataset Bar** | `/api/imports/{batch_id}/activate` | `POST` | Set a specific historical batch as the active plant-wide dataset | `App.tsx:855` |
| **Data Import** | `/api/imports/{batch_id}` | `DELETE` | Permanently delete an uploaded batch | `App.tsx:871` |
| **Dataset Switcher** | `/api/datasets/deactivate` | `POST` | Clear the active dataset selection | `App.tsx:831` |
| **Data Import (Reset)** | `/api/reset-sample` | `POST` | Reset workspace back to seeded sample dataset | `App.tsx:1229` |
| **Data Validation Lab** | `/api/records/edit` | `PUT` | Update/quick-fix a production row and re-run row validation | `App.tsx:1065` |
| **Data Validation Lab** | `/api/records/by-index/{row_index}` | `DELETE` | Soft-delete a malformed row with mandatory audit reason | `App.tsx:1103` |
| **Data Validation Lab** | `/api/validation/resolve-issue` | `POST` | Resolve/dismiss a validation issue (e.g., duplicate resolution) | `App.tsx:1132` |
| **Data Validation Lab** | `/api/validation/revalidate` | `POST` | Re-run full validation across batch records | `App.tsx:1166`, `DataValidationView.tsx:1073` |
| **Data Validation Lab** | `/api/validation/release-kpi` | `POST` | Release validated batch rows for KPI calculation & exception detection | `App.tsx:1197`, `DataValidationView.tsx:359, 1140` |
| **Data Validation Lab** | `/api/validation/export-xlsx` | `GET` | Export validated/cleaned workbook as `.xlsx` from FastAPI | `DataValidationView.tsx:1190` |
| **Data Validation Lab** | `/api/export-clean` | `GET` | Export cleaned validated rows as `.csv` from FastAPI | `DataValidationView.tsx:1235` |
| **Rules Configuration** | `/api/rules/machines` | `GET` | Fetch available machines filtered by selected stages and batch | `RulesConfigView.tsx:334` |
| **Rules Configuration** | `/api/rules` | `PUT` | Persist global & scoped threshold overrides and re-evaluate exceptions | `App.tsx:1033` |
| **Exception Tracker** | `/api/exceptions/{id}` | `PATCH` | Update single exception status, assignee, or timeline note | `App.tsx:958, 984` |
| **Exception Tracker** | `/api/exceptions/bulk-status` | `POST` | Bulk update statuses (`Resolved` or workflow reset) across exceptions | `App.tsx:1009` |
| **Maintenance View** | `/api/maintenance` | `POST` | Create a new scheduled/unscheduled downtime incident | `App.tsx:1242` |
| **Maintenance View** | `/api/maintenance/{id}` | `PATCH` | Update incident status, duration, technician, or corrective notes | `App.tsx:1260` |
| **Maintenance View** | `/api/maintenance/{id}` | `DELETE` | Delete a maintenance downtime record | `App.tsx:1278` |
| **Audit & Notifications** | `/api/audit-events` | `POST` | Append a manual client-side audit trail event (e.g., export log) | `App.tsx:384` |
| **Notifications & Audit** | `/api/notifications/{id}/read` | `PATCH` | Toggle single notification read/unread status | `App.tsx:689` |
| **Notifications & Audit** | `/api/notifications/mark-all-read` | `POST` | Mark all unread notifications as read | `App.tsx:719` |
| **Notifications & Audit** | `/api/notifications/{id}/acknowledge` | `PATCH` | Acknowledge critical alert with optional operator note | `App.tsx:740` |
| **Notifications & Rules** | `/api/threshold-requests` | `POST` | Production Manager / Admin submission of threshold change approval request | `App.tsx:766` |
| **Notifications & Audit** | `/api/threshold-requests/{id}` | `PATCH` | Admin decision (`approved`, `rejected`, `more_info_needed`) | `App.tsx:790` |
| **Notification Settings** | `/api/notifications/settings` | `PUT` | Persist user's in-app alert delivery preferences | `App.tsx:811` |
| **Reports Center** | `/api/reports/preview/{type}` | `GET` | Fetch filtered report snapshot JSON (`summary`, `kpi`, `machines`, `validation`, `exceptions`) | `ReportsView.tsx:380` |
| **Reports Center** | `/api/reports/export/{type}` | `GET` | Download backend-generated report file (`csv`, `xlsx`, `pdf`) | `ReportsView.tsx:416` |

---

## 7. Frontend Data Flow (End-to-End Workflows)

### 7.1 Login, RBAC Sync, Session Recovery & Password Reset
1. **Sign-In:** User submits credentials in `LoginPage.tsx` -> `supabase.auth.signInWithPassword` issues a Supabase JWT -> `LoginPage` sets `eb_remember_me` and posts to `POST /api/auth/sync` -> FastAPI resolves database user profile & RBAC role (`Admin`, `Production Manager`, `Operator`) -> `App.tsx` sets `currentUser`, flips `currentView = 'app'`, and triggers `loadAllData()`.
2. **Session Boot & Expiry:** On page load, `App.tsx:475-626` checks `shouldClearEphemeralSessionOnBoot()`, validates with `GET /api/auth/session`, and subscribes to `supabase.auth.onAuthStateChange`. Any `401` on `loadAllData()` after token refresh signs the user out cleanly and displays `authNotice`.
3. **Password Recovery:** Supabase email links containing `type=recovery` set `isPasswordRecoveryMode = true`, rendering the recovery password update form inside `LoginPage.tsx`.

### 7.2 ERP File Upload, Structural Staging & Batch Activation
1. User drops or selects a `.csv`/`.xlsx` file in `DataImportView.tsx`.
2. `XMLHttpRequest` streams the file to `POST /api/upload-file/stage` with upload progress events.
3. FastAPI returns structural column matches, errors, and staged rows; `DataImportView` stores `stagedData` and lets the user toggle a 5-row preview table and `appendMode` (`Replace` vs `Append`).
4. Clicking `Proceed` invokes `App.tsx` `handleIngestRecords` (`POST /api/upload`) or `onStagedUpload` -> redirects `activeTab` to `'validation'` with `pendingStagedImport` / `syncedValidationBatchId`.
5. Historical batches can be inspected (`GET /api/imports/{id}`), resumed (`GET /api/imports/{id}/staged-data`), activated globally (`POST /api/imports/{id}/activate`), or deleted (`DELETE /api/imports/{id}`).

### 7.3 Data Validation, Quarantine Fix, Soft Delete & KPI Release
1. `DataValidationView.tsx` inspects `validationRecords` and `validationErrors` scoped to `selectedBatchId`.
2. Operators resolve quarantined records via three paths:
   * **Safe Quick-Fix Modal:** Standardizes dates, flips negative magnitudes with justification, or resolves duplicate pairs (`PUT /api/records/edit` or `POST /api/validation/resolve-issue`).
   * **Manual Row Editor:** Edits fields with baseline diff checking and mandatory audit note (`PUT /api/records/edit`).
   * **Soft Delete:** Marks unrecoverable rows deleted with mandatory `deletionReason` (`DELETE /api/records/by-index/{row_index}`).
3. Operators click **Revalidate Batch** (`POST /api/validation/revalidate`) and then **Release to KPI Analysis** (`POST /api/validation/release-kpi`), which marks the dataset ready for analytics, refreshes `loadAllData()`, and navigates to `analysis`.

### 7.4 KPI Calculation, Multi-Dimensional Filtering & Client/Backend Parity

```mermaid
flowchart LR
    FastAPI["FastAPI Backend\n/api/summary & /api/records"] --> AppState["App.tsx State\n(aggregates, records, stagesData, rules)"]
    AppState --> Dash["DashboardView\n(Executive Aggregates + Trends)"]
    AppState --> Perf["PerformanceAnalysisView\n(Stage/Shift/Machine/Date Filters)"]
    AppState --> Comp["MachineComparisonSection\n(Machine A vs B Deltas)"]
    DateStore["DateRangeFilter\n(useSyncExternalStore sharedDateRange)"] --> Dash
    DateStore --> Perf
    DateStore --> Comp
    Engine["utils/engine.ts\n(Pure Formula Helpers)"] --> Dash
    Engine --> Perf
```

* **Backend vs. Client Computation:** FastAPI computes authoritative global KPI aggregates (`/api/summary`), while `DashboardView`, `ProductionPerformanceTrends`, `PerformanceAnalysisView`, and `MachineComparisonSection` re-aggregate filtered subsets client-side in `useMemo` using shared formula helpers (`calculateTargetAchievementPct`, `calculateWastagePct`, `calculateNetWastageKg`, `calculateSpinningYieldPct`, `evaluateMachinePerformanceStatus` in `utils/engine.ts`) whenever users filter by stage, shift, machine, or date range.
* **Legacy Duplication Note:** `utils/engine.ts` still contains `processRawDataset`, `detectExceptions`, and `computeAggregates` (`1,223L` total), which are **no longer called** by the UI because dataset processing and exception detection migrated to the FastAPI backend.

### 7.5 Threshold Configuration & Admin Approval Workflow
1. **Admins:** Target global rules or stage/shift/machine scopes in `RulesConfigView.tsx` (pulling live machine options via `GET /api/rules/machines`) and persist via `PUT /api/rules`, prompting FastAPI to recalculate exceptions.
2. **Production Managers (Threshold Monitoring & Requests):** Monitor thresholds in read-only mode on `RulesConfigView.tsx` (cannot commit `PUT /api/rules` directly) and open `NotificationModal` -> **Threshold Approvals** tab to submit `POST /api/threshold-requests`.
3. **Approval Loop:** Admins review pending requests in `NotificationModal` or `AuditTrackerView` (`PATCH /api/threshold-requests/{id}` with `approved` / `rejected` / `more_info_needed`).

### 7.6 Exception Lifecycle Triage & Deep-Link Synchronization
1. Exceptions generated during KPI release appear in `ExceptionTrackerView.tsx`, `DashboardView.tsx`, and `NotificationModal.tsx`.
2. Clicking an exception row (or opening `?tab=exceptions&exceptionId=...`) populates `activeModalException` and renders `ExceptionDetailModal.tsx`.
3. Status changes (`New Alert` -> `Under Investigation` -> `Action Taken` -> `Resolved`) or bulk actions call `PATCH /api/exceptions/{id}` / `POST /api/exceptions/bulk-status` via `App.tsx`, refreshing both `exceptions` and `auditEvents` via `loadAllData()`.

### 7.7 Report Preview & Multi-Format Export Flows
* **`ReportsView.tsx` (Server-Driven Previews & Exports):** Fetches tab-specific JSON snapshots (`GET /api/reports/preview/{reportApiType}`), displays print-styled tables + Chart.js comparisons, and exports files via `GET /api/reports/export/{reportApiType}?format=csv|xlsx` or `window.print()` PDF styling.
* **`ProductionPerformanceTrends.tsx` & Other Views (Client-Side Exports):**
  * `ProductionPerformanceTrends` generates `.xlsx` (`xlsx` library), `.pdf` (`jspdf` + `jspdf-autotable`), `.csv`, and `.json` **entirely in the browser** from filtered state.
  * `DataValidationView` (`handleDownloadQuarantineErrorsCSV`), `MaintenanceView` (`handleExportMaintenanceCSV`), and `AuditTrackerView` (`handleExportCSV`) also build client-side CSV blobs directly in the browser, while `DataValidationView`'s Clean CSV and Clean XLSX buttons fetch server files from `/api/export-clean` and `/api/validation/export-xlsx`.

---

## 8. Styling, Layout & UI Design System

All design tokens, typography, reusable component classes, and print styles live in **`frontend/src/index.css` (`440L`)** powered by Tailwind CSS v4 (`@import "tailwindcss";`).

### Color Palette & Visual Hierarchy

* **Canvas & Surfaces:** Slate Light Background (`#F8FAFC`), Pure White Cards (`#FFFFFF`), Border Slate (`#E2E8F0` / `slate-200`).
* **Brand Navy Chrome:** Dark Midnight Navy (`#0B1221` / `#0F172A`) used across `Sidebar`, `PublicLandingView` dark sections, and `ReportsView` document banner headers.
* **Primary Brand Accent:** Corporate Royal Blue (`#2563EB` / hover `#1D4ED8`) for primary actions, active tabs, and focus rings.
* **Semantic Status Palette:**
  * *Optimal / Validated:* Emerald (`emerald-50` / `emerald-600` / `emerald-700`)
  * *Warning / Quarantine:* Amber (`amber-50` / `amber-600` / `amber-700`)
  * *Critical / Error:* Rose (`rose-50` / `rose-600` / `rose-700`)
  * *Informational / Scheduled:* Sky / Blue (`blue-50` / `blue-600`)

### Typography

Configured in `index.html` (Google Fonts) and `frontend/src/index.css` (`@theme`):
* **UI Sans (`--font-sans`):** `'Plus Jakarta Sans'` (weights 400–800) with crisp tabular-friendly spacing.
* **Monospace (`--font-mono`):** `'JetBrains Mono'` (weights 400–700) used via `.eb-mono-num` (`font-variant-numeric: tabular-nums`) on KPI counters, machine codes, batch IDs, and exception values.

### Custom `.eb-*` Component Primitives (`@layer components`)

`frontend/src/index.css` defines reusable utility recipes across views:
* **Layout & Headings:** `.eb-page-header`, `.eb-page-title`, `.eb-page-subtitle`, `.eb-section-title`
* **Surfaces & KPI Cards:** `.eb-card`, `.eb-card-header`, `.eb-kpi-card`, `.eb-kpi-label`, `.eb-kpi-value`, `.eb-kpi-sub`
* **Controls & Badges:** `.eb-btn-primary`, `.eb-btn-secondary`, `.eb-btn-danger`, `.eb-input`, `.eb-select`, `.eb-badge`, `.eb-badge-critical`, `.eb-badge-warning`, `.eb-badge-success`, `.eb-badge-info`, `.eb-badge-neutral`
* **Tables & Chrome:** `.eb-table-wrap`, `.eb-table`, `.eb-table th`, `.eb-table td`, `.eb-alert-banner`, `.eb-mono-num`
* **Custom Scrollbars:** Subtle `6px` rounded slate scrollbars on desktop viewports.

### Chart.js Integration

Four views render Chart.js v4 canvases via `react-chartjs-2`:
* `ProductionPerformanceTrends.tsx`: Mixed `<Chart>` (Trend Lines + Threshold Dashed Guides) & `<Bar>` (Horizontal Grouped Machine Comparison)
* `PerformanceAnalysisView.tsx`: `<Line>` (Achievement & Wastage Trends) & `<Bar>` (Stage Comparison)
* `MachineComparisonSection.tsx`: `<Bar>` (Grouped Machine A vs. B Metric Comparison)
* `MaintenanceView.tsx`: `<Bar>` (Scheduled vs. Unscheduled by Stage) & `<Doughnut>` (Downtime by Root-Cause Category)
* `ReportsView.tsx`: `<Bar>` (Stage Output & Achievement Comparison inside print-ready preview)

### Responsive Layout & Print Stylesheet (`@media print`)

* **Responsive Breakpoints:** Desktop (`lg:`/`xl:`) locks the `260px` (`w-64`) fixed left `Sidebar` and fluid `Header`; tablet/mobile collapses `Sidebar` into a slide-out overlay drawer triggered from `Header` hamburger button, and responsive grids collapse from 4–6 columns down to 1–2 columns with horizontal table scrolling (`.eb-table-wrap`).
* **Print Support (`index.css:353-440`):** Hides `.no-print`, `<aside>`, `<header>`, `<footer>`, strips shadows/overflow clipping, enforces `A4` page size with `12mm` margins (`@page`), sets `print-color-adjust: exact`, and ensures Chart.js `<canvas>` elements stay unclipped during `ReportsView` PDF printing.

---

## 9. Dependencies, Environment Variables & Configuration

### Frontend Package Audit (`package.json`)

```json
{
  "name": "euro-bangla-spinning-monitoring",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "lint": "tsc --noEmit"
  }
}
```

| Package | Version | Role in Codebase | Audit Status |
| :--- | :--- | :--- | :--- |
| `react` / `react-dom` | `19.0.1` | Core UI runtime & concurrent root mount | Actively used |
| `@supabase/supabase-js` | `^2.119.2` | Password auth, session persistence, token refresh & password reset | Actively used |
| `chart.js` / `react-chartjs-2` | `^4.6.1` / `^5.3.1` | Bar, Line, Mixed & Doughnut charts across 5 analytical views | Actively used |
| `lucide-react` | `^0.546.0` | Iconography across all chrome, forms, charts & tables | Actively used |
| `jspdf` / `jspdf-autotable` | `^4.2.1` / `^5.0.9` | Client-side PDF table export in `ProductionPerformanceTrends.tsx` | Used in 1 component |
| `xlsx` | `^0.18.5` | Client-side Excel generation (`ProductionPerformanceTrends.tsx`, `DataValidationView.tsx`) | Used in 2 components |
| `@tailwindcss/vite` / `tailwindcss` | `^4.3.3` | Tailwind CSS v4 build plugin & engine | Actively used (devDependencies) |
| `vite` / `@vitejs/plugin-react` | `^8.3.0` / `^6.1.1` | Dev server (port `3000`) & production bundler (`dist/`) | Actively used (devDependencies) |
| `typescript` / `@types/react*` / `@types/node` | `^7.0.2` / `^19.3.0` / `^22.14.0` | Type-checking (`tsc --noEmit`) & Vite config node types | Actively used (devDependencies) |

### Environment Variables (`import.meta.env.*`)

Verified across every `.ts`/`.tsx` file in `frontend/src/`:

| Variable | File Used | Required | Behavior / Fallback |
| :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `frontend/src/utils/api.ts:11` | Yes in split prod | In `DEV`, defaults to `http://127.0.0.1:8000`. In `PROD`, defaults to `''` (same-origin) if unset. |
| `VITE_SUPABASE_URL` | `frontend/src/utils/supabaseClient.ts:7` | Yes | Supabase project URL; missing value sets `isSupabaseConfigured = false` and disables login UI. |
| `VITE_SUPABASE_ANON_KEY` | `frontend/src/utils/supabaseClient.ts:8` | Yes | Public anon key used exclusively for client Supabase Auth flows. |
| `VITE_ENABLE_QA_IMPORT_TESTS` | `frontend/src/components/DataImportView.tsx:144` | No (`'false'` default) | When `'true'`, reveals QA testing buttons (`Load Sample Run`, `Load Test Errors`, `Test Failed Upload`) in `DataImportView`. |

### Build & Deployment Configurations

* **`vite.config.ts` (`28L`):** Runs dev server on port `3000` (`0.0.0.0`), applies `@vitejs/plugin-react` and `@tailwindcss/vite`, sets path alias `@` -> workspace root, disables HMR when `DISABLE_HMR === 'true'`. **Contains no `server.proxy` rule.**
* **`tsconfig.json` (`29L`):** Targets `ES2022`, `moduleResolution: "bundler"`, `jsx: "react-jsx"`, `noEmit: true`, `allowJs: true`, `skipLibCheck: true`. **Strict TypeScript flags (`strict`, `noUnusedLocals`) are not enabled.**
* **`vercel.json` (`13L`):** Configures `framework: "vite"`, `buildCommand: "npm run build"`, `outputDirectory: "dist"`, and rewrites `/((?!assets/).*)` -> `/index.html` for SPA deep links.
* **`index.html` (`22L`):** Sets title (`Euro Bangla Spinning – Production Monitoring & Exception Detection System`), loads Google Fonts, mounts `#root`, and loads `/frontend/src/main.tsx`.

---

## 10. Frontend Execution, Build & Deployment

### Local Development Setup

1. **Prerequisites:** Node.js (`v20+` recommended), running FastAPI backend on `http://127.0.0.1:8000` (with CORS allowing `http://localhost:3000`), and configured `.env` containing `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.
2. **Install & Run:**
   ```bash
   npm install          # Installs React, Vite, Tailwind v4, Chart.js, Supabase, jsPDF, XLSX
   npm run dev          # Starts Vite dev server at http://0.0.0.0:3000
   ```
3. **Type Check & Production Build:**
   ```bash
   npm run lint         # Runs tsc --noEmit (note: no ESLint config exists in package.json)
   npm run build        # Outputs optimized static bundle to dist/
   npm run preview      # Serves dist/ locally for verification
   ```

### Backend Coupling & Deployment Checklist

* **CORS Coupling:** Because `vite.config.ts` does not proxy `/api`, the browser sends cross-origin requests directly to `VITE_API_BASE_URL`. FastAPI's `CORSMiddleware` must whitelist the frontend origin (`http://localhost:3000` locally, `https://<your-app>.vercel.app` in production) and allow `Authorization` headers.
* **Testing Gap:** There is currently **no automated frontend unit or end-to-end test suite** (`vitest`, `jest`, `playwright`, or `cypress` are absent from `package.json`). Validation relies on `tsc --noEmit` plus manual browser verification against FastAPI.

### Common Troubleshooting

| Symptom | Root Cause | Resolution |
| :--- | :--- | :--- |
| **"Supabase configuration missing" on LoginPage** | `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` missing/empty at build or dev time | Populate values in `.env` (or Vercel Environment Variables) and restart Vite / rebuild `dist/`. |
| **Network / CORS error on every API call** | FastAPI not running on port `8000`, or `VITE_API_BASE_URL` missing in Vercel production build | Start FastAPI (`uvicorn ... --port 8000`), set `VITE_API_BASE_URL`, and verify origin in FastAPI CORS config. |
| **401 loop / immediate logout after login** | FastAPI `POST /api/auth/sync` or `GET /api/auth/session` rejected user RBAC mapping or JWT | Verify user exists in FastAPI RBAC user table and backend `SUPABASE_JWT_SECRET` / JWKS matches frontend Supabase project. |
| **QA Test Buttons invisible in `DataImportView`** | `VITE_ENABLE_QA_IMPORT_TESTS` is unset or not `'true'` | Add `VITE_ENABLE_QA_IMPORT_TESTS=true` in `.env` for QA testing environments. |

---

## 11. Code Quality & Technical Audit

This section strictly separates **verified findings observed directly in source code** from **recommended engineering improvements**.

### A. Verified Issues in the Current Codebase

1. **React Rules of Hooks Violations (Crash Risk):**
   * **`NotificationModal.tsx:99`:** Executes `if (!isOpen) return null;` *before* `20` `useState` hooks (`L102-L131`) and multiple `useMemo` hooks (`L134-L145`). Because `App.tsx` renders `<NotificationModal isOpen={isNotificationModalOpen} ... />` unconditionally, toggling `isOpen` from `false` to `true` changes hook invocation count between renders and risks throwing a React runtime error.
   * **`ActiveDatasetBar.tsx:93`:** Executes `if (batches.length === 0) return null;` *before* `useMemo` hooks (`L100`, `L112`), risking the same hook-order error whenever the first batch is uploaded into an initially empty workspace.
   * **`ExceptionDetailModal.tsx:25`:** Executes `if (!exception) return null;` *before* `4` `useState` hooks (`L28-L31`). Currently masked only because `App.tsx:1665` conditionally mounts `{activeModalException && <ExceptionDetailModal ... />}`.
2. **Hardcoded User Identity Inside `ExceptionDetailModal.tsx`:**
   * `ExceptionDetailModal.tsx:30` hardcodes `const [authorName] = useState('Jugumaya Saha Disha (QA Lead)');` instead of receiving `currentUser.name` from `App.tsx`, misattributing exception status/note authorship for other logged-in roles.
3. **Orphaned & Dead Code Modules:**
   * **`frontend/src/utils/dateRange.ts` (`200L`):** Completely unimported anywhere in `frontend/src/`. All date range state and filtering helpers were superseded by `frontend/src/components/DateRangeFilter.tsx`.
   * **`frontend/src/utils/engine.ts` (`1,223L`):** `8` of its `17` exports (`processRawDataset`, `detectExceptions`, `computeAggregates`, `verifyErpFormat`, `applyColumnMappingToRecords`, `resolveEffectiveThresholds`, `isStrictCalendarIsoDate`, `ValidationProcessingResult`) are unused anywhere in the frontend after ETL moved to FastAPI.
   * **`frontend/src/utils/maintenanceConstants.ts`:** Exports `computeMaintenanceSummary`, which is never imported elsewhere.
4. **Monolithic Component Sizes:**
   * Ten components exceed `1,000` lines each—led by `DataValidationView.tsx` (`3,529L`, `38` `useState` hooks, `67` total `useState`/`useEffect`/`useMemo`/`useRef` calls), `PerformanceAnalysisView.tsx` (`2,888L`), `DataImportView.tsx` (`2,166L`), `ReportsView.tsx` (`2,157L`), `App.tsx` (`1,701L`), `ProductionPerformanceTrends.tsx` (`1,603L`), and `MaintenanceView.tsx` (`1,551L`)—making localized maintenance and testing difficult.
5. **10-Endpoint Waterfall Refetch on Every Mutation:**
   * `App.tsx:253-373` (`loadAllData`) fetches 10 API endpoints in parallel (`summary`, `records?all=true`, `records?validation=true`, `validation/errors`, `exceptions`, `rules`, `imports`, `notifications`, `maintenance`, `audit-events`). Single-item mutations (e.g., resolving one exception, logging one maintenance ticket, or marking a notification read) trigger `loadAllData()` across the entire app, creating unnecessary bandwidth and UI re-render overhead.
6. **Mixed State Ownership (Direct `apiFetch` Calls Bypassing `App.tsx`):**
   * While `App.tsx` owns shared state, `DataImportView.tsx`, `DataValidationView.tsx`, `RulesConfigView.tsx`, and `ReportsView.tsx` perform direct `apiFetch` (and `XMLHttpRequest`) calls alongside `App.tsx` callbacks, splitting network error handling across five files.
7. **Unreachable Fallback & Unused Props in Shell Chrome:**
   * `App.tsx:1642-1657` renders a `"Route Not Found"` card inside `<main>`, yet `useEffect` (`L654-L660`) and `handleSelectTab` (`L644-L652`) coerce any unrecognized tab back to `'dashboard'`, making that UI fallback unreachable.
   * `Header.tsx` declares 6 optional/callback props (`setActiveTab`, `onQuickUploadClick`, `onResetSampleData`, `isResetting`, `onSimulateLoginFailure`, `onSimulateLogout`) that are never rendered in its JSX.
8. **Missing Reliability, Type Strictness & Accessibility Guardrails:**
   * **No `ErrorBoundary`:** Neither `main.tsx` nor `App.tsx` wraps workspace tabs in a React Error Boundary; an uncaught exception in any chart or table crashes the entire SPA.
   * **Non-Strict TypeScript:** `tsconfig.json` lacks `"strict": true`, allowing implicit `any` payloads across API responses (`Record<string, any>`).
   * **Accessibility Gaps:** Interactive `div` elements with `onClick` handlers appear in `DashboardView.tsx` (`5`), `DataImportView.tsx`, `DataValidationView.tsx`, `Header.tsx`, `NotificationModal.tsx`, and `Sidebar.tsx`, while `MachineComparisonSection.tsx`, `MaintenanceView.tsx`, `NotificationModal.tsx`, and `ReportsView.tsx` contain `0` `aria-*` attributes.
   * **No Browser History Sync:** Changing `activeTab` does not push `?tab=` updates via `window.history.pushState`, breaking native browser Back/Forward navigation.

### B. Recommended Engineering Improvements

1. **Fix Hook Ordering Immediately:** Move early returns (`if (!isOpen) return null;`, `if (batches.length === 0) return null;`, `if (!exception) return null;`) **below** all React hook declarations in `NotificationModal.tsx`, `ActiveDatasetBar.tsx`, and `ExceptionDetailModal.tsx`, or conditionally mount modals in `App.tsx`.
2. **Pass `currentUser` to `ExceptionDetailModal`:** Remove the hardcoded `Jugumaya Saha Disha (QA Lead)` string and bind comment/status attribution to the authenticated session user.
3. **Decompose Monolithic Views & Prune Dead Code:** Split `DataValidationView.tsx` (modals, quarantine table, health summary), `PerformanceAnalysisView.tsx` (filter sidebar, stage/shift cards, machine ranking), and `DataImportView.tsx` (upload card, QA tools, batch modal) into sub-components; remove orphaned `utils/dateRange.ts` and unused legacy ETL functions in `utils/engine.ts`.
4. **Adopt Granular State Mutations or React Query:** Replace full 10-request `loadAllData()` calls after minor actions with targeted endpoint refreshes or `@tanstack/react-query` cache invalidation.
5. **Add `ErrorBoundary`, `pushState` Routing & Automated Tests:** Wrap workspace tabs in a reusable `ErrorBoundary`, synchronize `activeTab` with `window.history.pushState`/`popstate`, enable `strict: true` in `tsconfig.json`, and introduce Vitest + React Testing Library coverage for critical workflows (import staging, validation quick-fixes, KPI release, and RBAC guards).

