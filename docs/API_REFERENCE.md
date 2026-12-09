# REST API Reference (`API_REFERENCE.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Base Runtime URL (Local):** `http://127.0.0.1:8000` | **Interactive Docs:** `/docs` (Swagger UI), `/redoc` (ReDoc)  
**API Version:** `v2.2.0` · **Total Route Handlers:** **57** across **11 FastAPI Routers** (`backend/app/api/`)  

> **Source of Truth Note:** Every route signature, parameter, permission guard, error code, and JSON response shape below was verified directly against `backend/app/api/*.py`, `backend/app/schemas/*.py`, and `backend/app/services/*.py`.

---

## Global Conventions

### Authentication & RBAC Headers
All endpoints except `GET /api/health` and `GET /api/auth/session` require a Supabase Auth JWT sent by `frontend/src/utils/api.ts:apiFetch()`:
```http
Authorization: Bearer <supabase_access_token>
```
- **`400 Bad Request`**: Empty, corrupted, unsupported, or oversized (`> 20 MB`) file upload; missing mandatory `audit_note`/`deletion_reason`; Admin self-demotion/self-deletion attempt; or attempting `release-kpi` on a dirty batch (`invalid_rows > 0`).
- **`401 Unauthorized`**: Missing, malformed, expired, or untrusted token (`get_current_user`).
- **`403 Forbidden`**: Unrecognized or inactive Supabase Auth user (zero auto-provisioning), authenticated user lacking required DB role (`require_production_manager_or_admin`, `require_admin`, `require_audit_reader`), or attempted audit log mutation (`AUDIT_IMMUTABILITY_ENFORCED`).
- **`404 Not Found`**: Missing import batch, staged file on disk, exception, user account, or unknown `report_type`.
- **`409 Conflict`**: Attempting clean export (`GET /api/export-clean`, `GET /api/validation/export-xlsx`) while quarantined errors or empty records exist, duplicate `users` email/username/UUID, or activating an unvalidated staged batch.
- **`422 Unprocessable Entity`**: FastAPI/Pydantic parameter validation failure or invalid date range (`start_date > end_date`).
- **`503 Service Unavailable`**: Database error (`SQLAlchemyError`) caught cleanly by global handler in `backend/app/main.py`.

---

## Router Index (11 Routers · 57 Endpoints)

| Module | Router File | Endpoints | Prefix | Primary Auth / RBAC Baseline |
| :--- | :--- | :---: | :--- | :--- |
| 1. Health & Readiness | `health.py` | 1 | *(root)* | Public (no JWT) |
| 2. Auth & RBAC Session | `auth.py` | 4 | `/api/auth` | Optional / `get_current_user` |
| 3. Dashboard & Records | `dashboard.py` | 2 | `/api` | `get_current_user` |
| 4. Data Import & Datasets | `data_import.py` | 12 | *(root)* | `get_current_user` / `require_production_manager_or_admin` |
| 5. Validation & Remediation | `validation.py` | 8 | *(root)* | `get_current_user` / `require_production_manager_or_admin` |
| 6. Threshold Governance | `threshold.py` | 7 | *(root)* | `get_current_user` / `require_production_manager_or_admin` / `require_admin` |
| 7. Exception Management | `exception.py` | 4 | `/api/exceptions` | `get_current_user` / `require_production_manager_or_admin` |
| 8. In-App Notifications | `notification.py` | 7 | `/api/notifications` | `get_current_user` / `require_production_manager_or_admin` |
| 9. Immutable Audit Trail | `audit.py` | 5 | *(root)* | `require_audit_reader` / `get_current_user` / unconditional `403` |
| 10. Analytical Reports | `reports.py` | 2 | `/api/reports` | `get_current_user` / `require_production_manager_or_admin` / `require_audit_reader` |
| 11. Admin User Governance | `users.py` | 5 | `/api/users` | `get_current_user` + `require_admin` |

---

## 1. Health & Readiness (`backend/app/api/health.py`)

### `GET /api/health`
- **Auth:** Public (unauthenticated)
- **Database:** Executes `SELECT 1` read probe against Supabase PostgreSQL.
- **Response (`200 OK`):**
  ```json
  {
    "status": "healthy",
    "backend": "Python FastAPI",
    "architecture_version": "2.2.0",
    "database": "Supabase PostgreSQL",
    "is_postgres": true,
    "zero_erp_mutation": true,
    "canonical_modules": 14,
    "timestamp": "2026-12-06T12:00:00+00:00"
  }
  ```
- **Errors:** `503` if `engine is None` or PostgreSQL connectivity probe fails.

---

## 2. Authentication & RBAC Session (`backend/app/api/auth.py`, prefix `/api/auth`)

| Method | Path | Guard | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/session` | `get_optional_current_user` | Introspects token presence without failing on anonymous callers (`{ authenticated, active, auth_mode, roles_available: ["admin", "production_manager"], user? }`). |
| `GET` | `/api/auth/me` | `get_current_user` | Returns verified authorized user profile & permission flags (`build_user_session`). Returns `403` if unrecognized/inactive. |
| `POST` | `/api/auth/sync` | `get_current_user` | Binds pre-authorized Supabase user UUID on first verified email sign-in, updates `last_login_at`, and optionally inserts `USER_LOGIN` audit entry when `body.recordLoginEvent == true`. Strictly zero auto-provisioning (`403` if unrecognized). |
| `POST` | `/api/auth/logout` | `get_current_user` | Inserts `USER_LOGOUT` audit entry into `system_audit_logs`. Returns `{ success: true }`. |

---

## 3. Dashboard KPIs & Production Records (`backend/app/api/dashboard.py`, prefix `/api`)

### `GET /api/summary`
- **Auth:** `get_current_user`
- **Query Params:** `batch_id: Optional[str]`, `start_date: Optional[date]`, `end_date: Optional[date]`
- **Behavior:** Resolves dataset scope (`active`, `single`, `all`, `none` for `__NONE__`), blocks KPIs (`kpi_blocked: true`, `eligible_for_kpi: false`) if single batch is unvalidated/quarantined, otherwise delegates to `kpi_service.compute_aggregates_from_records()`.
- **Response (`200 OK`):**
  `{ aggregates: { total_output_kg, total_target_kg, average_achievement_pct, total_input_kg, net_wastage_kg, average_wastage_pct, spinning_yield_pct, unique_machines_count, total_downtime_mins, total_records, valid_records_count, invalid_records_count, active_exceptions_count, critical_exceptions_count, total_exceptions_count, total_critical_count, total_warning_count, active_critical_count, active_warning_count, resolved_exceptions_count }, shifts, stages, machines, dates, eligible_for_kpi, kpi_blocked, blocking_errors_count, batch_status, active_batch_id, dataset_scope_mode }`
- **Errors:** `401`, `422` (invalid date range).

### `GET /api/records`
- **Auth:** `get_current_user`
- **Query Params:** `batch_id`, `include_deleted: bool = false`, `include_unvalidated: bool = false`, `start_date`, `end_date`
- **Response (`200 OK`):** `{ total, records: ProductionRecordSchema[], active_batch_id, dataset_scope_mode }`.

---

## 4. Data Import & Dataset Lifecycle (`backend/app/api/data_import.py`)

| Method | Path | Guard | Parameters / Payload & Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/import/specification` | `get_current_user` | Returns authoritative `supported_formats`, `max_file_size_mb` (`20`), `required_fields` (8), `optional_fields` (4), `validation_rules`. |
| `GET` | `/api/import/template` | `get_current_user` | Downloads header-only `EuroBangla_ERP_Spinning_Template.csv` (`text/csv`). |
| `POST` | `/api/upload-file/stage` | `get_current_user` | Multipart `file` (`.csv`/`.xls`/`.xlsx`, max `20 MB`). Saves original bytes to `database/uploads/`, writes `import_batches` (`status='uploaded'`), logs `FILE_STAGED`. Raises **`400`** (NOT `413`) on empty/oversized/unsupported files. |
| `POST` | `/api/upload` | `get_current_user` | JSON `{ staged_batch_id?, filename?, records, file_columns?, append?, column_mapping? }`. Validates Tier 1/2, stores `production_records` + `validation_quarantine_log` + `performance_exceptions`, returns `{ success, batch, missing_columns, processedSummary }`. Errors: `400`, `403`, `404`, `409`, `422`. |
| `POST` | `/api/upload-file` | `require_production_manager_or_admin` | Multipart `file`, `append: bool = false`, optional uploader metadata. Single-step wrapper executing `stage_uploaded_file_bytes()` + `process_upload_records()`. |
| `GET` | `/api/imports` | `get_current_user` | Query `start_date`, `end_date`. **Returns top-level JSON array `ImportBatchSchema[]`** (not wrapped object). |
| `GET` | `/api/imports/{batch_id}/original-file` | `get_current_user` | Streams preserved original file from `database/uploads/`. Returns `404` if batch or disk file missing. |
| `POST` | `/api/imports/{batch_id}/activate` | `get_current_user` | Switches `is_active_scope=true` for validated/quarantined operational batches; rejects failed/unvalidated (`409`) or missing (`404`). Returns `{ success, active_batch_id, batch }`. |
| `POST` | `/api/datasets/deactivate` | `get_current_user` | Clears `is_active_scope` across all batches (`{ success: true, active_batch_id: null }`). |
| `DELETE` | `/api/imports/{batch_id}` | `require_production_manager_or_admin` | Removes dataset batch, records, quarantine rows, and linked exceptions (`{ success, deleted_batch_id, next_active_batch_id }`). Logs audit event. |
| `GET` | `/api/imports/{batch_id}/staged-data` | `get_current_user` | Resumes an `uploaded` staged batch from disk (`409` if not staged, `404` if missing). |
| `GET` | `/api/imports/{batch_id}` | `get_current_user` | Detailed inspection `{ batch, active_records_count, deleted_records_count, batch_records, deleted_records }`. |

---

## 5. Validation Lab & Remediation (`backend/app/api/validation.py`)

| Method | Path | Guard | Parameters / Payload & Exact Response |
| :--- | :--- | :--- | :--- |
| `PUT` | `/api/records/edit` | `require_production_manager_or_admin` | Body `{ row_index?, record_id?, batch_id?, updated_fields: {...}, audit_note: "..." }`. Requires `audit_note` (`400` if blank). Returns `{ success, record, is_valid, remaining_record_errors, batch, audit_event_id, message }`. |
| `DELETE` | `/api/records/by-index/{row_index}` | `require_production_manager_or_admin` | Query `deletion_reason`/`reason`, `batch_id`, `record_id`, or JSON `{ deletion_reason }`. Reason mandatory (`400`). Soft-deletes row (`is_deleted=true`). Returns `{ success: true, soft_deleted: true, row_index, deletion_reason, batch, audit_event_id, message }`. |
| `GET` | `/api/validation-errors` | `get_current_user` | Query `batch_id`, `include_resolved: bool = false`, `start_date`, `end_date`. Returns `{ total, errors: ValidationErrorSchema[] }`. |
| `POST` | `/api/validation/revalidate` | `require_production_manager_or_admin` | Optional body `{ batch_id? }`. Re-runs Tier 1/2 evaluation and syncs batch counters. Returns `{ success, batch_id, resolved_errors, remaining_errors, critical_errors_count, warning_errors_count, ... }`. |
| `POST` | `/api/validation/resolve-issue` | `require_production_manager_or_admin` | Body `{ record_id?, row_index?, batch_id?, field, code, resolution_note? }`. Rejects unresolved critical errors (`400`); marks verified warning resolved (`{ success, resolved, status, audit_event_id, message }`). |
| `POST` | `/api/validation/release-kpi` | `require_production_manager_or_admin` | Body `{ batch_id? }`. Rejects batches with `invalid_rows > 0` (`400`). Activates clean batch into live KPI engine (`{ success, batch_id, valid_records, eligible_for_kpi: true, audit_event_id }`). |
| `GET` | `/api/validation/export-xlsx` | `get_current_user` | Query `batch_id`, `start_date`, `end_date`. **Raises `409 Conflict`** if no active records or invalid rows exist. Streams formula-sanitized `.xlsx`. |
| `GET` | `/api/export-clean` | `get_current_user` | Query `batch_id`, `start_date`, `end_date`. **Raises `409 Conflict`** if dirty/empty. Streams formula-sanitized UTF-8 CSV. |

---

## 6. Threshold Configuration & Approvals (`backend/app/api/threshold.py`)

| Method | Path | Guard | Parameters / Payload & Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/rules` | `get_current_user` | Returns active `ConfigurableRulesSchema` + `last_modified_at` + `last_modified_by`. |
| `GET` | `/api/rules/machines` | `get_current_user` | Query `stage_name`, `stage_names[]`, `batch_id`. Returns `{ stage_name, stage_names, machines, stage_machines, machine_stages, source }`. |
| `PUT` | `/api/rules` | `require_admin` | Updates global rules, `stage_wastage_thresholds`, scoped `(stage, shift, machine)` overrides, or `reset_to_defaults: true`. Recalculates exceptions. Returns `{ success: true, rules, recalculated_exceptions }`. |
| `GET` | `/api/threshold-requests` | `get_current_user` | **Returns top-level JSON array `ThresholdApprovalRequestSchema[]`**. |
| `POST` | `/api/threshold-requests` | `require_production_manager_or_admin` | Body `{ parameter_name, stage_or_scope, previous_value, proposed_value, justification }`. Creates pending request + Admin notification. Returns `{ success: true, request_id }`. |
| `PATCH` | `/api/threshold-requests/{id}` | `require_admin` | Body `{ status: "approved" \| "rejected", review_notes? }`. Applies rule changes + recalculates exceptions on approval. Returns `{ success: true, request }`. |
| `PUT` | `/api/threshold-requests/{id}` | `require_admin` | Full HTTP `PUT` parity alias for `PATCH /api/threshold-requests/{id}`. |

---

## 7. Exception Tracking (`backend/app/api/exception.py`, prefix `/api/exceptions`)

| Method | Path | Guard | Parameters / Payload & Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/exceptions` | `get_current_user` | Query `batch_id`, `severity='all'`, `status='all'`, `start_date`, `end_date`. Returns `{ total, exceptions: PerformanceExceptionSchema[] }`. |
| `PATCH` | `/api/exceptions/{id}` | `require_production_manager_or_admin` | Body `{ status?: "New Alert"\|"Under Investigation"\|"Action Taken"\|"Resolved", note?, assigned_to? }`. Invalid status raises `422`. Returns `{ success: true, status, updated_at }`. |
| `PUT` | `/api/exceptions/{id}` | `require_production_manager_or_admin` | Full HTTP `PUT` parity alias for `PATCH /api/exceptions/{id}`. |
| `POST` | `/api/exceptions/bulk-status` | `require_production_manager_or_admin` | Body `{ exception_ids?: string[], status, note? }`. Transitions target alerts atomically and logs `EXCEPTION_BULK_STATUS_UPDATE`. Returns `{ success: true, updated_count }`. |

---

## 8. In-App Notifications (`backend/app/api/notification.py`, prefix `/api/notifications`)

| Method | Path | Guard | Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/notifications/settings` | `get_current_user` | Returns `{ settings: { in_app_critical_alerts, in_app_warning_alerts, notify_admins_threshold_requests, notify_managers_approval_status, sound_alert_enabled } }`. |
| `PUT` | `/api/notifications/settings` | `require_production_manager_or_admin` | Validates boolean toggles (`422` if non-bool), persists into `threshold_rules.notification_settings_json`, returns `{ success: true, settings }`. |
| `GET` | `/api/notifications` | `get_current_user` | Returns `{ total, unread_count, notifications, activities, approvalRequests, settings }`. |
| `PATCH` | `/api/notifications/{id}/read` | `get_current_user` | Body `{ read_status?: "read" \| "unread" }`. Returns `{ success: true, id, read_status }`. |
| `POST` | `/api/notifications/mark-all-read` | `get_current_user` | Marks all notifications read and logs `NOTIFICATIONS_MARKED_READ`. Returns `{ success: true, message }`. |
| `PATCH` | `/api/notifications/{id}/acknowledge` | `require_production_manager_or_admin` | Body `{ action_note? }`. Sets `acknowledged=true` + `read_status='read'`, logs `ACKNOWLEDGE_NOTIFICATION`. Returns `{ success: true, id, acknowledged: true }`. |
| `PUT` | `/api/notifications/{id}/acknowledge` | `require_production_manager_or_admin` | Full HTTP `PUT` parity alias for `PATCH /api/notifications/{id}/acknowledge`. |

---

## 9. Immutable System Audit Trail (`backend/app/api/audit.py`)

| Method | Path | Guard | Behavior & Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/audit-events` | `require_audit_reader` | Query `category='all'`, `status='all'`, `user_id='all'`, `start_date`, `end_date`. Returns `{ total, immutability_guarantee, events: AuditEventSchema[] }` (zero IP fields). |
| `POST` | `/api/audit-events` | `get_current_user` | Body `{ category?, action?, details?, targetResource?, status?, timestamp?, previous_value?, new_value?, action_result?, related_batch_id?, metadata? }`. Server attributes `user_id`/`user_name`/`user_role`. Returns `{ success: true, event: { id, timestamp } }`. |
| `PUT` | `/api/audit-events/{id}` | *(unconditional gate)* | **Always returns HTTP `403`** `{ error: "AUDIT_IMMUTABILITY_ENFORCED", detail: "..." }`. |
| `PATCH` | `/api/audit-events/{id}` | *(unconditional gate)* | **Always returns HTTP `403`** `AUDIT_IMMUTABILITY_ENFORCED`. |
| `DELETE` | `/api/audit-events/{id}` | *(unconditional gate)* | **Always returns HTTP `403`** `AUDIT_IMMUTABILITY_ENFORCED`. |

---

## 10. Analytical Reports & Multi-Format Exports (`backend/app/api/reports.py`, prefix `/api/reports`)

### Supported `report_type` Path Values (10)
`production`, `machine_performance`, `shift_performance`, `wastage_analysis`, `efficiency`, `downtime`, `target_vs_actual`, `validation`, `exception_analytics`, `audit_tracker` *(unknown values return `404 Unknown report type`)*.

| Method | Path | Guard | Parameters & Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/reports/preview/{report_type}` | `get_current_user` (`require_audit_reader` if `audit_tracker`) | Query `batch_id`, `from_date`, `to_date`, `selected_date`, `granularity='daily'\|'weekly'\|'monthly'\|'yearly'`, `stage_name`, `stage_names[]`, `shift_name`, `search`, `report_title`. Returns JSON preview payload. |
| `GET` | `/api/reports/export/{report_type}` | `require_production_manager_or_admin` (`require_audit_reader` if `audit_tracker`) | Required query `format='pdf'\|'xlsx'\|'csv'`, plus `start_date`/`end_date` or `from_date`/`to_date` (`422` if conflicting) and preview filters. Logs `REPORT_EXPORTED` audit event; returns `application/pdf`, `.xlsx`, or sanitized `text/csv`. |

---

## 11. Admin User & Two-Role Governance (`backend/app/api/users.py`, prefix `/api/users`)

| Method | Path | Guard | Payload, Constraints & Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/users` | `require_admin` | Lists all authorized users (`admin`, `production_manager`) without exposing password hashes (`{ total, roles_available: ["admin", "production_manager"], users }`). |
| `POST` | `/api/users` | `require_admin` | Body `{ email, full_name, role: "admin" \| "production_manager", supabase_user_id?, username?, role_title?, department?, is_active? }`. Validates email, UUID, uniqueness (`409` on conflict), rejects disallowed roles (`422`), logs `USER_ACCESS_GRANTED`, returns `201`. |
| `PATCH` | `/api/users/{user_id}` | `require_admin` | Body `{ full_name?, role?, role_title?, department?, supabase_user_id?, is_active? }`. Blocks Admin self-demotion or self-deactivation (`400`). Logs `USER_ROLE_UPDATED`/`USER_STATUS_UPDATED`/`USER_PROFILE_UPDATED`. |
| `PUT` | `/api/users/{user_id}` | `require_admin` | Full HTTP `PUT` parity alias for `PATCH /api/users/{user_id}`. |
| `DELETE` | `/api/users/{user_id}` | `require_admin` | Revokes and deletes user record (`400` if targeting self). Logs `USER_ACCESS_REVOKED`. Returns `{ success: true, deleted_user_id, audit_event_id }`. |
