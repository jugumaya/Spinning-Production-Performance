"""Public FastAPI and Supabase PostgreSQL connectivity healthcheck router.

Architectural Role (API Layer — Health / Readiness):
- Intentionally unauthenticated so load balancers, uptime monitors, and diagnostic
  probes can check API readiness and database connectivity without a Supabase JWT.
- Exposes `engine` at module scope so automated test fixtures can monkeypatch
  database connectivity checks cleanly.
"""

# UTC timestamp generator for live healthcheck heartbeat
from datetime import datetime, timezone

# FastAPI routing, HTTP 503 response, and SQLAlchemy text query probe
from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

# Runtime version metadata and global SQLAlchemy engine reference
from backend.app.core.config import settings
from backend.app.database.supabase_client import engine

# Unauthenticated router exposed for Render/uptime readiness probes
router = APIRouter(tags=["Health"])


@router.get("/api/health")
def get_health():
    """Health & Database Readiness Check.

    - Endpoint: `GET /api/health` (Public, no Bearer JWT required)
    - Request Source: Render healthcheck (`render.yaml`), browser diagnostics, `test_api.py`
    - Parameters / Payload: None
    - Router / Service: `health.py:get_health()` -> `supabase_client.engine`
    - Database Interaction: Executes `SELECT 1` read-only connection probe against Supabase PostgreSQL
    - Response: `200 OK` JSON `{ status, backend, architecture_version, database, is_postgres, zero_erp_mutation, canonical_modules, timestamp }`
    - Error Responses: `503 Service Unavailable` when `DATABASE_URL` is unconfigured or `SELECT 1` fails
    """
    # Return 503 immediately if Supabase DB env config was not initialized
    if engine is None:
        return JSONResponse(
            status_code=503,
            content={"status": "unavailable", "detail": "Supabase PostgreSQL DATABASE_URL is not configured"},
        )
    # Run lightweight SQL connectivity check against Supabase PostgreSQL / PgBouncer
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return JSONResponse(
            status_code=503,
            content={"status": "unavailable", "detail": "PostgreSQL is not ready"},
        )

    # Report healthy API + database readiness payload
    return {
        "status": "healthy",
        "backend": "Python FastAPI",
        "architecture_version": settings.API_VERSION,
        "database": "Supabase PostgreSQL",
        "is_postgres": True,
        "zero_erp_mutation": True,
        "canonical_modules": 14,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
