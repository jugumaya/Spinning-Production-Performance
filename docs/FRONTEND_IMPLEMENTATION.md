# Frontend Implementation & Architecture (`FRONTEND_IMPLEMENTATION.md`)

**Framework Stack:** React `19.0.1` · TypeScript `7.0.2` · Vite `8.3.0` · Tailwind CSS `4.3.3` (`@tailwindcss/vite`)  
**Charting & Client Export Libs:** `chart.js@4.6.1`, `react-chartjs-2@5.3.1`, `lucide-react@0.546.0`, `jspdf@4.2.1`, `jspdf-autotable@5.0.9`, `xlsx@0.18.5`  
**Identity SDK:** `@supabase/supabase-js@2.119.2`

---

## 1. Entry Points, Routing & State Orchestration (`frontend/src/App.tsx`)

- **`frontend/src/main.tsx`**: Mounts React 19 `StrictMode` root into `#root` and imports global stylesheet `frontend/src/index.css` (Tailwind CSS v4 `@import "tailwindcss";`, design tokens, and `@media print` rules).
- **`frontend/src/App.tsx` (`1,464` lines)**: Coordinates a three-state top-level shell (`currentView`: `'landing' | 'login' | 'app'`) without third-party Redux/Zustand boilerplate or router sprawl:
  - **Authentication Boot Lifecycle:** Checks ephemeral session flag (`shouldClearEphemeralSessionOnBoot()`), subscribes to `supabase.auth.onAuthStateChange`, detects password recovery redirects (`?type=recovery` / `#type=recovery`), validates backend authorization via `GET /api/auth/me` and `POST /api/auth/sync`, and enforces zero auto-provisioning (`HTTP 403` surfaces clear unauthorized messaging).
  - **Workspace Tab State (`VALID_TABS` — 10 Canonical Keys -> 9 Primary Views):** `dashboard`, `import`, `validation`, `analysis`, `rules`, `exceptions`, `comparison`, `reports`, `audit`, `security` (`security` maps alongside `audit` to `AuditTrackerView`, which hosts Admin-only **User & Role Governance**).
  - **Dataset Scope & Synchronized Filters:** Tracks active dataset scope (`activeBatchId`: `ALL`, specific `BATCH-...`, or `__NONE__`) and shared date bounds (`useSharedDateRange` in `DateRangeFilter.tsx`), refreshing `/api/summary`, `/api/records`, `/api/exceptions`, `/api/rules`, `/api/validation-errors`, `/api/imports`, `/api/notifications`, and `/api/audit-events`.

### Workspace View & Tab Mapping (`frontend/src/App.tsx`)

| Tab Key (`VALID_TABS`) | Primary Component(s) | Role Scope | Core Capabilities |
| :--- | :--- | :--- | :--- |
| *(pre-login)* | `PublicLandingView.tsx` | Public | Hero overview, 6-stage spinning overview, validation gate summary, Sign-In transition |
| *(login)* | `LoginPage.tsx` | Public | Email/password Supabase sign-in, Remember-Me toggle, password reset (`type=recovery`) |
| `dashboard` | `DashboardView.tsx` | Admin, Prod. Manager | 6-KPI command summary, 6-stage breakdown, shift cards, `MachineComparisonSection`, `ProductionPerformanceTrends`, active alert feed |
| `import` | `DataImportView.tsx` | Admin, Prod. Manager | `.csv`/`.xls`/`.xlsx` upload (`<= 20 MB`), 50+ alias column mapper, Replace/Keep-Active modes, batch history & modal, original file download |
| `validation` | `DataValidationView.tsx` | Admin, Prod. Manager | Two-Tier Quarantine Lab, 9 defect breakdown cards, **Edit** modal (`audit_note`), **Soft Delete** modal (`deletion_reason`), **Revalidate**, **Release to KPI**, Clean CSV/XLSX downloads |
| `analysis` | `PerformanceAnalysisView.tsx`, `ProductionPerformanceTrends.tsx` | Admin, Prod. Manager | Stage/shift/machine KPI drill-down, multi-stage filter, `Chart.js` daily/weekly/monthly/yearly trend graphs & client PNG/PDF/XLSX export |
| `comparison` | `MachineComparisonSection.tsx` | Admin, Prod. Manager | Comparative matrix covering all 16 registered plant frames (`BR-01`..`WN-02`) + batch frames, output vs. target, waste, yield & stoppage (`downtime_mins`) |
| `exceptions` | `ExceptionTrackerView.tsx`, `ExceptionDetailModal.tsx` | Admin, Prod. Manager | 4-stage incident triage (`New Alert`, `Under Investigation`, `Action Taken`, `Resolved`), single & bulk transitions, review notes |
| `audit` / `security` | `AuditTrackerView.tsx` | Admin (full + Users CRUD), Prod. Manager (read audit) | Immutable audit stream (zero IP columns), threshold approval review, notification ledger, CSV export, and Admin **User & Role Governance** (`/api/users`) |
| `reports` | `ReportsView.tsx` | Admin, Prod. Manager | 5 UI tabs (`Production Summary`, `KPI Performance`, `Machine Performance`, `Validation Summary`, `Exception Summary`) backed by backend preview/export (`PDF`/`XLSX`/`CSV`) & Print |
| `rules` | `RulesConfigView.tsx` | Admin (direct write), Prod. Manager (view + request) | Global rules, 6-stage wastage limits, scoped `(stage, shift, machine)` overrides via `/api/rules/machines`, and Manager threshold proposal workflow |
| *(header modal)* | `NotificationModal.tsx` | Admin, Prod. Manager | Top-bar bell drawer with unread counts, 5 persistent alert toggle preferences, formal acknowledgment (`PATCH /api/notifications/{id}/acknowledge`), and threshold approvals |

---

## 2. Shared Chrome, Filter Controls & Type Contracts

### Chrome & Reusable UI Modules (`21` Total Files in `frontend/src/components/`)
- **`Header.tsx`**, **`Sidebar.tsx`**, **`ActiveDatasetBar.tsx`**, **`AppFooter.tsx`**, **`BrandLogo.tsx`** — Persistent navigation chrome, role badge (`Admin` / `Production Manager`), dataset scope selector (`Active`, `Batch ID`, `All`, `None`), and quarantine alert counts.
- **`DateRangeFilter.tsx` & `MultiSelectStageFilter.tsx`** — Synchronized date preset/custom calendar bounds (`startDate <= endDate`) and multi-stage checkbox filters.

### Frontend Utilities & Type Contracts (`frontend/src/utils/` & `frontend/src/types/`)
- **`types/index.ts`**: Central TypeScript interfaces (`User`, `ProductionRecord`, `ImportBatch`, `ValidationErrorItem`, `PerformanceException`, `ConfigurableRules`, `ThresholdApprovalRequest`, `AppNotification`, `AuditEvent`, `ReportPreviewResponse`). Contains **zero** `ip_address` fields.
- **`utils/api.ts`**: Centralized `apiFetch()` wrapper injecting `Authorization: Bearer <token>`, refreshing expired Supabase tokens once on `HTTP 401`, and resolving `VITE_API_BASE_URL`.
- **`utils/supabaseClient.ts`**: Singleton `@supabase/supabase-js` initialization (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) plus Remember-Me session clearing (`shouldClearEphemeralSessionOnBoot`).
- **`utils/engine.ts`**: Pure ratio-of-sums KPI mirror (`computeAggregatesFromRecords`) and `buildScopeKey()` matching backend math for reactive filtering.
- **`utils/machineComparison.ts`**: Machine-level aggregation across `production_records.downtime_mins` and optional scheduled/unscheduled breakdown fields.
- **`utils/spinningConstants.ts`**: Canonical 6 stages, 16 default machines (`BR-01`..`WN-02`), 3 shifts, and default stage wastage limits.
- **`utils/dateRange.ts` & `utils/download.ts`**: Date formatting helpers and Blob stream downloads with CSV formula-injection cell sanitization.

---

## 3. Build & Type-Check Configuration

- **`vite.config.ts`**: Configures Vite 8 with `@vitejs/plugin-react` and `@tailwindcss/vite`, `@/` path alias mapped to `./frontend/src`, and `publicDir: 'public'`. Express is never mounted inside Vite.
- **`tsconfig.json`**: Strict TypeScript 7 configuration verified cleanly via `npm run lint` (`tsc --noEmit`) and `npx tsc --noEmit --noUnusedLocals --noUnusedParameters`.
