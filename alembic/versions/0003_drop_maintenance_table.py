"""Safely drop the unused legacy maintenance_incidents table and its index.

Revision ID: 0003_drop_maintenance_table
Revises: 0002_reconcile_roles
Create Date: 2026-12-04 10:00:00.000000

Purpose:
- Removes the dormant `maintenance_incidents` table and `idx_maintenance_machine_date`
  index from PostgreSQL after full application-level removal of the Maintenance
  Analysis feature.
- Leaves all 9 active application tables (`users`, `threshold_rules`, `import_batches`,
  `production_records`, `validation_quarantine_log`, `performance_exceptions`,
  `threshold_approval_requests`, `app_notifications`, `system_audit_logs`) and all
  production data (including `production_records.downtime_mins`) completely untouched.
- Fully reversible via `downgrade()`, which restores the exact 17-column
  `maintenance_incidents` table and `idx_maintenance_machine_date` index matching
  `0001_initial_migration`.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_drop_maintenance_table"
down_revision: Union[str, Sequence[str], None] = "0002_reconcile_roles"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Idempotently drop `idx_maintenance_machine_date` and `maintenance_incidents`."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table("maintenance_incidents"):
        existing_indexes = {
            idx["name"] for idx in inspector.get_indexes("maintenance_incidents")
        }
        if "idx_maintenance_machine_date" in existing_indexes:
            op.drop_index(
                "idx_maintenance_machine_date",
                table_name="maintenance_incidents",
            )
        op.drop_table("maintenance_incidents")


def downgrade() -> None:
    """Idempotently recreate `maintenance_incidents` and `idx_maintenance_machine_date`."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)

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
        inspector = sa.inspect(bind)

    existing_indexes = {
        idx["name"] for idx in inspector.get_indexes("maintenance_incidents")
    }
    if "idx_maintenance_machine_date" not in existing_indexes:
        op.create_index(
            "idx_maintenance_machine_date",
            "maintenance_incidents",
            ["machine_id", "log_date"],
            unique=False,
        )
