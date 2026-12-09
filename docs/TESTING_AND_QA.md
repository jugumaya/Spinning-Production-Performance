# Testing, Quality Assurance & Requirements Traceability (`TESTING_AND_QA.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Verification Integrity Notice:** Static compilation and strict unused-symbol checks executed inside this build container are reported with observed results (`PASSED`); PostgreSQL/FastAPI integration tests (`TC-01`–`TC-18`) that require external Supabase PostgreSQL credentials and `.venv` runtime dependencies are explicitly marked **`NOT EXECUTED`**.

---

## 1. Software Testing Strategy

1. **Static Verification (Executed in Build Container):**
   - Frontend strict TypeScript type-checking (`npm run lint` / `tsc --noEmit`) and strict unused check (`npx tsc --noEmit --noUnusedLocals --noUnusedParameters`).
   - Production Vite bundling verification (`npm run build` / `compile_applet`).
   - Python syntax & bytecode compilation across all backend and Alembic modules (`python3 -m compileall -q backend alembic backend.py`).
   - Automated Markdown link and repository hygiene audit across all consolidated documentation.
2. **PostgreSQL & FastAPI Integration Suite (`backend/tests/test_api.py` — 18 Tests):**
   - Uses FastAPI `TestClient` wired against isolated ephemeral PostgreSQL schemas (`test_eb_<uuid>`) created and dropped cleanly per test run via `TEST_DATABASE_URL` or `DATABASE_URL`, with synthetic `RS256`/JWKS & `HS256` JWT fixtures testing true RBAC, staging limits, quarantine remediation, KPI math, migrations, and exports.

---

## 2. Static Verification Results (`PASSED` in Build Container)

| Test ID | Verification Case | Command Executed | Expected Result | Actual Observed Result | Status |
| :---: | :--- | :--- | :--- | :--- | :---: |
| **ST-01** | Frontend Strict TypeScript Check | `npm run lint` & `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` | Exit code `0`, zero type/unused errors | Exit `0`, zero errors across `frontend/src/` | **PASSED** |
| **ST-02** | Frontend Production Bundle | `npm run build` (`vite build`) | Exit code `0`, Vite bundle emitted to `dist/` | Built cleanly with zero warnings/errors | **PASSED** |
| **ST-03** | Python Bytecode Compilation | `python3 -m compileall -q backend alembic backend.py` | Exit code `0`, zero syntax errors | Exit `0` across all backend & Alembic modules | **PASSED** |

---

## 3. PostgreSQL & FastAPI Integration Suite (`backend/tests/test_api.py` — 18 Tests)

| Test ID | Test Function Name (`test_api.py`) | Scope & Expected Behavior | Sandbox Execution Status |
| :---: | :--- | :--- | :---: |
| **TC-01** | `test_health_endpoint` | `GET /api/health` returns `200`, `is_postgres: true`, `zero_erp_mutation: true` | **NOT EXECUTED** *(requires live PostgreSQL + `.venv`)* |
| **TC-02** | `test_empty_initial_erp_state_and_authenticated_endpoints` | Clean DB starts empty; unauthenticated calls return `401`; `PUT`/`PATCH`/`DELETE /api/audit-events/{id}` return `403` | **NOT EXECUTED** |
| **TC-03** | `test_kpi_ratio_of_sums_and_dwn_rules` | Verifies ratio-of-sums KPI math and `DWN-01` / `DWN-02` downtime exceptions | **NOT EXECUTED** |
| **TC-04** | `test_import_specification_and_template` | `GET /api/import/specification` & `/template` match 8 required + 4 optional columns | **NOT EXECUTED** |
| **TC-05** | `test_excel_upload_replacement_and_date_filtering` | `.xlsx` upload, date filtering, invalid batch isolation, active scope switching | **NOT EXECUTED** |
| **TC-06** | `test_validation_date_and_missing_fields` | Header checks, strict `YYYY-MM-DD`, mass balance (`output <= input`) checks | **NOT EXECUTED** |
| **TC-07** | `test_data_import_staging_and_original_file_download` | Staging saves raw bytes (`database/uploads/`) without mutating live KPIs; original downloadable | **NOT EXECUTED** |
| **TC-08** | `test_validation_lab_remediation_and_soft_delete` | KPIs blocked until quarantine errors are edited or soft-deleted, `.xlsx` export & release | **NOT EXECUTED** |
| **TC-09** | `test_supabase_dsn_normalization` | URI and libpq DSN normalization + non-PostgreSQL scheme rejection | **NOT EXECUTED** |
| **TC-10** | `test_validation_visibility_quarantine_log_and_resolve_workflow` | Quarantine log persistence, critical resolve guardrails (`400`), warning sign-off, release | **NOT EXECUTED** |
| **TC-11** | `test_e2e_15_rows_10_valid_5_invalid_corrected_xlsx_export` | 15-row Excel (10 valid + 5 invalid): edit 4 + soft-delete 1 -> revalidate -> XLSX + KPI | **NOT EXECUTED** |
| **TC-12** | `test_e2e_zero_error_and_exception_threshold_recalc_and_zero_carryover` | Clean upload, exception recalc on rule save, second upload zero carryover | **NOT EXECUTED** |
| **TC-13** | `test_unlimited_multi_file_isolation_switching_and_deletion` | Multi-batch isolation, switching, deactivating (`__NONE__`), clean deletion | **NOT EXECUTED** |
| **TC-14** | `test_dynamic_report_filtering_and_blue_white_pdf_exports` | Report previews, `%PDF-1.4` generation with custom titles, formula-safe `.xlsx`/CSV | **NOT EXECUTED** |
| **TC-15** | `test_supabase_jwt_verification_and_rbac_authorization` | JWKS ES256/rotation + HS256, 2-role RBAC (`admin`, `production_manager`), `403` no auto-provision, `/api/users` CRUD | **NOT EXECUTED** |
| **TC-16** | `test_scoped_threshold_configuration_and_dynamic_stage_machines` | `GET /api/rules/machines` + `(stage, shift, machine)` scoped rules & recalculation | **NOT EXECUTED** |
| **TC-17** | `test_legacy_supervisor_role_migration_preserves_users` | Migrates legacy `supervisor`/`operator` strings cleanly to `production_manager` without data loss | **NOT EXECUTED** |
| **TC-18** | `test_alembic_migrations_to_two_role_no_ip_schema` | Executes `0001_initial_migration`: 9 tables, 13 indexes, 2-role check, zero `ip_address` | **NOT EXECUTED** |

To run all 18 tests in an environment with `.venv` dependencies and PostgreSQL configured:
```bash
pytest backend/tests/test_api.py -v
```

---

## 4. Error Handling Architecture

- **Global Backend Handlers (`backend/app/main.py`):** Intercepts `HTTPException`, `RequestValidationError` (`422`), `SQLAlchemyError` (`503 Service Unavailable`), and unhandled `Exception` (`500`) to emit structured JSON error messages without leaking raw SQL statements, credentials, or stack traces.
- **API Client Recovery (`frontend/src/utils/api.ts`):** Refreshes expired Supabase access tokens once on `HTTP 401` and retries idempotent/non-streaming requests cleanly, surfacing backend error messages in-app without `window.alert`.
- **Safe Export Gates:** Unvalidated/quarantined batches enforce `HTTP 409 Conflict` on clean CSV/XLSX downloads, and missing `audit_note`/`deletion_reason` values enforce `HTTP 400 Bad Request`.

---

## 5. Requirements Traceability Matrix (`FR-01` – `FR-15` & `NFR-01` – `NFR-05`)

### 5.1 Functional Requirements Traceability
| ID | Requirement Summary | UI / Frontend Module | Backend Router & Service | Database Table(s) | Test Case / Verification | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **FR-01** | Supabase Auth login, password recovery, Remember-Me & DB session sync (zero auto-provisioning) | `LoginPage.tsx`, `supabaseClient.ts`, `App.tsx` | `auth.py`, `security.py`, `dependencies.py`, `auth_service.py` | `users` | `TC-01`, `TC-02`, `TC-15` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-02** | Strict two-role RBAC (`admin`, `production_manager`) & Admin user lifecycle management | `AuditTrackerView.tsx`, `Header.tsx` | `users.py`, `user_service.py`, `dependencies.py` | `users` (`chk_users_role_allowed`) | `TC-15`, `TC-17`, `TC-18` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-03** | Staged file ingestion (`.csv`, `.xls`, `.xlsx` `<= 20 MB`, `400` on invalid) & original-file retention | `DataImportView.tsx` | `data_import.py`, `data_import_service.py`, `upload_storage.py`, `spreadsheet_parser.py` | `import_batches` (+ `database/uploads/`) | `TC-04`, `TC-05`, `TC-07` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-04** | Flexible 50+ alias ERP column header auto-mapping (8 required + 4 optional) | `DataImportView.tsx` | `erp_headers.py`, `data_import_service.py` | `import_batches` (`column_mapping_json`) | `TC-04`, `TC-05` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-05** | Two-Tier Data Validation (`MISSING_FIELD`, `INVALID_DATE`, `INVALID_CATEGORY`, `INVALID_TYPE`, `NEGATIVE_QTY`, `INVALID_TARGET`, `OUT_OF_RANGE`, `INCONSISTENT_WASTAGE`, `DUPLICATE_RECORD`) | `DataValidationView.tsx` | `validation_service.py` | `production_records`, `validation_quarantine_log` | `TC-06`, `TC-10` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-06** | Quarantine Lab audited remediation (`Edit` w/ audit note, `Soft Delete` w/ reason, `Revalidate`, `Release to KPI`) | `DataValidationView.tsx` | `validation.py`, `validation_workflow_service.py` | `production_records`, `validation_quarantine_log`, `import_batches` | `TC-08`, `TC-10`, `TC-11` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-07** | Quarantine clean export gate (`HTTP 409 Conflict` if `invalid_rows > 0`) & formula-safe CSV/XLSX downloads | `DataValidationView.tsx` | `validation.py`, `validation_workflow_service.py` | `production_records`, `import_batches` | `TC-08`, `TC-11` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-08** | Dataset scope selector (`Active`, `Batch ID`, `All`, `None`) & bounded date filtering | `ActiveDatasetBar.tsx`, `DateRangeFilter.tsx`, `MultiSelectStageFilter.tsx` | `dashboard.py`, `data_import.py`, `dataset_scope.py`, `date_range.py` | `import_batches`, `production_records` | `TC-05`, `TC-13` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-09** | Vectorized Pandas/NumPy Ratio-of-Sums KPI computation (`Achievement`, `Net Wastage`, `Wastage %`, `Yield %`, `Downtime Mins`) | `DashboardView.tsx`, `PerformanceAnalysisView.tsx`, `engine.ts` | `dashboard.py`, `kpi_service.py`, `dashboard_service.py` | `production_records` | `TC-03`, `TC-11`, `TC-12` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-10** | Machine benchmarking across 16 default frames + downtime analysis via `production_records.downtime_mins` | `MachineComparisonSection.tsx`, `machineComparison.ts` | `kpi_service.py`, `threshold.py` (`/api/rules/machines`) | `production_records` | `TC-03`, `TC-16` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-11** | Interactive performance trends (`Chart.js`) & client chart export | `ProductionPerformanceTrends.tsx` | `kpi_service.py`, `dashboard.py` | `production_records` | Static TS/Vite Build (`PASSED`) | **IMPLEMENTED** |
| **FR-12** | Global, 6-stage wastage & scoped `stage\|\|shift\|\|machine` threshold rules + Manager-to-Admin approval queue | `RulesConfigView.tsx`, `AuditTrackerView.tsx`, `NotificationModal.tsx` | `threshold.py`, `threshold_service.py` | `threshold_rules`, `threshold_approval_requests` | `TC-12`, `TC-16` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-13** | Automated exception detection (`PRF`, `WST`, `DWN`) & 4-stage incident triage (`New Alert`..`Resolved` + bulk update) | `ExceptionTrackerView.tsx`, `ExceptionDetailModal.tsx` | `exception.py`, `exception_service.py` | `performance_exceptions` | `TC-03`, `TC-12` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-14** | In-app notification center, persistent toggle settings & formal acknowledgment | `NotificationModal.tsx`, `Header.tsx` | `notification.py`, `notification_service.py` | `app_notifications`, `threshold_rules` | `TC-15` *(NOT EXECUTED)* | **IMPLEMENTED** |
| **FR-15** | 10-channel report preview & export (`PDF`, `XLSX`, `CSV`) + immutable audit trail (`403` on mutations, zero IP tracking) | `ReportsView.tsx`, `AuditTrackerView.tsx` | `reports.py`, `audit.py`, `report_service.py`, `audit_service.py` | `system_audit_logs`, all operational tables | `TC-02`, `TC-14`, `TC-18` *(NOT EXECUTED)* | **IMPLEMENTED** |

### 5.2 Non-Functional Requirements Traceability
| ID | Non-Functional Requirement | Architectural Mechanism | Verified Implementation File(s) | Status |
| :--- | :--- | :--- | :--- | :---: |
| **NFR-01** | **Zero-ERP Mutation Guarantee** | Strictly read-only file export ingestion; zero outbound ERP DB connectors | `data_import_service.py`, `health.py` (`zero_erp_mutation: true`) | **VERIFIED** |
| **NFR-02** | **Supabase PostgreSQL-Only & PgBouncer SSL Resilience** | Enforces `postgresql+psycopg://`, `sslmode=require`, and `prepare_threshold=None` on pooler hosts | `backend/app/core/config.py`, `backend/app/database/supabase_client.py` | **VERIFIED** |
| **NFR-03** | **Privacy & Zero IP Tracking** | Zero IP middleware/extraction; `system_audit_logs` has 15 columns with no `ip_address` | `backend/app/models/audit.py`, `alembic/versions/0001_initial_migration.py` | **VERIFIED** |
| **NFR-04** | **Spreadsheet Formula Injection Protection** | Prefixes `'` neutralizing `=`, `+`, `-`, `@`, `\t`, `\r` in all server CSV/XLSX exports | `report_service.py`, `validation_workflow_service.py` | **VERIFIED** |
| **NFR-05** | **Audit Tamper Resistance** | Unconditional `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED` + optional PostgreSQL `BEFORE UPDATE OR DELETE` trigger | `backend/app/api/audit.py`, `database/supabase_schema.sql` (Sec 11) | **VERIFIED** |

---

## 6. Known Technical Limitations

1. **Local Filesystem Raw Upload Staging (`database/uploads/`):** Original spreadsheet bytes reside on local container disk (`upload_storage.py`), which is ephemeral across stateless Render free-tier restarts without object storage backing.
2. **Application-Layer RBAC Boundary (No PostgreSQL RLS):** Authorization is enforced exclusively by FastAPI (`dependencies.py`) rather than PostgreSQL Row-Level Security policies; direct browser `supabase.from(...)` table queries are disallowed.
3. **Consolidated Frontend Shell (`App.tsx`):** Global state and data loading reside in `frontend/src/App.tsx` (`1,464` lines) alongside client parity helpers in `engine.ts`.
4. **Client-Side Chart Workbook Dependency (`xlsx@0.18.5`):** Retained solely for outbound client trend workbook generation in `ProductionPerformanceTrends.tsx` (never parses untrusted inbound uploads).
5. **Audit Trigger Outside Alembic:** `trg_prevent_mutation_system_audit_logs` resides in `database/supabase_schema.sql` (Section 11) as optional database-level defense-in-depth alongside the enforced API `403` gate.
6. **Integration Suite Sandbox Boundary:** Executing `backend/tests/test_api.py` requires a live PostgreSQL instance (`TEST_DATABASE_URL`/`DATABASE_URL`) and installed Python packages from `backend/requirements.txt`.
