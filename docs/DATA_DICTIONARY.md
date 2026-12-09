# Authoritative Data Dictionary (`DATA_DICTIONARY.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Database Engine:** Supabase PostgreSQL 15+  
**Parity Sources Verified:** `backend/app/models/*.py` · `alembic/versions/0001_initial_migration.py` · `database/supabase_schema.sql`  
**Schema Totals:** **9 Active Tables** · **163 Columns** · **13 Indexes** · **1 CHECK Constraint** · **0 DDL Foreign Keys**

---

## Schema Summary

| # | Table Name | ORM Class (`backend/app/models/`) | Column Count | Primary Key | Active Indexes |
| :---: | :--- | :--- | :---: | :--- | :--- |
| 1 | `users` | `DBUser` | 13 | `id` | `uq_users_supabase_user_id` (+ unique constraints on `username`, `email`) |
| 2 | `threshold_rules` | `DBConfigRule` | 13 | `id` | PK only |
| 3 | `import_batches` | `DBImportBatch` | 22 | `id` | PK only |
| 4 | `production_records` | `DBProductionRecord` | 28 | `id` | `idx_prod_rec_batch`, `idx_prod_rec_stage_shift_date`, `idx_prod_rec_machine`, `idx_prod_rec_validity` |
| 5 | `validation_quarantine_log` | `DBValidationError` | 21 | `id` | `idx_validation_batch` |
| 6 | `performance_exceptions` | `DBPerformanceException` | 23 | `id` | `idx_exceptions_status_sev`, `idx_exceptions_machine`, `idx_exceptions_record` |
| 7 | `threshold_approval_requests` | `DBThresholdApprovalRequest` | 14 | `id` | PK only |
| 8 | `app_notifications` | `DBAppNotification` | 14 | `id` | `idx_notifications_read` |
| 9 | `system_audit_logs` | `DBAuditEvent` | 15 | `id` | `idx_audit_logs_timestamp`, `idx_audit_logs_user`, `idx_audit_logs_category` |
| **Total** | **9 Active Tables** | **9 ORM Classes** | **163** | **9 PKs** | **13 Indexes** |

> **Removed Table Notice:** `maintenance_incidents` does not exist in ORM models, migrations, or `database/supabase_schema.sql`. Downtime minutes are stored in `production_records.downtime_mins`.

---

## 1. `users` (`DBUser` — 13 Columns)

| Column Name | PostgreSQL Type | Nullable | Default | Constraints / Indexes | Description |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `VARCHAR(50)` | NO | — | `PRIMARY KEY` | Application user ID (e.g., `USR-<8HEX>`). |
| `supabase_user_id` | `VARCHAR(64)` | YES | `NULL` | `UNIQUE` (`uq_users_supabase_user_id`) | Supabase Auth `sub` UUID linked upon first verified login or Admin assignment. |
| `username` | `VARCHAR(100)` | NO | — | `UNIQUE`, `NOT NULL` | Canonical login handle derived from explicit Admin input or email prefix. |
| `email` | `VARCHAR(255)` | NO | — | `UNIQUE`, `NOT NULL` | Verified user email address used for auth matching. |
| `full_name` | `VARCHAR(150)` | NO | — | `NOT NULL` | Display name shown in audit trails, notifications, and UI header. |
| `role` | `VARCHAR(30)` | NO | — | `CHECK (role IN ('admin', 'production_manager'))` (`chk_users_role_allowed`) | Authoritative server-side two-role RBAC designation. |
| `role_title` | `VARCHAR(150)` | NO | — | `NOT NULL` | Human-readable role title (e.g., `Admin (Plant Operations Administrator)`). |
| `department` | `VARCHAR(150)` | NO | — | `NOT NULL` | Organizational department name. |
| `avatar_initials` | `VARCHAR(10)` | NO | — | `NOT NULL` | 2-character badge initials rendered in navigation header. |
| `password_hash` | `TEXT` | YES | `NULL` | — | Nullable legacy column (authentication delegated to Supabase Auth). |
| `is_active` | `BOOLEAN` | YES | `true` | — | Soft activation toggle; inactive accounts cannot authenticate via FastAPI. |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | `NOT NULL` | UTC account creation timestamp. |
| `last_login_at` | `TIMESTAMPTZ` | YES | `NULL` | — | Updated on every successful `POST /api/auth/sync` login. |

---

## 2. `threshold_rules` (`DBConfigRule` — 13 Columns)

| Column Name | PostgreSQL Type | Nullable | Default | Constraints / Indexes | Description |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `VARCHAR(50)` | NO | `'default'` | `PRIMARY KEY` | Configuration row key (`'default'` singleton baseline). |
| `min_target_achievement_critical` | `DOUBLE PRECISION` | YES | `75.0` | — | Global critical minimum target achievement (%). |
| `min_target_achievement_warning` | `DOUBLE PRECISION` | YES | `85.0` | — | Global warning minimum target achievement (%). |
| `max_downtime_warning_mins` | `INTEGER` | YES | `45` | — | Global warning stoppage ceiling (minutes per shift record). |
| `max_downtime_critical_mins` | `INTEGER` | YES | `75` | — | Global critical stoppage ceiling (minutes per shift record). |
| `stage_wastage_thresholds` | `TEXT` | YES | `'{}'` | — | JSON map of 6 spinning stages to `{warning_pct, critical_pct}`. |
| `selected_scope_json` | `TEXT` | YES | `'{}'` | — | Last selected UI filter scope `{stage_name, stages, shifts, machines}`. |
| `scoped_rules_json` | `TEXT` | YES | `'{}'` | — | JSON dictionary keyed by `stage||shift||machine` holding calibrated overrides. |
| `notification_settings_json` | `TEXT` | YES | `'{}'` | — | JSON object storing 5 boolean in-app alert and sound toggles. |
| `flag_negative_wastage` | `BOOLEAN` | YES | `true` | — | Enables physical mass-balance error detection (`output_qty_kg > input_qty_kg`). |
| `enforce_unique_shift_machine_stage` | `BOOLEAN` | YES | `true` | — | Enables composite key duplicate detection (`log_date + machine_id + shift_name + stage_name`). |
| `last_modified_at` | `TIMESTAMPTZ` | YES | `NULL` | — | UTC timestamp of last rule or notification settings modification. |
| `last_modified_by` | `VARCHAR(100)` | YES | `NULL` | — | Full name of modifying Admin or System Initializer. |

---

## 3. `import_batches` (`DBImportBatch` — 22 Columns)

| Column Name | PostgreSQL Type | Nullable | Default | Constraints / Indexes | Description |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `VARCHAR(100)` | NO | — | `PRIMARY KEY` | Batch identifier (`BATCH-...`). |
| `filename` | `VARCHAR(255)` | NO | — | `NOT NULL` | Sanitized original uploaded spreadsheet filename. |
| `upload_date` | `TIMESTAMPTZ` | NO | `NOW()` | `NOT NULL` | UTC upload timestamp. |
| `uploaded_by` | `VARCHAR(100)` | NO | — | `NOT NULL` | Uploader display name. |
| `uploaded_by_id` | `VARCHAR(50)` | YES | `NULL` | — | Logical reference to `users.id`. |
| `user_role` | `VARCHAR(100)` | YES | `NULL` | — | Role title of uploader at ingestion time. |
| `total_rows` | `INTEGER` | YES | `0` | — | Total ingested records in batch. |
| `valid_rows` | `INTEGER` | YES | `0` | — | Count of records passing Tier 1 & Tier 2 validation. |
| `invalid_rows` | `INTEGER` | YES | `0` | — | Count of quarantined records blocking KPI eligibility. |
| `exceptions_detected` | `INTEGER` | YES | `0` | — | Count of `performance_exceptions` generated for this batch. |
| `status` | `VARCHAR(50)` | YES | `'completed'` | — | Batch lifecycle status (`uploaded`, `quarantined`, `validated`, `completed`). |
| `parent_batch_id` | `VARCHAR(100)` | YES | `NULL` | — | Logical self-reference for linked correction/re-upload batches. |
| `version` | `INTEGER` | YES | `1` | — | Incremental batch version counter. |
| `correction_cycle` | `INTEGER` | YES | `0` | — | Number of validation remediation/revalidation cycles executed. |
| `is_corrected_batch` | `BOOLEAN` | YES | `false` | — | True if created from a correction cycle. |
| `original_columns_json` | `TEXT` | YES | `'[]'` | — | JSON list of column headers found in raw uploaded file. |
| `column_mapping_json` | `TEXT` | YES | `'{}'` | — | JSON map of raw source headers -> canonical ERP fields. |
| `format_verified` | `BOOLEAN` | YES | `false` | — | True when all 8 required canonical columns are mapped cleanly. |
| `format_verification_json` | `TEXT` | YES | `'{}'` | — | Serialized `FormatVerificationSchema` structure check report. |
| `warning_rows` | `INTEGER` | YES | `0` | — | Count of valid rows carrying non-blocking warning flags. |
| `passed_rows` | `INTEGER` | YES | `0` | — | Count of completely clean rows (`0` errors, `0` warnings). |
| `is_active_scope` | `BOOLEAN` | YES | `false` | — | True when batch is actively surfaced in KPI dashboard scope. |

---

## 4. `production_records` (`DBProductionRecord` — 28 Columns)

| Column Name | PostgreSQL Type | Nullable | Default | Constraints / Indexes | Description |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `VARCHAR(100)` | NO | — | `PRIMARY KEY` | Record ID (`REC-...`). |
| `import_batch_id` | `VARCHAR(100)` | YES | `'BATCH-INITIAL-01'` | `idx_prod_rec_batch` | Logical reference to `import_batches.id`. |
| `row_index` | `INTEGER` | NO | — | `NOT NULL` | 0-based positional row index within the uploaded batch. |
| `production_order_id` | `VARCHAR(50)` | NO | — | `NOT NULL` | Mill Production Order identifier (e.g., `PO-2026-1020`). |
| `log_date` | `VARCHAR(20)` | NO | — | `idx_prod_rec_stage_shift_date` | Production log date (`YYYY-MM-DD` for valid rows; raw string preserved if invalid). |
| `stage_name` | `VARCHAR(50)` | NO | — | `idx_prod_rec_stage_shift_date` | Spinning stage (`Blow Room`, `Carding`, `Drawing`, `Simplex`, `Ring Spinning`, `Winding`). |
| `machine_id` | `VARCHAR(50)` | NO | — | `idx_prod_rec_machine` | Plant machine identifier (e.g., `RF-01`, `CD-02`). |
| `shift_name` | `VARCHAR(50)` | NO | — | `idx_prod_rec_stage_shift_date` | Canonicalized shift (`Shift A (Morning Shift)` / `Shift A`, etc.). |
| `output_qty_kg` | `DOUBLE PRECISION` | NO | — | `NOT NULL` | Produced yarn/sliver weight in kilograms. |
| `target_qty_kg` | `DOUBLE PRECISION` | NO | — | `NOT NULL` | Planned target weight in kilograms. |
| `input_qty_kg` | `DOUBLE PRECISION` | NO | — | `NOT NULL` | Raw cotton/material input fed in kilograms. |
| `downtime_mins` | `INTEGER` | YES | `0` | — | Unplanned/scheduled machine stoppage minutes. |
| `batch_no` | `VARCHAR(50)` | YES | `'BATCH-STD'` | — | Cotton lot / mill production batch tag. |
| `operator_name` | `VARCHAR(100)` | YES | `'Unassigned'` | — | Shift machine operator name. |
| `yarn_count` | `VARCHAR(50)` | YES | `'30s Ne Combed'` | — | Spinning yarn specification. |
| `target_achievement_pct` | `DOUBLE PRECISION` | YES | `NULL` | — | Computed row `(output_qty_kg / target_qty_kg) * 100`. |
| `wastage_qty_kg` | `DOUBLE PRECISION` | YES | `NULL` | — | Computed row `input_qty_kg - output_qty_kg`. |
| `wastage_pct` | `DOUBLE PRECISION` | YES | `NULL` | — | Computed row `(wastage_qty_kg / input_qty_kg) * 100`. |
| `efficiency_pct` | `DOUBLE PRECISION` | YES | `NULL` | — | Computed row `(output_qty_kg / input_qty_kg) * 100` (spinning yield). |
| `is_valid` | `BOOLEAN` | YES | `true` | `idx_prod_rec_validity` | True if row passes Tier 1 & Tier 2 checks (eligible for KPI engine). |
| `validation_errors_json` | `TEXT` | YES | `'[]'` | — | JSON list of row-level `ValidationErrorSchema` objects. |
| `raw_record_json` | `TEXT` | YES | `NULL` | — | Unaltered original JSON row snapshot for audit recovery. |
| `manually_edited` | `BOOLEAN` | YES | `false` | — | True after audited Edit or Soft Delete in Validation Lab. |
| `edit_note` | `TEXT` | YES | `NULL` | — | Mandatory user justification note recorded on edit. |
| `is_deleted` | `BOOLEAN` | YES | `false` | `idx_prod_rec_validity` | Soft-deletion flag; rows are never physically removed during remediation. |
| `deleted_at` | `TIMESTAMPTZ` | YES | `NULL` | — | UTC timestamp of soft deletion. |
| `deleted_by` | `VARCHAR(100)` | YES | `NULL` | — | Full name of actor who soft-deleted the row. |
| `deletion_reason` | `TEXT` | YES | `NULL` | — | Mandatory operational explanation for soft deletion. |

---

## 5. `validation_quarantine_log` (`DBValidationError` — 21 Columns)

| Column Name | PostgreSQL Type | Nullable | Default | Constraints / Indexes | Description |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `VARCHAR(100)` | NO | — | `PRIMARY KEY` | Quarantine item ID. |
| `record_id` | `VARCHAR(100)` | YES | `NULL` | — | Logical reference to `production_records.id`. |
| `import_batch_id` | `VARCHAR(100)` | YES | `NULL` | `idx_validation_batch` | Logical reference to `import_batches.id`. |
| `row_index` | `INTEGER` | NO | — | `NOT NULL` | 0-based row offset within source upload. |
| `production_order_id` | `VARCHAR(64)` | YES | `NULL` | — | Contextual Production Order ID. |
| `machine_id` | `VARCHAR(50)` | YES | `NULL` | — | Contextual machine ID. |
| `field_name` | `VARCHAR(64)` | NO | — | `NOT NULL` | Canonical field failing validation. |
| `observed_value` | `TEXT` | YES | `NULL` | — | Raw cell value observed at inspection. |
| `original_value` | `TEXT` | YES | `NULL` | — | Initial unedited cell value preserved across corrections. |
| `corrected_value` | `TEXT` | YES | `NULL` | — | Replacement value entered during Edit remediation. |
| `correction_status` | `VARCHAR(32)` | YES | `'pending'` | — | Status (`pending`, `warning`, `manually_edited`, `warning_verified`, `resolved`). |
| `error_code` | `VARCHAR(64)` | NO | — | `NOT NULL` | Standardized defect code (e.g., `MISSING_FIELD`, `INVALID_DATE`, `INCONSISTENT_WASTAGE`, `DUPLICATE_RECORD`). |
| `error_message` | `TEXT` | NO | — | `NOT NULL` | Human-readable defect explanation. |
| `expected_guidance` | `TEXT` | YES | `NULL` | — | Corrective input guidance shown in Validation Lab. |
| `severity` | `VARCHAR(32)` | YES | `'critical'` | — | `critical` (blocks KPI release) or `warning`. |
| `suggested_action` | `TEXT` | YES | `NULL` | — | Recommended remediation guidance shown in Validation Lab (`Edit` / `Delete`). |
| `is_resolved` | `BOOLEAN` | YES | `false` | — | True once defect/warning has been resolved or soft-deleted. |
| `resolved_by` | `VARCHAR(128)` | YES | `NULL` | — | Full name of remediating actor. |
| `resolved_at` | `TIMESTAMPTZ` | YES | `NULL` | — | UTC timestamp of remediation. |
| `resolution_action` | `VARCHAR(64)` | YES | `NULL` | — | Recorded action (`corrected_and_revalidated`, `soft_deleted`, `warning_verified`). |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | `NOT NULL` | UTC creation timestamp. |

---

## 6. `performance_exceptions` (`DBPerformanceException` — 23 Columns)

| Column Name | PostgreSQL Type | Nullable | Default | Constraints / Indexes | Description |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `VARCHAR(100)` | NO | — | `PRIMARY KEY` | Exception identifier (`EXC-...`). |
| `record_id` | `VARCHAR(100)` | YES | `NULL` | `idx_exceptions_record` | Logical reference to `production_records.id`. |
| `category` | `VARCHAR(50)` | NO | — | `NOT NULL` | One of 5 anomaly categories (e.g., `Low Target Achievement`, `Excessive Wastage`, `High Machine Downtime`). |
| `severity` | `VARCHAR(20)` | NO | — | `idx_exceptions_status_sev` | `critical` or `warning`. |
| `title` | `VARCHAR(200)` | NO | — | `NOT NULL` | Concise alert headline. |
| `description` | `TEXT` | NO | — | `NOT NULL` | Detailed metric breach explanation. |
| `log_date` | `VARCHAR(20)` | NO | — | `NOT NULL` | Production date (`YYYY-MM-DD`). |
| `stage_name` | `VARCHAR(50)` | NO | — | `NOT NULL` | Spinning stage of the flagged row. |
| `machine_id` | `VARCHAR(50)` | NO | — | `idx_exceptions_machine` | Plant machine identifier. |
| `shift_name` | `VARCHAR(50)` | NO | — | `NOT NULL` | Shift identifier. |
| `production_order_id` | `VARCHAR(50)` | NO | — | `NOT NULL` | Associated Production Order ID. |
| `triggering_rule` | `VARCHAR(50)` | NO | — | `NOT NULL` | Rule key that fired the alert (`global` or `stage||shift||machine`). |
| `metric_name` | `VARCHAR(50)` | NO | — | `NOT NULL` | Violated metric name (`target_achievement_pct`, `wastage_pct`, `downtime_mins`). |
| `threshold_value` | `VARCHAR(50)` | NO | — | `NOT NULL` | Evaluated threshold limit formatted for display. |
| `actual_value` | `VARCHAR(50)` | NO | — | `NOT NULL` | Observed production metric formatted for display. |
| `status` | `VARCHAR(50)` | YES | `'New Alert'` | `idx_exceptions_status_sev` | Lifecycle state (`New Alert`, `Under Investigation`, `Action Taken`, `Resolved`). |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | `NOT NULL` | UTC alert creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | `NOT NULL` | UTC timestamp of last status/note update. |
| `assigned_to` | `VARCHAR(100)` | YES | `NULL` | — | Investigator name assigned during triage. |
| `resolved_at` | `TIMESTAMPTZ` | YES | `NULL` | — | UTC resolution timestamp (cleared if reopened). |
| `resolved_by` | `VARCHAR(100)` | YES | `NULL` | — | Full name of actor resolving the incident. |
| `resolution_summary` | `TEXT` | YES | `NULL` | — | Closure note describing corrective floor action. |
| `review_notes_json` | `TEXT` | YES | `'[]'` | — | JSON array of chronological `ExceptionReviewNoteSchema` entries. |

---

## 7. `threshold_approval_requests` (`DBThresholdApprovalRequest` — 14 Columns)

| Column Name | PostgreSQL Type | Nullable | Default | Constraints / Indexes | Description |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `VARCHAR(100)` | NO | — | `PRIMARY KEY` | Request identifier (`REQ-THR-<4HEX>`). |
| `submitted_by` | `VARCHAR(100)` | NO | — | `NOT NULL` | Full name of requesting Production Manager / Admin. |
| `user_role` | `VARCHAR(100)` | NO | — | `NOT NULL` | Role title of submitter. |
| `user_id` | `VARCHAR(50)` | NO | — | `NOT NULL` | Logical reference to `users.id`. |
| `submitted_at` | `TIMESTAMPTZ` | NO | `NOW()` | `NOT NULL` | UTC submission timestamp. |
| `parameter_name` | `VARCHAR(100)` | NO | — | `NOT NULL` | Target rule metric (e.g., `Stage Wastage`, `Target Achievement Warning`). |
| `stage_or_scope` | `VARCHAR(100)` | NO | — | `NOT NULL` | Spinning stage or global scope target. |
| `previous_value` | `DOUBLE PRECISION` | NO | — | `NOT NULL` | Threshold value prior to proposal. |
| `proposed_value` | `DOUBLE PRECISION` | NO | — | `NOT NULL` | Requested replacement value. |
| `justification` | `TEXT` | NO | — | `NOT NULL` | Operational justification (e.g., cotton lot trash variation). |
| `status` | `VARCHAR(50)` | YES | `'pending'` | — | Workflow state (`pending`, `approved`, `rejected`). |
| `reviewed_by` | `VARCHAR(100)` | YES | `NULL` | — | Full name of reviewing Admin. |
| `reviewed_at` | `TIMESTAMPTZ` | YES | `NULL` | — | UTC decision timestamp. |
| `review_notes` | `TEXT` | YES | `NULL` | — | Admin approval/rejection remarks. |

---

## 8. `app_notifications` (`DBAppNotification` — 14 Columns)

| Column Name | PostgreSQL Type | Nullable | Default | Constraints / Indexes | Description |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `VARCHAR(100)` | NO | — | `PRIMARY KEY` | Notification ID (`NOTIF-...`). |
| `category` | `VARCHAR(50)` | NO | — | `NOT NULL` | Alert category (`CRITICAL_ALERT`, `THRESHOLD_APPROVAL`, etc.). |
| `severity` | `VARCHAR(20)` | NO | — | `NOT NULL` | Visual severity (`critical`, `warning`, `info`). |
| `title` | `VARCHAR(255)` | NO | — | `NOT NULL` | Notification heading shown in bell drawer and alert banner. |
| `description` | `TEXT` | NO | — | `NOT NULL` | Alert message body. |
| `related_record_id` | `VARCHAR(100)` | YES | `NULL` | — | Logical reference to exception, threshold request, or production row ID. |
| `related_module` | `VARCHAR(50)` | YES | `'exceptions'` | — | Target workspace view key (`exceptions`, `rules`, etc.). |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | `idx_notifications_read` | UTC creation timestamp. |
| `read_status` | `VARCHAR(20)` | YES | `'unread'` | `idx_notifications_read` | `'unread'` or `'read'`. |
| `recipient_role` | `VARCHAR(100)` | YES | `'Production Managers'` | — | Intended audience role label (`Admin`, `Production Managers`). |
| `acknowledged` | `BOOLEAN` | YES | `false` | — | True once formally acknowledged via `PATCH`/`PUT /api/notifications/{id}/acknowledge`. |
| `acknowledged_at` | `TIMESTAMPTZ` | YES | `NULL` | — | UTC acknowledgment timestamp. |
| `acknowledged_by` | `VARCHAR(100)` | YES | `NULL` | — | Full name of acknowledging manager/admin. |
| `metadata_json` | `TEXT` | YES | `'{}'` | — | Additional JSON metadata parsed safely by `_parse_notification_metadata()`. |

---

## 9. `system_audit_logs` (`DBAuditEvent` — 15 Columns)

| Column Name | PostgreSQL Type | Nullable | Default | Constraints / Indexes | Description |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `VARCHAR(100)` | NO | — | `PRIMARY KEY` | Immutable audit ID (`AUD-...`). |
| `timestamp` | `TIMESTAMPTZ` | NO | `NOW()` | `idx_audit_logs_timestamp` | Authoritative UTC event timestamp. |
| `user_id` | `VARCHAR(50)` | NO | — | `idx_audit_logs_user` | Logical actor ID (`users.id` or `'USR-SYS'`). |
| `user_name` | `VARCHAR(100)` | NO | — | `NOT NULL` | Full name of actor at time of event. |
| `user_role` | `VARCHAR(100)` | NO | — | `NOT NULL` | Role title of actor at time of event. |
| `category` | `VARCHAR(50)` | NO | — | `idx_audit_logs_category` | Domain category (`AUTH`, `USER_MANAGEMENT`, `FILE_UPLOAD`, `USER_OPERATION`, `THRESHOLD_CHANGE`, `EXCEPTION_WORKFLOW`, `NOTIFICATION_ACTIVITY`, `UNAUTHORIZED_ACCESS`). |
| `action` | `VARCHAR(100)` | NO | — | `NOT NULL` | Specific operation code (e.g., `USER_LOGIN`, `USER_ACCESS_GRANTED`, `RECORD_EDIT`, `KPI_BATCH_RELEASE`). |
| `details` | `TEXT` | NO | — | `NOT NULL` | Descriptive audit narrative. |
| `target_resource` | `VARCHAR(100)` | YES | `NULL` | — | Affected resource label or ID. |
| `status` | `VARCHAR(50)` | YES | `'SUCCESS'` | — | Outcome (`SUCCESS`, `FAILED`, `BLOCKED`, `WARNING`). |
| `previous_value` | `TEXT` | YES | `NULL` | — | Prior serialized value before mutation. |
| `new_value` | `TEXT` | YES | `NULL` | — | Updated serialized value after mutation. |
| `action_result` | `VARCHAR(100)` | YES | `NULL` | — | Supplementary operation outcome code. |
| `related_batch_id` | `VARCHAR(100)` | YES | `NULL` | — | Logical reference to `import_batches.id`. |
| `metadata_json` | `TEXT` | YES | `'{}'` | — | Optional serialized JSON audit payload. |

> **Database-Level Immutability Note:** Section 11 of `database/supabase_schema.sql` provides `prevent_audit_log_mutation()` and trigger `trg_prevent_mutation_system_audit_logs` (`BEFORE UPDATE OR DELETE ON system_audit_logs`). This trigger is optional defense-in-depth executed via SQL Editor; runtime FastAPI enforcement occurs unconditionally at `backend/app/api/audit.py` (`HTTP 403 AUDIT_IMMUTABILITY_ENFORCED`).
