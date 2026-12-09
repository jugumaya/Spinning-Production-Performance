# Backend Implementation & Data Models (`BACKEND_IMPLEMENTATION.md`)

**Runtime Stack:** Python `3.11+` · FastAPI (`>=0.110.0`) · Uvicorn (`>=0.28.0`) · SQLAlchemy `2.x` (`>=2.0.0`) · Psycopg `3` (`psycopg[binary]`) · Pydantic `v2` (`>=2.6.0`) · Alembic (`>=1.13.0`)  
**Data & Export Libraries:** `pandas`, `numpy`, `openpyxl`, `xlrd`, `python-jose[cryptography]`, `httpx`, `python-multipart`

---

## 1. Application Entry Point & Four-Tier Architecture (`backend/app/main.py`)

The FastAPI backend strictly enforces a **four-tier layered separation**:
1. **API Routers (`backend/app/api/` — 11 modules, 57 route decorators):** Handle HTTP routing, dependency injection (`Depends(get_current_user)`, `require_admin`, etc.), Pydantic binding, and JSON/Streaming responses. Zero SQL queries or Pandas KPI math reside inside routers.
2. **Domain & Computational Services (`backend/app/services/` — 14 modules):** Encapsulate all KPI math, Two-Tier spreadsheet validation, staging & quarantine persistence, exception scoring, RBAC user governance, audit logging, and binary report generation.
3. **Pydantic v2 Schemas & Domain Utilities (`backend/app/schemas/` — 5 modules, `backend/app/utils/` — 7 modules):** Strict request/response contracts and centralized helpers for ERP headers, formula sanitization, date ranges, dataset scoping, and upload storage.
4. **SQLAlchemy ORM Models & Pooler Client (`backend/app/models/` — 8 modules / 9 tables, `backend/app/database/supabase_client.py`):** Maps cleanly 1:1 to Supabase PostgreSQL `15+` (`163` columns, `13` indexes, `0` DDL foreign keys).

### Startup Lifecycle & Global Error Handlers (`main.py` & `backend.py`)
- Root shim `backend.py` exposes `app` (`uvicorn backend:app`) alongside `backend/app/main.py:app`.
- `lifespan(_app)` executes `settings.require_database_url()` (failing fast if Supabase PostgreSQL credentials are absent or invalid) and `init_database_defaults()` (`bootstrap_service.py` asserts all 9 tables exist, seeds baseline `'default'` `threshold_rules` if absent, removes any legacy `USR-DEMO-DISHA` record, and normalizes legacy role strings without seeding users).
- Global exception handlers normalize `HTTPException`, `RequestValidationError` (`422`), `SQLAlchemyError` (`503` without leaking SQL/hostnames), and uncaught `Exception` (`500`).
- CORS middleware enforces `settings.CORS_ORIGINS` and optional `settings.CORS_ORIGIN_REGEX` (`^https://.*\.vercel\.app$` in `render.yaml`).

---

## 2. Core Configuration, Security & Database Pooler (`backend/app/core/` & `database/`)

- **`core/config.py` (`Settings`):** Loads `.env` / `backend/.env` non-destructively, supports `DATABASE_URL` / `SUPABASE_DB_URL`, libpq key-value strings, or discrete `DB_*` / `PG*` parameters, enforces `postgresql+psycopg://` (Supabase PostgreSQL), appends `sslmode=require` on remote hosts, and detects Supabase PgBouncer poolers (`IS_SUPABASE_POOLER`).
- **`core/security.py`:** Verifies Supabase Auth JWTs (`ES256`/`RS256` via `{SUPABASE_URL}/auth/v1/.well-known/jwks.json` using thread-safe `300s` `_JWKS_CACHE` + key-rotation fallback, plus optional `HS256` via `SUPABASE_JWT_SECRET`). Unconditionally rejects `alg: none`, expired tokens, or non-`authenticated` role claims.
- **`core/dependencies.py`:** Enforces **DB-backed two-role RBAC** (`admin`, `production_manager`). Never auto-provisions unrecognized accounts (`HTTP 403 Forbidden`). Exposes `get_current_user`, `get_optional_current_user`, `require_production_manager_or_admin`, `require_admin`, and `require_audit_reader`.
- **`database/supabase_client.py`:** Configures SQLAlchemy `create_engine` with `pool_pre_ping=True`, `pool_recycle=300`, `pool_size=5`, `max_overflow=10`, and automatic `connect_args={"prepare_threshold": None}` whenever `IS_SUPABASE_POOLER` is `True` (preventing PgBouncer `DuplicatePreparedStatement` failures).

---

## 3. Router & Service Responsibility Matrix

### Routers (`backend/app/api/` — 11 Files, 57 Endpoints)
| Router | Route Count | Prefix | Primary Endpoints |
| :--- | :---: | :--- | :--- |
| `health.py` | 1 | *(root)* | `GET /api/health` (`SELECT 1` DB probe) |
| `auth.py` | 4 | `/api/auth` | `/session`, `/me`, `/sync`, `/logout` |
| `dashboard.py` | 2 | `/api` | `GET /api/summary`, `GET /api/records` |
| `data_import.py` | 12 | *(root)* | `/api/import/specification`, `/template`, `/upload-file/stage`, `/upload`, `/upload-file`, `/imports/*`, `/datasets/deactivate` |
| `validation.py` | 8 | *(root)* | `/api/records/edit`, `/by-index/{row_index}`, `/validation-errors`, `/validation/revalidate`, `/resolve-issue`, `/release-kpi`, `/export-xlsx`, `/export-clean` |
| `threshold.py` | 7 | *(root)* | `/api/rules`, `/api/rules/machines`, `PUT /api/rules`, `/api/threshold-requests/*` (`GET`, `POST`, `PATCH`, `PUT`) |
| `exception.py` | 4 | `/api/exceptions` | `GET /api/exceptions`, `PATCH`/`PUT /api/exceptions/{id}`, `POST /api/exceptions/bulk-status` |
| `notification.py` | 7 | `/api/notifications` | `/settings` (`GET`, `PUT`), `/notifications`, `/{id}/read`, `/mark-all-read`, `/{id}/acknowledge` (`PATCH`, `PUT`) |
| `audit.py` | 5 | *(root)* | `GET`/`POST /api/audit-events` + `PUT`/`PATCH`/`DELETE /api/audit-events/{id}` (`403 AUDIT_IMMUTABILITY_ENFORCED`) |
| `reports.py` | 2 | `/api/reports` | `GET /api/reports/preview/{report_type}`, `GET /api/reports/export/{report_type}` |
| `users.py` | 5 | `/api/users` | `GET`, `POST`, `PATCH`, `PUT`, `DELETE` (`require_admin`) |

### Domain Services (`backend/app/services/` — 14 Modules)
- `auth_service.py` — Serializes verified user profile + permission map (`build_user_session`).
- `user_service.py` — Admin user & role governance CRUD (`admin`, `production_manager`), duplicate checks (`409`), self-lockout blocks (`400`), and audit logging.
- `bootstrap_service.py` — Startup table verification, default `'default'` `threshold_rules` initialization, legacy role normalization, and demo-user purge.
- `data_import_service.py` — File staging (`database/uploads/`), CSV/XLS/XLSX parsing, Tier 1/2 validation invocation, quarantine persistence, exception scoring, and batch activation/deletion.
- `validation_service.py` — Pure Two-Tier validator emitting `MISSING_FIELD`, `INVALID_DATE`, `INVALID_CATEGORY`, `INVALID_TYPE`, `NEGATIVE_QTY`, `INVALID_TARGET`, `OUT_OF_RANGE`, `INCONSISTENT_WASTAGE`, `DUPLICATE_RECORD`, and non-blocking `>150%` warnings.
- `validation_workflow_service.py` — Transactional Edit (`audit_note`), Soft Delete (`deletion_reason`), batch revalidation, warning sign-off, KPI release gate (`invalid_rows == 0`), and clean CSV/XLSX export.
- `kpi_service.py` — Pandas/NumPy Ratio-of-Sums engine computing Plant, Stage, Shift, Machine, and Date series strictly over `is_valid=True AND is_deleted=False` rows.
- `dashboard_service.py` — Dataset scope resolution (`dataset_scope.py`), KPI quarantine blocking (`kpi_blocked`), and exception totals.
- `production_service.py` — Scoped queries returning active, unvalidated, or soft-deleted `production_records`.
- `threshold_service.py` — Deterministic scoped precedence (`stage||shift||machine`), rule updates, approval request lifecycle, and automatic exception recalculation.
- `exception_service.py` — Evaluates `PRF-01`/`02`, `WST-01`/`02`, and `DWN-01`/`02`; manages 4-stage incident triage (`New Alert` -> `Resolved`) and bulk status transitions.
- `notification_service.py` — Dispatches alerts, manages unread state, acknowledges alerts, and persists 5 notification toggle settings.
- `audit_service.py` — Append-only writer/reader for `system_audit_logs` (zero IP tracking).
- `report_service.py` — Powers 10 report types (`production`, `machine_performance`, `shift_performance`, `wastage_analysis`, `efficiency`, `downtime`, `target_vs_actual`, `validation`, `exception_analytics`, `audit_tracker`) with pure-Python `%PDF-1.4` (`_BlueWhitePdfDocument`), OpenPyXL `.xlsx`, and formula-sanitized CSVs.

---

## 4. SQLAlchemy ORM Models & Pydantic v2 Schemas

### SQLAlchemy ORM Classes (`backend/app/models/` — 8 Modules, 9 Tables, 163 Columns, 13 Indexes, 0 DDL FKs)
| # | ORM Class | Module | Table | Cols | Key Constraints & Indexes |
| :---: | :--- | :--- | :--- | :---: | :--- |
| 1 | `DBUser` | `models/user.py` | `users` | 13 | PK `id`; Unique `supabase_user_id` (`uq_users_supabase_user_id`), `username`, `email`; `chk_users_role_allowed` (`admin`, `production_manager`) |
| 2 | `DBConfigRule` | `models/threshold.py` | `threshold_rules` | 13 | PK `id` (`'default'`) |
| 3 | `DBImportBatch` | `models/batch.py` | `import_batches` | 22 | PK `id` |
| 4 | `DBProductionRecord` | `models/production.py` | `production_records` | 28 | PK `id`; `idx_prod_rec_batch`, `idx_prod_rec_stage_shift_date`, `idx_prod_rec_machine`, `idx_prod_rec_validity` |
| 5 | `DBValidationError` | `models/production.py` | `validation_quarantine_log` | 21 | PK `id`; `idx_validation_batch` |
| 6 | `DBPerformanceException` | `models/exception.py` | `performance_exceptions` | 23 | PK `id`; `idx_exceptions_status_sev`, `idx_exceptions_machine`, `idx_exceptions_record` |
| 7 | `DBThresholdApprovalRequest` | `models/threshold.py` | `threshold_approval_requests` | 14 | PK `id` |
| 8 | `DBAppNotification` | `models/notification.py` | `app_notifications` | 14 | PK `id`; `idx_notifications_read` (`read_status`, `created_at`) |
| 9 | `DBAuditEvent` | `models/audit.py` | `system_audit_logs` | 15 | PK `id`; `idx_audit_logs_timestamp`, `idx_audit_logs_user`, `idx_audit_logs_category` *(zero IP column)* |

### Pydantic v2 Schema Modules (`backend/app/schemas/` — 5 Modules)
- `schemas/user.py`: `UserProfileSchema`, `UserCreateRequest`, `UserUpdateRequest`, `AuthSyncRequest`, `AuditEventCreateRequest`, `AuditEventSchema`.
- `schemas/production.py`: `ProductionRecordInput`, `UploadBatchRequest`, `ProductionRecordSchema`, `ImportBatchSchema`, `FormatVerificationSchema`, `DatasetSummaryResponse`.
- `schemas/validation.py`: `ValidationErrorSchema`, `RecordEditRequest`, `ResolveIssueRequest`, `RevalidateRequest`, `ReleaseKpiRequest`.
- `schemas/threshold.py`: `StageWastageLimit`, `ScopedThresholdOverride`, `ConfigurableRulesSchema`, `NotificationSettingsSchema`, `ThresholdApprovalCreateRequest`, `ThresholdApprovalDecisionRequest`, `ThresholdApprovalRequestSchema`.
- `schemas/exception.py`: `ExceptionReviewNoteSchema`, `PerformanceExceptionSchema`, `ExceptionUpdateRequest`, `ExceptionBulkStatusRequest`.

### Utilities (`backend/app/utils/` — 7 Domain Modules)
- `constants.py` — Two-role RBAC lists, 6 canonical stages, 16 default machines, 3 shifts, stage wastage defaults.
- `dataset_scope.py` — `resolve_dataset_scope()` supporting active scope, specific `batch_id`, `ALL`, and `__NONE__`.
- `date_range.py` & `datetime_utils.py` — Bounded date validation (`422` when `start_date > end_date`) and UTC timestamps.
- `erp_headers.py` — 50+ spreadsheet alias mappings across 8 required and 4 optional ERP fields.
- `spreadsheet_parser.py` — Safe `.csv`, `.xls`, and `.xlsx` reader enforcing `20 MB` ceiling (`HTTP 400`).
- `upload_storage.py` — `sanitize_download_filename()`, `sanitize_spreadsheet_cell()` formula neutralization, and `database/uploads/` archival.
