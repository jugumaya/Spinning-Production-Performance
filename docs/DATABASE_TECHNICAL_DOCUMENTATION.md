# Database Technical Documentation (`DATABASE_TECHNICAL_DOCUMENTATION.md`)

**Project:** Spinning Production Performance Monitoring, Analysis and Exception Detection System (Euro Bangla IT – Spinning Division)  
**Database Engine:** Supabase PostgreSQL 15+ via SQLAlchemy 2.x + Psycopg 3 (`psycopg[binary]`)  
**Schema Version:** `2.4.0` (`alembic upgrade head` -> `0001_initial_migration`)  
**Verified Parity:** **10 tables**, **181 columns**, **14 indexes**, **1 role check constraint**, **1 consolidated Alembic migration (`0001_initial_migration`)**, **0 DDL Foreign Keys** (application-coordinated referential integrity).

---

## 1. Connection & Runtime Configuration

- **Driver & DSN Normalization (`backend/app/core/config.py`, `backend/app/database/supabase_client.py`):**
  - Accepts `DATABASE_URL` or `SUPABASE_DATABASE_URL` (`postgresql://...` normalized to `postgresql+psycopg://...`).
  - Defaults `sslmode=require` for remote Supabase hosts and sets `prepare_threshold=None` so Supavisor / PgBouncer transaction poolers (port `6543`) operate cleanly without prepared-statement collisions.
  - Uses `pool_pre_ping=True`, `pool_recycle=300`, and `FlexibleUTCDateTime` (`TIMESTAMPTZ` normalized to UTC).
- **Row-Level Security (RLS) Boundary:** FastAPI owns all database connections using server-side credentials and enforces JWT verification + DB RBAC before executing ORM queries; direct browser PostgREST table access is not used.

---

## 2. Consolidated Alembic Baseline (`0001_initial_migration`)

| Revision ID | File | Depends On | Summary |
| :--- | :--- | :--- | :--- |
| `0001_initial_migration` | `alembic/versions/0001_initial_migration.py` | *Base (`None`)* | Creates all 10 PostgreSQL tables (181 columns), `users.supabase_user_id` + nullable `users.password_hash`, `chk_users_role_allowed` (`admin`, `operator`, `production_manager`), `threshold_rules` scoped & notification settings columns, `app_notifications.recipient_role` default `'Production Managers'`, and all 14 analytical/auth indexes idempotently. |

- **Existing Databases Transitioning from Prior Revisions:** Databases already initialized under the legacy 5-revision chain preserve all data and stamp the consolidated baseline without table recreation via `alembic stamp 0001_initial_migration`.
- Reference SQL equivalents live in `database/supabase_schema.sql` (authoritative DDL + 14 indexes + optional audit trigger) and `database/seed_data.sql` (idempotent baseline seed rows).

---

## 3. Complete 10-Table Schema (181 Columns)

### 3.1 `users` (13 Columns) — `backend/app/models/user.py` (`DBUser`)
Stores authoritative application RBAC profiles linked 1:1 to Supabase Auth UUIDs (`sub` claim).
- `id VARCHAR(50) PRIMARY KEY`
- `supabase_user_id VARCHAR(64) UNIQUE NULL` (`uq_users_supabase_user_id`)
- `username VARCHAR(100) UNIQUE NOT NULL`
- `email VARCHAR(255) UNIQUE NOT NULL`
- `full_name VARCHAR(150) NOT NULL`
- `role VARCHAR(30) NOT NULL` (`admin | operator | production_manager`, enforced via `chk_users_role_allowed`)
- `role_title VARCHAR(150) NOT NULL`
- `department VARCHAR(150) NOT NULL`
- `avatar_initials VARCHAR(10) NOT NULL`
- `password_hash TEXT NULL` (nullable for Supabase-authenticated accounts)
- `is_active BOOLEAN DEFAULT true`
- `created_at TIMESTAMPTZ NOT NULL`
- `last_login_at TIMESTAMPTZ NULL`

### 3.2 `threshold_rules` (13 Columns) — `backend/app/models/threshold.py` (`DBConfigRule`)
Stores global defaults (`id='default'`), per-stage wastage tolerances, scoped `(stage, shift, machine)` rule overrides, and persisted notification preferences.
- `id VARCHAR(50) PRIMARY KEY DEFAULT 'default'`
- `min_target_achievement_critical DOUBLE PRECISION DEFAULT 75.0`
- `min_target_achievement_warning DOUBLE PRECISION DEFAULT 85.0`
- `max_downtime_warning_mins INTEGER DEFAULT 45`
- `max_downtime_critical_mins INTEGER DEFAULT 75`
- `stage_wastage_thresholds TEXT DEFAULT '{}'`
- `selected_scope_json TEXT DEFAULT '{}'`
- `scoped_rules_json TEXT DEFAULT '{}'`
- `notification_settings_json TEXT DEFAULT '{}'`
- `flag_negative_wastage BOOLEAN DEFAULT true`
- `enforce_unique_shift_machine_stage BOOLEAN DEFAULT true`
- `last_modified_at TIMESTAMPTZ NULL`
- `last_modified_by VARCHAR(100) NULL`

### 3.3 `import_batches` (22 Columns) — `backend/app/models/batch.py` (`DBImportBatch`)
Tracks every ERP import lifecycle (`uploaded -> validation_required -> validated` / `completed` / `failed` / `superseded`), QA Sandbox runs (`BATCH-TEST-*`), parent-child correction lineage, and the active dashboard scope flag.
- `id VARCHAR(100) PRIMARY KEY`
- `filename VARCHAR(255) NOT NULL`
- `upload_date TIMESTAMPTZ NOT NULL`
- `uploaded_by VARCHAR(100) NOT NULL`
- `uploaded_by_id VARCHAR(50) NULL`
- `user_role VARCHAR(100) NULL`
- `total_rows INTEGER DEFAULT 0`
- `valid_rows INTEGER DEFAULT 0`
- `invalid_rows INTEGER DEFAULT 0`
- `exceptions_detected INTEGER DEFAULT 0`
- `status VARCHAR(50) DEFAULT 'completed'`
- `parent_batch_id VARCHAR(100) NULL`
- `version INTEGER DEFAULT 1`
- `correction_cycle INTEGER DEFAULT 0`
- `is_corrected_batch BOOLEAN DEFAULT false`
- `original_columns_json TEXT DEFAULT '[]'`
- `column_mapping_json TEXT DEFAULT '{}'`
- `format_verified BOOLEAN DEFAULT false`
- `format_verification_json TEXT DEFAULT '{}'`
- `warning_rows INTEGER DEFAULT 0`
- `passed_rows INTEGER DEFAULT 0`
- `is_active_scope BOOLEAN DEFAULT false`

### 3.4 `production_records` (28 Columns) — `backend/app/models/production.py` (`DBProductionRecord`)
Stores validated production rows, quarantined invalid rows (`is_valid = false`), soft-deleted rows (`is_deleted = true`), and calculated row KPIs.
- `id VARCHAR(100) PRIMARY KEY`
- `import_batch_id VARCHAR(100) DEFAULT 'BATCH-INITIAL-01'`
- `row_index INTEGER NOT NULL`
- `production_order_id VARCHAR(50) NOT NULL`
- `log_date VARCHAR(20) NOT NULL`
- `stage_name VARCHAR(50) NOT NULL`
- `machine_id VARCHAR(50) NOT NULL`
- `shift_name VARCHAR(50) NOT NULL`
- `output_qty_kg DOUBLE PRECISION NOT NULL`
- `target_qty_kg DOUBLE PRECISION NOT NULL`
- `input_qty_kg DOUBLE PRECISION NOT NULL`
- `downtime_mins INTEGER DEFAULT 0`
- `batch_no VARCHAR(50) DEFAULT 'BATCH-STD'`
- `operator_name VARCHAR(100) DEFAULT 'Unassigned'`
- `yarn_count VARCHAR(50) DEFAULT '30s Ne Combed'`
- `target_achievement_pct DOUBLE PRECISION NULL`
- `wastage_qty_kg DOUBLE PRECISION NULL`
- `wastage_pct DOUBLE PRECISION NULL`
- `efficiency_pct DOUBLE PRECISION NULL`
- `is_valid BOOLEAN DEFAULT true`
- `validation_errors_json TEXT DEFAULT '[]'`
- `raw_record_json TEXT NULL`
- `manually_edited BOOLEAN DEFAULT false`
- `edit_note TEXT NULL`
- `is_deleted BOOLEAN DEFAULT false`
- `deleted_at TIMESTAMPTZ NULL`
- `deleted_by VARCHAR(100) NULL`
- `deletion_reason TEXT NULL`

### 3.5 `validation_quarantine_log` (21 Columns) — `backend/app/models/batch.py` (`DBValidationError`)
Cell-level Tier 1 & Tier 2 validation errors with original vs. remediated values and resolution tracking.
- `id VARCHAR(100) PRIMARY KEY`
- `record_id VARCHAR(100) NULL`
- `import_batch_id VARCHAR(100) NULL`
- `row_index INTEGER NOT NULL`
- `production_order_id VARCHAR(64) NULL`
- `machine_id VARCHAR(50) NULL`
- `field_name VARCHAR(64) NOT NULL`
- `observed_value TEXT NULL`, `original_value TEXT NULL`, `corrected_value TEXT NULL`
- `correction_status VARCHAR(32) DEFAULT 'pending'`
- `error_code VARCHAR(64) NOT NULL`
- `error_message TEXT NOT NULL`
- `expected_guidance TEXT NULL`
- `severity VARCHAR(32) DEFAULT 'critical'`
- `suggested_action TEXT NULL`
- `is_resolved BOOLEAN DEFAULT false`
- `resolved_by VARCHAR(128) NULL`
- `resolved_at TIMESTAMPTZ NULL`
- `resolution_action VARCHAR(64) NULL`
- `created_at TIMESTAMPTZ NOT NULL`

### 3.6 `performance_exceptions` (23 Columns) — `backend/app/models/exception.py` (`DBPerformanceException`)
Operational anomalies evaluated against active threshold rules across a 4-stage lifecycle (`New Alert | Under Investigation | Action Taken | Resolved`).
- `id VARCHAR(100) PRIMARY KEY`
- `record_id VARCHAR(100) NULL`
- `category VARCHAR(50) NOT NULL`
- `severity VARCHAR(20) NOT NULL` (`warning | critical`)
- `title VARCHAR(200) NOT NULL`, `description TEXT NOT NULL`
- `log_date VARCHAR(20) NOT NULL`, `stage_name VARCHAR(50) NOT NULL`, `machine_id VARCHAR(50) NOT NULL`, `shift_name VARCHAR(50) NOT NULL`, `production_order_id VARCHAR(50) NOT NULL`
- `triggering_rule VARCHAR(50) NOT NULL`, `metric_name VARCHAR(50) NOT NULL`, `threshold_value VARCHAR(50) NOT NULL`, `actual_value VARCHAR(50) NOT NULL`
- `status VARCHAR(50) DEFAULT 'New Alert'`
- `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`
- `assigned_to VARCHAR(100) NULL`, `resolved_at TIMESTAMPTZ NULL`, `resolved_by VARCHAR(100) NULL`, `resolution_summary TEXT NULL`, `review_notes_json TEXT DEFAULT '[]'`

### 3.7 `threshold_approval_requests` (14 Columns) — `backend/app/models/threshold.py` (`DBThresholdApprovalRequest`)
Production-Manager-submitted threshold calibration proposals awaiting Admin review.
- `id VARCHAR(100) PRIMARY KEY`
- `submitted_by VARCHAR(100) NOT NULL`, `user_role VARCHAR(100) NOT NULL`, `user_id VARCHAR(50) NOT NULL`, `submitted_at TIMESTAMPTZ NOT NULL`
- `parameter_name VARCHAR(100) NOT NULL`, `stage_or_scope VARCHAR(100) NOT NULL`
- `previous_value DOUBLE PRECISION NOT NULL`, `proposed_value DOUBLE PRECISION NOT NULL`, `justification TEXT NOT NULL`
- `status VARCHAR(50) DEFAULT 'pending'` (`pending | approved | rejected`)
- `reviewed_by VARCHAR(100) NULL`, `reviewed_at TIMESTAMPTZ NULL`, `review_notes TEXT NULL`

### 3.8 `maintenance_incidents` (17 Columns) — `backend/app/models/maintenance.py` (`DBMaintenanceIncident`)
Machine stoppage & preventive maintenance logs powering MTTR telemetry (`Open | In Progress | Scheduled | Resolved`).
- `id VARCHAR(100) PRIMARY KEY`
- `machine_id VARCHAR(50) NOT NULL`, `stage_name VARCHAR(50) NOT NULL`, `shift_name VARCHAR(50) NOT NULL`, `log_date VARCHAR(20) NOT NULL`
- `duration_mins INTEGER DEFAULT 0`, `downtime_type VARCHAR(50) DEFAULT 'unscheduled'`
- `reason_code VARCHAR(50) NOT NULL`, `reason_category VARCHAR(100) NOT NULL`
- `description TEXT NOT NULL`, `corrective_action TEXT DEFAULT ''`, `technician_name VARCHAR(100) DEFAULT 'TBD'`
- `status VARCHAR(50) DEFAULT 'Resolved'`, `production_order_id VARCHAR(50) DEFAULT ''`, `estimated_output_loss_kg DOUBLE PRECISION DEFAULT 0.0`
- `created_at TIMESTAMPTZ NOT NULL`, `resolved_at TIMESTAMPTZ NULL`

### 3.9 `app_notifications` (14 Columns) — `backend/app/models/notification.py` (`DBAppNotification`)
In-app operational alerts, unread counters, and floor acknowledgment tracking.
- `id VARCHAR(100) PRIMARY KEY`
- `category VARCHAR(50) NOT NULL`, `severity VARCHAR(20) NOT NULL`, `title VARCHAR(255) NOT NULL`, `description TEXT NOT NULL`
- `related_record_id VARCHAR(100) NULL`, `related_module VARCHAR(50) DEFAULT 'exceptions'`, `created_at TIMESTAMPTZ NOT NULL`
- `read_status VARCHAR(20) DEFAULT 'unread'`, `recipient_role VARCHAR(100) DEFAULT 'Production Managers'`
- `acknowledged BOOLEAN DEFAULT false`, `acknowledged_at TIMESTAMPTZ NULL`, `acknowledged_by VARCHAR(100) NULL`, `metadata_json TEXT DEFAULT '{}'`

### 3.10 `system_audit_logs` (16 Columns) — `backend/app/models/audit.py` (`DBAuditEvent`)
Append-only security and operational audit trail protected by FastAPI HTTP `403` routes and optional PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`trg_prevent_mutation_system_audit_logs`).
- `id VARCHAR(100) PRIMARY KEY`, `timestamp TIMESTAMPTZ NOT NULL`
- `user_id VARCHAR(50) NOT NULL`, `user_name VARCHAR(100) NOT NULL`, `user_role VARCHAR(100) NOT NULL`
- `category VARCHAR(50) NOT NULL`, `action VARCHAR(100) NOT NULL`, `details TEXT NOT NULL`, `target_resource VARCHAR(100) NULL`
- `status VARCHAR(50) DEFAULT 'SUCCESS'`, `previous_value TEXT NULL`, `new_value TEXT NULL`, `action_result VARCHAR(100) NULL`
- `related_batch_id VARCHAR(100) NULL`, `ip_address VARCHAR(50) DEFAULT '127.0.0.1'`, `metadata_json TEXT DEFAULT '{}'`

---

## 4. Analytical Indexes (14 Total)

| Index Name | Table | Columns |
| :--- | :--- | :--- |
| `uq_users_supabase_user_id` (Unique) | `users` | `(supabase_user_id)` |
| `idx_prod_rec_batch` | `production_records` | `(import_batch_id)` |
| `idx_prod_rec_stage_shift_date` | `production_records` | `(stage_name, shift_name, log_date)` |
| `idx_prod_rec_machine` | `production_records` | `(machine_id)` |
| `idx_prod_rec_validity` | `production_records` | `(is_valid, is_deleted)` |
| `idx_validation_batch` | `validation_quarantine_log` | `(import_batch_id)` |
| `idx_exceptions_status_sev` | `performance_exceptions` | `(status, severity)` |
| `idx_exceptions_machine` | `performance_exceptions` | `(machine_id)` |
| `idx_exceptions_record` | `performance_exceptions` | `(record_id)` |
| `idx_audit_logs_timestamp` | `system_audit_logs` | `(timestamp)` |
| `idx_audit_logs_user` | `system_audit_logs` | `(user_id)` |
| `idx_audit_logs_category` | `system_audit_logs` | `(category)` |
| `idx_maintenance_machine_date` | `maintenance_incidents` | `(machine_id, log_date)` |
| `idx_notifications_read` | `app_notifications` | `(read_status, created_at)` |

