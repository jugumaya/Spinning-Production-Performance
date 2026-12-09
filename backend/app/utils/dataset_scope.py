"""Active dataset batch-scoping helpers isolating single-batch, combined, and empty selections.

Data-Flow Role:
- Called across `/api/summary`, `/api/records`, `/api/exceptions`,
  `/api/rules`, and `/api/reports/*` so every dashboard chart, KPI, and table reflects the
  user's active batch (`is_active_scope == True`) or explicit `batch_id` selector without
  accidentally mixing sandbox test runs (`BATCH-TEST-*`) or superseded uploads.
"""

# Typing helpers and SQLAlchemy Session for scope queries
from typing import List, Optional, Tuple
from sqlalchemy.orm import Session

# ORM models consulted during dataset scope resolution
from backend.app.models import DBAuditEvent, DBImportBatch, DBProductionRecord


def resolve_dataset_scope(
    db: Session,
    batch_id: Optional[str] = None,
) -> Tuple[str, Optional[List[str]]]:
    """Resolve which dataset batch(es) a query should target.

    Modes returned:
    - ("none", []): Explicitly empty selection (no dataset active).
    - ("all", None): Explicit combined analysis across all production datasets.
    - ("single", [batch_id]): Explicit single batch ID requested.
    - ("active", [active_batch_id]): Single active dataset (is_active_scope == True).
    - ("legacy_unbatched", None): Legacy rows with import_batch_id IS NULL when no batches exist.
    """
    # Sentinel passed by frontend when user explicitly cleared/deactivated the dataset bar
    if batch_id == "__NONE__":
        return ("none", [])

    # Combined multi-batch view spanning all production uploads
    if batch_id == "ALL":
        return ("all", None)

    # Explicit batch filter selected by user or report export
    if batch_id:
        return ("single", [batch_id])

    # Default Active Dataset resolution: strictly isolated to ONE active production batch.
    active_query = (
        db.query(DBImportBatch)
        .filter(~DBImportBatch.id.like("BATCH-TEST-%"))
        .filter(DBImportBatch.status.notin_(["failed", "superseded", "uploaded"]))
        .filter(DBImportBatch.is_active_scope == True)
        .order_by(DBImportBatch.upload_date.desc())
    )
    active_batches = active_query.all()
    if active_batches:
        return ("active", [active_batches[0].id])

    # Check if user explicitly deactivated active dataset after the latest dataset activation/upload
    latest_deactivation = (
        db.query(DBAuditEvent)
        .filter(DBAuditEvent.action == "ACTIVE_DATASET_DEACTIVATED")
        .order_by(DBAuditEvent.timestamp.desc())
        .first()
    )
    latest_activation = (
        db.query(DBAuditEvent)
        .filter(
            DBAuditEvent.action.in_([
                "ACTIVE_DATASET_SWITCHED",
                "IMPORT_PRODUCTION_BATCH",
                "BATCH_RELEASED_TO_KPI",
            ])
        )
        .order_by(DBAuditEvent.timestamp.desc())
        .first()
    )
    if latest_deactivation is not None:
        if (
            latest_activation is None
            or latest_deactivation.timestamp >= latest_activation.timestamp
        ):
            return ("none", [])

    # Legacy compatibility: if existing DB has validated production batches without is_active_scope
    latest_validated = (
        db.query(DBImportBatch)
        .filter(~DBImportBatch.id.like("BATCH-TEST-%"))
        .filter(
            DBImportBatch.status == "validated",
            DBImportBatch.invalid_rows == 0,
            DBImportBatch.valid_rows > 0,
        )
        .order_by(DBImportBatch.upload_date.desc())
        .first()
    )
    if latest_validated:
        return ("active", [latest_validated.id])

    # Check if any production batch exists (e.g. validation_required with no active batch)
    any_prod_batch = (
        db.query(DBImportBatch.id)
        .filter(~DBImportBatch.id.like("BATCH-TEST-%"))
        .filter(DBImportBatch.status != "failed")
        .first()
    )
    if any_prod_batch:
        return ("none", [])

    # Fresh DB check: only allow unbatched legacy records if they exist
    has_unbatched = (
        db.query(DBProductionRecord.id)
        .filter(DBProductionRecord.import_batch_id.is_(None))
        .first()
    )
    if has_unbatched:
        return ("legacy_unbatched", None)

    return ("none", [])


def apply_record_batch_scope(
    query,
    db: Session,
    batch_id: Optional[str] = None,
):
    """Filter a SQLAlchemy query over DBProductionRecord to the resolved dataset scope."""
    mode, batch_ids = resolve_dataset_scope(db, batch_id)
    # Empty scope uses an impossible ID match so callers still receive a valid 0-row SQLAlchemy query.
    if mode == "none":
        return query.filter(DBProductionRecord.id == "__NONE__")
    if mode in {"single", "active"} and batch_ids:
        return query.filter(DBProductionRecord.import_batch_id.in_(batch_ids))
    if mode == "legacy_unbatched":
        return query.filter(DBProductionRecord.import_batch_id.is_(None))
    return query
