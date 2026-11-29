"""Startup schema-compatibility checks and baseline database initialization service.

Architectural Role (Service Layer — Application Bootstrap):
- Executed once during FastAPI lifespan startup (`backend/app/main.py`).
- Runs idempotent `CREATE TABLE IF NOT EXISTS` (`Base.metadata.create_all`) and non-breaking
  column drift checks before seeding default threshold rules, baseline audit marker, and
  RBAC user profiles (with optional `ENABLE_DEMO_SEED` operational sample data).
"""

import json
import logging
from datetime import datetime, timezone

from sqlalchemy import inspect, text

from backend.app.core.config import settings
from backend.app.database.supabase_client import Base, SessionLocal, get_active_engine
from backend.app.models import (
    DBAppNotification,
    DBAuditEvent,
    DBConfigRule,
    DBImportBatch,
    DBMaintenanceIncident,
    DBProductionRecord,
    DBUser,
)
from backend.app.utils.constants import (
    DEFAULT_STAGE_WASTAGE_DICT,
    INITIAL_MAINTENANCE_INCIDENTS_DATA,
    INITIAL_RAW_BENCHMARK,
)
from backend.app.utils.datetime_utils import as_utc_datetime, utc_now

logger = logging.getLogger("eurobangla.bootstrap")


def ensure_schema_compatibility() -> None:
    """Startup schema-drift safety check: adds missing non-breaking columns when upgrading older DBs."""
    try:
        active_engine = get_active_engine()
        inspector = inspect(active_engine)
        table_names = set(inspector.get_table_names())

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
                        SET role_title = 'Demo Account — Production Manager (QA & Testing)'
                        WHERE id = 'USR-DEMO-DISHA'
                           OR role_title = 'Demo Account — Shift Supervisor (QA & Testing)'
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
                          )
                        """
                    )
                )

                if active_engine.dialect.name != "sqlite":
                    existing_checks = {
                        chk.get("name")
                        for chk in inspector.get_check_constraints("users")
                        if chk.get("name")
                    }
                    if "chk_users_role_allowed" not in existing_checks:
                        conn.execute(
                            text(
                                "ALTER TABLE users ADD CONSTRAINT chk_users_role_allowed "
                                "CHECK (role IN ('admin', 'operator', 'production_manager'))"
                            )
                        )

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


def init_database_defaults() -> None:
    """Initialize essential threshold rules, auth accounts, and system metadata.

    Operational production/maintenance/notification sample data is ONLY seeded when
    `ENABLE_DEMO_SEED=true` so fresh ERP databases remain cleanly empty until upload.
    """
    active_engine = get_active_engine()
    Base.metadata.create_all(bind=active_engine)
    ensure_schema_compatibility()
    if SessionLocal is None:
        settings.require_database_url()
    session = SessionLocal()
    try:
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

        if settings.ENABLE_DEMO_SEED:
            if session.query(DBMaintenanceIncident).count() == 0:
                for item in INITIAL_MAINTENANCE_INCIDENTS_DATA:
                    session.add(
                        DBMaintenanceIncident(
                            id=item["id"],
                            machine_id=item["machine_id"],
                            stage_name=item["stage_name"],
                            shift_name=item["shift_name"],
                            log_date=item["log_date"],
                            duration_mins=int(item["duration_mins"]),
                            downtime_type=item["downtime_type"],
                            reason_code=item["reason_code"],
                            reason_category=item["reason_category"],
                            description=item["description"],
                            corrective_action=item.get("corrective_action", ""),
                            technician_name=item.get("technician_name", "Maintenance Team"),
                            status=item.get("status", "Resolved"),
                            production_order_id=item.get("production_order_id", ""),
                            estimated_output_loss_kg=float(item.get("estimated_output_loss_kg", 0.0)),
                            created_at=as_utc_datetime(item.get("created_at")) or utc_now(),
                            resolved_at=as_utc_datetime(item.get("resolved_at")),
                        )
                    )

            if session.query(DBProductionRecord).count() == 0:
                existing_batch = session.query(DBImportBatch).filter_by(id="BATCH-INITIAL-01").first()
                if not existing_batch:
                    session.add(
                        DBImportBatch(
                            id="BATCH-INITIAL-01",
                            filename="EuroBangla_Clean_Production_Benchmark.csv",
                            upload_date=utc_now(),
                            uploaded_by="Jugumaya Saha Disha",
                            uploaded_by_id="USR-QA-01",
                            user_role="Production Manager (Lead QA & Spinning Operations)",
                            total_rows=len(INITIAL_RAW_BENCHMARK),
                            valid_rows=len(INITIAL_RAW_BENCHMARK),
                            invalid_rows=0,
                            exceptions_detected=2,
                            status="completed",
                            parent_batch_id=None,
                            version=1,
                            correction_cycle=0,
                            is_corrected_batch=False,
                            is_active_scope=True,
                        )
                    )

                for idx, r in enumerate(INITIAL_RAW_BENCHMARK):
                    out_q = float(r["output_qty_kg"])
                    tgt_q = float(r["target_qty_kg"])
                    inp_q = float(r["input_qty_kg"])
                    ach = round((out_q / tgt_q) * 100.0, 2) if tgt_q > 0 else 0.0
                    wst_kg = round(inp_q - out_q, 2)
                    wst_pct = round((wst_kg / inp_q) * 100.0, 2) if inp_q > 0 else 0.0
                    eff = round((out_q / inp_q) * 100.0, 2) if inp_q > 0 else 0.0

                    session.add(
                        DBProductionRecord(
                            id=f"REC-{idx+1:04d}",
                            import_batch_id="BATCH-INITIAL-01",
                            row_index=idx,
                            production_order_id=r["production_order_id"],
                            log_date=r["log_date"],
                            stage_name=r["stage_name"],
                            machine_id=r["machine_id"],
                            shift_name=r["shift_name"],
                            output_qty_kg=out_q,
                            target_qty_kg=tgt_q,
                            input_qty_kg=inp_q,
                            downtime_mins=int(r.get("downtime_mins", 0)),
                            batch_no=r.get("batch_no", "BATCH-STD"),
                            operator_name=r.get("operator_name", "Unassigned"),
                            yarn_count=r.get("yarn_count", "30s Ne Combed"),
                            target_achievement_pct=ach,
                            wastage_qty_kg=wst_kg,
                            wastage_pct=wst_pct,
                            efficiency_pct=eff,
                            is_valid=True,
                            validation_errors_json="[]",
                            raw_record_json=json.dumps(r),
                        )
                    )

            if session.query(DBAppNotification).count() == 0:
                session.add(
                    DBAppNotification(
                        id="NOTIF-EX-001",
                        category="PRODUCTION_EXCEPTION",
                        severity="critical",
                        title="CRITICAL ALERT: Severe Target Deficit on Ring Spinning RF-08",
                        description="Machine RF-08 recorded only 78.1% Target Achievement (2420 kg actual vs 3100 kg planned) during Shift A (Morning Shift) due to prolonged traveler breakdown (85 mins downtime).",
                        related_record_id="REC-0013",
                        related_module="exceptions",
                        created_at=datetime(2026, 10, 26, 8, 15, 0, tzinfo=timezone.utc),
                        read_status="unread",
                        recipient_role="Production Managers",
                        acknowledged=False,
                        metadata_json=json.dumps({"machine_id": "RF-08", "stage_name": "Ring Spinning", "shift_name": "Shift A"}),
                    )
                )
                session.add(
                    DBAppNotification(
                        id="NOTIF-THR-001",
                        category="THRESHOLD_APPROVAL",
                        severity="warning",
                        title="PENDING APPROVAL: Wastage Threshold Request for Carding",
                        description="Production Manager Rashidul Hasan requested temporary 0.5% wastage tolerance increase for Carding stage due to high trash content in raw cotton Lot #B-9022.",
                        related_record_id="REQ-THR-001",
                        related_module="rules",
                        created_at=datetime(2026, 10, 26, 7, 45, 0, tzinfo=timezone.utc),
                        read_status="unread",
                        recipient_role="Admin",
                        acknowledged=False,
                        metadata_json=json.dumps({"stage_name": "Carding", "proposed_value": 6.0}),
                    )
                )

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
                    ip_address="127.0.0.1",
                )
            )

        if session.query(DBUser).count() == 0:
            now_dt = utc_now()
            seed_users = [
                ("USR-QA-01", "disha.qa", "jugumayasahadisha@gmail.com", "Jugumaya Saha Disha", "production_manager", "Production Manager (Lead QA & Spinning Operations)", "Quality Assurance & Spinning Operations", "JD"),
                ("USR-GM-02", "tariqul.gm", "tariqul.islam@eurobangla-it.com", "Engr. Tariqul Islam", "admin", "Admin (Plant Operations Administrator)", "Executive Plant Administration", "TI"),
                ("USR-SUP-03", "rashidul.sup", "rashidul.hasan@eurobangla-it.com", "Rashidul Hasan", "production_manager", "Production Manager (Ring Spinning Floor - Shift B)", "Ring Spinning Floor - Shift B (Evening Shift)", "RH"),
                ("USR-OP-04", "karim.op", "karim.uddin@eurobangla-it.com", "Karim Uddin", "operator", "Operator (Spinning Frame Mill Operator)", "Ring Frame Bank #3", "KU"),
            ]
            for uid, uname, uemail, fname, urole, rtitle, dept, initials in seed_users:
                session.add(
                    DBUser(
                        id=uid,
                        username=uname,
                        email=uemail,
                        full_name=fname,
                        role=urole,
                        role_title=rtitle,
                        department=dept,
                        avatar_initials=initials,
                        password_hash=None,
                        is_active=True,
                        created_at=now_dt,
                    )
                )

        if not session.query(DBUser).filter(DBUser.username == "disha").first():
            session.add(
                DBUser(
                    id="USR-DEMO-DISHA",
                    username="disha",
                    email="disha.demo@eurobangla-it.com",
                    full_name="Disha (Demo Testing Account)",
                    role="production_manager",
                    role_title="Demo Account — Production Manager (QA & Testing)",
                    department="Quality Assurance & Spinning Operations (Demo)",
                    avatar_initials="DD",
                    password_hash=None,
                    is_active=True,
                    created_at=utc_now(),
                )
            )

        session.commit()
    except Exception as exc:
        session.rollback()
        logger.warning("Database initialization warning: %s", exc)
    finally:
        session.close()
