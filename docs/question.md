# Assessment 4: Feature End-to-End Viva Questions & Verified Answers (25 Marks)

**Project:** Euro Bangla Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Selected End-to-End Showcase Feature:** **Single-Record Quarantine Correction & Revalidation** (`DataValidationView` → `App.tsx` → `PUT /api/records/edit` → `validation_service.py` + `kpi_service.py` → Supabase PostgreSQL)

> **Why this feature?** It exercises every single layer required by the assessment: React modals, forms, hooks, and loading states; Chrome DevTools Network/React DevTools/Profiler; FastAPI routing, RBAC dependency injection, and `services/` domain logic; JSON `PUT` payloads for cURL & Postman (with `400`, `401`, `403`, `404`, and `200` scenarios); and multi-table SQLAlchemy ORM CRUD against Supabase PostgreSQL (`production_records`, `validation_quarantine_log`, `import_batches`, `performance_exceptions`, `maintenance_incidents`, and `system_audit_logs`).

---

## Table of Contents

- [Section 1: React Frontend (Questions 1–8)](#section-1-react-frontend-questions-18)
- [Section 2: Browser DevTools (Questions 9–14)](#section-2-browser-devtools-questions-914)
- [Section 3: React Developer Tools (Questions 15–16)](#section-3-react-developer-tools-questions-1516)
- [Section 4: React Profiler (Questions 17–19)](#section-4-react-profiler-questions-1719)
- [Section 5: Backend — FastAPI MVC (Questions 20–28)](#section-5-backend--fastapi-mvc-questions-2028)
- [Section 6: API Specification (Questions 29–33)](#section-6-api-specification-questions-2933)
- [Section 7: cURL & Postman Testing (Questions 34–40)](#section-7-curl--postman-testing-questions-3440)
- [Section 8: Database — SQLAlchemy & PostgreSQL (Questions 41–46)](#section-8-database--sqlalchemy--postgresql-questions-4146)
- [Section 9: Code Understanding & Architecture Reflection (Questions 47–52)](#section-9-code-understanding--architecture-reflection-questions-4752)
- [Appendix: Quick Mapping for Other End-to-End Features](#appendix-quick-mapping-for-other-end-to-end-features)

---

## Section 1: React Frontend (Questions 1–8)

### 1. Which React component contains this feature?
The primary UI for Single-Record Correction & Revalidation lives in **`frontend/src/components/DataValidationView.tsx`** (`3,486` lines), specifically inside its **Single-Record Correction & Revalidation Modal** (`L2987–L3400+`) and **Safe Deterministic Quick-Fix Modal**.  
The API dispatch wrapper (`handleEditRecord`) lives in the parent orchestrator **`frontend/src/App.tsx`** (`L1029–L1062`).

### 2. Explain the component hierarchy for this feature.
```text
main.tsx (createRoot)
└── App.tsx (Global State, Auth & API Orchestrator)
    ├── Header.tsx (Top bar, notifications bell, user chip)
    ├── Sidebar.tsx (Navigation -> tab="validation")
    ├── ActiveDatasetBar.tsx (Active batch banner & switcher)
    └── DataValidationView.tsx (activeTab === "validation")
        ├── ERP Export Structure Check Card
        ├── Production Workflow Stepper & Batch Selector
        ├── Dataset Health Score & 8-Metric Validation Summary
        ├── Quarantine Error Log Table
        │   ├── MultiSelectStageFilter.tsx (Reusable stage dropdown)
        │   └── Row Actions ("Edit Row" / "Fix")
        ├── Safe Deterministic Quick-Fix Modal
        ├── Single-Record Correction & Revalidation Modal  <-- [THIS FEATURE]
        ├── Soft Delete Confirmation Modal
        └── Batch Correction History & Download Options
```

### 3. Which function is executed when the user interacts with this feature?
1. Opening the modal from a quarantine row runs **`handleOpenEditModal`** (`DataValidationView.tsx`), which snapshots the selected row into `editFormData` and `editInitialData`.
2. Clicking **Save & Revalidate** triggers the form's `onSubmit` handler: **`handleSubmitEdit(e: React.FormEvent)`** (`DataValidationView.tsx:921–1010`).
3. `handleSubmitEdit` invokes the callback prop **`onEditRecord(...)`**, which executes **`handleEditRecord(...)`** in **`App.tsx:1029–1062`**, calling **`apiFetch('/api/records/edit', { method: 'PUT', ... })`** in **`frontend/src/utils/api.ts:38`**.

### 4. Walk me through the frontend flow from the user action until the API request is sent.
1. User navigates to **Validation Lab** (`activeTab === 'validation'`), locates a quarantined row in the Quarantine Error Log, and clicks **Edit / Fix**.
2. `handleOpenEditModal` populates `editingRowIndex`, `editingRecordId`, `editingBatchId`, `editFormData`, and `editInitialData`, opening the edit modal.
3. User modifies one or more fields (e.g., `output_qty_kg` or `log_date`) and enters a mandatory correction justification in `editAuditNote`.
4. User submits the form → **`handleSubmitEdit(e)`** calls `e.preventDefault()`.
5. **Client-side checks execute:**
   * Verifies `editAuditNote.trim()` is non-empty.
   * Loops over `EDITABLE_RAW_FIELDS` comparing `editFormData[key]` vs `editInitialData[key]` to build `changedFields` (sending only modified fields).
   * Validates numeric fields (`output_qty_kg`, `target_qty_kg`, `input_qty_kg`, `downtime_mins`) using `Number(nextVal)` and `!Number.isNaN(num)`.
   * Confirms `Object.keys(changedFields).length > 0`.
6. Sets `setIsSubmittingEdit(true)` and clears `setModalFeedback(null)`.
7. Calls `await onEditRecord(editingRowIndex, changedFields, editAuditNote.trim(), 'Edit', editingRecordId, editingBatchId || activeBatchId)`.
8. `App.tsx` `handleEditRecord` calls **`apiFetch('/api/records/edit', ...)`** (`utils/api.ts`), which reads the active Supabase JWT via `getAccessToken()`, attaches `Authorization: Bearer <token>` and `Content-Type: application/json`, resolves the full URL via `apiUrl('/api/records/edit')` (e.g., `http://127.0.0.1:8000/api/records/edit`), and dispatches the browser `fetch()` `PUT` request.

### 5. Which React hooks did you use and why?
* **`useState`** (in `DataValidationView.tsx` & `App.tsx`): Tracks modal state (`editingRowIndex`, `editingRecordId`, `editFormData`, `editInitialData`, `editAuditNote`), submission loading (`isSubmittingEdit`), inline errors/warnings (`modalFeedback`), toast banners (`toastMessage`), and batch records/errors.
* **`useEffect`**:
  * In `DataValidationView.tsx`: Synchronizes `selectedBatchId`, refreshes batch audit history & soft-deleted records via `loadBatchDetails()` (`GET /api/imports/{id}`), and auto-dismisses toast messages.
  * In `App.tsx`: Bootstraps Supabase Auth session + RBAC verification (`/api/auth/session`) and runs initial `loadAllData()`.
* **`useMemo`**: Computes filtered quarantine rows, dataset health scores, category/severity counts, and paginated error slices without re-running expensive scans on unrelated renders.
* **`useRef`**: Preserves mutable references across renders (such as toast auto-clear timers / previous batch selection guards) without causing extra re-renders.

### 6. How is state managed for this feature?
State uses a **two-tier React `useState` + props-drilling architecture** (no Redux or Zustand):
* **Global Domain State (`App.tsx`):** Owns `records`, `validationRecords`, `validationErrors`, `importHistory`, `exceptions`, `auditEvents`, and `syncedValidationBatchId`. When `handleEditRecord` receives `{ success: true }`, `App.tsx` executes `await loadAllData()` so every view stays synchronized.
* **Local Modal & Form State (`DataValidationView.tsx`):** Owns transient UI state (`editFormData`, `editInitialData`, `editAuditNote`, `isSubmittingEdit`, `modalFeedback`, `toastMessage`, `batchAuditHistory`).

### 7. How do you validate user input?
Validation is **layered on both client and server**:
* **Client-side (`DataValidationView.tsx:925–960`):**
  1. Ensures `editAuditNote.trim()` is non-empty (mandatory for audit compliance).
  2. Parses numeric fields (`output_qty_kg`, `target_qty_kg`, `input_qty_kg`, `downtime_mins`) and rejects `NaN` values (`Number.isNaN(num)`).
  3. Rejects no-op saves (`Object.keys(changedFields).length === 0`) so empty edits do not clutter audit logs.
* **Server-side (`validation_workflow_service.py:82–150` & `validation_service.py`):**
  1. Rejects missing `row_index`/`record_id` or blank `audit_note` with `HTTP 400`.
  2. Rejects non-finite (`NaN`/`Inf`) or unparseable numbers with `HTTP 400`.
  3. Runs full domain validation via `validate_single_raw_record(...)` (required fields, ISO calendar date format, stage/shift normalization, non-negative quantities, wastage sanity, and duplicate `(log_date, machine_id, shift_name, stage_name)` composite keys).

### 8. How do you handle loading states?
* Before sending the request, `handleSubmitEdit` runs `setIsSubmittingEdit(true)` (`DataValidationView.tsx:961`).
* While `isSubmittingEdit` is `true`, the **Save & Revalidate** button is disabled (`disabled={isSubmittingEdit}`), displays a spinning icon/label (preventing duplicate concurrent `PUT` submissions), and `finally { setIsSubmittingEdit(false); }` (`L1007–L1009`) guarantees the button unlocks whether the API succeeds, returns validation warnings, or throws a network error.
* Inside `App.tsx`, `loadAllData()` also updates `isLoading` while hydrating refreshed records/batches.

---

## Section 2: Browser DevTools (Questions 9–14)

*(Live demo steps to perform in Chrome during the viva, with exact verified values from this codebase.)*

### 9. Open Chrome DevTools and show me the Network tab for this feature.
1. Open the running app (`http://localhost:3000`) in Chrome and press **`F12`** (or `Ctrl+Shift+I` / `Cmd+Option+I`).
2. Select the **Network** tab, filter by **`Fetch/XHR`**, and ensure **Preserve log** is checked (optional, useful across refreshes).
3. Click the **Clear** (`⊘`) icon right before clicking **Save & Revalidate** so only requests triggered by this feature appear.

### 10. Trigger the feature and identify the API request in the Network tab.
1. Open **Validation Lab**, click **Edit** on a quarantined row, update a field (e.g., `output_qty_kg`), enter an `audit_note`, and click **Save & Revalidate**.
2. In the **Network** waterfall list, click the **`edit`** request (`PUT http://127.0.0.1:8000/api/records/edit`). *(Note: Browser CORS sends an `OPTIONS` preflight first, followed by the actual `PUT` request, then `GET /api/imports/{batch_id}` and the `loadAllData()` `GET` refreshes.)*

### 11. Show me the Request URL, HTTP Method, Request Headers, Request Payload, and Response.
Inspect the **Headers**, **Payload**, and **Response** sub-tabs of the `edit` (`PUT`) entry:
* **Request URL:** `http://127.0.0.1:8000/api/records/edit` (or `${VITE_API_BASE_URL}/api/records/edit` in production)
* **Request Method:** `PUT`
* **Request Headers:**
  * `Authorization: Bearer <supabase_jwt_access_token>`
  * `Content-Type: application/json`
* **Request Payload (example JSON sent by `App.tsx:1043–1050`):**
  ```json
  {
    "row_index": 3,
    "record_id": "REC-BATCH01-3",
    "batch_id": "BATCH-20261127-01",
    "updated_fields": {
      "output_qty_kg": 420.5
    },
    "audit_note": "Verified physical cone scale sheet for Ring Frame RF-01",
    "correction_method": "Edit"
  }
  ```
* **Response (from `validation_workflow_service.py:229–238`):**
  ```json
  {
    "success": true,
    "record": { "id": "REC-BATCH01-3", "row_index": 3, "is_valid": true, "..." : "..." },
    "is_valid": true,
    "remaining_record_errors": [],
    "batch": { "id": "BATCH-20261127-01", "valid_rows": 24, "invalid_rows": 0, "status": "pending_release" },
    "correction_method": "Edit",
    "audit_event_id": "AUD-A1B2C3D4",
    "message": "Record updated and re-validated against active rules."
  }
  ```

### 12. Show me the HTTP Status Code returned by the API.
In the **Headers → General** section (and the **Status** column in the Network table):
* Successful correction returns **`200 OK`**.
* Validation/input failure returns **`400 Bad Request`**; unauthorized/operator role returns **`401 Unauthorized`** or **`403 Forbidden`**; missing row returns **`404 Not Found`**.

### 13. Show me how long the request took to complete.
Look at the **Time** column in the Network list or open the **Timing** sub-tab for the `edit` request. It breaks down DNS/Queueing, Stalled, **Waiting for server response (TTFB)** (where FastAPI executes revalidation, exception recomputation, and PostgreSQL commit), and **Content Download** (typically tens to a few hundred milliseconds locally, or higher against remote Supabase PostgreSQL).

### 14. Which request in the Network tab belongs to your feature?
The **`PUT /api/records/edit`** entry (shown as `edit` in Chrome DevTools' `Name` column) is the primary mutation request for this feature. The subsequent `GET /api/imports/{batch_id}` and `GET /api/summary`, `/api/records`, `/api/validation-errors`, etc. are follow-up state synchronization reads triggered after `edit` succeeds.

---

## Section 3: React Developer Tools (Questions 15–16)

### 15. Open React Developer Tools.
1. Ensure the **React Developer Tools** Chrome extension is installed.
2. Open Chrome DevTools (`F12`), click the **`>>`** overflow menu (if hidden), and open the **⚛️ Components** tab while running the Vite dev server (`npm run dev`).

### 16. Show me the component hierarchy for your feature.
Inside the **⚛️ Components** tree:
1. Locate **`App`** at the root (inspecting its hooks shows `activeTab: "validation"`, `records`, `validationErrors`, and callback `handleEditRecord`).
2. Expand down through **`main`** → **`DataValidationView`**.
3. Clicking **`DataValidationView`** reveals its props (`records`, `errors`, `selectedBatchId`, `onEditRecord`, `onDeleteRecord`) and hooks (`editingRowIndex`, `editFormData`, `editAuditNote`, `isSubmittingEdit`, `modalFeedback`).
4. Expand inside `DataValidationView` to see **`MultiSelectStageFilter`** in the toolbar and the conditionally rendered modal tree (`editingRowIndex !== null`) containing the inputs and **Save & Revalidate** button.

---

## Section 4: React Profiler (Questions 17–19)

### 17. Open the React Profiler.
In Chrome DevTools, select the **⚛️ Profiler** tab (installed alongside React Developer Tools). Click the gear icon and optionally check **"Record why each component rendered while profiling"** to inspect hook/prop triggers.

### 18. Start recording a profiling session.
Click the blue/red circular **Start profiling (●)** button in the top-left corner of the **⚛️ Profiler** panel.

### 19. Use your feature and stop the recording.
1. With recording active, open the Edit Modal on a quarantined row, modify a field, type an `audit_note`, and click **Save & Revalidate**.
2. Once the toast banner appears and the table refreshes, click **Stop profiling (■)**.
3. **What the Flamegraph / Ranked chart reveals in our codebase:**
   * Commit 1–2: Local state updates inside `DataValidationView` (`setIsSubmittingEdit(true)` and form typing).
   * Final Commit after API response: `App` re-renders after `loadAllData()` updates all 10 global state slices, causing `Header`, `Sidebar`, `ActiveDatasetBar`, and `DataValidationView` to re-render cleanly with the updated batch health score and cleared quarantine error row.

---

## Section 5: Backend — FastAPI MVC (Questions 20–28)

### 20. Explain the complete request flow from React to the database and back to React.
1. **React Frontend:** `DataValidationView.handleSubmitEdit` validates inputs locally and calls `App.handleEditRecord` → `apiFetch('/api/records/edit', { method: 'PUT', ... })`.
2. **HTTP & Auth Middleware:** FastAPI (`backend/app/main.py`) runs `CORSMiddleware` and routes `/api/records/edit` to `backend/app/api/validation.py`. Dependency injection executes `get_current_user` (verifies Supabase JWT and fetches `DBUser`), `require_production_manager_or_admin` (checks RBAC), and `get_db` (opens SQLAlchemy `SessionLocal`).
3. **Controller & Service (`edit_record` → `edit_production_record`):** Parses payload, queries `DBProductionRecord` from PostgreSQL, applies edited fields to `raw_record_json`, checks duplicate composite keys, and delegates recomputation to `production_service.py`, `validation_service.py`, and `kpi_service.py`.
4. **Database Persistence:** Updates `DBProductionRecord`, refreshes `DBPerformanceException`, `DBValidationError`, `DBImportBatch`, and `DBMaintenanceIncident`, inserts an immutable `DBAuditEvent`, and calls `db.commit()`.
5. **Response to React:** FastAPI serializes the updated record, validity status, remaining errors, batch summary, and `audit_event_id` as JSON (`200 OK`). `App.tsx` then calls `loadAllData()` and `DataValidationView` closes the modal (or displays remaining field errors) and shows a toast alert.

### 21. Which router receives the request?
The **`validation` router** (`router = APIRouter(tags=["Data Validation"], dependencies=[Depends(get_current_user)])`) defined in **`backend/app/api/validation.py:21–24`** and mounted onto the FastAPI app via `ALL_ROUTERS` in **`backend/app/main.py:110`**.

### 22. Which controller function is executed?
The FastAPI route handler **`edit_record(...)`** at **`backend/app/api/validation.py:27–45`**, decorated with `@router.put("/api/records/edit")`, which delegates immediately to **`validation_workflow_service.edit_production_record(...)`** (`backend/app/services/validation_workflow_service.py:64–238`).

### 23. Which service method is called?
`edit_record` invokes **`validation_workflow_service.edit_production_record(...)`** (`validation_workflow_service.py:64`), which in turn calls:
* **`_recompute_records_and_exceptions(...)`** (`production_service.py:953`) — runs **`evaluate_raw_records(...)`** (`validation_service.py:514`), **`validate_single_raw_record(...)`** (`validation_service.py:142`), and **`compute_aggregates_from_records(...)`** (`kpi_service.py:31`) while checking composite keys via **`build_composite_key(...)`** (`validation_service.py:132`) and **`canonicalize_erp_column_name(...)`** (`utils/erp_headers.py:163`).
* **`_sync_validation_quarantine_log(...)`** (`production_service.py:563`), **`_sync_batch_counters_and_status(...)`** (`production_service.py:1065`), **`_apply_deferred_replacement_if_ready(...)`** (`production_service.py:376`), and **`sync_maintenance_from_production(...)`** (`maintenance_service.py`).

### 24. Which repository method is called?
**Honest architectural answer grounded in the codebase:**  
This codebase **does not have a separate `repositories/` directory or Repository pattern class**. Instead, database queries are executed inside the service layer (`backend/app/services/`) using the injected **SQLAlchemy 2.x `Session`** (`db: Session = Depends(get_db)` from `backend/app/core/dependencies.py:46`)—specifically `db.query(DBProductionRecord)...first()`, `db.query(DBValidationError)...`, `db.add(audit)`, `db.flush()`, and `db.commit()`.

### 25. Where is the business logic implemented?
* **Core Validation, Threshold & KPI Rules (Domain Services):**
  * `backend/app/services/validation_service.py` (row validation rules, composite key checks, rule evaluation)
  * `backend/app/services/kpi_service.py` (spinning yield, net wastage, target achievement, ratio-of-sums aggregates)
  * `backend/app/services/production_service.py` (`_recompute_records_and_exceptions`, `_sync_validation_quarantine_log`, `_sync_batch_counters_and_status`, `_apply_deferred_replacement_if_ready`)
  * `backend/app/services/validation_workflow_service.py` (`edit_production_record`, `soft_delete_record_by_index`, `revalidate_batch_records`, `release_batch_to_kpi`)

### 26. Where is the database access implemented?
* **Engine & Session Factory:** `backend/app/database/supabase_client.py` (`SessionLocal`, `engine`, Psycopg 3 driver connecting to Supabase PostgreSQL) and `backend/app/models/base.py` (`Base`).
* **Session Dependency:** `get_db()` in `backend/app/core/dependencies.py:46–54`.
* **ORM Models:** Modular files under `backend/app/models/` (`production.py` → `DBProductionRecord`, `batch.py` → `DBImportBatch` & `DBValidationError`, `exception.py` → `DBPerformanceException`, `audit.py` → `DBAuditEvent`, `maintenance.py` → `DBMaintenanceIncident`, `threshold.py` → `DBConfigRule`, `user.py` → `DBUser`).
* **Queries & Transactions:** Executed via SQLAlchemy ORM calls inside `backend/app/services/validation_workflow_service.py` and `production_service.py` (using `db.query(...)`, `db.add(...)`, `db.flush()`, `db.commit()`).

### 27. Why did you separate the Router, Controller, Service, and Repository layers?
Separating HTTP routing from domain services and persistence provides key engineering benefits:
1. **API Router / Controller Layer (`backend/app/api/validation.py`):** Maps URLs, HTTP verbs, Pydantic/body parsing, and RBAC (`require_production_manager_or_admin`) without business clutter.
2. **Service Layer (`validation_workflow_service.py`, `production_service.py`, `validation_service.py`, `kpi_service.py`, `report_service.py`):** Keeps spinning KPI formulas, Two-Tier validation, and batch workflows pure and reusable across `upload`, `edit`, `revalidate`, and `rules` updates without duplicating logic.
3. **Model & Database Layer (`backend/app/models/*.py` + `database/supabase_client.py`):** Isolates SQL/ORM table definitions and PgBouncer session management from domain rules so schema migrations (`alembic/`) do not break API handlers. *(Note: Further extracting raw `db.query(...)` calls into dedicated `repositories/` classes is an optional next enhancement noted in Q52.)*

### 28. Show me the complete backend flow in your code.
1. `backend/app/main.py:110` registers all 11 routers from `ALL_ROUTERS` (`validation.router` included).
2. `backend/app/api/validation.py:21–24` applies router-wide `Depends(get_current_user)` (calls `core/security.py:verify_supabase_token` and resolves `DBUser`).
3. `validation.py:27–45` (`edit_record`) runs `Depends(require_production_manager_or_admin)` (`403` if operator), injects `db: Session = Depends(get_db)`, and calls `validation_workflow_service.edit_production_record(db, payload, current_user)`.
4. `validation_workflow_service.py:82–106` validates `row_index`/`record_id` & `audit_note`, queries `DBProductionRecord` (`404` if missing).
5. `validation_workflow_service.py:108–155` parses numeric/string changes into `raw_dict`, computes before/after diff (`prev_values`, `actual_new_values`), updates `raw_record_json`, `manually_edited=True`, `edit_note`.
6. `validation_workflow_service.py:158–182` runs `_recompute_records_and_exceptions` (which loads rules, checks duplicate composite keys, calls `validate_single_raw_record(...)`, recomputes KPIs and exceptions), updates `validation_quarantine_log`, recalculates `DBImportBatch` counters (`_sync_batch_counters_and_status`), triggers deferred batch activation if valid (`_apply_deferred_replacement_if_ready`), and syncs maintenance incidents.
7. `validation_workflow_service.py:189–238` appends an immutable `DBAuditEvent`, calls `db.commit()`, and returns the structured JSON response.

---

## Section 6: API Specification (Questions 29–33)

### 29. What is the endpoint for this feature?
**`PUT /api/records/edit`** (defined in `backend/app/api/validation.py:27`).

### 30. Why did you choose this HTTP method?
**`PUT`** is used because the endpoint performs an **idempotent update and full revalidation replacement** of the target record's state and derived validation/KPI attributes (given the same `updated_fields`, repeated calls produce the same record state), whereas a `POST` creates new resources and `GET` is read-only.

### 31. What request body does this endpoint accept?
It accepts a JSON object (`payload: Dict[str, Any] = Body(...)`):

| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `row_index` | `integer` | Conditional* | 1-based row index from ERP upload (*required if `record_id` is omitted) |
| `record_id` | `string` | Conditional* | Unique `production_records.id` (*required if `row_index` is omitted) |
| `batch_id` | `string \| null` | Optional | Scopes lookup when `row_index` is used across multiple batches |
| `updated_fields` | `object` | Yes | Key-value dictionary of changed `RAW_ERP_FIELDS` (e.g., `output_qty_kg`, `log_date`, `machine_id`, `shift_name`, `downtime_mins`) |
| `audit_note` | `string` | **Yes** | Non-empty correction justification logged to `system_audit_logs` |
| `correction_method` | `"Edit" \| "Fix"` | Optional | Defaults to `"Edit"`; `"Fix"` indicates deterministic quick-fix preset |

### 32. What response does it return?
Returns JSON containing the updated serialized record, boolean validity flag, remaining row errors, refreshed batch metadata, and audit ID:
```json
{
  "success": true,
  "record": {
    "id": "REC-BATCH01-3",
    "import_batch_id": "BATCH-20261127-01",
    "row_index": 3,
    "production_order_id": "PO-1003",
    "log_date": "2026-11-25",
    "stage_name": "Ring Spinning",
    "machine_id": "RF-01",
    "shift_name": "Shift A",
    "output_qty_kg": 420.5,
    "target_qty_kg": 450.0,
    "input_qty_kg": 432.0,
    "downtime_mins": 15,
    "target_achievement_pct": 93.44,
    "wastage_qty_kg": 11.5,
    "wastage_pct": 2.66,
    "efficiency_pct": 97.34,
    "is_valid": true,
    "validation_errors": [],
    "manually_edited": true,
    "edit_note": "Verified physical cone scale sheet for RF-01"
  },
  "is_valid": true,
  "remaining_record_errors": [],
  "batch": {
    "id": "BATCH-20261127-01",
    "valid_rows": 24,
    "invalid_rows": 0,
    "status": "pending_release"
  },
  "correction_method": "Edit",
  "audit_event_id": "AUD-7F3E2A11",
  "message": "Record updated and re-validated against active rules."
}
```

### 33. Which HTTP status codes can this endpoint return?
* **`200 OK`** — Record updated, re-validated, batch counters synced, and audit log committed.
* **`400 Bad Request`** — Missing both `row_index` and `record_id`, empty `audit_note`, or invalid/non-finite numeric value (`"abc"`, `NaN`, `Inf`).
* **`401 Unauthorized`** — Missing, expired, or invalid Supabase `Bearer` JWT (`get_current_user`).
* **`403 Forbidden`** — Authenticated user holds `operator` (viewer) role instead of Production Manager or Admin (`require_production_manager_or_admin`).
* **`404 Not Found`** — No active (non-deleted) `DBProductionRecord` matched `record_id` or `row_index` + `batch_id`.
* **`422 Unprocessable Entity`** — Malformed JSON body failing FastAPI `Body(...)` parsing (`validation_exception_handler`).
* **`503 Service Unavailable`** / **`500 Internal Server Error`** — Database connection error (`SQLAlchemyError` handler in `main.py:90`) or unexpected exception (`main.py:100`).

---

## Section 7: cURL & Postman Testing (Questions 34–40)

### 34. Copy the cURL command from Chrome DevTools and explain it.
*(Right-click `edit` in Chrome DevTools Network → **Copy** → **Copy as cURL (bash)** gives a command matching this structure):*

```bash
curl 'http://127.0.0.1:8000/api/records/edit' \
  -X 'PUT' \
  -H 'Accept: */*' \
  -H 'Authorization: Bearer <SUPABASE_JWT_TOKEN>' \
  -H 'Content-Type: application/json' \
  --data-raw '{"row_index":3,"record_id":"REC-BATCH01-3","batch_id":"BATCH-20261127-01","updated_fields":{"output_qty_kg":420.5},"audit_note":"Verified physical cone scale sheet for RF-01","correction_method":"Edit"}'
```
* **Flag breakdown:**
  * `'http://127.0.0.1:8000/api/records/edit'`: Target FastAPI endpoint URL.
  * `-X 'PUT'`: Specifies HTTP `PUT` method.
  * `-H 'Authorization: Bearer ...'`: Supplies the authenticated Production Manager/Admin JWT for `get_current_user` and RBAC enforcement.
  * `-H 'Content-Type: application/json'`: Tells FastAPI to parse the body as JSON.
  * `--data-raw '{...}'`: Sends the raw JSON payload containing row target, `updated_fields`, and `audit_note`.

### 35. Execute the same request using Postman.
1. Open Postman → Create a new request → Set Method to **`PUT`** and URL to **`http://127.0.0.1:8000/api/records/edit`**.
2. Open the **Authorization** tab → Type **`Bearer Token`** → Paste the active Supabase access token (copied from DevTools `Authorization` header).
3. Open **Headers** → Ensure `Content-Type: application/json`.
4. Open **Body** → Select **raw** → **JSON** and click **Send**.

### 36. Show me the request body in Postman.
```json
{
  "row_index": 3,
  "record_id": "REC-BATCH01-3",
  "batch_id": "BATCH-20261127-01",
  "updated_fields": {
    "output_qty_kg": 420.5
  },
  "audit_note": "Verified physical cone scale sheet for RF-01",
  "correction_method": "Edit"
}
```

### 37. Show me the response returned by the backend.
Postman displays **Status: `200 OK`** with the JSON response body showing `"success": true`, `"record"` with recalculated `target_achievement_pct`, `wastage_qty_kg`, `wastage_pct`, `efficiency_pct`, `"is_valid": true`, `"remaining_record_errors": []`, updated `"batch"` row counts, and `"audit_event_id": "AUD-..."`.

### 38. Modify one value in the request and execute it again.
Change `output_qty_kg` from `420.5` to **`435.0`** (and update `audit_note` to `"Rechecked shift output weighment log"`), then click **Send**:
* FastAPI accepts the new value, updates `prev_values` (`{"output_qty_kg": 420.5}`) vs `actual_new_values` (`{"output_qty_kg": 435.0}`), recalculates `target_achievement_pct` (`435.0 / 450.0 * 100 = 96.67%`) and `wastage_pct` (drops since `input_qty_kg - output_qty_kg` is smaller), commits a new `DBAuditEvent`, and returns `200 OK` with updated KPI numbers.

### 39. What happens if required data is missing?
* **Missing `audit_note` (empty or omitted):** `validation_workflow_service.py:84–85` triggers **`HTTP 400 Bad Request`**:
  ```json
  { "detail": "Correction justification / audit_note is required." }
  ```
* **Missing both `row_index` and `record_id`:** `validation_workflow_service.py:82–83` triggers **`HTTP 400 Bad Request`**:
  ```json
  { "detail": "row_index or record_id is required" }
  ```
* **Missing `Authorization` header:** `get_current_user` raises **`HTTP 401 Unauthorized`**.

### 40. What happens if invalid data is sent?
* **Invalid numeric string (e.g., `"output_qty_kg": "not-a-number"` or `NaN`):** Caught by `try/except (ValueError, TypeError)` at `validation_workflow_service.py:115–138`, returning **`HTTP 400 Bad Request`**:
  ```json
  { "detail": "Invalid value 'not-a-number' supplied for numeric field 'output_qty_kg'." }
  ```
* **Semantically invalid domain value (e.g., `"output_qty_kg": -50` or `"log_date": "2026-99-99"`):** `edit_production_record` saves the edit, runs `_recompute_records_and_exceptions(...)`, marks **`is_valid: false`**, logs the error in `validation_quarantine_log` (`DBValidationError`), returns **`HTTP 200 OK`** with `"is_valid": false`, populated `"remaining_record_errors": [...]`, and message `"Record updated, but validation still reports blocking errors."` (keeping the row quarantined until fixed).
* **Malformed JSON syntax:** Caught by FastAPI `RequestValidationError` handler (`main.py:81`) returning **`HTTP 422 Unprocessable Entity`**.

---

## Section 8: Database — SQLAlchemy & PostgreSQL (Questions 41–46)

### 41. Which database tables are involved?
Six PostgreSQL tables (defined under `backend/app/models/*.py`) participate during `PUT /api/records/edit`:
1. **`production_records`** — Stores the production row, raw JSON backup, recalculated KPIs, and `is_valid` / `validation_errors_json`.
2. **`validation_quarantine_log`** — Tracks field-level errors and marks resolved/reopened errors (`is_resolved`, `corrected_value`).
3. **`import_batches`** — Updates `valid_rows`, `invalid_rows`, `passed_rows`, `warning_rows`, and batch `status`.
4. **`performance_exceptions`** — Refreshes KPI/downtime exceptions for active validated rows.
5. **`maintenance_incidents`** — Synchronizes auto-generated downtime entries (`MAINT-PROD-*`) via `sync_maintenance_from_production`.
6. **`system_audit_logs`** — Inserts an immutable `RECORD_EDIT_CORRECTION` / `RECORD_FIX_PRESET` diff entry.

*(Plus `users` for RBAC lookup and `threshold_rules` for active validation/KPI limits.)*

### 42. Explain the database schema related to your feature.
The primary table **`production_records`** links logically to `import_batches` via `import_batch_id` and stores:
* **Identity & Scope:** `id` (`VARCHAR(100)` PK), `import_batch_id` (`VARCHAR(100)`), `row_index` (`INTEGER NOT NULL`), `production_order_id` (`VARCHAR(50)`).
* **Raw Operational Inputs:** `log_date` (`VARCHAR(20)`), `stage_name`, `machine_id`, `shift_name`, `output_qty_kg` (`FLOAT`), `target_qty_kg` (`FLOAT`), `input_qty_kg` (`FLOAT`), `downtime_mins` (`INTEGER`), `batch_no`, `operator_name`, `yarn_count`.
* **Derived KPIs:** `target_achievement_pct`, `wastage_qty_kg`, `wastage_pct`, `efficiency_pct` (`FLOAT`).
* **Validation & Audit Metadata:** `is_valid` (`BOOLEAN`), `validation_errors_json` (`TEXT`), `raw_record_json` (`TEXT`), `manually_edited` (`BOOLEAN`), `edit_note` (`TEXT`), and soft-delete fields (`is_deleted`, `deleted_at`, `deleted_by`, `deletion_reason`).

`validation_quarantine_log` references `record_id`, `import_batch_id`, `row_index`, `field_name`, `original_value`, `corrected_value`, `error_code`, `severity`, and `is_resolved`.  
`system_audit_logs` stores `id`, `timestamp` (`TIMESTAMPTZ`), `user_id`, `user_name`, `user_role`, `category`, `action`, `details`, `previous_value` (JSON), `new_value` (JSON), `related_batch_id`, and `metadata_json`.

### 43. Which model represents this table?
* **`DBProductionRecord`** (`backend/app/models/production.py:12`) represents `production_records`.
* **`DBValidationError`** (`backend/app/models/batch.py:40`) represents `validation_quarantine_log`.
* **`DBImportBatch`** (`backend/app/models/batch.py:12`) represents `import_batches`.
* **`DBPerformanceException`** (`backend/app/models/exception.py:12`) represents `performance_exceptions`.
* **`DBMaintenanceIncident`** (`backend/app/models/maintenance.py:12`) represents `maintenance_incidents`.
* **`DBAuditEvent`** (`backend/app/models/audit.py:12`) represents `system_audit_logs`.

### 44. What CRUD operation is performed?
`edit_production_record` performs **Read → Update → Create (Insert)** inside one database transaction:
* **READ:** Fetches the target `DBProductionRecord`, active `DBConfigRule`, peer batch records (for duplicate key checks), and `DBImportBatch`.
* **UPDATE:** Modifies `DBProductionRecord` fields & KPIs, updates `DBValidationError` resolution statuses, recalculates `DBImportBatch` counters, and refreshes `DBPerformanceException` / `DBMaintenanceIncident`.
* **CREATE (INSERT):** Inserts a new immutable `DBAuditEvent` row (`db.add(audit)`) and any newly opened `DBValidationError` rows if new errors exist.

### 45. How is the data saved to the database?
1. FastAPI injects a request-scoped SQLAlchemy `Session` (`db`) bound to `SessionLocal` (`Psycopg 3` connection pool to Supabase PostgreSQL).
2. ORM objects (`rec`, `batch_obj`, `audit`) are mutated or staged with `db.add(...)` and `db.flush()` (sending SQL `UPDATE`/`INSERT` statements within the transaction so batch counters stay consistent).
3. `db.commit()` (`validation_workflow_service.py:227`) atomically persists all updates across all tables to Supabase PostgreSQL.
4. `get_db()`'s `finally: db.close()` closes/returns the session connection cleanly after the response returns.

### 46. What happens if the requested record does not exist?
`validation_workflow_service.py:105–106` checks `if not rec:` after attempting lookup by `record_id` and `row_index` (filtered by `_active_records_filter(...)`, which also excludes soft-deleted rows):
```python
if not rec:
    raise HTTPException(status_code=404, detail=f"Active record at row_index {row_idx} not found")
```
FastAPI's `http_exception_handler` catches this and returns **`HTTP 404 Not Found`** with JSON `{"detail": "Active record at row_index ... not found"}` without touching any database rows.

---

## Section 9: Code Understanding & Architecture Reflection (Questions 47–52)

### 47. Explain this function line by line.
Let's walk through **`handleEditRecord`** in **`frontend/src/App.tsx:1029–1062`** (the bridge between React UI and FastAPI):
* **`L1029–1036`:** Defines async function `handleEditRecord` accepting `rowIndex`, partial `updatedFields`, optional `auditNote`, `correctionMethod` (default `'Edit'`), optional `recordId`, and `batchId`, typed to return a result promise `{ success, is_valid?, message?, record? }`.
* **`L1037`:** Opens a `try` block to handle network/parsing errors gracefully.
* **`L1038–1051`:** Calls `await apiFetch('/api/records/edit', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({...}) })`, serializing `row_index`, `record_id`, `batch_id` (falling back to `undefined` so empty nulls are omitted), `updated_fields`, `audit_note`, and `correction_method`. `apiFetch` automatically injects the Supabase Bearer JWT and retries once on `401`.
* **`L1052`:** Parses the backend JSON response via `await res.json()`.
* **`L1053–1056`:** If `data.success` is truthy, calls `await loadAllData()` so all 10 frontend domain datasets (validation rows, errors, batch counters, KPIs, exceptions, audit logs) refresh from PostgreSQL, then returns `{ success: true, is_valid: data.is_valid, message: data.message, record: data.record }`.
* **`L1057`:** Otherwise returns `{ success: false, message: data.detail || data.error || 'Failed to update record' }` so the modal can render an inline error alert.
* **`L1058–1061`:** Catches network or JSON parsing failures, logs `console.error`, and returns `{ success: false, message: err.message || 'Network error' }` instead of crashing React.

### 48. Why did you write this function?
* **Frontend (`handleSubmitEdit` + `handleEditRecord`):** To allow Production Managers and Admins to fix faulty ERP rows safely inside the browser without re-exporting from the ERP, while enforcing client-side dirty-diffing (sending only changed fields), audit justification, loading protection, and full app state resynchronization.
* **Backend (`edit_record`):** To guarantee that every inline row edit goes through the exact same server-side validation (`validate_single_raw_record`), duplicate check, KPI recalculation, exception re-evaluation, batch counter sync, and immutable audit logging pipeline as initial file uploads.

### 49. Explain this API call.
```ts
const res = await apiFetch('/api/records/edit', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    row_index: rowIndex,
    record_id: recordId,
    batch_id: batchId || undefined,
    updated_fields: updatedFields,
    audit_note: auditNote,
    correction_method: correctionMethod
  })
});
```
1. `apiFetch` (`frontend/src/utils/api.ts:38-75`) constructs a `Headers` instance, checks if an explicit `Authorization` header exists, and if not, retrieves the active Supabase access token via `getAccessToken()`.
2. `apiUrl('/api/records/edit')` prefixes `import.meta.env.VITE_API_BASE_URL` (or `http://127.0.0.1:8000` in local Vite dev).
3. Executes `fetch(targetUrl, { ...init, headers })` sending a JSON `PUT` request.
4. If FastAPI responds with `401 Unauthorized`, `apiFetch` triggers `getAccessToken(true)` (single-flight Supabase token refresh) and transparently replays the `PUT` request once before returning `res`.

### 50. Explain this database query (if applicable).
From **`backend/app/services/validation_workflow_service.py:88–103`**:
```python
if record_id:
    rec = (
        db.query(DBProductionRecord)
        .filter(DBProductionRecord.id == str(record_id))
        .filter(_active_records_filter(include_sandbox=bool(batch_id_filter and str(batch_id_filter).startswith("BATCH-TEST-"))))
        .first()
    )
if not rec and row_idx is not None:
    q = (
        db.query(DBProductionRecord)
        .filter(DBProductionRecord.row_index == row_idx)
        .filter(_active_records_filter(include_sandbox=bool(batch_id_filter and str(batch_id_filter).startswith("BATCH-TEST-"))))
    )
    if batch_id_filter:
        q = q.filter(DBProductionRecord.import_batch_id == str(batch_id_filter))
    rec = q.first()
```
* **Primary Lookup:** Queries `production_records` by unique primary key `id == record_id`, applying `_active_records_filter(...)` so soft-deleted rows (`is_deleted == True`) and sandbox test rows (`BATCH-TEST-%`) cannot be accidentally edited unless explicitly targeting a sandbox batch.
* **Fallback Lookup:** If `record_id` wasn't matched (or omitted), falls back to `row_index == row_idx` optionally scoped by `import_batch_id == batch_id_filter`, returning the first matching row (`.first()`), or `None` (triggering `404`).

### 51. Why did you choose this implementation?
* **Dirty-field diffing + preserving `raw_record_json`:** Updating only modified fields inside the original raw JSON dictionary preserves untampered ERP column history alongside normalized columns, making audit diffs (`previous_value` vs `new_value`) exact and traceable.
* **Server-side single source of truth:** Running `validate_single_raw_record` and KPI recalculation on the Python backend ensures frontend state cannot drift from PostgreSQL, even under concurrent users or direct API calls.
* **Safe soft-delete / immutable audit trail:** Instead of silent overwrites, every correction logs a permanent `DBAuditEvent` with user identity, justification, and field diffs for spinning QA compliance.

### 52. If you had more time, what improvements would you make?
1. **Add Dedicated Repository Classes Below `services/`:** Although the backend is already refactored into 11 modular routers (`backend/app/api/`) and 14 domain services (`backend/app/services/`), moving inline SQLAlchemy `db.query(...)` calls out of `validation_workflow_service.py` and `production_service.py` into dedicated `repositories/` modules would isolate query optimizations even further.
2. **Use Strict Pydantic Request/Response Schemas on `PUT /api/records/edit`:** Replace `payload: Dict[str, Any] = Body(...)` with a typed Pydantic v2 `RecordEditRequest` schema so OpenAPI `/docs` documents every field automatically and malformed inputs return consistent `422` schemas.
3. **Avoid Full Multi-Endpoint Refresh (`loadAllData()`) on Single-Row Edits:** Currently `App.tsx:1054` re-fetches all workspace datasets after editing one row. Adopting targeted state patching or TanStack Query cache invalidation would cut network traffic and React Profiler render time significantly.
4. **Decompose `DataValidationView.tsx` (`3,486` lines) & Enable Strict TypeScript:** Split the 3 modals, error log table, and health summary into small modular components, enable `"strict": true` in `tsconfig.json`, and add automated Vitest + Playwright E2E tests around the edit/revalidation lifecycle alongside `pytest`.

---

## Appendix: Quick Mapping for Other End-to-End Features

If the examiner switches focus to another module during the viva, use this verified reference map:

| Feature | React Component & Handler | HTTP Endpoint | Backend Router & Function | Service / Model |
| :--- | :--- | :--- | :--- | :--- |
| **Exception Status Triage** | `ExceptionTrackerView.tsx` / `ExceptionDetailModal.tsx` (`handleSubmit`) → `App.handleUpdateExceptionStatus` | `PATCH /api/exceptions/{id}` | `exception.py` → `update_exception` | `exception_service.py`, `DBPerformanceException`, `DBAuditEvent` |
| **Threshold Rules Update** | `RulesConfigView.tsx` (`handleSubmit`) → `App.handleUpdateRules` | `PUT /api/rules` | `threshold.py` → `update_rules` | `threshold_service.update_rules_config`, `DBConfigRule`, `DBPerformanceException`, `DBAuditEvent` |
| **Log Maintenance Downtime** | `MaintenanceView.tsx` (`handleSubmitNewIncident`) → `App.handleLogMaintenanceIncident` | `POST /api/maintenance` | `maintenance.py` → `create_maintenance_incident` | `maintenance_service.create_maintenance_incident`, `DBMaintenanceIncident`, `DBAuditEvent` |
| **ERP File Stage & Upload** | `DataImportView.tsx` (`executeStageXhr` + `handleRunStructuralValidation`) | `POST /api/upload-file/stage`, `POST /api/upload` | `data_import.py` → `stage_uploaded_file`, `upload_production_records` | `data_import_service.py`, `validation_service.py`, `DBImportBatch`, `DBProductionRecord` |
| **Release Batch to KPI** | `DataValidationView.tsx` (`handleReleaseAndContinueToKpi`) | `POST /api/validation/release-kpi` | `validation.py` → `release_batch_to_kpi` | `validation_workflow_service.release_batch_to_kpi`, `kpi_service.compute_aggregates_from_records`, `DBImportBatch` |
| **Executive Report Export** | `ReportsView.tsx` (`handleDownloadExcel` / `handleDownloadCSV`) | `GET /api/reports/export/{type}` | `reports.py` → `export_report` | `report_service.export_report_file` (CSV / OpenPyXL XLSX / `_BlueWhitePdfDocument`) |
