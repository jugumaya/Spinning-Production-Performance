"""FastAPI router registry exporting all layer-based API endpoint routers."""

from backend.app.api.audit import router as audit_router
from backend.app.api.auth import router as auth_router
from backend.app.api.dashboard import router as dashboard_router
from backend.app.api.data_import import router as data_import_router
from backend.app.api.exception import router as exception_router
from backend.app.api.health import router as health_router
from backend.app.api.maintenance import router as maintenance_router
from backend.app.api.notification import router as notification_router
from backend.app.api.reports import router as reports_router
from backend.app.api.threshold import router as threshold_router
from backend.app.api.validation import router as validation_router

ALL_ROUTERS = [
    health_router,
    auth_router,
    dashboard_router,
    data_import_router,
    validation_router,
    exception_router,
    threshold_router,
    maintenance_router,
    notification_router,
    audit_router,
    reports_router,
]

__all__ = [
    "ALL_ROUTERS",
    "audit_router",
    "auth_router",
    "dashboard_router",
    "data_import_router",
    "exception_router",
    "health_router",
    "maintenance_router",
    "notification_router",
    "reports_router",
    "threshold_router",
    "validation_router",
]
