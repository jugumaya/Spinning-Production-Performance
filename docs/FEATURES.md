# System Features & Module Catalog (`FEATURES.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Frontend Shell:** `frontend/src/App.tsx` (`11` canonical tabs, `22` components) · **Backend:** `backend/app/api/` (`11` routers, `56` handler functions, `62` route bindings)

---

## 1. Public & Authentication Experience

| Feature | Component / Endpoint | Verified Implementation Behavior |
| :--- | :--- | :--- |
| **Branded Public Landing** | `PublicLandingView.tsx`, `BrandLogo.tsx` | Introduces the spinning governance platform, system workflow pillars, and entry CTA (`Access System Portal`). |
| **Supabase Auth Portal** | `LoginPage.tsx`, `supabaseClient.ts` | Email/password login (`signInWithPassword`), **Remember Me** persistence toggle (`shouldClearEphemeralSessionOnBoot`), and email password recovery (`?type=recovery`). |
| **Session & RBAC Sync** | `/api/auth/session`, `/api/auth/me`, `/api/auth/sync`, `/api/auth/logout` | Links Supabase `sub` UUID to PostgreSQL `users`, resolves authoritative role (`admin`/`production_manager`/`operator`), and records login/logout audit events. |

---

## 2. Canonical 11-Tab Workspace (`VALID_TABS` in `App.tsx`)

| Tab Key | View Component | Core Capabilities & RBAC |
| :--- | :--- | :--- |
| `dashboard` | `DashboardView.tsx` | Executive KPI summary cards, active dataset indicator (`ActiveDatasetBar.tsx`), stage/shift trend charts (`ProductionPerformanceTrends.tsx`), and quarantine banner if active batch has errors. |
| `import` | `DataImportView.tsx` | Download CSV template (`/api/import/template`), upload `.csv`/`.xls`/`.xlsx` (`<= 20 MB`) via staging (`/api/upload-file/stage`), inspect 5-row header-mapped preview, commit with Replace/Append, switch/download/delete batches, and optional QA Sandbox (`ENABLE_QA_IMPORT_TESTS`). |
| `validation` | `DataValidationView.tsx` | Quarantine inspector displaying cell-level defects (`original_value`, `observed_value`, `error_code`, `expected_guidance`), guided **Quick Fix** (`INCONSISTENT_WASTAGE` column-swap helper), Row **Edit** modal, Soft **Delete** (all requiring mandatory written justification for `admin`/`production_manager`), batch **Revalidate**, and **Release to KPI Engine** gate. |
| `analysis` | `PerformanceAnalysisView.tsx` | Deep-dive weighted ratio-of-sums KPI analytics (`Target Achievement %`, `Net Wastage kg`, `Wastage %`, `Spinning Yield %`, `Downtime`), stage multi-select (`MultiSelectStageFilter.tsx`), date range presets (`DateRangeFilter.tsx`), and Chart.js visualizations. |
| `rules` | `RulesConfigView.tsx` | Admin threshold configuration for global thresholds, stage-specific wastage bounds, and scoped `Stage||Shift||Machine` overrides (`PUT /api/rules` for `admin`), plus read-only threshold monitoring and Production Manager threshold change request submission (`POST /api/threshold-requests`). |
| `exceptions` | `ExceptionTrackerView.tsx`, `ExceptionDetailModal.tsx` | Filter & triage `PERFORMANCE_ACHIEVEMENT`, `EXCESSIVE_WASTAGE`, and `HIGH_DOWNTIME` anomalies across `New Alert -> Under Investigation -> Action Taken -> Resolved`, with timestamped investigation notes and bulk status updates. |
| `comparison` | `MachineComparisonSection.tsx` | Side-by-side same-stage benchmarking across canonical (`BR-01..WN-02`) and dynamically discovered machines, highlighting output yield, wastage variance, and downtime. |
| `maintenance` | `MaintenanceView.tsx` | Displays auto-reconciled `MAINT-PROD-*` downtime records alongside manual `MAINT-*` engineering logs, ISO textile stoppage reason codes (`STANDARD_REASON_CODES`), Scheduled vs. Unscheduled split, and live **MTTR** calculation. |
| `reports` | `ReportsView.tsx` | Interactive JSON previews and filtered **PDF 1.4**, **XLSX**, and **CSV** exports across 10 report types (`production`, `machine_performance`, `shift_performance`, `wastage_analysis`, `efficiency`, `downtime`, `target_vs_actual`, `validation`, `exception_analytics`, `audit_tracker`), plus browser `Ctrl+P` Print styling (`@media print`). |
| `audit` | `AuditTrackerView.tsx` | Privileged (`admin`/`production_manager`) read-only view over append-only `system_audit_logs` with category/status/user/date filtering, actor IP display, and old/new value diffs. |
| `security` | `App.tsx` (inline Security & RBAC panel) | Displays current user RBAC capability matrix, security guarantees (JWT JWKS verification, Zero-ERP Mutation, audit immutability), and privileged security drill trigger (`/api/auth/simulate-failure`). |

---

## 3. Cross-Cutting Platform Features

- **In-App Notification Center (`NotificationModal.tsx`):** Accessible from `Header.tsx` bell badge; lists critical/warning alerts, pending threshold approval requests (with Admin approve/reject actions), floor acknowledgment controls, and 5 PostgreSQL-persisted boolean notification toggles (`threshold_rules.notification_settings_json`).
- **Single Active Dataset Isolation (`ActiveDatasetBar.tsx`, `dataset_scope.py`):** Ensures dashboards analyze one explicitly activated production batch (or `ALL` valid batches on explicit selection) with zero carryover from superseded or `BATCH-TEST-*` sandbox uploads.
- **Canonical Shift Governance (`constants.py`, `spinningConstants.ts`):** Preserves `Shift A`, `Shift B`, `Shift C` keys internally while consistently formatting `Shift A (Morning Shift)`, `Shift B (Evening Shift)`, and `Shift C (Night Shift)` across screens and exports.
