"""Startup schema-compatibility checks and baseline database initialization service.

Architectural Role (Service Layer — Application Bootstrap):
- Executed once during FastAPI lifespan startup (`backend/app/main.py`).
- Verifies that Alembic (`alembic upgrade head`) has initialized all 9 required
  Supabase PostgreSQL tables before seeding default threshold rules and the baseline
  audit initialization marker. Users are never auto-seeded and must be registered manually.
"""

# Standard library JSON and logging helpers
import json
import logging

# SQLAlchemy runtime inspector and parameterized raw SQL runner for startup compatibility checks
from sqlalchemy import inspect, text

# Application environment flags, engine/session accessors, ORM models, and baseline constants
from backend.app.core.config import settings
from backend.app.database.supabase_client import SessionLocal, get_active_engine
from backend.app.models import (
    DBAuditEvent,
    DBConfigRule,
)
from backend.app.utils.constants import DEFAULT_STAGE_WASTAGE_DICT
from backend.app.utils.datetime_utils import utc_now

# Bootstrap diagnostic logger scoped to database startup initialization
logger = logging.getLogger("eurobangla.bootstrap")


def ensure_schema_compatibility() -> None:
    """Startup schema-drift safety check: aligns constraints/columns when upgrading older DBs."""
    try:
        # Inspect live PostgreSQL metadata before running idempotent ALTER/UPDATE statements.
        active_engine = get_active_engine()
        inspector = inspect(active_engine)
        table_names = set(inspector.get_table_names())

        # Backfill soft-delete and raw JSON payload columns on legacy `production_records` schemas.
        if "production_records" in table_names:
            existing_cols = {col["name"] for col in inspector.get_columns("production_records")}
            alter_statements = []
            if "is_deleted" not in existing_cols:
                alter_statements.append(
                    "ALTER TABLE production_records ADD COLUMN is_deleted BOOLEAN DEFAULT FALSE"
                )
            if "deleted_at" not in existing_cols:
                alter_statements.append("ALTER TABLE production_records ADD COLUMN deleted_at TIMESTAMPTZ")
            if "deleted_by" not in existing_cols:
                alter_statements.append("ALTER TABLE production_records ADD COLUMN deleted_by VARCHAR(100)")
            if "deletion_reason" not in existing_cols:
                alter_statements.append("ALTER TABLE production_records ADD COLUMN deletion_reason TEXT")
            if "raw_record_json" not in existing_cols:
                alter_statements.append("ALTER TABLE production_records ADD COLUMN raw_record_json TEXT")
            if alter_statements:
                with active_engine.begin() as conn:
                    for stmt in alter_statements:
                        conn.execute(text(stmt))
                    conn.execute(
                        text("UPDATE production_records SET is_deleted = FALSE WHERE is_deleted IS NULL")
                    )

        # Backfill header-mapping, format-verification, and active-scope flags on `import_batches`.
        if "import_batches" in table_names:
            batch_cols = {col["name"] for col in inspector.get_columns("import_batches")}
            batch_alters = []
            if "original_columns_json" not in batch_cols:
                batch_alters.append("ALTER TABLE import_batches ADD COLUMN original_columns_json TEXT DEFAULT '[]'")
            if "column_mapping_json" not in batch_cols:
                batch_alters.append("ALTER TABLE import_batches ADD COLUMN column_mapping_json TEXT DEFAULT '{}'")
            if "format_verified" not in batch_cols:
                batch_alters.append(
                    "ALTER TABLE import_batches ADD COLUMN format_verified BOOLEAN DEFAULT FALSE"
                )
            if "format_verification_json" not in batch_cols:
                batch_alters.append("ALTER TABLE import_batches ADD COLUMN format_verification_json TEXT DEFAULT '{}'")
            if "warning_rows" not in batch_cols:
                batch_alters.append("ALTER TABLE import_batches ADD COLUMN warning_rows INTEGER DEFAULT 0")
            if "passed_rows" not in batch_cols:
                batch_alters.append("ALTER TABLE import_batches ADD COLUMN passed_rows INTEGER DEFAULT 0")
            if "is_active_scope" not in batch_cols:
                batch_alters.append(
                    "ALTER TABLE import_batches ADD COLUMN is_active_scope BOOLEAN DEFAULT FALSE"
                )
            if batch_alters:
                with active_engine.begin() as conn:
                    for stmt in batch_alters:
                        conn.execute(text(stmt))
                    conn.execute(
                        text("UPDATE import_batches SET is_active_scope = FALSE WHERE is_active_scope IS NULL")
                    )

        # Ensure `users` carries Supabase Auth UUID bindings and strict 2-role RBAC enforcement.
        if "users" in table_names:
            user_cols = {col["name"]: col for col in inspector.get_columns("users")}
            existing_user_indexes = {idx["name"] for idx in inspector.get_indexes("users")}
            with active_engine.begin() as conn:
                if "supabase_user_id" not in user_cols:
                    conn.execute(text("ALTER TABLE users ADD COLUMN supabase_user_id VARCHAR(64)"))
                if (
                    "uq_users_supabase_user_id" not in existing_user_indexes
                    and "ix_users_supabase_user_id" not in existing_user_indexes
                ):
                    conn.execute(
                        text("CREATE UNIQUE INDEX IF NOT EXISTS uq_users_supabase_user_id ON users (supabase_user_id)")
                    )
                pw_col = user_cols.get("password_hash")
                if pw_col is not None and not pw_col.get("nullable", True):
                    conn.execute(text("ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL"))

                # Remove synthetic demo user if present from older environments.
                conn.execute(
                    text(
                        """
                        DELETE FROM users
                        WHERE id = 'USR-DEMO-DISHA'
                           OR LOWER(TRIM(email)) = 'disha.demo@eurobangla-it.com'
                        """
                    )
                )

                # Normalize legacy supervisor/QA role strings to canonical `production_manager`.
                conn.execute(
                    text(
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
                # Preserve legacy operator rows safely as deactivated production_manager rows for admin review.
                conn.execute(
                    text(
                        """
                        UPDATE users
                        SET role = 'production_manager',
                            is_active = FALSE
                        WHERE LOWER(TRIM(role)) NOT IN ('admin', 'production_manager')
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        UPDATE users
                        SET role_title = 'Production Manager (Lead QA & Spinning Operations)'
                        WHERE id = 'USR-QA-01'
                           OR role_title = 'Supervisor (Lead QA Analyst & Quality Supervisor)'
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        UPDATE users
                        SET role_title = 'Production Manager (Ring Spinning Floor - Shift B)'
                        WHERE id = 'USR-SUP-03'
                           OR role_title = 'Supervisor (Spinning Shift Supervisor)'
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        UPDATE users
                        SET role_title = 'Admin (Plant Operations Administrator)'
                        WHERE LOWER(TRIM(role)) = 'admin'
                          AND role_title = 'Admin (Plant Operations General Manager)'
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        UPDATE users
                        SET role_title = 'Production Manager'
                        WHERE LOWER(TRIM(role)) = 'production_manager'
                          AND (
                              LOWER(role_title) LIKE '%supervisor%'
                              OR LOWER(role_title) LIKE '%general manager%'
                              OR LOWER(role_title) LIKE '%operator%'
                          )
                        """
                    )
                )

                checks_by_name = {
                    chk.get("name"): str(chk.get("sqltext") or "")
                    for chk in inspector.get_check_constraints("users")
                    if chk.get("name")
                }
                existing_role_chk = checks_by_name.get("chk_users_role_allowed")
                if existing_role_chk is not None and "operator" in existing_role_chk.lower():
                    conn.execute(text("ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_role_allowed"))
                    existing_role_chk = None
                if existing_role_chk is None:
                    conn.execute(
                        text(
                            "ALTER TABLE users ADD CONSTRAINT chk_users_role_allowed "
                            "CHECK (role IN ('admin', 'production_manager'))"
                        )
                    )

        # Normalize recipient labels on existing alert records to current RBAC group names.
        if "app_notifications" in table_names:
            with active_engine.begin() as conn:
                conn.execute(
                    text(
                        """
                        UPDATE app_notifications
                        SET recipient_role = 'Production Managers'
                        WHERE recipient_role IN ('Shift Supervisors & QA Leads', 'Shift Supervisor', 'Supervisor')
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        UPDATE app_notifications
                        SET recipient_role = 'Admin'
                        WHERE recipient_role = 'Plant Operations General Manager'
                        """
                    )
                )

        # Add scoped rule and notification JSON columns on older `threshold_rules` schemas.
        if "threshold_rules" in table_names:
            rule_cols = {col["name"] for col in inspector.get_columns("threshold_rules")}
            rule_alters = []
            if "selected_scope_json" not in rule_cols:
                rule_alters.append(
                    "ALTER TABLE threshold_rules ADD COLUMN selected_scope_json TEXT DEFAULT '{}'"
                )
            if "scoped_rules_json" not in rule_cols:
                rule_alters.append(
                    "ALTER TABLE threshold_rules ADD COLUMN scoped_rules_json TEXT DEFAULT '{}'"
                )
            if "notification_settings_json" not in rule_cols:
                rule_alters.append(
                    "ALTER TABLE threshold_rules ADD COLUMN notification_settings_json TEXT DEFAULT '{}'"
                )
            with active_engine.begin() as conn:
                for stmt in rule_alters:
                    conn.execute(text(stmt))
                if "notification_settings_json" in rule_cols or rule_alters:
                    rows = conn.execute(
                        text("SELECT id, notification_settings_json FROM threshold_rules")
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
                            conn.execute(
                                text(
                                    "UPDATE threshold_rules SET notification_settings_json = :payload WHERE id = :row_id"
                                ),
                                {"payload": json.dumps(parsed), "row_id": row_id},
                            )
    except Exception as exc:
        logger.warning("Schema compatibility check skipped or warned: %s", exc)


# All 9 tables required before FastAPI accepts traffic; Alembic creates them beforehand.
REQUIRED_APPLICATION_TABLES = (
    "users",
    "threshold_rules",
    "import_batches",
    "production_records",
    "validation_quarantine_log",
    "performance_exceptions",
    "threshold_approval_requests",
    "app_notifications",
    "system_audit_logs",
)


def init_database_defaults() -> None:
    """Verify Alembic-managed PostgreSQL schema exists and initialize default threshold rules."""
    # Fail loudly on uninitialized databases rather than implicitly running `create_all()`.
    active_engine = get_active_engine()
    existing_tables = set(inspect(active_engine).get_table_names())
    missing_tables = [tbl for tbl in REQUIRED_APPLICATION_TABLES if tbl not in existing_tables]
    if missing_tables:
        raise RuntimeError(
            "Supabase PostgreSQL schema is not initialized (missing tables: "
            f"{', '.join(missing_tables)}). Run 'alembic upgrade head' before starting FastAPI."
        )
    ensure_schema_compatibility()
    if SessionLocal is None:
        settings.require_database_url()
    session = SessionLocal()
    try:
        # Ensure the singleton `default` KPI threshold row always exists before dashboard or import calls.
        rule = session.query(DBConfigRule).filter_by(id="default").first()
        if not rule:
            rule = DBConfigRule(
                id="default",
                min_target_achievement_critical=75.0,
                min_target_achievement_warning=85.0,
                max_downtime_warning_mins=45,
                max_downtime_critical_mins=75,
                stage_wastage_thresholds=json.dumps(DEFAULT_STAGE_WASTAGE_DICT),
                selected_scope_json=json.dumps({
                    "stage_name": "Ring Spinning",
                    "shifts": ["Shift A", "Shift B", "Shift C"],
                    "machines": [],
                }),
                scoped_rules_json="{}",
                notification_settings_json=json.dumps({
                    "in_app_critical_alerts": True,
                    "in_app_warning_alerts": True,
                    "notify_admins_threshold_requests": True,
                    "notify_managers_approval_status": True,
                    "sound_alert_enabled": True,
                }),
                flag_negative_wastage=True,
                enforce_unique_shift_machine_stage=True,
                last_modified_at=utc_now(),
                last_modified_by="System Initializer",
            )
            session.add(rule)

        # Guarantee a baseline system audit marker so Audit Tracker is never uninitialized.
        if session.query(DBAuditEvent).count() == 0:
            session.add(
                DBAuditEvent(
                    id="AUD-INIT-001",
                    timestamp=utc_now(),
                    user_id="USR-SYS",
                    user_name="System Database Engine",
                    user_role="Core Service",
                    category="AUTH",
                    action="INITIALIZE_PERSISTENCE",
                    details="SQLAlchemy persistent storage initialized with spinning production schemas.",
                    target_resource="Relational Database",
                    status="SUCCESS",
                )
            )

        session.commit()
    except Exception as exc:
        session.rollback()
        logger.warning("Database initialization warning: %s", exc)
    finally:
        session.close()
