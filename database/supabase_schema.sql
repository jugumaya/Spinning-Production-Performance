-- ============================================================================
-- EuroBangla IT - Spinning Production Performance Monitoring & Exception Detection
-- Authoritative Supabase PostgreSQL 15+ Reference DDL Schema
-- Version: 2.4.0 (Aligned 1:1 with backend/app/models/ &
--          alembic/versions/0001_initial_migration.py)
--
-- Note: In runtime deployments, schema creation & upgrades are managed via:
--   alembic upgrade head
-- This SQL reference file matches the exact 10 tables and 14 indexes created
-- by Alembic, plus an optional database-level audit immutability trigger.
-- ============================================================================

-- ============================================================================
-- 1. USERS & RBAC PROFILES (LINKED TO SUPABASE AUTH UUID)
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(50) PRIMARY KEY,
    supabase_user_id VARCHAR(64) UNIQUE,
    username VARCHAR(100) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    role VARCHAR(30) NOT NULL,
    role_title VARCHAR(150) NOT NULL,
    department VARCHAR(150) NOT NULL,
    avatar_initials VARCHAR(10) NOT NULL,
    password_hash TEXT,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ,
    CONSTRAINT chk_users_role_allowed CHECK (role IN ('admin', 'operator', 'production_manager'))
);

-- ============================================================================
-- 2. CONFIGURABLE THRESHOLD RULES & NOTIFICATION SETTINGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS threshold_rules (
    id VARCHAR(50) PRIMARY KEY DEFAULT 'default',
    min_target_achievement_critical DOUBLE PRECISION DEFAULT 75.0,
    min_target_achievement_warning DOUBLE PRECISION DEFAULT 85.0,
    max_downtime_warning_mins INTEGER DEFAULT 45,
    max_downtime_critical_mins INTEGER DEFAULT 75,
    stage_wastage_thresholds TEXT DEFAULT '{}',
    selected_scope_json TEXT DEFAULT '{}',
    scoped_rules_json TEXT DEFAULT '{}',
    notification_settings_json TEXT DEFAULT '{}',
    flag_negative_wastage BOOLEAN DEFAULT true,
    enforce_unique_shift_machine_stage BOOLEAN DEFAULT true,
    last_modified_at TIMESTAMPTZ,
    last_modified_by VARCHAR(100)
);

-- ============================================================================
-- 3. ERP IMPORT BATCH PROVENANCE & ACTIVE DATASET SCOPE
-- ============================================================================

CREATE TABLE IF NOT EXISTS import_batches (
    id VARCHAR(100) PRIMARY KEY,
    filename VARCHAR(255) NOT NULL,
    upload_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    uploaded_by VARCHAR(100) NOT NULL,
    uploaded_by_id VARCHAR(50),
    user_role VARCHAR(100),
    total_rows INTEGER DEFAULT 0,
    valid_rows INTEGER DEFAULT 0,
    invalid_rows INTEGER DEFAULT 0,
    exceptions_detected INTEGER DEFAULT 0,
    status VARCHAR(50) DEFAULT 'completed',
    parent_batch_id VARCHAR(100),
    version INTEGER DEFAULT 1,
    correction_cycle INTEGER DEFAULT 0,
    is_corrected_batch BOOLEAN DEFAULT false,
    original_columns_json TEXT DEFAULT '[]',
    column_mapping_json TEXT DEFAULT '{}',
    format_verified BOOLEAN DEFAULT false,
    format_verification_json TEXT DEFAULT '{}',
    warning_rows INTEGER DEFAULT 0,
    passed_rows INTEGER DEFAULT 0,
    is_active_scope BOOLEAN DEFAULT false
);

-- ============================================================================
-- 4. PRODUCTION RECORDS (VALIDATED + QUARANTINED + SOFT-DELETED)
-- ============================================================================

CREATE TABLE IF NOT EXISTS production_records (
    id VARCHAR(100) PRIMARY KEY,
    import_batch_id VARCHAR(100) DEFAULT 'BATCH-INITIAL-01',
    row_index INTEGER NOT NULL,
    production_order_id VARCHAR(50) NOT NULL,
    log_date VARCHAR(20) NOT NULL,
    stage_name VARCHAR(50) NOT NULL,
    machine_id VARCHAR(50) NOT NULL,
    shift_name VARCHAR(50) NOT NULL,
    output_qty_kg DOUBLE PRECISION NOT NULL,
    target_qty_kg DOUBLE PRECISION NOT NULL,
    input_qty_kg DOUBLE PRECISION NOT NULL,
    downtime_mins INTEGER DEFAULT 0,
    batch_no VARCHAR(50) DEFAULT 'BATCH-STD',
    operator_name VARCHAR(100) DEFAULT 'Unassigned',
    yarn_count VARCHAR(50) DEFAULT '30s Ne Combed',
    target_achievement_pct DOUBLE PRECISION,
    wastage_qty_kg DOUBLE PRECISION,
    wastage_pct DOUBLE PRECISION,
    efficiency_pct DOUBLE PRECISION,
    is_valid BOOLEAN DEFAULT true,
    validation_errors_json TEXT DEFAULT '[]',
    raw_record_json TEXT,
    manually_edited BOOLEAN DEFAULT false,
    edit_note TEXT,
    is_deleted BOOLEAN DEFAULT false,
    deleted_at TIMESTAMPTZ,
    deleted_by VARCHAR(100),
    deletion_reason TEXT
);

-- ============================================================================
-- 5. VALIDATION QUARANTINE LOG (CELL-LEVEL REMEDIATION TRACKING)
-- ============================================================================

CREATE TABLE IF NOT EXISTS validation_quarantine_log (
    id VARCHAR(100) PRIMARY KEY,
    record_id VARCHAR(100),
    import_batch_id VARCHAR(100),
    row_index INTEGER NOT NULL,
    production_order_id VARCHAR(64),
    machine_id VARCHAR(50),
    field_name VARCHAR(64) NOT NULL,
    observed_value TEXT,
    original_value TEXT,
    corrected_value TEXT,
    correction_status VARCHAR(32) DEFAULT 'pending',
    error_code VARCHAR(64) NOT NULL,
    error_message TEXT NOT NULL,
    expected_guidance TEXT,
    severity VARCHAR(32) DEFAULT 'critical',
    suggested_action TEXT,
    is_resolved BOOLEAN DEFAULT false,
    resolved_by VARCHAR(128),
    resolved_at TIMESTAMPTZ,
    resolution_action VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 6. PERFORMANCE EXCEPTIONS (5 CATEGORIES & 4-STAGE TRIAGE LIFECYCLE)
-- ============================================================================

CREATE TABLE IF NOT EXISTS performance_exceptions (
    id VARCHAR(100) PRIMARY KEY,
    record_id VARCHAR(100),
    category VARCHAR(50) NOT NULL,
    severity VARCHAR(20) NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    log_date VARCHAR(20) NOT NULL,
    stage_name VARCHAR(50) NOT NULL,
    machine_id VARCHAR(50) NOT NULL,
    shift_name VARCHAR(50) NOT NULL,
    production_order_id VARCHAR(50) NOT NULL,
    triggering_rule VARCHAR(50) NOT NULL,
    metric_name VARCHAR(50) NOT NULL,
    threshold_value VARCHAR(50) NOT NULL,
    actual_value VARCHAR(50) NOT NULL,
    status VARCHAR(50) DEFAULT 'New Alert',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    assigned_to VARCHAR(100),
    resolved_at TIMESTAMPTZ,
    resolved_by VARCHAR(100),
    resolution_summary TEXT,
    review_notes_json TEXT DEFAULT '[]'
);

-- ============================================================================
-- 7. THRESHOLD APPROVAL REQUESTS (PRODUCTION MANAGER -> ADMIN GOVERNANCE)
-- ============================================================================

CREATE TABLE IF NOT EXISTS threshold_approval_requests (
    id VARCHAR(100) PRIMARY KEY,
    submitted_by VARCHAR(100) NOT NULL,
    user_role VARCHAR(100) NOT NULL,
    user_id VARCHAR(50) NOT NULL,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    parameter_name VARCHAR(100) NOT NULL,
    stage_or_scope VARCHAR(100) NOT NULL,
    previous_value DOUBLE PRECISION NOT NULL,
    proposed_value DOUBLE PRECISION NOT NULL,
    justification TEXT NOT NULL,
    status VARCHAR(50) DEFAULT 'pending',
    reviewed_by VARCHAR(100),
    reviewed_at TIMESTAMPTZ,
    review_notes TEXT
);

-- ============================================================================
-- 8. MACHINE MAINTENANCE & DOWNTIME INCIDENTS (MTTR ENGINE)
-- ============================================================================

CREATE TABLE IF NOT EXISTS maintenance_incidents (
    id VARCHAR(100) PRIMARY KEY,
    machine_id VARCHAR(50) NOT NULL,
    stage_name VARCHAR(50) NOT NULL,
    shift_name VARCHAR(50) NOT NULL,
    log_date VARCHAR(20) NOT NULL,
    duration_mins INTEGER DEFAULT 0,
    downtime_type VARCHAR(50) DEFAULT 'unscheduled',
    reason_code VARCHAR(50) NOT NULL,
    reason_category VARCHAR(100) NOT NULL,
    description TEXT NOT NULL,
    corrective_action TEXT DEFAULT '',
    technician_name VARCHAR(100) DEFAULT 'TBD',
    status VARCHAR(50) DEFAULT 'Resolved',
    production_order_id VARCHAR(50) DEFAULT '',
    estimated_output_loss_kg DOUBLE PRECISION DEFAULT 0.0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

-- ============================================================================
-- 9. IN-APP NOTIFICATIONS & ACKNOWLEDGMENTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS app_notifications (
    id VARCHAR(100) PRIMARY KEY,
    category VARCHAR(50) NOT NULL,
    severity VARCHAR(20) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    related_record_id VARCHAR(100),
    related_module VARCHAR(50) DEFAULT 'exceptions',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_status VARCHAR(20) DEFAULT 'unread',
    recipient_role VARCHAR(100) DEFAULT 'Production Managers',
    acknowledged BOOLEAN DEFAULT false,
    acknowledged_at TIMESTAMPTZ,
    acknowledged_by VARCHAR(100),
    metadata_json TEXT DEFAULT '{}'
);

-- ============================================================================
-- 10. SYSTEM AUDIT LOGS (APPEND-ONLY LEDGER)
-- ============================================================================

CREATE TABLE IF NOT EXISTS system_audit_logs (
    id VARCHAR(100) PRIMARY KEY,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    user_id VARCHAR(50) NOT NULL,
    user_name VARCHAR(100) NOT NULL,
    user_role VARCHAR(100) NOT NULL,
    category VARCHAR(50) NOT NULL,
    action VARCHAR(100) NOT NULL,
    details TEXT NOT NULL,
    target_resource VARCHAR(100),
    status VARCHAR(50) DEFAULT 'SUCCESS',
    previous_value TEXT,
    new_value TEXT,
    action_result VARCHAR(100),
    related_batch_id VARCHAR(100),
    ip_address VARCHAR(50) DEFAULT '127.0.0.1',
    metadata_json TEXT DEFAULT '{}'
);

-- ============================================================================
-- 11. ANALYTICAL INDEXES (MATCHING ALEMBIC 0001_initial_migration)
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_supabase_user_id ON users (supabase_user_id);
CREATE INDEX IF NOT EXISTS idx_prod_rec_batch ON production_records (import_batch_id);
CREATE INDEX IF NOT EXISTS idx_prod_rec_stage_shift_date ON production_records (stage_name, shift_name, log_date);
CREATE INDEX IF NOT EXISTS idx_prod_rec_machine ON production_records (machine_id);
CREATE INDEX IF NOT EXISTS idx_prod_rec_validity ON production_records (is_valid, is_deleted);
CREATE INDEX IF NOT EXISTS idx_validation_batch ON validation_quarantine_log (import_batch_id);
CREATE INDEX IF NOT EXISTS idx_exceptions_status_sev ON performance_exceptions (status, severity);
CREATE INDEX IF NOT EXISTS idx_exceptions_machine ON performance_exceptions (machine_id);
CREATE INDEX IF NOT EXISTS idx_exceptions_record ON performance_exceptions (record_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON system_audit_logs (timestamp);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON system_audit_logs (user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_category ON system_audit_logs (category);
CREATE INDEX IF NOT EXISTS idx_maintenance_machine_date ON maintenance_incidents (machine_id, log_date);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON app_notifications (read_status, created_at);

-- ============================================================================
-- 12. OPTIONAL DATABASE-LEVEL AUDIT IMMUTABILITY TRIGGER (DEFENSE IN DEPTH)
-- Note: FastAPI already blocks PUT/PATCH/DELETE on /api/audit-events/{id}
-- with HTTP 403. Run this optional trigger in Supabase SQL Editor if you also
-- want PostgreSQL itself to block manual UPDATE/DELETE on system_audit_logs.
-- ============================================================================

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'HTTP 403 AUDIT_IMMUTABILITY_ENFORCED: Audit records are permanently immutable and cannot be updated or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_mutation_system_audit_logs ON system_audit_logs;
CREATE TRIGGER trg_prevent_mutation_system_audit_logs
BEFORE UPDATE OR DELETE ON system_audit_logs
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_log_mutation();
-- 1. Check Alembic version and all public tables (expect 10 app tables + alembic_version)
SELECT version_num FROM alembic_version;

SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;

-- 2. Inspect column counts, types, nullability, and SQL defaults
SELECT table_name, column_name, data_type, character_maximum_length, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name <> 'alembic_version'
ORDER BY table_name, ordinal_position;

-- 3. Check constraints (verify chk_users_role_allowed and unique constraints)
SELECT conrelid::regclass AS table_name, conname, contype, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid::regclass::text IN (
    'users','threshold_rules','import_batches','production_records',
    'validation_quarantine_log','performance_exceptions','threshold_approval_requests',
    'maintenance_incidents','app_notifications','system_audit_logs'
)
ORDER BY table_name, conname;

-- 4. Check all indexes (verify the 14 expected analytical & auth indexes)
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

-- 5. Check optional audit immutability trigger
SELECT trigger_name, event_manipulation, action_statement
FROM information_schema.triggers
WHERE event_object_table = 'system_audit_logs';

-- Step 1: Verify zero invalid roles first (read-only)
SELECT DISTINCT role FROM users WHERE role IS NULL OR role NOT IN ('admin', 'operator', 'production_manager');

-- Step 2: Run only if Step 1 returns 0 rows
ALTER TABLE users
ADD CONSTRAINT chk_users_role_allowed
CHECK (role IN ('admin', 'operator', 'production_manager'));