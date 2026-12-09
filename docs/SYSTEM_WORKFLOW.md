# System Workflows (`SYSTEM_WORKFLOW.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Scope:** End-to-end operational and technical workflows traced directly to frontend views, FastAPI routers, domain services, and PostgreSQL tables.

---

## Workflow Index

- [Workflow A — Authentication, Remember-Me Persistence & RBAC Session Sync](#workflow-a--authentication-remember-me-persistence--two-role-rbac-session-sync)
- [Workflow B — Non-Invasive ERP Data Import, Staging & Two-Tier Validation](#workflow-b--non-invasive-erp-data-import-staging--two-tier-validation)
- [Workflow C — Quarantine Remediation Lab & KPI Release Gate](#workflow-c--quarantine-remediation-lab--kpi-release-gate)
- [Workflow D — Vectorized KPIs, Threshold Approvals & Exception Triage](#workflow-d--vectorized-kpis-threshold-approvals--exception-triage)
- [Workflow E — Report Preview & Multi-Format Export (`PDF` / `XLSX` / `CSV`)](#workflow-e--report-preview--multi-format-export-pdf--xlsx--csv)
- [Workflow F — Immutable Audit Trail & User/Role Governance](#workflow-f--immutable-audit-trail--userrole-governance)

---

## Workflow A — Authentication, Remember-Me Persistence & Two-Role RBAC Session Sync

```mermaid
sequenceDiagram
    actor User as Mill User (Browser)
    participant Login as LoginPage.tsx & App.tsx
    participant Supa as Supabase Auth (/auth/v1)
    participant API as FastAPI (auth.py & dependencies.py)
    participant DB as Supabase PostgreSQL (users & system_audit_logs)

    User->>Login: Enter email, password & Remember Me toggle
    Login->>Supa: supabase.auth.signInWithPassword()
    Supa-->>Login: Signed JWT access_token + refresh_token
    Login->>API: POST /api/auth/sync (Authorization: Bearer <jwt>)
    API->>API: verify_supabase_jwt() via JWKS ES256/RS256 or HS256
    API->>DB: Lookup users by supabase_user_id (or pre-authorized unbound email)
    alt Recognized & Active ('admin' or 'production_manager')
        DB-->>API: Authoritative User Profile + DB role
        API->>DB: Update last_login_at & insert USER_LOGIN audit event
        API-->>Login: 200 OK { authenticated: true, user, permissions }
        Login->>Login: App.tsx loads parallel operational endpoints & mounts active view
    else Unrecognized or Inactive Account
        API-->>Login: 403 Forbidden (No auto-provisioning)
    end
```

### Step-by-Step Execution Trace
1. **Sign-In & Remember-Me Storage (`frontend/src/components/LoginPage.tsx`, `supabaseClient.ts`):**
   - Users authenticate directly against Supabase Auth (sign-in and password recovery only; self-registration is disabled).
   - When **Remember Me** is unchecked, `sessionStorage` marks the tab session alive (`eurobangla-session-alive`); on full browser close/reopen without Remember Me, `shouldClearEphemeralSessionOnBoot()` clears the leftover local token and returns the user cleanly to `LoginPage`.
   - Password reset links containing `type=recovery` in query or hash parameters open `LoginPage` directly in password-update mode.
2. **JWT Cryptographic Verification (`backend/app/core/security.py`):**
   - `utils/api.ts:apiFetch()` attaches `Authorization: Bearer <access_token>` to protected FastAPI calls.
   - FastAPI inspects the JWT header (`ES256`/`RS256` -> `{SUPABASE_URL}/auth/v1/.well-known/jwks.json` cached for `300s` with key-rotation refresh; `HS256` -> `SUPABASE_JWT_SECRET`), rejects `alg: none` or non-`authenticated` role claims, and validates `exp`, `iss`, and `aud`.
3. **Database RBAC Resolution & Zero Auto-Provisioning (`dependencies.py`):**
   - Matches `claims['sub']` to `users.supabase_user_id`.
   - If unbound, links an existing active pre-authorized `users` row matching the verified email once (never hijacking a row already linked to another `sub`).
   - If no active pre-authorized `users` row exists, FastAPI immediately raises **`HTTP 403 Forbidden`**—no account is auto-created.
   - Authorized users hold strictly one of two roles: `admin` or `production_manager`.
4. **Session Sync & Audit:** `POST /api/auth/sync` updates `users.last_login_at`, inserts a `USER_LOGIN` audit entry, and returns the exact server permission map. Explicit sign-out invokes `POST /api/auth/logout` to log `USER_LOGOUT` before clearing browser state.
5. **Admin User & Role Governance (`/api/users`):** Authenticated `admin` users manage authorized accounts via **Audit & Security -> User & Role Governance** (`GET`, `POST`, `PATCH`/`PUT`, `DELETE /api/users`), enforcing strict two-role validation (`admin`, `production_manager`), self-lockout guards (`400 Bad Request`), and `USER_MANAGEMENT` audit logging.

---

## Workflow B — Non-Invasive ERP Data Import, Staging & Two-Tier Validation

```mermaid
flowchart TD
    Upload["User selects CSV / XLS / XLSX in DataImportView.tsx"] --> Stage["POST /api/upload-file/stage (<= 20 MB)"]
    Stage --> Parse["spreadsheet_parser.py + erp_headers.py alias check"]
    Parse --> SaveRaw["Save raw bytes in database/uploads/ & create import_batches (status='uploaded')"]
    SaveRaw --> LogStage["Audit FILE_STAGED"]
    LogStage --> MapCheck{"Missing required columns?"}
    MapCheck -- Yes --> MapUI["User maps source -> canonical headers in UI"]
    MapCheck -- No --> Commit["POST /api/upload with staged_batch_id & mapping"]
    MapUI --> Commit
    Commit --> Validate["validation_service.evaluate_raw_records() (Tier 1 & Tier 2)"]
    Validate --> QuarantineCheck{"invalid_rows == 0?"}
    QuarantineCheck -- "Yes (Clean Batch)" --> Activate["is_active_scope=true, status='completed' -> Live Dashboard KPIs"]
    QuarantineCheck -- "No (Defects Found)" --> Isolate["is_active_scope=false, status='quarantined' -> Open Validation Lab"]
```

### Step-by-Step Execution Trace
1. **Format Check & Staging (`POST /api/upload-file/stage`):** Accepts `.csv`, `.xls`, and `.xlsx` up to `20 MB` (`HTTP 400` above cap or on empty/unsupported files). `erp_headers.py` inspects headers against the 8 mandatory and 4 optional ERP fields, returning mapping suggestions and preview rows without modifying active KPI totals. Raw file bytes persist in `database/uploads/` for optional original-file re-download (`GET /api/imports/{batch_id}/original-file`).
2. **Ingestion & Validation (`POST /api/upload` or single-step `POST /api/upload-file`):**
   - Applies confirmed column mappings and runs Tier 1 (required presence, `YYYY-MM-DD`, valid stage/shift enums, finite numbers, non-placeholder machine IDs) and Tier 2 (`target > 0`, non-negative input/output/downtime, mass-balance `output <= input`, duplicate `log_date + machine_id + shift_name + stage_name` keys).
   - Writes valid and invalid rows into `production_records`, writes per-cell defect items into `validation_quarantine_log`, and runs threshold evaluation against valid rows into `performance_exceptions`.
3. **Quarantine Protection:** Any batch containing `invalid_rows > 0` stays **deactivated** (`is_active_scope = False`), preventing dirty figures from skewing executive KPIs until remediated in Workflow C.

---

## Workflow C — Quarantine Remediation Lab & KPI Release Gate

1. **Inspection (`GET /api/validation-errors?batch_id=...`):** `DataValidationView.tsx` fetches quarantined field errors (`validation_quarantine_log`) alongside raw row data, allowing independent inspection of unactivated batches.
2. **Two Audited Remediation Actions (`production_manager` or `admin`):**
   - **Edit Record (`PUT /api/records/edit`):** Updates field values with mandatory `audit_note`, recomputes row-level metrics (`target_achievement_pct`, `wastage_qty_kg`, `wastage_pct`, `efficiency_pct`), flips `manually_edited = True`, updates `validation_quarantine_log` (`corrected_value`, `correction_status = 'manually_edited'`), and writes `RECORD_EDIT_CORRECTION` to `system_audit_logs`.
   - **Soft Delete (`DELETE /api/records/by-index/{row_index}`):** Marks `is_deleted = True` with mandatory `deletion_reason` (`deleted_at`, `deleted_by`) so physical rows remain intact for auditing (`RECORD_DELETION`).
3. **Batch Revalidation (`POST /api/validation/revalidate`):** Re-evaluates all active non-deleted rows in the batch against Tier 1/2 rules, refreshes `import_batches` counts (`valid_rows`, `invalid_rows`, `warning_rows`, `passed_rows`), regenerates exceptions, and logs `VALIDATION_REVALIDATE`.
4. **Release Gate & Clean Export:**
   - `POST /api/validation/release-kpi` activates clean batches (`invalid_rows == 0`) into live KPI scope (`is_active_scope = True`, `KPI_BATCH_RELEASE`) or returns `HTTP 400` if defects remain.
   - `GET /api/validation/export-xlsx` and `GET /api/export-clean` enforce the zero-defect `409 Conflict` gate and sanitize all spreadsheet cells against CSV/Excel formula injection.

---

## Workflow D — Vectorized KPIs, Threshold Approvals & Exception Triage

1. **Ratio-of-Sums Computation (`GET /api/summary` & `GET /api/records`):**
   - `dashboard_service.py` filters `production_records` by active dataset scope (`dataset_scope.py`), `is_valid = True`, `is_deleted = False`, and optional `start_date`/`end_date`.
   - `kpi_service.py` aggregates sums via Pandas/NumPy and divides sums (never averaging row percentages) across **Plant**, **Shift**, **Stage**, **Machine**, and **Date** slices.
2. **Threshold Governance (`threshold.py`):**
   - **Admins (`PUT /api/rules`):** Persist updated global defaults, stage wastage bounds, or scoped `(stage, shift, machine)` overrides into `threshold_rules`, trigger immediate re-evaluation of `performance_exceptions` on active records, and emit `THRESHOLD_UPDATE`.
   - **Production Managers (`POST /api/threshold-requests`):** Submit justified change proposals stored in `threshold_approval_requests` (`status='pending'`) and generate an in-app notification for Admins. Admins approve or reject via `PATCH`/`PUT /api/threshold-requests/{id}`, automatically applying approved overrides and notifying managers.
3. **Exception Triage & Notification Loop (`exception.py`, `notification.py`):**
   - Active breaches enter `performance_exceptions` as `New Alert`.
   - Managers/Admins transition alerts across `New Alert → Under Investigation → Action Taken → Resolved` via `PATCH`/`PUT /api/exceptions/{id}` or `POST /api/exceptions/bulk-status`, adding `assigned_to`, `review_notes_json`, and `resolution_summary`.
   - Critical/warning alerts dispatch entries in `app_notifications`; users toggle read state and formally acknowledge critical alerts via `NotificationModal.tsx` or `AuditTrackerView.tsx`.

---

## Workflow E — Report Preview & Multi-Format Export (`PDF` / `XLSX` / `CSV`)

1. **Interactive Preview (`GET /api/reports/preview/{report_type}`):** `ReportsView.tsx` renders 5 UI report tabs (`Production Summary` -> `production`, `KPI Performance` -> `target_vs_actual`, `Machine Performance` -> `machine_performance`, `Validation Summary` -> `validation`, `Exception Summary` -> `exception_analytics`), while the backend supports 10 `report_type` endpoints (`production`, `machine_performance`, `shift_performance`, `wastage_analysis`, `efficiency`, `downtime`, `target_vs_actual`, `validation`, `exception_analytics`, and `audit_tracker` protected by `require_audit_reader`) with optional date range, granularity (`daily`, `weekly`, `monthly`, `yearly`), stage/shift filters, and custom report title.
2. **File Generation (`GET /api/reports/export/{report_type}?format=pdf|xlsx|csv`):**
   - **`pdf`:** `report_service.py:_BlueWhitePdfDocument` generates a multi-page `%PDF-1.4` US Letter landscape document (`792 × 612` points) using pure-Python Helvetica objects, styled summary KPI cards, and wrapped table headers/rows.
   - **`xlsx`:** OpenPyXL builds formatted multi-row workbooks with cell values neutralized through `sanitize_spreadsheet_cell()`.
   - **`csv`:** UTF-8 CSV writer with sanitized cells and sanitized `Content-Disposition` filename.
3. **Export Auditing:** Every export call logs `REPORT_EXPORTED` into `system_audit_logs` and returns `Content-Disposition: attachment` bytes.

---

## Workflow F — Immutable Audit Trail & User/Role Governance

1. **Audit Event Capture:** Every auth sync, logout, upload, edit, soft-delete, revalidation, release, threshold edit/request/review, exception update, notification read/ack, report export, user-role governance action, and explicit audit POST calls `audit_service.record_audit_event()`—storing actor, role, category, action, target resource, details, diff values, status, and UTC timestamp without any IP address collection.
2. **Database Persistence:** `audit_service.record_audit_event()` writes immutable rows into `system_audit_logs` (15 columns).
3. **RBAC Read Projection (`GET /api/audit-events`):** Enforces `require_audit_reader` (`admin` or `production_manager`) and exposes filterable audit history, notification acknowledgments, pending threshold approvals, and (for `admin` users) the **User & Role Governance** workspace.
4. **Immutability Enforcement:** Any `PUT`, `PATCH`, or `DELETE` call to `/api/audit-events/{id}` fails immediately with `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED` at the API boundary, backed optionally at the PostgreSQL layer by `trg_prevent_mutation_system_audit_logs` in `database/supabase_schema.sql`.
