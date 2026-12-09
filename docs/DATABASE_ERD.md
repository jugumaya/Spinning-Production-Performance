# Database Entity-Relationship Diagram (`DATABASE_ERD.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Database Engine:** Supabase PostgreSQL `15+` (Driver: `psycopg[binary]` Psycopg 3 + SQLAlchemy `2.x`)  
**Migration Baseline:** Single Consolidated Migration `alembic/versions/0001_initial_migration.py` (`down_revision = None`)  
**Schema Parity Summary:** **9 Active Tables** · **163 Columns** · **13 Indexes** · **1 CHECK Constraint** · **0 DDL Foreign Keys**

---

## 1. Visual Schema Overview (Mermaid `erDiagram`)

> **Important Schema Semantics:** All cross-table relationships shown below are **logical references coordinated by FastAPI services**, NOT PostgreSQL DDL `FOREIGN KEY` constraints. See [Section 2](#2-logical-relationships-0-ddl-foreign-keys) for rationale.  
> For the standalone vector diagram, open [`ERD.svg`](./diagrams/ERD.svg); for an editable Draw.io XML diagram, open [`DATABASE_ERD.drawio`](./DATABASE_ERD.drawio).

```mermaid
erDiagram
    users {
        varchar id PK
        varchar supabase_user_id UK
        varchar username UK
        varchar email UK
        varchar full_name
        varchar role "CHECK admin|production_manager"
        varchar role_title
        varchar department
        varchar avatar_initials
        text password_hash "Nullable under Supabase Auth"
        boolean is_active
        timestamptz created_at
        timestamptz last_login_at
    }

    threshold_rules {
        varchar id PK "Default 'default'"
        double_precision min_target_achievement_critical
        double_precision min_target_achievement_warning
        integer max_downtime_warning_mins
        integer max_downtime_critical_mins
        text stage_wastage_thresholds "JSON"
        text selected_scope_json "JSON"
        text scoped_rules_json "JSON"
        text notification_settings_json "JSON"
        boolean flag_negative_wastage
        boolean enforce_unique_shift_machine_stage
        timestamptz last_modified_at
        varchar last_modified_by
    }

    import_batches {
        varchar id PK
        varchar filename
        timestamptz upload_date
        varchar uploaded_by
        varchar uploaded_by_id "Logical -> users.id"
        varchar user_role
        integer total_rows
        integer valid_rows
        integer invalid_rows
        integer exceptions_detected
        varchar status
        varchar parent_batch_id "Logical self-ref -> import_batches.id"
        integer version
        integer correction_cycle
        boolean is_corrected_batch
        text original_columns_json
        text column_mapping_json
        boolean format_verified
        text format_verification_json
        integer warning_rows
        integer passed_rows
        boolean is_active_scope
    }

    production_records {
        varchar id PK
        varchar import_batch_id "Logical -> import_batches.id"
        integer row_index
        varchar production_order_id
        varchar log_date
        varchar stage_name
        varchar machine_id
        varchar shift_name
        double_precision output_qty_kg
        double_precision target_qty_kg
        double_precision input_qty_kg
        integer downtime_mins
        varchar batch_no
        varchar operator_name
        varchar yarn_count
        double_precision target_achievement_pct
        double_precision wastage_qty_kg
        double_precision wastage_pct
        double_precision efficiency_pct
        boolean is_valid
        text validation_errors_json
        text raw_record_json
        boolean manually_edited
        text edit_note
        boolean is_deleted
        timestamptz deleted_at
        varchar deleted_by
        text deletion_reason
    }

    validation_quarantine_log {
        varchar id PK
        varchar record_id "Logical -> production_records.id"
        varchar import_batch_id "Logical -> import_batches.id"
        integer row_index
        varchar production_order_id
        varchar machine_id
        varchar field_name
        text observed_value
        text original_value
        text corrected_value
        varchar correction_status
        varchar error_code
        text error_message
        text expected_guidance
        varchar severity
        text suggested_action
        boolean is_resolved
        varchar resolved_by
        timestamptz resolved_at
        varchar resolution_action
        timestamptz created_at
    }

    performance_exceptions {
        varchar id PK
        varchar record_id "Logical -> production_records.id"
        varchar category
        varchar severity
        varchar title
        text description
        varchar log_date
        varchar stage_name
        varchar machine_id
        varchar shift_name
        varchar production_order_id
        varchar triggering_rule
        varchar metric_name
        varchar threshold_value
        varchar actual_value
        varchar status
        timestamptz created_at
        timestamptz updated_at
        varchar assigned_to
        timestamptz resolved_at
        varchar resolved_by
        text resolution_summary
        text review_notes_json
    }

    threshold_approval_requests {
        varchar id PK
        varchar submitted_by
        varchar user_role
        varchar user_id "Logical -> users.id"
        timestamptz submitted_at
        varchar parameter_name
        varchar stage_or_scope
        double_precision previous_value
        double_precision proposed_value
        text justification
        varchar status
        varchar reviewed_by
        timestamptz reviewed_at
        text review_notes
    }

    app_notifications {
        varchar id PK
        varchar category
        varchar severity
        varchar title
        text description
        varchar related_record_id "Logical -> exceptions|requests|records"
        varchar related_module
        timestamptz created_at
        varchar read_status
        varchar recipient_role
        boolean acknowledged
        timestamptz acknowledged_at
        varchar acknowledged_by
        text metadata_json
    }

    system_audit_logs {
        varchar id PK
        timestamptz timestamp
        varchar user_id "Logical -> users.id (or USR-UNKNOWN)"
        varchar user_name
        varchar user_role
        varchar category
        varchar action
        text details
        varchar target_resource
        varchar status
        text previous_value
        text new_value
        varchar action_result
        varchar related_batch_id "Logical -> import_batches.id"
        text metadata_json
    }

    users ||--o{ import_batches : "uploaded_by_id (logical)"
    users ||--o{ threshold_approval_requests : "user_id (logical)"
    users ||--o{ system_audit_logs : "user_id (logical)"
    import_batches ||--o| import_batches : "parent_batch_id (logical)"
    import_batches ||--o{ production_records : "import_batch_id (logical)"
    import_batches ||--o{ validation_quarantine_log : "import_batch_id (logical)"
    import_batches ||--o{ system_audit_logs : "related_batch_id (logical)"
    production_records ||--o{ validation_quarantine_log : "record_id (logical)"
    production_records ||--o{ performance_exceptions : "record_id (logical)"
    performance_exceptions ||--o{ app_notifications : "related_record_id (logical)"
    threshold_approval_requests ||--o{ app_notifications : "related_record_id (logical)"
```

---

## 2. Logical Relationships (0 DDL Foreign Keys)

By design, `alembic/versions/` and `database/supabase_schema.sql` declare **zero PostgreSQL `FOREIGN KEY` constraints**. All relationships below are maintained by FastAPI domain services:

| Source Table & Column | Target Table & Column | Cardinality | Service Coordinator | Reason for Logical (Non-FK) Linkage |
| :--- | :--- | :---: | :--- | :--- |
| `import_batches.uploaded_by_id` | `users.id` | N : 1 | `data_import_service.py` | Allows pre-linked legacy or service-seeded batch records to survive independently of user lifecycle. |
| `import_batches.parent_batch_id` | `import_batches.id` | N : 1 | `data_import_service.py` | Tracks batch correction chains without blocking deletion of superseded staged batches. |
| `production_records.import_batch_id` | `import_batches.id` | N : 1 | `data_import_service.py`, `dataset_scope.py` | Supports default fallback batch identifier (`'BATCH-INITIAL-01'`) and independent batch cleanup. |
| `validation_quarantine_log.record_id` | `production_records.id` | N : 1 | `validation_workflow_service.py` | Allows cell-level quarantine entries to be written cleanly during staging/validation passes. |
| `validation_quarantine_log.import_batch_id` | `import_batches.id` | N : 1 | `validation_workflow_service.py` | Enables fast `idx_validation_batch` lookups for the Validation Lab batch filter. |
| `performance_exceptions.record_id` | `production_records.id` | N : 1 | `production_service.py`, `threshold_service.py` | Links exceptions back to the originating row; nullable for threshold-wide evaluations. |
| `threshold_approval_requests.user_id` | `users.id` | N : 1 | `threshold_service.py` | Retains historical approver/requester names even if an account is deactivated. |
| `app_notifications.related_record_id` | `performance_exceptions.id` / `threshold_approval_requests.id` / `production_records.id` | Polymorphic N : 1 | `threshold_service.py`, `production_service.py` | Single notification inbox supports alerts referencing exceptions, threshold requests, or records. |
| `system_audit_logs.user_id` | `users.id` | N : 1 | `audit_service.py`, `auth_service.py` | Audit rows remain preserved independently when user accounts change. |
| `system_audit_logs.related_batch_id` | `import_batches.id` | N : 1 | `audit_service.py`, `data_import_service.py` | Preserves immutable audit provenance even after a dataset batch is deleted via `DELETE /api/imports/{batch_id}`. |

---

## 3. Active Indexes (13) & Constraints

| Table | Index / Constraint Name | Type | Columns / Definition |
| :--- | :--- | :--- | :--- |
| `users` | `chk_users_role_allowed` | `CHECK` Constraint | `role IN ('admin', 'production_manager')` |
| `users` | `uq_users_supabase_user_id` | `UNIQUE INDEX` | `(supabase_user_id)` |
| `production_records` | `idx_prod_rec_batch` | `INDEX` | `(import_batch_id)` |
| `production_records` | `idx_prod_rec_stage_shift_date` | `INDEX` | `(stage_name, shift_name, log_date)` |
| `production_records` | `idx_prod_rec_machine` | `INDEX` | `(machine_id)` |
| `production_records` | `idx_prod_rec_validity` | `INDEX` | `(is_valid, is_deleted)` |
| `validation_quarantine_log` | `idx_validation_batch` | `INDEX` | `(import_batch_id)` |
| `performance_exceptions` | `idx_exceptions_status_sev` | `INDEX` | `(status, severity)` |
| `performance_exceptions` | `idx_exceptions_machine` | `INDEX` | `(machine_id)` |
| `performance_exceptions` | `idx_exceptions_record` | `INDEX` | `(record_id)` |
| `system_audit_logs` | `idx_audit_logs_timestamp` | `INDEX` | `(timestamp)` |
| `system_audit_logs` | `idx_audit_logs_user` | `INDEX` | `(user_id)` |
| `system_audit_logs` | `idx_audit_logs_category` | `INDEX` | `(category)` |
| `app_notifications` | `idx_notifications_read` | `INDEX` | `(read_status, created_at)` |

> **Obsolete Table Note:** `maintenance_incidents` is completely removed from SQLAlchemy models, `0001_initial_migration.py`, and `database/supabase_schema.sql`. Machine stoppage minutes are stored directly in `production_records.downtime_mins` (`0–480` mins per row).

---

## 4. Supabase PostgreSQL Engine, Pooler Safety & Migration Governance

- **Exclusive Supabase PostgreSQL Mandate (`backend/app/core/config.py`):** Enforces `postgresql+psycopg://` connections targeting **Supabase PostgreSQL 15+**. Supports `DATABASE_URL` / `SUPABASE_DB_URL`, libpq key-value strings, or discrete `DB_*` / `PG*` environment variables.
- **SSL & PgBouncer Pooler Compatibility (`backend/app/database/supabase_client.py`):**
  - Enforces `sslmode=require` on all non-localhost database hosts with `pool_pre_ping=True`, `pool_recycle=300`, `pool_size=5`, and `max_overflow=10`.
  - Automatically configures `connect_args={"prepare_threshold": None}` whenever `pooler.supabase.com` is used, preventing PgBouncer `DuplicatePreparedStatement` failures.
- **No-RLS Boundary:** PostgreSQL Row-Level Security (RLS) is intentionally not enabled because browser clients never issue direct `supabase.from(...)` PostgREST table queries; all data flows exclusively through FastAPI after JWT + PostgreSQL RBAC checks.
- **Single-Head Alembic Baseline (`alembic/versions/0001_initial_migration.py`):** Sole migration (`down_revision = None`) managing all 9 tables, 163 columns, and 13 indexes (`alembic heads` reports `0001_initial_migration (head)`).
- **Optional Defense-in-Depth Audit Trigger (`database/supabase_schema.sql`):** Section 11 defines `prevent_audit_log_mutation()` and trigger `trg_prevent_mutation_system_audit_logs` (`BEFORE UPDATE OR DELETE ON system_audit_logs`), complementing FastAPI's unconditional `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED`.
