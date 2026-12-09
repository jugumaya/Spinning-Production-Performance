# Comprehensive User & Operations Manual (`USER_MANUAL.md`)

**Application:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Authorized Roles (`chk_users_role_allowed`):** Plant Administrator (`admin`) and Production Manager (`production_manager`)  
**Sample QA Datasets (`/public/`):** [`EuroBangla_Clean_Production_Benchmark.csv`](../public/EuroBangla_Clean_Production_Benchmark.csv) (`48` verified clean rows across 6 stages) · [`EuroBangla_Validation_Test_Sample.csv`](../public/EuroBangla_Validation_Test_Sample.csv) (multi-defect Tier 1/2 QA file)

---

## 1. Accessing the Application & Authentication

1. **Public Landing Page:** Open the frontend URL (`http://localhost:3000` locally or your Vercel domain). Review the 6 spinning stages, validation gate summary, and click **Sign In / Access Workspace**.
2. **Sign In:**
   - Enter your pre-authorized **Email** and **Password** (*self-registration is disabled; an Admin must pre-authorize your email and role in Supabase Auth and `Audit Tracker -> User & Role Governance`, otherwise FastAPI returns `HTTP 403 Forbidden`*).
   - Toggle **Remember Me** to keep your session active across full browser restarts (when unchecked, closing the browser clears ephemeral tokens cleanly).
   - Click **Forgot password?** to receive a password recovery email link; returning via the link opens **Set New Password** mode (`type=recovery`).
3. **Header, Role Context & Active Dataset Bar:**
   - The left sidebar navigates across **9 primary views** (`Dashboard`, `Data Import`, `Validation Lab`, `KPI Calculation & Analysis`, `Threshold Configuration`, `Exception Detection`, `Machine Analysis`, `Reports & Export`, and `Audit Tracker & Activity Log`).
   - Use **Active Dataset Bar** at the top to switch between a specific imported batch, `All Validated Batches`, or `No Active Dataset` (`Clear Active Dataset`).

---

## 2. Importing ERP Production Spreadsheets (`Data Import`)

1. Open **Data Import** in the sidebar.
2. *(Optional)* Click **Download CSV Template** (`GET /api/import/template`) to inspect the **8 required** fields (`production_order_id`, `log_date`, `stage_name`, `machine_id`, `shift_name`, `output_qty_kg`, `target_qty_kg`, `input_qty_kg`) and **4 optional** fields (`downtime_mins`, `batch_no`, `operator_name`, `yarn_count`).
3. Select ingestion mode: **Replace Active Dataset** or **Keep Existing & Append**.
4. Drag and drop a `.csv`, `.xls`, or `.xlsx` file (`<= 20 MB`). FastAPI stages raw bytes (`POST /api/upload-file/stage`) and evaluates column headers without altering live dashboard KPIs.
5. Confirm any automatically matched column mappings (`erp_headers` mapper) and click **Commit & Validate Upload**.
6. In the **Import History** table, you can **Activate**, **Inspect Batch Details**, **Download Original File**, or **Delete** any batch.

---

## 3. Resolving Quarantined Rows (`Validation Lab`)

When a batch contains `invalid_rows > 0`, it remains isolated from executive KPIs (`kpi_blocked: true`):

1. Open **Validation Lab** from the sidebar (or click **Open in Validation Lab** directly after upload).
2. Inspect the summary error cards (`MISSING_FIELD`, `INVALID_DATE`, `INVALID_CATEGORY`, `INVALID_TYPE`, `NEGATIVE_QTY`, `INVALID_TARGET`, `DUPLICATE_RECORD`, `INCONSISTENT_WASTAGE`, `OUT_OF_RANGE`) and filter by stage, severity, date range, or search text.
3. Remediate failing rows using two audited actions:
   - **Edit (`PUT /api/records/edit`):** Correct erroneous field values (e.g., fix `output_qty_kg <= input_qty_kg` or invalid dates), enter a mandatory **Audit Note**, and save.
   - **Delete / Soft Delete (`DELETE /api/records/by-index/{row_index}`):** Exclude duplicate or invalid rows by supplying a mandatory **Deletion Reason** (records stay preserved in PostgreSQL for auditability).
4. Click **Revalidate Batch** (`POST /api/validation/revalidate`) to refresh batch metrics.
5. When `critical_errors == 0`, click **Release to KPI Engine** (`POST /api/validation/release-kpi`) or download clean `.xlsx` / `.csv` exports (`HTTP 409 Conflict` prevents clean exports while errors remain).

---

## 4. Monitoring KPIs, Machines & Downtime

1. **Dashboard:** Review 6 headline KPI cards (Total Output kg, Planned Target kg, Target Achievement %, Net Wastage kg, Wastage %, Spinning Yield %, Total Downtime Mins, Active Exceptions), 6-stage tables, 3-shift comparisons, and trend previews.
2. **KPI Calculation & Analysis:** Filter by date presets (`Today`, `Last 7 Days`, `Last 30 Days`, `All Dates`, `Custom`), multi-select spinning stages (`Blow Room`..`Winding`), shifts, or trend granularity (`Daily`, `Weekly`, `Monthly`, `Yearly`), and export trend charts via client PNG/PDF/XLSX buttons.
3. **Machine Analysis:** Benchmark all **16 canonical plant machines** (`BR-01`..`WN-02`) plus dynamic batch machines across Output vs. Target, Target Achievement %, Net Waste %, Spinning Yield %, Active Exceptions, and **Stoppage Duration (`production_records.downtime_mins`)**.

---

## 5. Governing Thresholds, Exceptions & Notifications

1. **Threshold Configuration:**
   - **Admins:** Edit global Achievement floors (`85%`/`75%`), Downtime limits (`45`/`75` mins), per-stage Wastage limits, or scoped `(Stage + Shift + Machine)` overrides, then click **Save & Recalculate** (`PUT /api/rules`) or **Reset to Defaults**.
   - **Production Managers:** Select parameter & scope, enter a mandatory **Justification**, and click **Submit Change Request** (`POST /api/threshold-requests`).
2. **Exception Detection:** Filter active incidents by severity (`critical`/`warning`), status (`New Alert`, `Under Investigation`, `Action Taken`, `Resolved`), stage, or date range. Click any row to open `ExceptionDetailModal`, assign investigators, add review notes, or update multiple rows via **Bulk Status Update**.
3. **Notification Hub:** Click the header bell icon to inspect unread alerts and threshold requests, toggle read/unread, **Acknowledge** alerts with action notes, update notification preferences, or (for Admins) Approve/Reject manager proposals.

---

## 6. Generating Reports & Governing Audit / Users

1. **Reports & Export:** Switch across the 5 report tabs (`Production Summary`, `KPI Performance Analysis`, `Machine Performance`, `Validation Summary`, `Exception Summary`), apply Date, Granularity, Stage, Shift, Search, and custom Report Title filters, preview live backend tables, and export **PDF**, **Excel (`.xlsx`)**, or **CSV**, or use **Print**.
2. **Audit Tracker & Admin User Governance:**
   - Inspect immutable audit logs (actor, role, category, action, target resource, previous/new values, batch ID — **zero IP addresses**), pending threshold proposals, and notification activity; export filtered CSVs.
   - **Admin Only — User & Role Governance:** Authorize new Supabase email accounts with `admin` or `production_manager` roles (`POST /api/users`), toggle active status or role (`PATCH /api/users/{id}`), or revoke non-self accounts (`DELETE /api/users/{id}`).
