-- ============================================================================
-- EuroBangla IT - Spinning Production Performance Monitoring & Exception Detection
-- Clean Baseline SQL Seed (Configuration + RBAC Profiles + Audit Init Marker)
-- Database: Supabase PostgreSQL 15+ (aligned with active 10-table Alembic schema)
-- Note: Operational production tables intentionally start empty until CSV/Excel import.
-- ============================================================================

-- 1. Default Factory Threshold Rules & Notification Settings ('default')
INSERT INTO threshold_rules (
    id,
    min_target_achievement_critical,
    min_target_achievement_warning,
    max_downtime_warning_mins,
    max_downtime_critical_mins,
    stage_wastage_thresholds,
    selected_scope_json,
    scoped_rules_json,
    notification_settings_json,
    flag_negative_wastage,
    enforce_unique_shift_machine_stage,
    last_modified_at,
    last_modified_by
) VALUES (
    'default',
    75.0,
    85.0,
    45,
    75,
    '{"Blow Room":{"warning_pct":4.5,"critical_pct":6.5},"Carding":{"warning_pct":5.5,"critical_pct":7.5},"Drawing":{"warning_pct":1.2,"critical_pct":2.0},"Simplex":{"warning_pct":1.2,"critical_pct":2.0},"Ring Spinning":{"warning_pct":2.5,"critical_pct":4.0},"Winding":{"warning_pct":2.0,"critical_pct":3.5}}',
    '{"stage_name":"Ring Spinning","shifts":["Shift A","Shift B","Shift C"],"machines":[]}',
    '{}',
    '{"in_app_critical_alerts":true,"in_app_warning_alerts":true,"notify_admins_threshold_requests":true,"notify_managers_approval_status":true,"sound_alert_enabled":true}',
    true,
    true,
    NOW(),
    'System Initializer'
) ON CONFLICT (id) DO NOTHING;

-- 2. Authorized Internal RBAC Accounts (linked by email/UUID on Supabase login)
INSERT INTO users (
    id,
    username,
    email,
    full_name,
    role,
    role_title,
    department,
    avatar_initials,
    password_hash,
    is_active,
    created_at
) VALUES
    ('USR-QA-01', 'disha.qa', 'jugumayasahadisha@gmail.com', 'Jugumaya Saha Disha', 'production_manager', 'Production Manager (Lead QA & Spinning Operations)', 'Quality Assurance & Spinning Operations', 'JD', NULL, true, NOW()),
    ('USR-GM-02', 'tariqul.gm', 'tariqul.islam@eurobangla-it.com', 'Engr. Tariqul Islam', 'admin', 'Admin (Plant Operations Administrator)', 'Executive Plant Administration', 'TI', NULL, true, NOW()),
    ('USR-SUP-03', 'rashidul.sup', 'rashidul.hasan@eurobangla-it.com', 'Rashidul Hasan', 'production_manager', 'Production Manager (Ring Spinning Floor - Shift B)', 'Ring Spinning Floor - Shift B (Evening Shift)', 'RH', NULL, true, NOW()),
    ('USR-OP-04', 'karim.op', 'karim.uddin@eurobangla-it.com', 'Karim Uddin', 'operator', 'Operator (Spinning Frame Mill Operator)', 'Ring Frame Bank #3', 'KU', NULL, true, NOW())
ON CONFLICT (id) DO NOTHING;

-- 3. Initial System Audit Marker in system_audit_logs
INSERT INTO system_audit_logs (
    id,
    timestamp,
    user_id,
    user_name,
    user_role,
    category,
    action,
    details,
    target_resource,
    status,
    ip_address,
    metadata_json
) VALUES (
    'AUD-INIT-001',
    NOW(),
    'USR-SYS',
    'System Database Engine',
    'Core Service',
    'AUTH',
    'INITIALIZE_PERSISTENCE',
    'PostgreSQL persistent storage initialized with clean baseline configuration and RBAC profiles.',
    'Relational Database',
    'SUCCESS',
    '127.0.0.1',
    '{}'
) ON CONFLICT (id) DO NOTHING;


