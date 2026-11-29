# Testing & Quality Assurance Documentation

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Test Inventory Status:** Automated backend PostgreSQL/FastAPI integration tests (`backend/tests/test_api.py`) and static TypeScript checking (`npm run lint`) exist in the repository. **No automated frontend unit, component, or browser E2E test suite exists yet.**

---

## 1. Automated Verification Currently Implemented

### 1.1 Frontend Static Type Check & Build Verification

- **Tool:** TypeScript Compiler (`tsc --noEmit` via `"lint"` script in `package.json`) & Vite 8 bundler (`npm run build`).
- **Configuration:** `tsconfig.json` (`target: "ES2022"`, `jsx: "react-jsx"`, `moduleResolution: "bundler"`, `noEmit: true`, excluding `dist` and `public`).
- **Run Commands:**
  ```powershell
  npm run lint
  npm run build
  ```

### 1.2 Backend Syntax Compilation

- **Command:**
  ```powershell
  python -m compileall -q backend alembic
  ```

### 1.3 Backend Integration & Security Test Suite (`backend/tests/test_api.py`)

Configured via `/pytest.ini` (`testpaths = backend/tests`, `python_files = test_*.py`), `backend/tests/test_api.py` (1,900+ lines) contains **17 comprehensive integration tests** executed against FastAPI's `TestClient(app)` backed by a **real PostgreSQL database** (never SQLite or mocked repositories).

#### Isolation Mechanism (`_isolated_client` Fixture)

1. Reads `TEST_DATABASE_URL` (falling back to `settings.DATABASE_URL`). If neither is configured, the test skips cleanly via `pytest.skip(...)`.
2. Creates an ephemeral PostgreSQL schema named `test_eb_<12-char-uuid>` (`CREATE SCHEMA "test_eb_..."`) and sets `-csearch_path={schema_name}` so production tables are never touched.
3. Redirects `prod_routes.UPLOAD_STORAGE_DIR` to a temporary directory (`tempfile.mkdtemp(prefix="eb_uploads_test_")`).
4. Generates an ephemeral **EC P-256 (`ES256`)** keypair and monkeypatches `security_module._fetch_jwks_keys` (while also configuring a deterministic `HS256` secret) to test real JWT signature validation without network calls.
5. Seeds **only** `DBConfigRule(id="default")`, 3 RBAC `DBUser` profiles (`production_manager`, `admin`, `operator`), and the baseline `DBAuditEvent` (`AUD-INIT-001`)—keeping operational ERP tables completely clean.
6. Overrides `get_db` and in `finally:` drops the ephemeral schema (`DROP SCHEMA IF EXISTS "..." CASCADE`) and deletes the temporary upload directory.

#### Complete Catalog of All 17 Implemented `pytest` Cases

| # | Test Function Name | What It Verifies |
| --- | --- | --- |
| 1 | `test_health_endpoint` | `GET /api/health` returns `200`, `status="healthy"`, `zero_erp_mutation=True`, and PostgreSQL connectivity. |
| 2 | `test_empty_initial_erp_state_and_authenticated_endpoints` | Clean startup state (`total_records == 0`, zero exceptions/incidents) and authenticated `200` access across core read endpoints. |
| 3 | `test_kpi_ratio_of_sums_and_dwn_rules` | Weighted ratio-of-sums KPI formulas (`SUM(output)/SUM(target)`, `(SUM(input)-SUM(output))/SUM(input)`) and `DWN-01`/`DWN-02` downtime exceptions. |
| 4 | `test_import_specification_and_template` | `GET /api/import/specification` schema contract and `GET /api/import/template` header-only CSV export matching 8 required + 4 optional fields. |
| 5 | `test_excel_upload_replacement_and_date_filtering` | `.xlsx` ingestion, batch replacement vs. append behavior, and `start_date`/`end_date` range filtering across summary/records/imports. |
| 6 | `test_validation_date_and_missing_fields` | Tier 1 (`INVALID_DATE`, `MISSING_FIELD`, `INVALID_STAGE`, `INVALID_SHIFT`) and Tier 2 (`INVALID_TARGET`, `INCONSISTENT_WASTAGE`) quarantine classification. |
| 7 | `test_data_import_staging_xlsx_and_testing_options_isolated` | Two-step staging (`/api/upload-file/stage`), original binary preservation (`/api/imports/{id}/original-file`), and `BATCH-TEST-*` QA sandbox isolation from plant KPIs. |
| 8 | `test_validation_lab_remediation_and_soft_delete` | `PUT /api/records/edit` with mandatory `edit_reason`, `DELETE /api/records/by-index/{row_index}` soft deletion (`is_deleted=True`), revalidation, and KPI release gate. |
| 9 | `test_supabase_dsn_normalization` | `normalize_database_url()` handling of `postgres://`, `postgresql://`, libpq DSN strings, pooler username sanitization, SSL injection, and strict SQLite rejection (`ValueError`). |
| 10 | `test_validation_visibility_quarantine_log_and_resolve_workflow` | `validation_quarantine_log` cell error persistence, `/api/validation/resolve-issue` blocking (`400`) on unresolved critical cells vs warning verification, and full resolution trace. |
| 11 | `test_e2e_15_rows_10_valid_5_invalid_corrected_xlsx_export` | End-to-end 15-row upload (10 valid + 5 invalid), KPI blocking (`400` on `release-kpi`), fixing/deleting all 5 defects, releasing batch, and exporting corrected `.xlsx`/`.csv`. |
| 12 | `test_e2e_zero_error_and_exception_threshold_recalc_and_zero_carryover` | Clean zero-error upload immediate KPI eligibility, dynamic threshold update triggering instant `_recalculate_exceptions()`, and zero carryover into subsequent batches. |
| 13 | `test_unlimited_multi_file_isolation_switching_and_deletion` | Unlimited multi-batch storage, single active dataset isolation, `/api/imports/{id}/activate`, `/api/datasets/deactivate`, and cascade batch deletion with automatic fallback activation. |
| 14 | `test_dynamic_report_filtering_and_blue_white_pdf_exports` | Filtered `/api/reports/preview/{type}` and binary `/api/reports/export/{type}` across `pdf` (`%PDF-1.4` magic bytes), `xlsx`, and `csv`, plus `422` conflicting date param rejection. |
| 15 | `test_supabase_jwt_verification_and_rbac_authorization` | JWKS `ES256` & `HS256` verification, rejection (`401`) of `anon` role tokens/invalid sigs, ignoring JWT `app_metadata` privilege escalation, operator & Production Manager `403` boundaries (including Admin-only `PUT /api/rules` & approval decisions), and audit `PUT`/`PATCH`/`DELETE` `403 AUDIT_IMMUTABILITY_ENFORCED`. |
| 16 | `test_scoped_threshold_configuration_and_dynamic_stage_machines` | `GET /api/rules/machines` dynamic + canonical 16-machine merging, composite `Stage||Shift||Machine` scoped rule updates in `PUT /api/rules`, and multi-stage report filtering. |
| 17 | `test_legacy_supervisor_role_migration_preserves_users` | Verifies `0001_initial_migration` / `ensure_schema_compatibility()` safely migrates legacy `supervisor` / `qa_lead` / `gm` accounts to `production_manager` without granting `admin` privileges or deleting accounts. |

#### Running Backend Tests

```powershell
# Activate virtual environment first
.\.venv\Scripts\Activate.ps1

# Ensure DATABASE_URL (or TEST_DATABASE_URL) points to a reachable PostgreSQL instance
pytest backend/tests/test_api.py -v
```

*(You can also run `python backend/tests/test_api.py` directly via its `__main__` block.)*

> **Execution Note in Current Workspace:** Running `pytest` requires `pytest` installed in `.venv` and network access to a live PostgreSQL instance (`TEST_DATABASE_URL` or `DATABASE_URL`). If omitted, tests skip rather than faking results against SQLite.

---

## 2. Manual QA & UI Acceptance Checklist

Because no automated browser/UI test framework (Vitest/Playwright/Cypress) is currently configured, verify UI workflows manually after UI or API changes:

### 2.1 Authentication & RBAC UI Verification
1. **Unauthenticated Boot:** Open `http://localhost:3000` -> confirm `PublicLandingView` renders; click **Access System Portal** -> `LoginPage`.
2. **Remember Me Toggle:** Uncheck **Remember Me**, log in, close browser tab/window (or clear `sessionStorage`), reopen `http://localhost:3000` -> `shouldClearEphemeralSessionOnBoot()` clears the ephemeral session and prompts for sign-in.
3. **Password Recovery Flow:** Click **Forgot password?**, submit email -> Supabase recovery email -> follow redirect URL (`?type=recovery` or `#type=recovery`) -> verify password update form completes.
4. **Role UI Boundaries:** Log in as **Operator** -> confirm **Audit Trail**, **Security & RBAC**, **Threshold Config**, and governance mutations in **Validation Lab / Exception Tracker / Maintenance** are hidden/locked; confirm **Production Manager** sees Validation Lab, Exceptions, Maintenance, Reports, Audit Trail, and read-only Threshold monitoring + change requests (`HTTP 403` on `PUT /api/rules`); confirm **Admin** sees all administrative rule/approval controls.

### 2.2 Import -> Quarantine -> KPI Release Verification
1. Upload `public/EuroBangla_Validation_Test_Sample.csv` in **Data Import**.
2. Confirm Step 1 (`/api/upload-file/stage`) shows column check and 5-row preview without altering Dashboard KPIs.
3. Commit Step 2 (`/api/upload`) -> confirm batch lands in `validation_required` and Dashboard displays quarantine warning instead of releasing faulty rows.
4. Open **Validation Lab**, test:
   - Guided **Quick Fix** (`INCONSISTENT_WASTAGE` column swap helper, numeric/date correction) with mandatory justification note.
   - Row **Edit** modal and soft **Delete** with deletion reason.
   - **Revalidate** -> **Release to KPI Engine** (`/api/validation/release-kpi`).
   - Confirm KPIs update immediately on **Dashboard**, **KPI Calculation & Analysis**, and **Machine Comparison**.

### 2.3 Thresholds, Exceptions, Maintenance & Exports
1. In **Threshold Rules**, adjust a stage/shift/machine scope, save, and verify exception counters update automatically.
2. As **Production Manager**, submit a **Threshold Approval Request** (`POST /api/threshold-requests`) -> check **NotificationModal** -> review/approve exclusively as **Admin** (`PATCH /api/threshold-requests/{id}`).
3. Transition an exception in **Exception Tracker** (`New Alert -> Under Investigation -> Action Taken -> Resolved`), confirm review note persistence, and test bulk status update.
4. In **Maintenance**, confirm auto-synced `MAINT-PROD-*` rows match production records with `downtime_mins > 0`, then create, edit, and delete a manual incident (`MAINT-*`).
5. In **Reports & Export**, test dynamic preview (`production`, `wastage_analysis`, `audit_tracker`, etc.) and download **PDF**, **XLSX**, and **CSV** files, plus browser `Ctrl+P` / **Print** (`@media print` in `frontend/src/index.css` using browser printer settings).
6. In **Audit Tracker**, inspect all logged actions, client IPs, and confirm read-only immutability.

---

## 3. Known Testing Limitations

1. **No Frontend Automated Tests:** Zero unit tests (e.g., for `frontend/src/utils/engine.ts` or components) and zero headless browser E2E tests (Playwright/Cypress) exist in `package.json`.
2. **External PostgreSQL Dependency:** Backend `pytest` integration tests require a live PostgreSQL connection (`DATABASE_URL` or `TEST_DATABASE_URL`); offline runs without PostgreSQL skip automatically.
3. **Mocked JWKS Fetch in `test_api.py`:** `test_api.py` monkeypatches `_fetch_jwks_keys` so tests remain fast and offline-capable with respect to Supabase Auth HTTP endpoints; live Supabase Auth email/password flows and password-recovery redirects require manual browser QA against your Supabase project.
4. **No Load / Concurrency Benchmark:** High-concurrency multi-user uploads or 50,000-row Excel ingestion latencies have not been formally load-tested.

---

## 4. Recommended Future Tests (Not Yet Implemented)

1. **Frontend Unit Tests (`Vitest` + `@testing-library/react`):**
   - Verify `frontend/src/utils/engine.ts` ratio-of-sums math and safe-division edge cases match `kpi_service.py` 1:1.
   - Test `ActiveDatasetBar`, `DateRangeFilter`, `MultiSelectStageFilter`, and role-gated action button visibility.
2. **End-to-End Browser Suite (`Playwright`):**
   - Automate login -> `.xlsx` upload -> Validation Lab quick fix -> KPI release -> PDF/XLSX download assertions in Chromium.
3. **PostgreSQL Trigger & Concurrency Tests:**
   - Dedicated `pytest` fixture verifying `trg_prevent_mutation_system_audit_logs` rejects direct SQL `UPDATE`/`DELETE` statements when applied to PostgreSQL.
   - Stress-test upload of a 10,000-row workbook (`.xlsx`) verifying Pandas memory usage and response timing under Render memory limits (`512 MB` free tier).
