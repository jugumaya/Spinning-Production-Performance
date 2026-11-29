"""Idempotent forward reconciliation from legacy 0004_notification_settings to baseline parity.

Revision ID: 0002_reconcile_roles
Revises: 0001_initial_migration
Create Date: 2026-11-29 12:00:00.000000

Purpose:
- Uses a <=32-character revision ID (`0002_reconcile_roles`, 20 chars) so it fits natively
  inside Alembic's standard `alembic_version.version_num VARCHAR(32)` column on both
  existing Supabase databases and fresh empty PostgreSQL databases.
- Safely reconciles existing Supabase/PostgreSQL databases that previously ran the legacy
  multi-file migration chain up through `0004_notification_settings` (before
  `0005_production_manager_role` and before consolidation into `0001_initial_migration`).
- Once an existing database's 10 baseline tables are verified and `alembic_version`
  holds `0001_initial_migration`, running `alembic upgrade head` executes this forward
  migration idempotently without dropping tables, duplicating columns, or losing data:
  1. Verifies all 10 required baseline tables exist.
  2. Reconciles `users` (`supabase_user_id`, nullable `password_hash`, legacy role &
     `role_title` normalization to `production_manager`, and `chk_users_role_allowed`).
  3. Reconciles `threshold_rules` (`selected_scope_json`, `scoped_rules_json`,
     `notification_settings_json`, and key migration from `notify_supervisors_approval_status`
     to `notify_managers_approval_status`).
  4. Reconciles non-breaking column parity on `import_batches` and `production_records`.
  5. Reconciles `app_notifications.recipient_role` legacy values and `'Production Managers'`
     server default.
  6. Ensures all 14 analytical & Supabase auth mapping indexes exist idempotently.
- On fresh databases initialized from scratch, `0001_initial_migration` runs first and this
  revision executes cleanly as a non-destructive verification/no-op pass.
"""

import json
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_reconcile_roles"
down_revision: Union[str, Sequence[str], None] = "0001_initial_migration"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

APPROVED_ROLE_CHECK_SQL = "role IN ('admin', 'operator', 'production_manager')"

BASELINE_TABLES = (
    "users",
    "threshold_rules",
    "import_batches",
    "production_records",
    "validation_quarantine_log",
    "performance_exceptions",
    "threshold_approval_requests",
    "maintenance_incidents",
    "app_notifications",
    "system_audit_logs",
)


def _ensure_column(
    inspector: sa.Inspector,
    table_name: str,
    column: sa.Column,
) -> bool:
    """Add a column idempotently only if it is absent from `table_name`."""
    existing_cols = {col["name"] for col in inspector.get_columns(table_name)}
    if column.name not in existing_cols:
        op.add_column(table_name, column)
        return True
    return False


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
    """Verify baseline tables and idempotently reconcile 0005_production_manager_role & index parity."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    dialect_name = bind.dialect.name

    missing_tables = [tbl for tbl in BASELINE_TABLES if not inspector.has_table(tbl)]
    if missing_tables:
        raise RuntimeError(
            "Cannot apply 0002_reconcile_roles because baseline tables are missing: "
            f"{', '.join(missing_tables)}. Run 0001_initial_migration on an uninitialized database instead "
            "of stamping an incomplete schema."
        )

    # ------------------------------------------------------------------
    # 1. USERS: AUTH MAPPING, LEGACY ROLE NORMALIZATION & CHECK CONSTRAINT
    # ------------------------------------------------------------------
    user_cols = {col["name"]: col for col in inspector.get_columns("users")}
    if "supabase_user_id" not in user_cols:
        op.add_column("users", sa.Column("supabase_user_id", sa.String(length=64), nullable=True))

    pw_col = user_cols.get("password_hash")
    if pw_col is not None and not pw_col.get("nullable", True):
        op.alter_column("users", "password_hash", existing_type=sa.Text(), nullable=True)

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
            invalid_roles = bind.execute(
                sa.text(
                    """
                    SELECT DISTINCT role
                    FROM users
                    WHERE role IS NULL
                       OR role NOT IN ('admin', 'operator', 'production_manager')
                    """
                )
            ).fetchall()
            if invalid_roles:
                disallowed = ", ".join(repr(row[0]) for row in invalid_roles)
                raise RuntimeError(
                    "Cannot add chk_users_role_allowed because users table contains non-standard role values: "
                    f"{disallowed}. Inspect and normalize these rows manually before retrying."
                )
            op.create_check_constraint(
                "chk_users_role_allowed",
                "users",
                APPROVED_ROLE_CHECK_SQL,
            )

    # ------------------------------------------------------------------
    # 2. THRESHOLD RULES: SCOPED JSON & NOTIFICATION KEY MIGRATION
    # ------------------------------------------------------------------
    _ensure_column(
        inspector,
        "threshold_rules",
        sa.Column("selected_scope_json", sa.Text(), nullable=True, server_default="{}"),
    )
    _ensure_column(
        inspector,
        "threshold_rules",
        sa.Column("scoped_rules_json", sa.Text(), nullable=True, server_default="{}"),
    )
    _ensure_column(
        inspector,
        "threshold_rules",
        sa.Column("notification_settings_json", sa.Text(), nullable=True, server_default="{}"),
    )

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
    # 3. IMPORT BATCHES & PRODUCTION RECORDS: NON-BREAKING COLUMN PARITY
    # ------------------------------------------------------------------
    _ensure_column(
        inspector,
        "import_batches",
        sa.Column("original_columns_json", sa.Text(), nullable=True, server_default="[]"),
    )
    _ensure_column(
        inspector,
        "import_batches",
        sa.Column("column_mapping_json", sa.Text(), nullable=True, server_default="{}"),
    )
    _ensure_column(
        inspector,
        "import_batches",
        sa.Column("format_verified", sa.Boolean(), nullable=True, server_default=sa.text("false")),
    )
    _ensure_column(
        inspector,
        "import_batches",
        sa.Column("format_verification_json", sa.Text(), nullable=True, server_default="{}"),
    )
    _ensure_column(
        inspector,
        "import_batches",
        sa.Column("warning_rows", sa.Integer(), nullable=True, server_default="0"),
    )
    _ensure_column(
        inspector,
        "import_batches",
        sa.Column("passed_rows", sa.Integer(), nullable=True, server_default="0"),
    )
    if _ensure_column(
        inspector,
        "import_batches",
        sa.Column("is_active_scope", sa.Boolean(), nullable=True, server_default=sa.text("false")),
    ):
        bind.execute(
            sa.text("UPDATE import_batches SET is_active_scope = FALSE WHERE is_active_scope IS NULL")
        )

    _ensure_column(
        inspector,
        "production_records",
        sa.Column("raw_record_json", sa.Text(), nullable=True),
    )
    if _ensure_column(
        inspector,
        "production_records",
        sa.Column("is_deleted", sa.Boolean(), nullable=True, server_default=sa.text("false")),
    ):
        bind.execute(
            sa.text("UPDATE production_records SET is_deleted = FALSE WHERE is_deleted IS NULL")
        )
    _ensure_column(
        inspector,
        "production_records",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    _ensure_column(
        inspector,
        "production_records",
        sa.Column("deleted_by", sa.String(length=100), nullable=True),
    )
    _ensure_column(
        inspector,
        "production_records",
        sa.Column("deletion_reason", sa.Text(), nullable=True),
    )

    # ------------------------------------------------------------------
    # 4. APP NOTIFICATIONS: RECIPIENT ROLE NORMALIZATION & DEFAULT
    # ------------------------------------------------------------------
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
        notif_cols = {col["name"]: col for col in inspector.get_columns("app_notifications")}
        recipient_col = notif_cols.get("recipient_role")
        current_default = str((recipient_col or {}).get("default") or "")
        if "Production Managers" not in current_default:
            op.alter_column(
                "app_notifications",
                "recipient_role",
                existing_type=sa.String(length=100),
                server_default="Production Managers",
            )

    # ------------------------------------------------------------------
    # 5. AUTHORITATIVE 14 ANALYTICAL & AUTH MAPPING INDEXES
    # ------------------------------------------------------------------
    inspector = sa.inspect(bind)
    existing_user_indexes = {idx["name"] for idx in inspector.get_indexes("users")}
    if (
        "uq_users_supabase_user_id" not in existing_user_indexes
        and "ix_users_supabase_user_id" not in existing_user_indexes
    ):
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
    """Non-destructive downgrade: preserve production roles, columns, and indexes on existing data."""
    pass

