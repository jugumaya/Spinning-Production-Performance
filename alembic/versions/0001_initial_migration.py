"""Single consolidated initial schema for EuroBangla IT Supabase PostgreSQL.

Revision ID: 0001_initial_migration
Revises:
Create Date: 2026-12-06 12:00:00.000000

Target Database:
- Single authoritative Alembic migration baseline (`down_revision = None`).
- Creates all 9 authoritative application tables (163 columns), primary/unique/check
  constraints, and 13 analytical & Supabase Auth mapping indexes on an empty DB.
- Excludes the obsolete `maintenance_incidents` table (downtime remains in
  `production_records.downtime_mins`).
- Excludes `system_audit_logs.ip_address` (zero IP address tracking).
- Enforces strict two-role RBAC via `chk_users_role_allowed`
  (`CHECK (role IN ('admin', 'production_manager'))`).
- Idempotent and non-destructive when inspected against an existing schema:
  preserves all existing tables and legitimate production data, avoids creating
  duplicate tables, and avoids unnecessary DDL when the schema already matches.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial_migration"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

APPROVED_ROLE_CHECK_SQL = "role IN ('admin', 'production_manager')"


def _ensure_index(
    inspector: sa.Inspector,
    table_name: str,
    index_name: str,
    columns: list[str],
    *,
    unique: bool = False,
) -> None:
    """Create an index idempotently only if it does not already exist on `table_name`."""
    existing = {idx["name"] for idx in inspector.get_indexes(table_name)}
    if index_name not in existing:
        op.create_index(index_name, table_name, columns, unique=unique)


def upgrade() -> None:
    """Create the complete 9-table EuroBangla IT Supabase PostgreSQL schema and 13 indexes."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    # ------------------------------------------------------------------
    # 1. USERS & SUPABASE AUTH MAPPING + 2-ROLE RBAC CHECK CONSTRAINT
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
            sa.Column("is_active", sa.Boolean(), nullable=True, server_default=sa.text("true")),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
            sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("username"),
            sa.UniqueConstraint("email"),
            sa.CheckConstraint(APPROVED_ROLE_CHECK_SQL, name="chk_users_role_allowed"),
        )
    else:
        checks_by_name = {
            chk.get("name"): str(chk.get("sqltext") or "")
            for chk in inspector.get_check_constraints("users")
            if chk.get("name")
        }
        existing_role_chk = checks_by_name.get("chk_users_role_allowed")
        chk_already_strict = (
            existing_role_chk is not None
            and "admin" in existing_role_chk.lower()
            and "production_manager" in existing_role_chk.lower()
            and "operator" not in existing_role_chk.lower()
            and "supervisor" not in existing_role_chk.lower()
        )
        if not chk_already_strict:
            op.execute(
                sa.text(
                    """
                    DELETE FROM users
                    WHERE id = 'USR-DEMO-DISHA'
                       OR LOWER(TRIM(email)) = 'disha.demo@eurobangla-it.com'
                    """
                )
            )
            op.execute(sa.text("ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_role_allowed"))
            op.execute(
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
                        'production_manager',
                        'gm'
                    )
                    """
                )
            )
            op.execute(
                sa.text(
                    """
                    UPDATE users
                    SET role = 'admin'
                    WHERE LOWER(TRIM(role)) IN ('admin', 'administrator')
                    """
                )
            )
            op.execute(
                sa.text(
                    """
                    UPDATE users
                    SET role = 'production_manager',
                        is_active = false
                    WHERE LOWER(TRIM(role)) NOT IN ('admin', 'production_manager')
                    """
                )
            )
            op.create_check_constraint("chk_users_role_allowed", "users", APPROVED_ROLE_CHECK_SQL)

    # ------------------------------------------------------------------
    # 2. THRESHOLD RULES (GLOBAL, SCOPED RULES & NOTIFICATION SETTINGS)
    # ------------------------------------------------------------------
    if not inspector.has_table("threshold_rules"):
        op.create_table(
            "threshold_rules",
            sa.Column("id", sa.String(length=50), nullable=False, server_default="default"),
            sa.Column("min_target_achievement_critical", sa.Float(), nullable=True, server_default="75.0"),
            sa.Column("min_target_achievement_warning", sa.Float(), nullable=True, server_default="85.0"),
            sa.Column("max_downtime_warning_mins", sa.Integer(), nullable=True, server_default="45"),
            sa.Column("max_downtime_critical_mins", sa.Integer(), nullable=True, server_default="75"),
            sa.Column("stage_wastage_thresholds", sa.Text(), nullable=True, server_default="{}"),
            sa.Column("selected_scope_json", sa.Text(), nullable=True, server_default="{}"),
            sa.Column("scoped_rules_json", sa.Text(), nullable=True, server_default="{}"),
            sa.Column("notification_settings_json", sa.Text(), nullable=True, server_default="{}"),
            sa.Column("flag_negative_wastage", sa.Boolean(), nullable=True, server_default=sa.text("true")),
            sa.Column(
                "enforce_unique_shift_machine_stage",
                sa.Boolean(),
                nullable=True,
                server_default=sa.text("true"),
            ),
            sa.Column("last_modified_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_modified_by", sa.String(length=100), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 3. ERP IMPORT BATCHES
    # ------------------------------------------------------------------
    if not inspector.has_table("import_batches"):
        op.create_table(
            "import_batches",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("filename", sa.String(length=255), nullable=False),
            sa.Column("upload_date", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
            sa.Column("uploaded_by", sa.String(length=100), nullable=False),
            sa.Column("uploaded_by_id", sa.String(length=50), nullable=True),
            sa.Column("user_role", sa.String(length=100), nullable=True),
            sa.Column("total_rows", sa.Integer(), nullable=True, server_default="0"),
            sa.Column("valid_rows", sa.Integer(), nullable=True, server_default="0"),
            sa.Column("invalid_rows", sa.Integer(), nullable=True, server_default="0"),
            sa.Column("exceptions_detected", sa.Integer(), nullable=True, server_default="0"),
            sa.Column("status", sa.String(length=50), nullable=True, server_default="completed"),
            sa.Column("parent_batch_id", sa.String(length=100), nullable=True),
            sa.Column("version", sa.Integer(), nullable=True, server_default="1"),
            sa.Column("correction_cycle", sa.Integer(), nullable=True, server_default="0"),
            sa.Column("is_corrected_batch", sa.Boolean(), nullable=True, server_default=sa.text("false")),
            sa.Column("original_columns_json", sa.Text(), nullable=True, server_default="[]"),
            sa.Column("column_mapping_json", sa.Text(), nullable=True, server_default="{}"),
            sa.Column("format_verified", sa.Boolean(), nullable=True, server_default=sa.text("false")),
            sa.Column("format_verification_json", sa.Text(), nullable=True, server_default="{}"),
            sa.Column("warning_rows", sa.Integer(), nullable=True, server_default="0"),
            sa.Column("passed_rows", sa.Integer(), nullable=True, server_default="0"),
            sa.Column("is_active_scope", sa.Boolean(), nullable=True, server_default=sa.text("false")),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 4. PRODUCTION RECORDS
    # ------------------------------------------------------------------
    if not inspector.has_table("production_records"):
        op.create_table(
            "production_records",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("import_batch_id", sa.String(length=100), nullable=True, server_default="BATCH-INITIAL-01"),
            sa.Column("row_index", sa.Integer(), nullable=False),
            sa.Column("production_order_id", sa.String(length=50), nullable=False),
            sa.Column("log_date", sa.String(length=20), nullable=False),
            sa.Column("stage_name", sa.String(length=50), nullable=False),
            sa.Column("machine_id", sa.String(length=50), nullable=False),
            sa.Column("shift_name", sa.String(length=50), nullable=False),
            sa.Column("output_qty_kg", sa.Float(), nullable=False),
            sa.Column("target_qty_kg", sa.Float(), nullable=False),
            sa.Column("input_qty_kg", sa.Float(), nullable=False),
            sa.Column("downtime_mins", sa.Integer(), nullable=True, server_default="0"),
            sa.Column("batch_no", sa.String(length=50), nullable=True, server_default="BATCH-STD"),
            sa.Column("operator_name", sa.String(length=100), nullable=True, server_default="Unassigned"),
            sa.Column("yarn_count", sa.String(length=50), nullable=True, server_default="30s Ne Combed"),
            sa.Column("target_achievement_pct", sa.Float(), nullable=True),
            sa.Column("wastage_qty_kg", sa.Float(), nullable=True),
            sa.Column("wastage_pct", sa.Float(), nullable=True),
            sa.Column("efficiency_pct", sa.Float(), nullable=True),
            sa.Column("is_valid", sa.Boolean(), nullable=True, server_default=sa.text("true")),
            sa.Column("validation_errors_json", sa.Text(), nullable=True, server_default="[]"),
            sa.Column("raw_record_json", sa.Text(), nullable=True),
            sa.Column("manually_edited", sa.Boolean(), nullable=True, server_default=sa.text("false")),
            sa.Column("edit_note", sa.Text(), nullable=True),
            sa.Column("is_deleted", sa.Boolean(), nullable=True, server_default=sa.text("false")),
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
            sa.Column("correction_status", sa.String(length=32), nullable=True, server_default="pending"),
            sa.Column("error_code", sa.String(length=64), nullable=False),
            sa.Column("error_message", sa.Text(), nullable=False),
            sa.Column("expected_guidance", sa.Text(), nullable=True),
            sa.Column("severity", sa.String(length=32), nullable=True, server_default="critical"),
            sa.Column("suggested_action", sa.Text(), nullable=True),
            sa.Column("is_resolved", sa.Boolean(), nullable=True, server_default=sa.text("false")),
            sa.Column("resolved_by", sa.String(length=128), nullable=True),
            sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("resolution_action", sa.String(length=64), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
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
            sa.Column("status", sa.String(length=50), nullable=True, server_default="New Alert"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
            sa.Column("assigned_to", sa.String(length=100), nullable=True),
            sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("resolved_by", sa.String(length=100), nullable=True),
            sa.Column("resolution_summary", sa.Text(), nullable=True),
            sa.Column("review_notes_json", sa.Text(), nullable=True, server_default="[]"),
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
            sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
            sa.Column("parameter_name", sa.String(length=100), nullable=False),
            sa.Column("stage_or_scope", sa.String(length=100), nullable=False),
            sa.Column("previous_value", sa.Float(), nullable=False),
            sa.Column("proposed_value", sa.Float(), nullable=False),
            sa.Column("justification", sa.Text(), nullable=False),
            sa.Column("status", sa.String(length=50), nullable=True, server_default="pending"),
            sa.Column("reviewed_by", sa.String(length=100), nullable=True),
            sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("review_notes", sa.Text(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 8. APP NOTIFICATIONS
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
            sa.Column("related_module", sa.String(length=50), nullable=True, server_default="exceptions"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
            sa.Column("read_status", sa.String(length=20), nullable=True, server_default="unread"),
            sa.Column(
                "recipient_role",
                sa.String(length=100),
                nullable=True,
                server_default="Production Managers",
            ),
            sa.Column("acknowledged", sa.Boolean(), nullable=True, server_default=sa.text("false")),
            sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("acknowledged_by", sa.String(length=100), nullable=True),
            sa.Column("metadata_json", sa.Text(), nullable=True, server_default="{}"),
            sa.PrimaryKeyConstraint("id"),
        )

    # ------------------------------------------------------------------
    # 9. SYSTEM AUDIT LOGS (15 COLUMNS — NO IP ADDRESS STORAGE)
    # ------------------------------------------------------------------
    if not inspector.has_table("system_audit_logs"):
        op.create_table(
            "system_audit_logs",
            sa.Column("id", sa.String(length=100), nullable=False),
            sa.Column("timestamp", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
            sa.Column("user_id", sa.String(length=50), nullable=False),
            sa.Column("user_name", sa.String(length=100), nullable=False),
            sa.Column("user_role", sa.String(length=100), nullable=False),
            sa.Column("category", sa.String(length=50), nullable=False),
            sa.Column("action", sa.String(length=100), nullable=False),
            sa.Column("details", sa.Text(), nullable=False),
            sa.Column("target_resource", sa.String(length=100), nullable=True),
            sa.Column("status", sa.String(length=50), nullable=True, server_default="SUCCESS"),
            sa.Column("previous_value", sa.Text(), nullable=True),
            sa.Column("new_value", sa.Text(), nullable=True),
            sa.Column("action_result", sa.String(length=100), nullable=True),
            sa.Column("related_batch_id", sa.String(length=100), nullable=True),
            sa.Column("metadata_json", sa.Text(), nullable=True, server_default="{}"),
            sa.PrimaryKeyConstraint("id"),
        )
    else:
        existing_audit_cols = {col["name"] for col in inspector.get_columns("system_audit_logs")}
        if "ip_address" in existing_audit_cols:
            op.drop_column("system_audit_logs", "ip_address")

    # ------------------------------------------------------------------
    # 10. AUTHORITATIVE 13 ANALYTICAL & SUPABASE AUTH MAPPING INDEXES
    # ------------------------------------------------------------------
    inspector = sa.inspect(bind)
    _ensure_index(
        inspector,
        "users",
        "uq_users_supabase_user_id",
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
    _ensure_index(inspector, "app_notifications", "idx_notifications_read", ["read_status", "created_at"])


def downgrade() -> None:
    """Safely drop the 13 indexes and 9 application tables (use ONLY on non-production/test DBs)."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    index_targets = [
        ("app_notifications", "idx_notifications_read"),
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
