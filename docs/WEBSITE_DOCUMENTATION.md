# Website & UI Module Documentation (`WEBSITE_DOCUMENTATION.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Frontend Entry:** `/index.html` -> `/frontend/src/main.tsx` -> `/frontend/src/App.tsx`

This guide explains the user-facing web application, navigation hierarchy, RBAC behavior, interactive workflows across all operational modules, visualization/export capabilities, and verified UI boundaries.

---

## 1. Navigation Hierarchy & Shell Components

`frontend/src/App.tsx` manages a three-state application shell (`currentView`: `'landing' | 'login' | 'app'`) plus **11 canonical workspace tabs** (`VALID_TABS`):

1. **`PublicLandingView.tsx`** — Branded EuroBangla IT overview portal highlighting the 6 spinning stages (`Blow Room` through `Winding`), Zero-ERP Mutation Guarantee, architecture flow, and **Access System Portal** button.
2. **`LoginPage.tsx`** — Supabase Auth sign-in portal with:
   - Email/password login (`supabase.auth.signInWithPassword`),
   - **Remember Me** toggle (`localStorage` + `sessionStorage` coordinator in `supabaseClient.ts`),
   - **Forgot password?** self-service recovery flow (`resetPasswordForEmail` -> URL recovery hash/search `?type=recovery` detection -> `updateUser`),
   - Automatic `/api/auth/sync` call on success.
3. **Persistent Workspace Chrome (`app` view):**
   - **`Header.tsx`**: Displays active user badge/role, system notification bell with live unread badge (`NotificationModal`), RBAC permission summary, Public Landing shortcut, and Logout button.
   - **`Sidebar.tsx`**: Collapsible left Main Navigation bar displaying the Euro Bangla IT logo (`BrandLogo.tsx`) and listing the 11 canonical tabs, hiding privileged routes (`rules`, `audit`, `security`) when signed in as an `operator`.
   - **`ActiveDatasetBar.tsx`**: Sticky top context bar allowing users to inspect which single batch is currently active, switch between validated batches or `"All Datasets"`, upload a new file, or clear/deactivate the active context (`POST /api/datasets/deactivate`).
   - **`AppFooter.tsx`**: Corporate footer displaying the Euro Bangla IT logo (`BrandLogo.tsx`), version, and governance disclaimer (company logos appear in Main Navigation and Footer rather than repeated in individual page headers).

---

## 2. Role-Based Access Control (RBAC) in the UI

UI capability flags come directly from FastAPI's `POST /api/auth/sync` / `GET /api/auth/session` response (`user.permissions` resolved from the PostgreSQL `users` table):

| Tab / Action | Admin (`admin`) | Production Manager (`production_manager`) | Operator (`operator`) |
| --- | --- | --- | --- |
| **Dashboard (`dashboard`)** | Full Read | Full Read | Read-Only |
| **Data Import (`import`)** | Stage, Upload, Activate, Switch, Delete Batch | Stage, Upload, Activate, Switch, Delete Batch | Stage & Resume Staged / Switch Active |
| **Validation Lab (`validation`)** | Edit, Soft-Delete, Resolve, Revalidate, Release KPI, Export Clean | Edit, Soft-Delete, Resolve, Revalidate, Release KPI, Export Clean | Read-Only Inspection + Clean Export |
| **KPI Calculation & Analysis (`analysis`)** | Full Stage/Shift/Date Analytics & Unified Graph Export | Full Stage/Shift/Date Analytics & Unified Graph Export | Read-Only View |
| **Threshold Rules (`rules`)** | Direct Calibrate, Reset Defaults, Approve/Reject Requests | Read-Only Threshold Monitoring + Submit Change Requests | Hidden / Locked |
| **Exception Tracker (`exceptions`)** | Assign, Add Notes, Transition Lifecycle, Bulk Update | Assign, Add Notes, Transition Lifecycle, Bulk Update | Read-Only Inspection |
| **Machine Comparison (`comparison`)** | Same-Stage Benchmarking across 16 Plant Machines | Same-Stage Benchmarking across 16 Plant Machines | Read-Only View |
| **Maintenance (`maintenance`)** | Create, Edit, Resolve, Delete Incidents + MTTR Analytics | Create, Edit, Resolve, Delete Incidents + MTTR Analytics | Read-Only View |
| **Reports & Export (`reports`)** | Live Preview + Download PDF / XLSX / CSV + Print | Live Preview + Download PDF / XLSX / CSV + Print | Live Preview + Browser Print (Server export restricted) |
| **Audit Tracker (`audit`)** | Full Immutable Ledger Read & Export | Full Immutable Ledger Read & Export | Hidden (`403` on API) |
| **Security & RBAC (`security`)** | View Architecture, RBAC Matrix, Security Drills | View Architecture, RBAC Matrix, Security Drills | Hidden |

---

## 3. Core Workspace Modules & User Workflows

### 3.1 Production Dashboard (`DashboardView.tsx`)
- Master visual reference for the `.eb-*` Navy/Slate/Blue design system (`frontend/src/index.css`).
- Displays empty-state onboarding prompts cleanly whenever no active dataset is selected (`batch_id=__NONE__`)—never showing fake placeholder KPIs.
- **KPI Cards:** Total Output (kg), Target Quota (kg), Weighted Achievement %, Net Fiber Wastage (kg & %), Spinning Yield %, Total Downtime (mins), Active Exceptions, and Validation Summary.
- **Visual Charts (`Chart.js 4` + `react-chartjs-2`):** Stage-wise Output vs. Target bar comparison, Stage Wastage % vs. ceiling bars, and Shift Output/Yield summaries with human-readable shift names (`Shift A (Morning Shift)`, `Shift B (Evening Shift)`, `Shift C (Night Shift)`).

### 3.2 ERP Data Import (`DataImportView.tsx`)
- **Non-Invasive Two-Step Upload Gateway:**
  1. **Step 1 — Stage File (`POST /api/upload-file/stage`):** Accepts `.csv`, `.xls`, or `.xlsx` (`<= 20 MB`), checks 8 mandatory columns (`production_order_id`, `log_date`, `stage_name`, `machine_id`, `shift_name`, `output_qty_kg`, `target_qty_kg`, `input_qty_kg`), supports interactive column alias mapping, renders a 5-row preview, and preserves the untouched raw file in `database/uploads/`.
  2. **Step 2 — Commit & Validate (`POST /api/upload`):** Supports **Replace** vs. **Append** modes. Clean rows enter `"validated"` directly; files with critical errors enter `"validation_required"` without polluting live KPIs.
- **Batch History & Resume:** Displays stored upload batches with download link for the untouched original file (`/api/imports/{id}/original-file`), resume staging (`/api/imports/{id}/staged-data`), active dataset switch, and two-step delete confirmation (`DELETE /api/imports/{id}`).
- **Template & QA Sandbox:** Provides **Download CSV Template** (`/api/import/template`). Isolated QA Sandbox buttons (`sample_run`, `test_errors`, `failed_upload`) only render/execute when `VITE_ENABLE_QA_IMPORT_TESTS=true` and `ENABLE_QA_IMPORT_TESTS=true`.

### 3.3 Validation Lab (`DataValidationView.tsx`)
- Dedicated quarantine workspace for batches in `validation_required` or `partially_validated` state.
- **Summary Counters:** Clean rows, blocked quarantined rows, cell-level critical errors vs. non-blocking warnings, and soft-deleted rows.
- **Three Remediation Workflows (Mandatory Audit Reason Required on Every Edit/Delete):**
  1. **Quick Fix Drawer:** Contextual field fix controls including a **Swap Input & Output Quantities** helper for `INCONSISTENT_WASTAGE` (`output_qty_kg > input_qty_kg`) errors.
  2. **Full Row Edit Modal (`PUT /api/records/edit`):** Multi-field form editing quantities, date, stage, shift, machine, yarn count, batch number, and operator.
  3. **Soft Delete (`DELETE /api/records/by-index/{row_index}`):** Marks `is_deleted=true` with mandatory deletion reason so audited source rows are never silently erased.
- **Warning Verification & KPI Release Gate:** Non-blocking warnings (e.g., missing numeric `Ne` count) can be verified via `POST /api/validation/resolve-issue`; once `invalid_rows == 0`, clicking **Revalidate** -> **Release to KPI Engine** (`POST /api/validation/release-kpi`) promotes the batch into live Dashboard KPIs and triggers clean CSV/XLSX export readiness.

### 3.4 KPI Calculation & Analysis (`PerformanceAnalysisView.tsx` & `ProductionPerformanceTrends.tsx`)
- Powered by safe-math **ratio-of-sums** aggregates (returning `No Data Available` rather than dividing by zero).
- **Filtering Controls:** `DateRangeFilter.tsx` (custom date bounds with inline error check if `from > to`), `MultiSelectStageFilter.tsx` (multi-stage selection across all 6 spinning stages), and shift filters. *(Note: legacy "Quick Presets" chips were explicitly removed from this module.)*
- **`ProductionPerformanceTrends.tsx` Unified Analytics:** Interactive time-series/stage trend combo charts with a 3-card scoped KPI strip (`Total Target Production`, `Average Production Efficiency`, and `Average Waste Rate (%)`—avoiding duplication of the Dashboard's top-level `Total Output (kg)` and `Target Achievement (%)` cards) paired with **client-side** export helpers:
  - **Export Excel (`.xlsx`):** Multi-sheet workbook (`Performance_Summary`, `Timeline_Trend`, `Machine_Breakdown`) built via SheetJS (`xlsx`).
  - **Export PDF:** Client-generated PDF summary built with `jsPDF` + `jspdf-autotable`.

### 3.5 Dynamic Threshold Configuration (`RulesConfigView.tsx`)
- Configure global rules (Target Achievement Warning/Critical %, Downtime Warning/Critical mins, Duplicate Composite Key enforcement, Negative Wastage flagging) and stage-specific wastage tolerances across all 6 stages.
- **Scoped Calibration (`Stage || Shift || Machine`):** Multi-select stage/shift/machine matrix fetched dynamically via `GET /api/rules/machines` (merging live dataset machines + all 16 canonical plant machines `BR-01..WN-02`). Saving via `PUT /api/rules` (Admin only) immediately recalculates active exceptions.
- **Threshold Approval Workflow:** Production Managers monitor thresholds in read-only mode and submit justification requests (`POST /api/threshold-requests`) for Admin review and approval.

### 3.6 Exception Tracker (`ExceptionTrackerView.tsx` & `ExceptionDetailModal.tsx`)
- Tracks anomalies generated on valid rows (`PERFORMANCE_ACHIEVEMENT` `PRF-01/02`, `EXCESSIVE_WASTAGE` `WST-01/02`, `HIGH_DOWNTIME` `DWN-01/02`) across severity (`critical`, `warning`) and status (`New Alert -> Under Investigation -> Action Taken -> Resolved`).
- Supports assignee tagging, timestamped investigation notes (`PATCH /api/exceptions/{id}`), and bulk status transitions (`POST /api/exceptions/bulk-status`).

### 3.7 Machine Comparison (`MachineComparisonSection.tsx`) & Maintenance (`MaintenanceView.tsx`)
- **Machine Comparison:** Side-by-side same-stage machine comparison across efficiency, wastage %, output vs. target, and downtime across all 16 plant machines.
- **Maintenance & MTTR:** Displays auto-synchronized `MAINT-PROD-*` incidents alongside manual `MAINT-*` repair logs, Doughnut & Bar downtime charts (`Scheduled` vs. `Unscheduled`), MTTR (`Unscheduled Mins / Incident Count`), ISO stoppage reason codes (`STANDARD_REASON_CODES`), and full CRUD modals.

### 3.8 Notifications (`NotificationModal.tsx`), Audit Trail (`AuditTrackerView.tsx`) & Reports (`ReportsView.tsx`)
- **Notification Hub (`NotificationModal.tsx`):** In-app alert inbox, mark-read / mark-all-read, Production Manager acknowledgment notes, threshold change request submission (`POST /api/threshold-requests`) and Admin approval review panel (`Approve`/`Reject`), notification activity log, and persisted 5-toggle notification preferences (`PUT /api/notifications/settings`). *(Outbound SMTP/email sending is not implemented; notifications are in-app only.)*
- **Audit Tracker (`AuditTrackerView.tsx`):** Searchable, filterable, read-only timeline showing actor, role, client IP, before/after values, batch reference, and HTTP 403 immutability guarantee badge.
- **Reports & Export (`ReportsView.tsx`):** Live server preview (`/api/reports/preview/{report_type}`) across all 10 report categories filtered by date range, spinning stage, shift, and keyword search, server-side binary downloads (`/api/reports/export/{report_type}?format=pdf|xlsx|csv`, where server PDFs use `_BlueWhitePdfDocument`), plus browser **Print (`Ctrl+P` / `window.print()`)** styled via `@media print` in `frontend/src/index.css` without fixed paper-size restrictions so the user's printer dialog controls format.

