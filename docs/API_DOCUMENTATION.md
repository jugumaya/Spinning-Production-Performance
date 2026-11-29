# REST API Documentation (`API_DOCUMENTATION.md`)

**Project:** Spinning Production Performance Monitoring, Analysis and Exception Detection System (Euro Bangla IT – Spinning Division)  
**Server:** Python FastAPI (`backend/app/main.py`) — **11 routers**, **56 endpoint handlers** (**62 HTTP route bindings** including alias methods).  
**Interactive Docs:** `/docs` (Swagger UI) and `/redoc` (ReDoc).

---

## 1. Authentication & Server-Side RBAC Overview

- **Authentication Transport:** Frontend calls (`frontend/src/utils/api.ts:apiFetch`) attach `Authorization: Bearer <Supabase_JWT>` retrieved from Supabase Auth.
- **Verification (`backend/app/core/security.py`):** Verifies `ES256`/`RS256` signatures via Supabase JWKS (`{SUPABASE_URL}/auth/v1/.well-known/jwks.json` with thread-safe TTL cache) or `HS256` via `SUPABASE_JWT_SECRET`. Tokens with `"role"` != `"authenticated"`, missing `sub`, expired `exp`, or unsupported algorithms (`none`) are rejected.
- **Database RBAC (`backend/app/core/dependencies.py`):**
  - `get_current_user`: Requires valid JWT and active `users` row (`admin`, `operator`, or `production_manager`; returns HTTP `401` otherwise).
  - `require_admin`: Restricts user/role administration, threshold rule configuration (`PUT /api/rules`), and threshold approval decisions (`PATCH`/`PUT /api/threshold-requests/{id}`) strictly to `admin` (HTTP `403` for `operator` and `production_manager`).
  - `require_production_manager_or_admin`: Allows `production_manager` and `admin` roles (HTTP `403` for `operator`).
  - `require_audit_reader`: Restricts audit log reads and audit report exports to `production_manager` and `admin` roles (HTTP `403` for `operator`).

---

## 2. Endpoint Reference by Router

### 2.1 Health (`backend/app/api/health.py`) — Public
| Method | Path | Auth / RBAC | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Executes `SELECT 1` against Supabase PostgreSQL; returns `200` healthy metadata or `503` if unavailable. |

### 2.2 Authentication (`backend/app/api/auth.py` — prefix `/api/auth`)
| Method | Path | Auth / RBAC | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/session` | Optional JWT | Returns `{ authenticated, user }` without throwing `401` for anonymous checks. |
| `GET` | `/api/auth/me` | `get_current_user` | Returns authenticated user's DB profile and capability flags. |
| `POST` | `/api/auth/sync` | `get_current_user` | Updates `last_login_at` after Supabase login and optionally logs `USER_LOGIN` audit entry. |
| `POST` | `/api/auth/logout` | `get_current_user` | Records `USER_LOGOUT` audit event on sign-out. |
| `POST` | `/api/auth/simulate-failure` | `require_production_manager_or_admin` | Logs synthetic failed-login audit entry and returns HTTP `401`. |

### 2.3 Dashboard & Analytics (`backend/app/api/dashboard.py`)
| Method | Path | Auth / RBAC | Query Params & Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/summary` | `get_current_user` | `batch_id`, `start_date`, `end_date`. Returns ratio-of-sums KPIs, exception counts, and KPI release gating status. |
| `GET` | `/api/records` | `get_current_user` | `batch_id`, `include_deleted`, `include_unvalidated`, `start_date`, `end_date`. Returns scoped production rows. |

### 2.4 Data Import & Dataset Lifecycle (`backend/app/api/data_import.py`)
| Method | Path | Auth / RBAC | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/import/specification` | `get_current_user` | Authoritative required/optional ERP column schema and alias hints. |
| `GET` | `/api/import/template` | `get_current_user` | Downloads header-only `EuroBangla_ERP_Spinning_Template.csv`. |
| `POST` | `/api/upload-file/stage` | `get_current_user` | Multipart upload (`<=20 MB`, `.csv/.xls/.xlsx`): preserves untouched raw file on disk and stages parsed rows without mutating active KPIs. |
| `POST` | `/api/upload` | `get_current_user` | Runs Tier 1 & Tier 2 validation on staged rows and commits active or quarantined batch records transactionally. |
| `POST` | `/api/upload-file` | `require_production_manager_or_admin` | Direct single-step multipart upload + Tier 1/2 ingestion (`append` form flag). |
| `POST` | `/api/import/test-action` | `require_production_manager_or_admin` | Executes QA sandbox testing actions isolated under `BATCH-TEST-*`. |
| `GET` | `/api/imports` | `get_current_user` | Lists import batches newest-first as a raw JSON array (`ImportBatch[]`) filtered by `include_sandbox`, `start_date`, `end_date`. |
| `GET` | `/api/imports/{batch_id}/original-file` | `get_current_user` | Streams untouched uploaded source file with sanitized `Content-Disposition`. |
| `POST` | `/api/imports/{batch_id}/activate` | `get_current_user` | Switches shared active dataset scope (`is_active_scope=true`) to target batch. |
| `POST` | `/api/datasets/deactivate` | `get_current_user` | Clears active dataset pointer across batches for clean empty-state dashboards. |
| `DELETE` | `/api/imports/{batch_id}` | `require_production_manager_or_admin` | Deletes batch, records, quarantine errors, exceptions, derived maintenance logs, and staged file while preserving `system_audit_logs` immutably. |
| `GET` | `/api/imports/{batch_id}/staged-data` | `get_current_user` | Reloads staged rows and header diagnostics from disk for pending batches. |
| `GET` | `/api/imports/{batch_id}` | `get_current_user` | Returns full batch inspection details, active/deleted rows, errors, and batch audit history. |
| `POST` | `/api/reset-sample` | `require_production_manager_or_admin` | Resets sample benchmark dataset when `ENABLE_DEMO_RESET` is enabled. |

### 2.5 Data Validation Lab (`backend/app/api/validation.py`)
| Method | Path | Auth / RBAC | Description |
| :--- | :--- | :--- | :--- |
| `PUT` | `/api/records/edit` | `require_production_manager_or_admin` | Edits quarantined/active record fields, re-runs validation & KPI recomputation, and records audit diff. |
| `DELETE` | `/api/records/by-index/{row_index}` | `require_production_manager_or_admin` | Soft-deletes a quarantined row (`deletion_reason` required) preserving lineage. |
| `GET` | `/api/validation-errors` | `get_current_user` | Lists enriched Tier 1 & Tier 2 validation errors/warnings (`batch_id`, `include_resolved`, `start_date`, `end_date`). |
| `POST` | `/api/validation/revalidate` | `require_production_manager_or_admin` | Re-evaluates scoped records and reports error resolution deltas. |
| `POST` | `/api/validation/resolve-issue` | `require_production_manager_or_admin` | Marks an issue resolved after verifying DB row passes (or acknowledging warning). |
| `POST` | `/api/validation/release-kpi` | `require_production_manager_or_admin` | Enforces zero-critical-error KPI gate and activates batch for plant analytics. |
| `GET` | `/api/validation/export-xlsx` | `get_current_user` | Exports formula-sanitized `.xlsx` workbook of validated non-deleted rows. |
| `POST` | `/api/export/clean-csv` | `get_current_user` | Exports formula-sanitized CSV of validated non-deleted rows. |
| `GET` | `/api/export-clean` | `get_current_user` | `GET` download alias for `/api/export/clean-csv`. |

### 2.6 Performance Exceptions (`backend/app/api/exception.py` — prefix `/api/exceptions`)
| Method | Path | Auth / RBAC | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/exceptions` | `get_current_user` | Lists exceptions (`batch_id`, `severity`, `status`, `start_date`, `end_date`). |
| `PATCH` / `PUT` | `/api/exceptions/{id}` | `require_production_manager_or_admin` | Transitions status (`New Alert -> Under Investigation -> Action Taken -> Resolved`), assignee, and review notes. |
| `POST` | `/api/exceptions/bulk-status` | `require_production_manager_or_admin` | Applies status updates across multiple exception IDs. |

### 2.7 Rules, Machine Catalog & Threshold Approvals (`backend/app/api/threshold.py`)
| Method | Path | Auth / RBAC | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/rules` | `get_current_user` | Returns global defaults, stage wastage limits, and scoped rule overrides (read-only monitoring for `production_manager` and `operator`). |
| `GET` | `/api/rules/machines` | `get_current_user` | Aggregates dynamic machine IDs for `stage_name` / `stage_names` & `batch_id`. |
| `PUT` | `/api/rules` | `require_admin` | Admin-only threshold configuration save and synchronous exception recalculation. |
| `GET` | `/api/threshold-requests` | `get_current_user` | Lists Production Manager threshold change proposals newest-first. |
| `POST` | `/api/threshold-requests` | `require_production_manager_or_admin` | Submits a pending threshold change proposal (`production_manager` / `admin`) and notifies administrators. |
| `PATCH` / `PUT` | `/api/threshold-requests/{id}` | `require_admin` | Admin-only approval or rejection of a threshold proposal; approvals update `threshold_rules` and trigger recalculation. |

### 2.8 Machine Maintenance (`backend/app/api/maintenance.py` — prefix `/api/maintenance`)
| Method | Path | Auth / RBAC | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/maintenance` | `get_current_user` | Lists maintenance incidents, MTTR & downtime summary, and standard reason codes. |
| `POST` | `/api/maintenance` | `require_production_manager_or_admin` | Creates a maintenance incident and emits an audit event. |
| `PATCH` / `PUT` | `/api/maintenance/{id}` | `require_production_manager_or_admin` | Updates incident status, corrective action, technician, or duration (`0..1440` mins). |
| `DELETE` | `/api/maintenance/{id}` | `require_production_manager_or_admin` | Deletes a maintenance incident and records an audit event. |

### 2.9 Notifications (`backend/app/api/notification.py` — prefix `/api/notifications`)
| Method | Path | Auth / RBAC | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/notifications/settings` | `get_current_user` | Returns persisted alert and sound notification preferences. |
| `PUT` | `/api/notifications/settings` | `require_production_manager_or_admin` | Updates notification preference flags in `threshold_rules`. |
| `GET` | `/api/notifications` | `get_current_user` | Returns notifications feed, unread count, activities, threshold requests, and settings. |
| `PATCH` | `/api/notifications/{id}/read` | `get_current_user` | Marks a single notification read/unread. |
| `POST` | `/api/notifications/mark-all-read` | `get_current_user` | Marks all notifications read. |
| `PATCH` / `PUT` | `/api/notifications/{id}/acknowledge` | `require_production_manager_or_admin` | Acknowledges a critical alert with floor action notes. |

### 2.10 Immutable Audit Trail (`backend/app/api/audit.py` — prefix `/api/audit-events`)
| Method | Path | Auth / RBAC | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/audit-events` | `require_audit_reader` | Queries immutable audit events (`category`, `status`, `user_id`, `start_date`, `end_date`). |
| `POST` | `/api/audit-events` | `get_current_user` | Appends a server-attributed audit entry with extracted client IP. |
| `DELETE` / `PUT` / `PATCH` | `/api/audit-events/{id}` | `get_current_user` | Always raises HTTP `403 AUDIT_IMMUTABILITY_ENFORCED`. |

### 2.11 Reports & Exports (`backend/app/api/reports.py` — prefix `/api/reports`)
| Method | Path | Auth / RBAC | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/reports/preview/{report_type}` | `get_current_user` (`require_audit_reader` for `audit_tracker`) | Returns filtered preview JSON (`from_date`, `to_date`, `granularity`, `stage_name`/`stage_names`, `shift_name`, `search`, `batch_id`). |
| `GET` | `/api/reports/export/{report_type}` | `require_production_manager_or_admin` (`require_audit_reader` for `audit_tracker`) | Streams pure-Python `%PDF-1.4` (`_BlueWhitePdfDocument`), multi-sheet `.xlsx` (`OpenPyXL`), or `.csv` (`format=pdf\|xlsx\|csv`) with sanitized `Content-Disposition` and formula-neutralized cells. |
| `GET` | `/api/reports/csv` | `get_current_user` | Streams `EuroBangla_KPI_Summary.csv` calculated via ratio-of-sums over KPI-eligible records. |
