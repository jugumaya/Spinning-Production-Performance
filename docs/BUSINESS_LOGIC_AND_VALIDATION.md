# Business Logic, Validation, KPI Engine & Reporting (`BUSINESS_LOGIC_AND_VALIDATION.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Core Services:** `data_import_service.py`, `validation_service.py`, `validation_workflow_service.py`, `kpi_service.py`, `threshold_service.py`, `exception_service.py`, `notification_service.py`, `audit_service.py`, `report_service.py`

---

## 1. Data Import, Staging & Alias Normalization (`data_import_service.py`, `erp_headers.py`)

Under the **Zero-ERP Mutation Guarantee**, ingestion starts solely from finalized external ERP exports:
- **Supported Formats & Size Limit:** `.csv` (UTF-8-SIG / Latin-1 fallback), `.xls` (`xlrd`), and `.xlsx` (`openpyxl`), capped at **`20 MB`** (`MAX_UPLOAD_SIZE_BYTES = 20 * 1024 * 1024`). Empty, corrupted, oversized, or unsupported files raise `HTTP 400 Bad Request`.
- **Canonical ERP Contract:**
  - **8 Required Fields:** `production_order_id`, `log_date`, `stage_name`, `machine_id`, `shift_name`, `output_qty_kg`, `target_qty_kg`, `input_qty_kg`.
  - **4 Optional Fields:** `downtime_mins` (default `0`), `batch_no` (default `'BATCH-STD'`), `operator_name` (default `'Unassigned'`), `yarn_count` (default `'30s Ne Combed'`).
- **Header Alias Mapping (`erp_headers.py`):** Recognizes 50+ spreadsheet variations (e.g., `PO Number`, `Stage`, `Mc ID`, `Actual Output Kg`) onto canonical fields and preserves column metadata in `import_batches.original_columns_json` and `column_mapping_json`.
- **Two-Phase Staging Isolation:** `POST /api/upload-file/stage` archives original bytes under `database/uploads/` and creates `import_batches` (`status='uploaded'`, `is_active_scope=False`), writing `FILE_STAGED`. `POST /api/upload` runs Two-Tier validation; batches with `invalid_rows == 0` activate automatically (`is_active_scope=True`), while faulty batches remain quarantined (`status='quarantined'`).

---

## 2. Two-Tier Data Validation & Quarantine Lab (`validation_service.py`, `validation_workflow_service.py`)

Every row passes sequentially through **Tier 1 (Structural Integrity)** and **Tier 2 (Physical Mass Balance & Uniqueness)** before entering active KPIs (`is_valid = True`):

### Tier 1 — Structural & Domain Checks
| Defect Code | Field(s) Checked | Exact Rule & Rejection Trigger | Severity |
| :--- | :--- | :--- | :---: |
| `MISSING_FIELD` | All 8 mandatory fields | Blank, `None`, `NaN`, or whitespace-only value | `critical` |
| `INVALID_DATE` | `log_date` | Fails ISO `YYYY-MM-DD`, slash, or common ERP date parsing or specifies impossible calendar dates (e.g., `2026-02-30`) | `critical` |
| `INVALID_CATEGORY` | `stage_name`, `shift_name`, `machine_id` | Stage outside the 6 spinning stages; shift not normalizing to `Shift A/B/C`; or `machine_id` matching `INVALID_MACHINE_TOKENS` (`UNKNOWN`, `M-UNKNOWN`, `NULL`, `NONE`, `NAN`, `N/A`, `NA`, `TBD`, `-`, `?`, `UNDEFINED`, `UNASSIGNED`) | `critical` |
| `INVALID_TYPE` | `output_qty_kg`, `target_qty_kg`, `input_qty_kg`, `downtime_mins` | Non-numeric string values that cannot coerce cleanly to finite float/integer | `critical` |

### Tier 2 — Physical Mass Balance, Range & Uniqueness Checks
| Defect Code | Field(s) Checked | Exact Rule & Condition | Severity |
| :--- | :--- | :--- | :---: |
| `NEGATIVE_QTY` | `output_qty_kg`, `input_qty_kg`, `downtime_mins` | Values strictly `< 0` | `critical` |
| `INVALID_TARGET` | `target_qty_kg` | Value `<= 0` (prevents division-by-zero in target achievement math) | `critical` |
| `OUT_OF_RANGE` | `input_qty_kg`, `downtime_mins` | `input_qty_kg == 0` (when yield/wastage ratio requires input) or `downtime_mins > 480` (exceeds single 8-hour `480`-minute shift) | `critical` |
| `INCONSISTENT_WASTAGE` | `output_qty_kg` vs. `input_qty_kg` | Controlled by `flag_negative_wastage` (`true` by default): triggers when `output_qty_kg > input_qty_kg` (physically impossible negative cotton wastage) | `critical` |
| `DUPLICATE_RECORD` | `(log_date, machine_id, shift_name, stage_name)` | Controlled by `enforce_unique_shift_machine_stage` (`true` by default): flags duplicate shift-machine-stage submissions within the batch | `critical` |
| `OUT_OF_RANGE` *(Warning)* | `target_achievement_pct` | Computed achievement `> 150%` emits a **non-blocking `warning`** alert requiring sign-off/review without blocking KPI release | `warning` |

### Quarantine Remediation & Release Gate
1. **KPI Blocking & `409 Conflict` Clean Export Gate:** Batches with `invalid_rows > 0` set `kpi_blocked: true` in `/api/summary` and abort clean CSV/XLSX downloads (`GET /api/export-clean`, `GET /api/validation/export-xlsx`) with `HTTP 409 Conflict`.
2. **Edit Record (`PUT /api/records/edit`):** Requires non-blank `audit_note` (`HTTP 400`), retains original snapshot (`raw_record_json`, `original_value`), marks `manually_edited = True`, recomputes row KPI percentages, updates `validation_quarantine_log`, and logs `RECORD_EDIT_CORRECTION`.
3. **Soft Delete (`DELETE /api/records/by-index/{row_index}`):** Requires non-blank `deletion_reason` (`HTTP 400`), sets `is_deleted = True`, `deleted_at`, `deleted_by`, resolves linked quarantine entries (`correction_status = 'deleted'`), and logs `RECORD_DELETION` without erasing physical audit rows.
4. **Revalidate & Release (`POST /api/validation/revalidate`, `POST /api/validation/release-kpi`):** Recomputes batch counters, blocks release if `invalid_rows > 0` (`HTTP 400`), sets `is_active_scope = True`, runs exception scoring, and records `KPI_BATCH_RELEASE`.

---

## 3. Vectorized Ratio-of-Sums KPI Engine (`kpi_service.py`, `engine.ts`)

To avoid the **average-of-percentages fallacy** (where small trial batches distort plant totals), `kpi_service.py` aggregates raw kilogram sums via Pandas/NumPy strictly over records matching **`is_valid = True AND is_deleted = False`**, returning `0.0` safely when any denominator is `0`:

| KPI Metric | Exact Mathematical Formula (`kpi_service.py`) | Precision |
| :--- | :--- | :---: |
| **Target Achievement (%)** | $$\frac{\sum \text{output\_qty\_kg}}{\sum \text{target\_qty\_kg}} \times 100$$ | `2` decimals |
| **Net Wastage (kg)** | $$\sum \text{input\_qty\_kg} - \sum \text{output\_qty\_kg}$$ | `2` decimals |
| **Wastage (%)** | $$\frac{\sum \text{input\_qty\_kg} - \sum \text{output\_qty\_kg}}{\sum \text{input\_qty\_kg}} \times 100$$ | `2` decimals |
| **Spinning Yield (%)** | $$\frac{\sum \text{output\_qty\_kg}}{\sum \text{input\_qty\_kg}} \times 100$$ | `2` decimals |
| **Total Output / Target / Input (kg)** | $$\sum \text{output\_qty\_kg},\ \sum \text{target\_qty\_kg},\ \sum \text{input\_qty\_kg}$$ | `2` decimals |
| **Total Downtime (mins)** | $$\sum \text{downtime\_mins}$$ | Integer (`int`) |
| **Unique Active Machines** | Distinct valid `machine_id` count (`is_valid_machine_id`) | Integer (`int`) |

---

## 4. Production & Machine Analysis (`PerformanceAnalysisView.tsx`, `MachineComparisonSection.tsx`)

`kpi_service.py` computes identical Ratio-of-Sums breakdowns independently across **Plant**, **Stage** (`6` stages), **Shift** (`Shift A (Morning Shift)`, `Shift B (Evening Shift)`, `Shift C (Night Shift)`), **Machine**, and **Date** (`daily`, `weekly`, `monthly`, `yearly`) slices.

`constants.py:DEFAULT_STAGE_MACHINES` registers **16 plant machines** across all 6 stages (augmented dynamically by valid uploaded machine IDs via `GET /api/rules/machines`):

| Order | Canonical Stage | Default Plant Machines (`16` Total) | Default Waste Warn (%) | Default Waste Crit (%) |
| :---: | :--- | :--- | :---: | :---: |
| 1 | `Blow Room` | `BR-01`, `BR-02` | `4.5%` | `6.5%` |
| 2 | `Carding` | `CD-01`, `CD-02`, `CD-03` | `5.5%` | `7.5%` |
| 3 | `Drawing` | `DR-01`, `DR-02` | `1.2%` | `2.0%` |
| 4 | `Simplex` | `SX-01`, `SX-02` | `1.2%` | `2.0%` |
| 5 | `Ring Spinning` | `RF-01`, `RF-02`, `RF-03`, `RF-04`, `RF-08` | `2.5%` | `4.0%` |
| 6 | `Winding` | `WN-01`, `WN-02` | `2.0%` | `3.5%` |

- Machine downtime is tracked directly inside `production_records.downtime_mins` (`0–480` mins/row); `machineComparison.ts` calculates `avgDowntime = totalDowntime / shiftCount` per frame alongside active exception counts. There is no `maintenance_incidents` table.

---

## 5. Threshold Configuration & Exception Detection (`threshold_service.py`, `exception_service.py`)

### Global & Scoped Precedence (`threshold_rules` `'default'`)
- **Global Baselines:** `min_target_achievement_warning = 85.0%` / `critical = 75.0%`; `max_downtime_warning_mins = 45` / `critical = 75`.
- **Override Resolution Order:** `resolve_effective_thresholds()` checks `scoped_rules_json` keys in priority order:
  1. Exact match `stage||shift||machine`
  2. Wildcard scope (`stage||*||machine` / `stage||shift||*`)
  3. Stage wastage threshold (`stage_wastage_thresholds[stage]`) + global achievement/downtime rules.
- **Governance Approval:** `admin` saves immediately (`PUT /api/rules`), triggering exception recalculation across active records and emitting `THRESHOLD_UPDATE`. `production_manager` submits justified proposals (`POST /api/threshold-requests`) stored in `threshold_approval_requests` until an Admin executes `PATCH`/`PUT /api/threshold-requests/{id}` (`approved` or `rejected`).

### Automated Exception Scoring & 4-Stage Triage
Valid non-deleted rows are scored against effective thresholds across `PRF`, `WST`, `DWN`, and validation/composite anomaly rules:

| Trigger Code | Condition | Severity | Exception Category |
| :--- | :--- | :---: | :--- |
| `PRF-01` | `target_achievement_pct < min_target_achievement_critical` (`75%`) | `critical` | `Low Target Achievement` |
| `PRF-02` | `target_achievement_pct < min_target_achievement_warning` (`85%`) | `warning` | `Low Target Achievement` |
| `WST-01` | `wastage_pct > stage.critical_pct` | `critical` | `Excessive Wastage` |
| `WST-02` | `wastage_pct > stage.warning_pct` | `warning` | `Excessive Wastage` |
| `DWN-01` | `downtime_mins > max_downtime_critical_mins` (`75m`) | `critical` | `High Machine Downtime` |
| `DWN-02` | `downtime_mins > max_downtime_warning_mins` (`45m`) | `warning` | `High Machine Downtime` |

Alerts progress across **`New Alert` → `Under Investigation` → `Action Taken` → `Resolved`** (supporting investigator assignment, chronological `review_notes_json`, reopening, and bulk status updates via `POST /api/exceptions/bulk-status`), dispatching entries to `app_notifications`.

---

## 6. Audit Tracking & Multi-Format Reports (`audit_service.py`, `report_service.py`)

- **Immutable Audit Ledger (`system_audit_logs`, 15 columns, zero IP address fields):** Every auth sync, logout, import, edit, soft delete, revalidation, release, threshold change/request/review, exception transition, notification read/acknowledgment, report export, and Admin user management action writes an append-only row. Reads require `require_audit_reader` (`admin` or `production_manager`), and `PUT`/`PATCH`/`DELETE /api/audit-events/{id}` return unconditional `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED`.
- **Multi-Format Reports (`ReportsView.tsx` & `report_service.py`):**
  - **5 UI Report Tabs (`ReportsView.tsx`):** `Production Summary` (`production`), `KPI Performance Analysis` (`target_vs_actual`), `Machine Performance` (`machine_performance`), `Validation Summary` (`validation`), and `Exception Summary` (`exception_analytics`).
  - **10 Backend `report_type` Channels:** Adds `shift_performance`, `wastage_analysis`, `efficiency`, `downtime`, and `audit_tracker` (`require_audit_reader`).
  - **Formats & Hardening:** Pure-Python `_BlueWhitePdfDocument` (`%PDF-1.4` US Letter landscape requiring zero native C libraries), styled OpenPyXL `.xlsx`, and UTF-8 CSV exports—all neutralizing spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) via `sanitize_spreadsheet_cell()` and logging `REPORT_EXPORTED`. Client trend exports (`ProductionPerformanceTrends.tsx`) complement `@media print` CSS in `frontend/src/index.css`.
