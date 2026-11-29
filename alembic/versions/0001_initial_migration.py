"""Consolidated initial schema aligned 1:1 with backend/app/models/ and Supabase PostgreSQL

Revision ID: 0001_initial_migration
Revises:
Create Date: 2026-11-29 00:00:00.000000

Consolidates the former 5-step migration history (`0001_initial_schema`,
`0002_supabase_auth_mapping`, `0003_scoped_threshold_rules`,
`0004_notification_settings`, `0005_production_manager_role`) into a single
authoritative baseline creating all 10 tables, 181 columns, 14 indexes,
and the 3-role RBAC constraint (`admin`, `operator`, `production_manager`).

Database Safety Note:
- Fresh databases execute `alembic upgrade head` to create the complete schema.
- Existing already-initialized databases transitioning from the prior 5-file
  chain must baseline without table/data loss via:
    `alembic stamp 0001_initial_migration`
- All `upgrade()` operations also inspect existing database objects so running
  against a pre-populated schema remains non-destructive and idempotent.
"""
import json
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial_migration"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

APPROVED_ROLE_CHECK_SQL = "role IN ('admin', 'operator', 'production_manager')"


def _ensure_index(
    inspector: sa.Inspector,
    table_name: str,
    index_name: str,
    columns: list[str],
    *,
    unique: bool = False,
) -> None:
    """Create an index idempotently only if it does not already exist on the table."""
    existing = {idx["name"] for idx in inspector.get_indexes(table_name)}
    if index_name not in existing:
        op.create_index(index_name, table_name, columns, unique=unique)


def upgrade() -> None:
    """Create all 10 EuroBangla IT PostgreSQL tables, constraints, and 14 indexes idempotently."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    dialect_name = bind.dialect.name

    # ------------------------------------------------------------------
    # 1. USERS & SUPABASE AUTH MAPPING + 3-ROLE RBAC CHECK CONSTRAINT
    # ------------------------------------------------------------------
    if not inspector.has_table("users"):
        op.create_table(
            "users",
            sa.Column("id", sa.String(length=50), nullable=False),
            sa.Column("supabase_user_id", sa.String(length=64), nullable=True),
            sa.Column("username", sa.String(length=100), nullable=False),
            sa.Column("email", sa.String(length=255), nullable=False),
            sa.Column("full_name", sa.String(length=150), nullable=False),
            sa.Column("role", sa.String(length=30), nullable=False),
            sa.Column("role_title", sa.String(length=150), nullable=False),
            sa.Column("department", sa.String(length=150), nullable=False),
            sa.Column("avatar_initials", sa.String(length=10), nullable=False),
            sa.Column("password_hash", sa.Text(), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("username"),
            sa.UniqueConstraint("email"),
            sa.CheckConstraint(APPROVED_ROLE_CHECK_SQL, name="chk_users_role_allowed"),
        )
    else:
        user_cols = {col["name"]: col for col in inspector.get_columns("users")}
        if "supabase_user_id" not in user_cols:
            op.add_column("users", sa.Column("supabase_user_id", sa.String(length=64), nullable=True))

        pw_col = user_cols.get("password_hash")
        if pw_col is not None and not pw_col.get("nullable", True):
            op.alter_column("users", "password_hash", existing_type=sa.Text(), nullable=True)

        # Safely normalize any legacy role labels on pre-existing databases without data loss or admin escalation.
        bind.execute(
            sa.text(
                """
                UPDATE users
                SET role = 'production_manager'
                WHERE LOWER(TRIM(role)) IN (
                    'supervisor',
                    'qa_lead',
                    'shift supervisor',
                    'spinning shift supervisor',
                    'production manager',
                    'gm'
                )
                """
            )
        )
        bind.execute(
            sa.text(
                """
                UPDATE users
                SET role_title = 'Production Manager (Lead QA & Spinning Operations)'
                WHERE id = 'USR-QA-01'
                   OR role_title = 'Supervisor (Lead QA Analyst & Quality Supervisor)'
                """
            )
        )
        bind.execute(
            sa.text(
                """
                UPDATE users
                SET role_title = 'Production Manager (Ring Spinning Floor - Shift B)'
                WHERE id = 'USR-SUP-03'
                   OR role_title = 'Supervisor (Spinning Shift Supervisor)'
                """
            )
        )
        bind.execute(
            sa.text(
                """
                UPDATE users
                SET role_title = 'Demo Account — Production Manager (QA & Testing)'
                WHERE id = 'USR-DEMO-DISHA'
                   OR role_title = 'Demo Account — Shift Supervisor (QA & Testing)'
                """
            )
        )
        bind.execute(
            sa.text(
                """
                UPDATE users
                SET role_title = 'Admin (Plant Operations Administrator)'
                WHERE LOWER(TRIM(role)) = 'admin'
                  AND role_title = 'Admin (Plant Operations General Manager)'
                """
            )
        )
        bind.execute(
            sa.text(
                """
                UPDATE users
                SET role_title = 'Production Manager'
                WHERE LOWER(TRIM(role)) = 'production_manager'
                  AND (
                      LOWER(role_title) LIKE '%supervisor%'
                      OR LOWER(role_title) LIKE '%general manager%'
                  )
                """
            )
        )

        if dialect_name != "sqlite":
            existing_checks = {
                chk.get("name")
                for chk in inspector.get_check_constraints("users")
                if chk.get("name")
            }
            if "chk_users_role_allowed" not in existing_checks:
                op.create_check_constraint(
                    "chk_users_role_allowed",
                    "users",
                    APPROVED_ROLE_CHECK_SQL,
                )

    # ------------------------------------------------------------------
    # 2. THRESHOLD RULES (GLOBAL, SCOPED RULES & NOTIFICATION SETTINGS)
    # ------------------------------------------------------------------
    if not inspector.has_table("threshold_rules"):
        op.create_table(
            "threshold_rules",
            sa.Column("id", sa.String(length=50), nullable=False),
            sa.Column("min_target_achievement_critical", sa.Float(), nullable=True),
            sa.Column("min_target_achievement_warning", sa.Float(), nullable=True),
            sa.Column("max_downtime_warning_mins", sa.Integer(), nullable=True),
            sa.Column("max_downtime_critical_mins", sa.Integer(), nullable=True),
            sa.Column("stage_wastage_thresholds", sa.Text(), nullable=True),
            sa.Column("selected_scope_json", sa.Text(), nullable=True, server_default="{}"),
            sa.Column("scoped_rules_json", sa.Text(), nullable=True, server_default="{}"),
            sa.Column("notification_settings_json", sa.Text(), nullable=True, server_default="{}"),
            sa.Column("flag_negative_wastage", sa.Boolean(), nullable=True),
            sa.Column("enforce_unique_shift_machine_stage", sa.Boolean(), nullable=True),
            sa.Column("last_modified_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_modified_by", sa.String(length=100), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
    else:
        rule_cols = {col["name"] for col in inspector.get_columns("threshold_rules")}
        if "selected_scope_json" not in rule_cols:
            op.add_column(
                "threshold_rules",
                sa.Column("selected_scope_json", sa.Text(), nullable=True, server_default="{}"),
            )
        if "scoped_rules_json" not in rule_cols:
            op.add_column(
                "threshold_rules",
                sa.Column("scoped_rules_json", sa.Text(), nullable=True, server_default="{}"),
            )
        if "notification_settings_json" not in rule_cols:
            op.add_column(
                "threshold_rules",
                sa.Column("notification_settings_json", sa.Text(), nullable=True, server_default="{}"),
            )
        else:
            rows = bind.execute(
                sa.text("SELECT id, notification_settings_json FROM threshold_rules")
            ).fetchall()
            for row_id, raw_json in rows:
                if not raw_json or not isinstance(raw_json, str):
                    continue
                try:
                    parsed = json.loads(raw_json)
                except (TypeError, ValueError):
                    continue
                if isinstance(parsed, dict) and "notify_supervisors_approval_status" in parsed:
                    if "notify_managers_approval_status" not in parsed:
                        parsed["notify_managers_approval_status"] = bool(
                            parsed["notify_supervisors_approval_status"]
                        )
                    parsed.pop("notify_supervisors_approval_status", None)
                    bind.execute(
                        sa.text(
                            "UPDATE threshold_rules SET notification_settings_json = :payload WHERE id = :row_id"
                        ),
                        {"payload": json.dumps(parsed), "row_id": row_id},
                    )

    # ------------------------------------------------------------------
    # 3. ERP IMPORT BATCHES
    # ------------------------------------------------------------------
    if not inspector.has_table("import_batches"):
        op.create_table(
            "import_batches",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("filename", sa.String(length=255), nullable=False),
            sa.Column("upload_date", sa.DateTime(timezone=True), nullable=False),
            sa.Column("uploaded_by", sa.String(length=100), nullable=False),
            sa.Column("uploaded_by_id", sa.String(length=50), nullable=True),
            sa.Column("user_role", sa.String(length=100), nullable=True),
            sa.Column("total_rows", sa.Integer(), nullable=True),
            sa.Column("valid_rows", sa.Integer(), nullable=True),
            sa.Column("invalid_rows", sa.Integer(), nullable=True),
            sa.Column("exceptions_detected", sa.Integer(), nullable=True),
            sa.Column("status", sa.String(length=50), nullable=True),
            sa.Column("parent_batch_id", sa.String(length=100), nullable=True),
            sa.Column("version", sa.Integer(), nullable=True),
            sa.Column("correction_cycle", sa.Integer(), nullable=True),
            sa.Column("is_corrected_batch", sa.Boolean(), nullable=True),
            sa.Column("original_columns_json", sa.Text(), nullable=True),
            sa.Column("column_mapping_json", sa.Text(), nullable=True),
            sa.Column("format_verified", sa.Boolean(), nullable=True),
            sa.Column("format_verification_json", sa.Text(), nullable=True),
            sa.Column("warning_rows", sa.Integer(), nullable=True),
            sa.Column("passed_rows", sa.Integer(), nullable=True),
            sa.Column("is_active_scope", sa.Boolean(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 4. PRODUCTION RECORDS
    # ------------------------------------------------------------------
    if not inspector.has_table("production_records"):
        op.create_table(
            "production_records",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("import_batch_id", sa.String(length=100), nullable=True),
            sa.Column("row_index", sa.Integer(), nullable=False),
            sa.Column("production_order_id", sa.String(length=50), nullable=False),
            sa.Column("log_date", sa.String(length=20), nullable=False),
            sa.Column("stage_name", sa.String(length=50), nullable=False),
            sa.Column("machine_id", sa.String(length=50), nullable=False),
            sa.Column("shift_name", sa.String(length=50), nullable=False),
            sa.Column("output_qty_kg", sa.Float(), nullable=False),
            sa.Column("target_qty_kg", sa.Float(), nullable=False),
            sa.Column("input_qty_kg", sa.Float(), nullable=False),
            sa.Column("downtime_mins", sa.Integer(), nullable=True),
            sa.Column("batch_no", sa.String(length=50), nullable=True),
            sa.Column("operator_name", sa.String(length=100), nullable=True),
            sa.Column("yarn_count", sa.String(length=50), nullable=True),
            sa.Column("target_achievement_pct", sa.Float(), nullable=True),
            sa.Column("wastage_qty_kg", sa.Float(), nullable=True),
            sa.Column("wastage_pct", sa.Float(), nullable=True),
            sa.Column("efficiency_pct", sa.Float(), nullable=True),
            sa.Column("is_valid", sa.Boolean(), nullable=True),
            sa.Column("validation_errors_json", sa.Text(), nullable=True),
            sa.Column("raw_record_json", sa.Text(), nullable=True),
            sa.Column("manually_edited", sa.Boolean(), nullable=True),
            sa.Column("edit_note", sa.Text(), nullable=True),
            sa.Column("is_deleted", sa.Boolean(), nullable=True),
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("deleted_by", sa.String(length=100), nullable=True),
            sa.Column("deletion_reason", sa.Text(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 5. VALIDATION QUARANTINE LOG
    # ------------------------------------------------------------------
    if not inspector.has_table("validation_quarantine_log"):
        op.create_table(
            "validation_quarantine_log",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("record_id", sa.String(length=100), nullable=True),
            sa.Column("import_batch_id", sa.String(length=100), nullable=True),
            sa.Column("row_index", sa.Integer(), nullable=False),
            sa.Column("production_order_id", sa.String(length=64), nullable=True),
            sa.Column("machine_id", sa.String(length=50), nullable=True),
            sa.Column("field_name", sa.String(length=64), nullable=False),
            sa.Column("observed_value", sa.Text(), nullable=True),
            sa.Column("original_value", sa.Text(), nullable=True),
            sa.Column("corrected_value", sa.Text(), nullable=True),
            sa.Column("correction_status", sa.String(length=32), nullable=True),
            sa.Column("error_code", sa.String(length=64), nullable=False),
            sa.Column("error_message", sa.Text(), nullable=False),
            sa.Column("expected_guidance", sa.Text(), nullable=True),
            sa.Column("severity", sa.String(length=32), nullable=True),
            sa.Column("suggested_action", sa.Text(), nullable=True),
            sa.Column("is_resolved", sa.Boolean(), nullable=True),
            sa.Column("resolved_by", sa.String(length=128), nullable=True),
            sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("resolution_action", sa.String(length=64), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 6. PERFORMANCE EXCEPTIONS
    # ------------------------------------------------------------------
    if not inspector.has_table("performance_exceptions"):
        op.create_table(
            "performance_exceptions",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("record_id", sa.String(length=100), nullable=True),
            sa.Column("category", sa.String(length=50), nullable=False),
            sa.Column("severity", sa.String(length=20), nullable=False),
            sa.Column("title", sa.String(length=200), nullable=False),
            sa.Column("description", sa.Text(), nullable=False),
            sa.Column("log_date", sa.String(length=20), nullable=False),
            sa.Column("stage_name", sa.String(length=50), nullable=False),
            sa.Column("machine_id", sa.String(length=50), nullable=False),
            sa.Column("shift_name", sa.String(length=50), nullable=False),
            sa.Column("production_order_id", sa.String(length=50), nullable=False),
            sa.Column("triggering_rule", sa.String(length=50), nullable=False),
            sa.Column("metric_name", sa.String(length=50), nullable=False),
            sa.Column("threshold_value", sa.String(length=50), nullable=False),
            sa.Column("actual_value", sa.String(length=50), nullable=False),
            sa.Column("status", sa.String(length=50), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("assigned_to", sa.String(length=100), nullable=True),
            sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("resolved_by", sa.String(length=100), nullable=True),
            sa.Column("resolution_summary", sa.Text(), nullable=True),
            sa.Column("review_notes_json", sa.Text(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 7. THRESHOLD APPROVAL REQUESTS
    # ------------------------------------------------------------------
    if not inspector.has_table("threshold_approval_requests"):
        op.create_table(
            "threshold_approval_requests",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("submitted_by", sa.String(length=100), nullable=False),
            sa.Column("user_role", sa.String(length=100), nullable=False),
            sa.Column("user_id", sa.String(length=50), nullable=False),
            sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("parameter_name", sa.String(length=100), nullable=False),
            sa.Column("stage_or_scope", sa.String(length=100), nullable=False),
            sa.Column("previous_value", sa.Float(), nullable=False),
            sa.Column("proposed_value", sa.Float(), nullable=False),
            sa.Column("justification", sa.Text(), nullable=False),
            sa.Column("status", sa.String(length=50), nullable=True),
            sa.Column("reviewed_by", sa.String(length=100), nullable=True),
            sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("review_notes", sa.Text(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 8. MAINTENANCE INCIDENTS
    # ------------------------------------------------------------------
    if not inspector.has_table("maintenance_incidents"):
        op.create_table(
            "maintenance_incidents",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("machine_id", sa.String(length=50), nullable=False),
            sa.Column("stage_name", sa.String(length=50), nullable=False),
            sa.Column("shift_name", sa.String(length=50), nullable=False),
            sa.Column("log_date", sa.String(length=20), nullable=False),
            sa.Column("duration_mins", sa.Integer(), nullable=True),
            sa.Column("downtime_type", sa.String(length=50), nullable=True),
            sa.Column("reason_code", sa.String(length=50), nullable=False),
            sa.Column("reason_category", sa.String(length=100), nullable=False),
            sa.Column("description", sa.Text(), nullable=False),
            sa.Column("corrective_action", sa.Text(), nullable=True),
            sa.Column("technician_name", sa.String(length=100), nullable=True),
            sa.Column("status", sa.String(length=50), nullable=True),
            sa.Column("production_order_id", sa.String(length=50), nullable=True),
            sa.Column("estimated_output_loss_kg", sa.Float(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 9. APP NOTIFICATIONS
    # ------------------------------------------------------------------
    if not inspector.has_table("app_notifications"):
        op.create_table(
            "app_notifications",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("category", sa.String(length=50), nullable=False),
            sa.Column("severity", sa.String(length=20), nullable=False),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("description", sa.Text(), nullable=False),
            sa.Column("related_record_id", sa.String(length=100), nullable=True),
            sa.Column("related_module", sa.String(length=50), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("read_status", sa.String(length=20), nullable=True),
            sa.Column(
                "recipient_role",
                sa.String(length=100),
                nullable=True,
                server_default="Production Managers",
            ),
            sa.Column("acknowledged", sa.Boolean(), nullable=True),
            sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("acknowledged_by", sa.String(length=100), nullable=True),
            sa.Column("metadata_json", sa.Text(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
    else:
        bind.execute(
            sa.text(
                """
                UPDATE app_notifications
                SET recipient_role = 'Production Managers'
                WHERE recipient_role IN ('Shift Supervisors & QA Leads', 'Shift Supervisor', 'Supervisor')
                """
            )
        )
        bind.execute(
            sa.text(
                """
                UPDATE app_notifications
                SET recipient_role = 'Admin'
                WHERE recipient_role = 'Plant Operations General Manager'
                """
            )
        )
        if dialect_name != "sqlite":
            op.alter_column(
                "app_notifications",
                "recipient_role",
                existing_type=sa.String(length=100),
                server_default="Production Managers",
            )

    # ------------------------------------------------------------------
    # 10. SYSTEM AUDIT LOGS
    # ------------------------------------------------------------------
    if not inspector.has_table("system_audit_logs"):
        op.create_table(
            "system_audit_logs",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("timestamp", sa.DateTime(timezone=True), nullable=False),
            sa.Column("user_id", sa.String(length=50), nullable=False),
            sa.Column("user_name", sa.String(length=100), nullable=False),
            sa.Column("user_role", sa.String(length=100), nullable=False),
            sa.Column("category", sa.String(length=50), nullable=False),
            sa.Column("action", sa.String(length=100), nullable=False),
            sa.Column("details", sa.Text(), nullable=False),
            sa.Column("target_resource", sa.String(length=100), nullable=True),
            sa.Column("status", sa.String(length=50), nullable=True),
            sa.Column("previous_value", sa.Text(), nullable=True),
            sa.Column("new_value", sa.Text(), nullable=True),
            sa.Column("action_result", sa.String(length=100), nullable=True),
            sa.Column("related_batch_id", sa.String(length=100), nullable=True),
            sa.Column("ip_address", sa.String(length=50), nullable=True),
            sa.Column("metadata_json", sa.Text(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 11. AUTHORITATIVE 14 PERFORMANCE & AUTH MAPPING INDEXES
    # ------------------------------------------------------------------
    inspector = sa.inspect(bind)
    existing_user_indexes = {idx["name"] for idx in inspector.get_indexes("users")}
    if "uq_users_supabase_user_id" not in existing_user_indexes and "ix_users_supabase_user_id" not in existing_user_indexes:
        op.create_index(
            "uq_users_supabase_user_id",
            "users",
            ["supabase_user_id"],
            unique=True,
        )

    _ensure_index(inspector, "production_records", "idx_prod_rec_batch", ["import_batch_id"])
    _ensure_index(
        inspector,
        "production_records",
        "idx_prod_rec_stage_shift_date",
        ["stage_name", "shift_name", "log_date"],
    )
    _ensure_index(inspector, "production_records", "idx_prod_rec_machine", ["machine_id"])
    _ensure_index(inspector, "production_records", "idx_prod_rec_validity", ["is_valid", "is_deleted"])
    _ensure_index(inspector, "validation_quarantine_log", "idx_validation_batch", ["import_batch_id"])
    _ensure_index(inspector, "performance_exceptions", "idx_exceptions_status_sev", ["status", "severity"])
    _ensure_index(inspector, "performance_exceptions", "idx_exceptions_machine", ["machine_id"])
    _ensure_index(inspector, "performance_exceptions", "idx_exceptions_record", ["record_id"])
    _ensure_index(inspector, "system_audit_logs", "idx_audit_logs_timestamp", ["timestamp"])
    _ensure_index(inspector, "system_audit_logs", "idx_audit_logs_user", ["user_id"])
    _ensure_index(inspector, "system_audit_logs", "idx_audit_logs_category", ["category"])
    _ensure_index(inspector, "maintenance_incidents", "idx_maintenance_machine_date", ["machine_id", "log_date"])
    _ensure_index(inspector, "app_notifications", "idx_notifications_read", ["read_status", "created_at"])


def downgrade() -> None:
    """Safely drop all 14 indexes and 10 tables in reverse creation order."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    index_targets = [
        ("app_notifications", "idx_notifications_read"),
        ("maintenance_incidents", "idx_maintenance_machine_date"),
        ("system_audit_logs", "idx_audit_logs_category"),
        ("system_audit_logs", "idx_audit_logs_user"),
        ("system_audit_logs", "idx_audit_logs_timestamp"),
        ("performance_exceptions", "idx_exceptions_record"),
        ("performance_exceptions", "idx_exceptions_machine"),
        ("performance_exceptions", "idx_exceptions_status_sev"),
        ("validation_quarantine_log", "idx_validation_batch"),
        ("production_records", "idx_prod_rec_validity"),
        ("production_records", "idx_prod_rec_machine"),
        ("production_records", "idx_prod_rec_stage_shift_date"),
        ("production_records", "idx_prod_rec_batch"),
        ("users", "uq_users_supabase_user_id"),
    ]
    for table_name, index_name in index_targets:
        if inspector.has_table(table_name):
            existing = {idx["name"] for idx in inspector.get_indexes(table_name)}
            if index_name in existing:
                op.drop_index(index_name, table_name=table_name)

    for table_name in (
        "system_audit_logs",
        "app_notifications",
        "maintenance_incidents",
        "threshold_approval_requests",
        "performance_exceptions",
        "validation_quarantine_log",
        "production_records",
        "import_batches",
        "threshold_rules",
        "users",
    ):
        if inspector.has_table(table_name):
            op.drop_table(table_name)
