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

# Stdlib logging and OS env access for configurable log verbosity
import logging
import os
# Async context manager used for FastAPI startup/shutdown lifecycle
from contextlib import asynccontextmanager

# FastAPI core classes and request/exception types
from fastapi import FastAPI, HTTPException, Request
# Built-in Pydantic validation exception triggered on invalid request payloads
from fastapi.exceptions import RequestValidationError
# Cross-Origin Resource Sharing middleware allowing the React SPA to call FastAPI
from fastapi.middleware.cors import CORSMiddleware
# Standardized JSON error response builder
from fastapi.responses import JSONResponse
# Base SQLAlchemy exception class caught globally to hide raw SQL errors from clients
from sqlalchemy.exc import SQLAlchemyError

# Aggregated list of domain API routers registered in backend/app/api/__init__.py
from backend.app.api import ALL_ROUTERS
# Singleton runtime configuration (DB URL, CORS origins, Supabase Auth settings)
from backend.app.core.config import settings
# Startup bootstrap helper creating tables, default threshold rules, and baseline roles/users
from backend.app.services.bootstrap_service import init_database_defaults

# Configure structured application-wide logging format before importing or running routes.
logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
# Application logger shared by global exception handlers and startup diagnostics
logger = logging.getLogger("eurobangla.main")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Run startup database validation and baseline initialization before serving HTTP traffic."""
    # Fail fast at boot if Supabase PostgreSQL credentials are missing or still placeholders
    settings.require_database_url()
    # Ensure ORM tables, default KPI threshold rules, and schema compatibility checks pass
    init_database_defaults()
    # Record non-sensitive startup diagnostics (env and DB config source)
    logger.info(
        "FastAPI startup complete (env=%s, backend=Supabase PostgreSQL, db_source=%s)",
        settings.APP_ENV,
        settings.DB_CONFIG_SOURCE,
    )
    # Yield control back to FastAPI so it begins accepting HTTP requests
    yield


# Instantiate the primary FastAPI application and attach interactive OpenAPI docs.
app = FastAPI(
    title=settings.PROJECT_NAME,  # Shown in OpenAPI /docs and /redoc UI
    description="Authoritative Python FastAPI backend service powering spinning mill production data validation, Pandas/NumPy KPI calculations, persistent PostgreSQL / Supabase storage, and exception detection.",
    version=settings.API_VERSION,  # Matches current semantic API release version
    docs_url="/docs",  # Swagger UI endpoint
    redoc_url="/redoc",  # ReDoc API reference endpoint
    lifespan=lifespan,  # Executes DB verification and bootstrap seeding on startup
)

# Restrict CORS origins to configured frontend URLs while allowing authenticated requests.
cors_kwargs = {
    "allow_origins": settings.CORS_ORIGINS,  # Explicit React dev and production frontend URLs
    "allow_credentials": True,  # Allow Authorization Bearer headers and cookies across origins
    "allow_methods": ["*"],  # Permit GET, POST, PUT, PATCH, DELETE, OPTIONS
    "allow_headers": ["*"],  # Permit Authorization, Content-Type, and proxy headers
}
# Optionally match dynamic preview deploy origins (e.g. Vercel preview subdomains) via regex
if settings.CORS_ORIGIN_REGEX:
    cors_kwargs["allow_origin_regex"] = settings.CORS_ORIGIN_REGEX

# Attach CORS middleware before routers so preflight OPTIONS requests succeed on all routes
app.add_middleware(CORSMiddleware, **cors_kwargs)


# Normalize expected HTTPException errors (401/403/404/422) into consistent JSON responses
@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    """Return structured JSON error payloads for expected HTTP errors (401/403/404/422)."""
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail}, headers=exc.headers)


# Format FastAPI/Pydantic request validation failures with field-level error metadata
@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    """Return field-level validation details when request JSON or query params fail Pydantic parsing."""
    return JSONResponse(
        status_code=422,
        content={"detail": "Request validation failed.", "errors": exc.errors()},
    )


# Intercept SQLAlchemy / Psycopg errors globally so database internals never leak to clients
@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(request: Request, exc: SQLAlchemyError):
    """Hide raw SQL driver tracebacks and respond with HTTP 503 when database queries fail."""
    logger.error("Database error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=503,
        content={"detail": "Database service is currently unavailable. Please verify database connectivity and try again."},
    )


# Catch-all handler preventing uncaught exceptions from exposing Python stack traces in responses
@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Catch unexpected server faults safely and log stack traces without leaking internals."""
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error while processing the request."},
    )


# Register all layer-based API routers (auth, health, dashboard, import, validation, exceptions, rules, reports, notifications, audit)
for router in ALL_ROUTERS:
    app.include_router(router)

# Support direct execution (`python -m backend.app.main`) during local development
if __name__ == "__main__":
    import uvicorn

    uvicorn.run("backend.app.main:app", host=settings.FASTAPI_HOST, port=settings.FASTAPI_PORT, reload=True)
