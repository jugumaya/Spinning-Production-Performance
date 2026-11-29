"""EuroBangla IT - Spinning Production Performance Monitoring, Analysis & Exception Detection System
Authoritative Python FastAPI Application Entry Point: backend/app/main.py
Framework: Python 3.11+ + FastAPI + SQLAlchemy 2.x + Psycopg 3 (Supabase PostgreSQL) + Pandas + NumPy

Architectural Overview (Layer-Based Modular Backend + React SPA Client):
1. Presentation Tier (Frontend): React + TypeScript SPA (`frontend/src/`) communicating over HTTP + Supabase JWTs.
2. API Layer (`backend/app/api/`): Thin FastAPI routers enforcing auth/RBAC, parsing HTTP requests,
   and returning JSON/CSV/XLSX/PDF responses.
3. Service Layer (`backend/app/services/`): Business workflows, KPI formulas, Tier 1/2 validation,
   bootstrap schema/seed logic, and report-building services.
4. Data / Model Layer (`backend/app/models/`, `backend/app/database/supabase_client.py`): SQLAlchemy 2.x ORM
   classes mapped to Supabase PostgreSQL.
"""

import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from backend.app.api import ALL_ROUTERS
from backend.app.core.config import settings
from backend.app.services.bootstrap_service import init_database_defaults

# Configure structured application-wide logging format before importing or running routes.
logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("eurobangla.main")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Run startup database validation and baseline initialization before serving HTTP traffic."""
    settings.require_database_url()
    init_database_defaults()
    logger.info(
        "FastAPI startup complete (env=%s, backend=Supabase PostgreSQL, db_source=%s, demo_seed=%s)",
        settings.APP_ENV,
        settings.DB_CONFIG_SOURCE,
        settings.ENABLE_DEMO_SEED,
    )
    yield


# Instantiate the primary FastAPI application and attach interactive OpenAPI docs.
app = FastAPI(
    title=settings.PROJECT_NAME,
    description="Authoritative Python FastAPI backend service powering spinning mill production data validation, Pandas/NumPy KPI calculations, persistent PostgreSQL / Supabase storage, and exception detection.",
    version=settings.API_VERSION,
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# Restrict CORS origins to configured frontend URLs while allowing authenticated requests.
cors_kwargs = {
    "allow_origins": settings.CORS_ORIGINS,
    "allow_credentials": True,
    "allow_methods": ["*"],
    "allow_headers": ["*"],
}
if settings.CORS_ORIGIN_REGEX:
    cors_kwargs["allow_origin_regex"] = settings.CORS_ORIGIN_REGEX

app.add_middleware(CORSMiddleware, **cors_kwargs)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    """Return structured JSON error payloads for expected HTTP errors (401/403/404/422)."""
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail}, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    """Return field-level validation details when request JSON or query params fail Pydantic parsing."""
    return JSONResponse(
        status_code=422,
        content={"detail": "Request validation failed.", "errors": exc.errors()},
    )


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(request: Request, exc: SQLAlchemyError):
    """Hide raw SQL driver tracebacks and respond with HTTP 503 when database queries fail."""
    logger.error("Database error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=503,
        content={"detail": "Database service is currently unavailable. Please verify database connectivity and try again."},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Catch unexpected server faults safely and log stack traces without leaking internals."""
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error while processing the request."},
    )


# Register all layer-based API routers
for router in ALL_ROUTERS:
    app.include_router(router)

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("backend.app.main:app", host=settings.FASTAPI_HOST, port=settings.FASTAPI_PORT, reload=True)
