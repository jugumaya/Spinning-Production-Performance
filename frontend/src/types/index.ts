/**
 * Shared TypeScript domain contracts for spinning production records, Two-Tier validation
 * errors, KPI aggregates, threshold rules, performance exceptions, notifications, and RBAC sessions.
 */
// ---------------- PRODUCTION LOG & KPI RECORD TYPES ----------------

// Canonical six-stage cotton spinning sequence enforced across validation and KPI charts
export type SpinningStage = 
  | 'Blow Room'
  | 'Carding'
  | 'Drawing'
  | 'Simplex'
  | 'Ring Spinning'
  | 'Winding';

// Three 8-hour factory shifts per production day
export type ShiftName = 'Shift A' | 'Shift B' | 'Shift C';

// Raw spreadsheet/ERP row prior to Two-Tier validation and numeric coercion
export interface RawProductionRecord {
  production_order_id: string;
  log_date: string;
  stage_name: string;
  machine_id: string;
  shift_name: string;
  output_qty_kg: number | string | null;
  target_qty_kg: number | string | null;
  input_qty_kg: number | string | null;
  downtime_mins?: number | string | null;
  batch_no?: string | null;
  operator_name?: string | null;
  yarn_count?: string | null; // e.g. "30s Ne Combed", "40s Ne Carded"
  manually_edited?: boolean;
  edit_note?: string | null;
}

// Validated production record enriched with computed KPIs and soft-delete flags
export interface ProductionRecord {
  id: string;
  import_batch_id?: string | null;
  row_index: number;
  production_order_id: string;
  log_date: string;
  stage_name: SpinningStage | string;
  machine_id: string;
  shift_name: ShiftName | string;
  output_qty_kg: number;
  target_qty_kg: number;
  input_qty_kg: number;
  downtime_mins: number;
  batch_no: string;
  operator_name: string;
  yarn_count: string;
  // Calculated KPIs
  target_achievement_pct: number | null; // (actual / target) * 100
  wastage_qty_kg: number | null; // input - output
  wastage_pct: number | null; // ((input - output) / input) * 100
  spinning_yield_pct?: number | null;
  efficiency_pct: number | null;
  // Validation status
  is_valid: boolean;
  kpi_eligible?: boolean;
  validation_errors: ValidationError[];
  raw_record?: RawProductionRecord;
  manually_edited?: boolean;
  edit_note?: string;
  is_deleted?: boolean;
  deleted_at?: string | null;
  deleted_by?: string | null;
  deletion_reason?: string | null;
}

// ---------------- TWO-TIER VALIDATION & FORMAT VERIFICATION TYPES ----------------

// Machine-readable error codes emitted by Tier-1/Tier-2 validation checks
export type ValidationErrorCode = 
  | 'MISSING_FIELD'
  | 'INVALID_TYPE'
  | 'NEGATIVE_QTY'
  | 'INVALID_TARGET'
  | 'DUPLICATE_RECORD'
  | 'INCONSISTENT_WASTAGE'
  | 'INVALID_DATE'
  | 'INVALID_CATEGORY'
  | 'OUT_OF_RANGE';

// Remediation lifecycle state tracked per quarantined validation fault
export type CorrectionStatus =
  | 'pending'
  | 'manually_edited'
  | 'deleted'
  | 'warning'
  | 'warning_verified'
  | 'resolved';

// Single field-level validation issue or warning surfaced in Validation Lab
export interface ValidationError {
  id?: string;
  row_index: number;
  row_number?: number;
  field: string;
  column_name?: string;
  code: ValidationErrorCode;
  error_type?: ValidationErrorCode;
  rule_name?: string;
  message: string;
  error_description?: string;
  severity: 'critical' | 'warning';
  original_value?: string | null;
  invalid_value?: string | null;
  corrected_value?: string | null;
  correction_status?: CorrectionStatus;
  expected_guidance?: string | null;
  record_id?: string;
  import_batch_id?: string | null;
  batch_status?: string | null;
  filename?: string | null;
  production_order_id?: string | null;
  log_date?: string | null;
  stage_name?: string | null;
  machine_id?: string | null;
  shift_name?: string | null;
  is_resolved?: boolean;
  resolved?: boolean;
}

// Structural spreadsheet diagnostic report returned by /api/upload-file/stage
export interface ERPFormatReport {
  is_erp_format_match: boolean;
  total_columns: number;
  expected_columns: string[];
  found_columns: string[];
  canonical_columns?: string[];
  matched_columns: string[];
  missing_columns: string[];
  unexpected_columns: string[];
  duplicate_columns: string[];
  column_order_matches?: boolean;
  column_name_mismatches: Array<{
    provided: string;
    expected: string;
  }>;
  sheet_structure: {
    is_valid: boolean;
    kind: string;
    sheet_count: number;
    sheet_names: string[];
    data_sheet_name?: string | null;
  };
  structure_issues: string[];
}

// Staged file payload passed from Data Import preview into Validation Lab
export interface StagedImportPayload {
  staged_batch_id: string;
  filename: string;
  file_size_bytes: number;
  total_rows: number;
  found_columns: string[];
  preview_rows: Record<string, any>[];
  records: RawProductionRecord[];
  format_report: ERPFormatReport;
  append: boolean;
}

// ---------------- PERFORMANCE EXCEPTION & WORKFLOW TYPES ----------------

export type ExceptionCategory = 
  | 'DATA_QUALITY'
  | 'PERFORMANCE_ACHIEVEMENT'
  | 'EXCESSIVE_WASTAGE'
  | 'HIGH_DOWNTIME'
  | 'NEGATIVE_WASTAGE';

export type ExceptionSeverity = 'critical' | 'warning' | 'info';

export type ExceptionStatus = 
  | 'New Alert'
  | 'Under Investigation'
  | 'Action Taken'
  | 'Resolved';

export interface ExceptionReviewNote {
  id: string;
  author: string;
  role: string;
  timestamp: string;
  note: string;
  status_transition?: ExceptionStatus;
}

export interface PerformanceException {
  id: string;
  record_id?: string;
  category: ExceptionCategory;
  severity: ExceptionSeverity;
  title: string;
  description: string;
  log_date: string;
  stage_name: string;
  machine_id: string;
  shift_name: string;
  production_order_id: string;
  triggering_rule: string;
  metric_name: string;
  threshold_value: number | string;
  actual_value: number | string;
  status: ExceptionStatus;
  created_at: string;
  updated_at: string;
  assigned_to?: string;
  resolved_at?: string;
  resolved_by?: string;
  resolution_summary?: string;
  review_notes: ExceptionReviewNote[];
}

// ---------------- THRESHOLD RULES & GOVERNANCE TYPES ----------------

// Stage-specific fiber wastage warning and critical percentage thresholds
export interface StageWastageThreshold {
  warning_pct: number;
  critical_pct: number;
}

// Machine+shift+stage override profile stored inside ConfigurableRules.scoped_rules
export interface ScopedThresholdRule {
  stage_name: string;
  shift_name: string;
  machine_id: string;
  min_target_achievement_warning: number;
  min_target_achievement_critical: number;
  wastage_warning_pct: number;
  wastage_critical_pct: number;
  max_downtime_warning_mins: number;
  max_downtime_critical_mins: number;
  updated_at?: string;
  updated_by?: string;
}

// Active plant threshold rules plus scoped override configuration
export interface ConfigurableRules {
  min_target_achievement_critical: number; // e.g., 75%
  min_target_achievement_warning: number; // e.g., 85%
  max_downtime_warning_mins: number; // e.g., 45
  max_downtime_critical_mins: number; // e.g., 75
  stage_wastage_thresholds: Record<string, StageWastageThreshold>;
  selected_stage?: SpinningStage | string;
  selected_stages?: (SpinningStage | string)[];
  selected_shifts?: (ShiftName | string)[];
  selected_machines?: string[];
  scoped_rules?: Record<string, ScopedThresholdRule>;
  apply_scope_only?: boolean;
  reset_to_defaults?: boolean;
  remove_scope_keys?: string[];
  remove_only?: boolean;
  flag_negative_wastage: boolean;
  enforce_unique_shift_machine_stage: boolean;
  last_modified_at?: string;
  last_modified_by?: string;
}

// ---------------- IMPORT BATCH LIFECYCLE & KPI AGGREGATE TYPES ----------------

// Metadata and validation gate status for a single uploaded ERP dataset batch
export interface ImportBatch {
  id: string;
  filename: string;
  upload_date: string;
  uploaded_by: string;
  uploaded_by_id?: string;
  user_role?: string;
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  warning_rows?: number;
  passed_rows?: number;
  total_errors?: number;
  critical_errors_count?: number;
  warning_errors_count?: number;
  deleted_rows?: number;
  exceptions_detected: number;
  status:
    | 'uploaded'
    | 'validation_required'
    | 'partially_validated'
    | 'validated'
    | 'completed'
    | 'completed_with_warnings'
    | 'superseded'
    | 'failed';
  status_label?: string;
  eligible_for_kpi?: boolean;
  original_file_preserved?: boolean;
  parent_batch_id?: string | null;
  version?: number;
  correction_cycle?: number;
  original_filename?: string;
  is_corrected_batch?: boolean;
  original_columns?: string[];
  column_mapping?: Record<string, string>;
  format_verified?: boolean;
  is_active_scope?: boolean;
}

// Revalidation summary returned after editing or soft-deleting quarantined rows
export interface BatchRevalidationResult {
  success: boolean;
  batch_id?: string | null;
  resolved_errors: number;
  remaining_errors: number;
  critical_errors_count?: number;
  warning_errors_count?: number;
  warning_rows?: number;
  passed_rows?: number;
  newly_detected_errors: number;
  valid_records: number;
  invalid_records: number;
  deleted_records?: number;
  batch_status: string;
  eligible_for_kpi: boolean;
}

export interface ERPExportFieldSpec {
  field: string;
  required: boolean;
  format: string;
  description: string;
}

// Plant-wide ratio-of-sums KPI aggregates returned by /api/summary
export interface KPIAggregates {
  total_output_kg: number;
  total_target_kg: number;
  average_achievement_pct: number;
  total_input_kg: number;
  net_wastage_kg: number;
  average_wastage_pct: number;
  spinning_yield_pct?: number;
  unique_machines_count?: number;
  total_downtime_mins: number;
  total_records: number;
  valid_records_count: number;
  invalid_records_count: number;
  active_exceptions_count: number;
  critical_exceptions_count: number;
  total_exceptions_count?: number;
  total_critical_count?: number;
  total_warning_count?: number;
  active_critical_count?: number;
  active_warning_count?: number;
  resolved_exceptions_count?: number;
}

export type MachinePerformanceStatus = 'Critical' | 'Warning' | 'Nominal';

export interface MachinePerformanceEvaluation {
  status: MachinePerformanceStatus;
  reasons: string[];
  activeCriticalCount: number;
  activeWarningCount: number;
}

// ---------------- IN-APP NOTIFICATIONS & APPROVAL REQUEST TYPES ----------------

export type NotificationCategory = 'PRODUCTION_EXCEPTION' | 'THRESHOLD_APPROVAL';
export type NotificationSeverity = 'critical' | 'warning' | 'info';
export type NotificationReadStatus = 'unread' | 'read';

export interface AppNotification {
  id: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  description: string;
  related_record_id: string; // e.g. "EX-WST-CRIT-1" or "REQ-THR-001"
  related_module: 'exceptions' | 'rules' | 'dashboard';
  created_at: string;
  read_status: NotificationReadStatus;
  read_at?: string;
  read_by?: string;
  recipient_role: string; // e.g. "Production Managers", "Admin"
  acknowledged: boolean;
  acknowledged_at?: string;
  acknowledged_by?: string;
  action_taken?: string;
  metadata?: {
    machine_id?: string;
    stage_name?: string;
    shift_name?: string;
    metric_name?: string;
    actual_value?: string | number;
    threshold_value?: string | number;
    production_order_id?: string;
    request_id?: string;
    parameter_name?: string;
    stage_or_scope?: string;
    previous_value?: string | number;
    proposed_value?: string | number;
    requested_by?: string;
    approval_status?: 'pending' | 'approved' | 'rejected' | 'more_info_needed';
    justification?: string;
    review_notes?: string;
  };
}

export interface ThresholdApprovalRequest {
  id: string;
  submitted_by: string;
  user_role: string;
  user_id?: string;
  submitted_at: string;
  parameter_name: string;
  stage_or_scope: string;
  previous_value: string | number;
  proposed_value: string | number;
  justification: string;
  status: 'pending' | 'approved' | 'rejected' | 'more_info_needed';
  reviewed_by?: string;
  reviewed_at?: string;
  review_notes?: string;
}

export interface NotificationActivityLog {
  id: string;
  notification_id: string;
  category: NotificationCategory;
  action: 'CREATED' | 'READ' | 'UNREAD' | 'ACKNOWLEDGED' | 'RESOLVED' | 'ACTION_TAKEN';
  actor_name: string;
  actor_role: string;
  timestamp: string;
  details: string;
}

export interface NotificationSettings {
  in_app_critical_alerts: boolean;
  in_app_warning_alerts: boolean;
  notify_admins_threshold_requests: boolean;
  notify_managers_approval_status: boolean;
  sound_alert_enabled: boolean;
}

// ---------------- RBAC & SECURITY AUDIT TYPES ----------------

// ---------------- RBAC & SECURITY AUDIT TYPES (MODULE 10 & 12) ----------------

// Canonical RBAC roles enforced by FastAPI security dependencies and UI guards
export type UserRole = 'admin' | 'production_manager';

// Authenticated user identity and server-derived permission flags
export interface UserSession {
  userId: string;
  supabaseUserId?: string | null;
  name: string;
  email: string;
  role: UserRole;
  roleTitle: string;
  department: string;
  avatarInitials: string;
  permissions: {
    isAdmin?: boolean;
    canManageUsers?: boolean;
    canConfigureThresholds: boolean;
    canRequestThresholdChanges?: boolean;
    canUpdateExceptions: boolean;
    canAssignInvestigations: boolean;
    canEditRecords: boolean;
    canDeleteRecords: boolean;
    canAccessAuditLogs: boolean;
    canExportReports: boolean;
    canDispatchAlerts: boolean;
  };
}

// Admin-managed Supabase Auth user authorization record returned by /api/users
export interface ManagedUserRecord {
  id: string;
  supabase_user_id?: string | null;
  username: string;
  email: string;
  full_name: string;
  role: UserRole;
  role_title: string;
  department: string;
  avatar_initials: string;
  is_active: boolean;
  created_at: string | null;
  last_login_at: string | null;
}

export type AuditCategory =
  | 'AUTH'                 // User Login, Logout, Failed Login Attempts
  | 'USER_MANAGEMENT'      // Admin User Authorization, Role Assignment, Status & Revocation
  | 'FILE_UPLOAD'          // CSV / Excel File Ingestion
  | 'USER_OPERATION'       // Data Validation, KPI Calculation, Exception Detection, Report Generation/Download
  | 'NOTIFICATION_ACTIVITY'// Integrated In-App Notification & Alert Tracking (Audit Tracker & Activity Log)
  | 'EMAIL_ACTIVITY'       // Backward compatibility alias
  | 'UNAUTHORIZED_ACCESS'  // Blocked Access Attempts & Permission Violations
  | 'THRESHOLD_CHANGE'     // KPI Threshold Modifications
  | 'EXCEPTION_WORKFLOW';  // Exception Lifecycle Status Transitions

export type AuditStatus = 'SUCCESS' | 'FAILED' | 'BLOCKED' | 'WARNING';

// Immutable security and operational audit record
export interface AuditEvent {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  userRole: string;
  category: AuditCategory;
  action: string;
  details: string;
  targetResource?: string;
  status: AuditStatus;
  previous_value?: string | number | null;
  new_value?: string | number | null;
  action_result?: string;
  related_batch_id?: string;
  metadata?: Record<string, any>;
}
