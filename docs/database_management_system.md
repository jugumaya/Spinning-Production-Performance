# Complete Database Management System and System Analysis Documentation (`database_management_system.md`)

**Project Title:** Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Organization:** Euro Bangla IT — Spinning Division  
**Database Engine:** Supabase PostgreSQL 15+ via SQLAlchemy 2.x + Psycopg 3 (`psycopg[binary]`) + Alembic (`0001_initial_migration`)  
**Verified Schema Parity:** `10` Tables · `181` Columns · `14` Indexes · `0` SQL DDL Foreign Keys (application-enforced logical references) · PostgreSQL RLS Not Enabled (FastAPI DB-RBAC enforced)  
**Cross-References:** See [model.md](./model.md) for SDLC & system models; see [diagram.md](./diagram.md) for DFDs, UML diagrams, and end-to-end technical workflows.

---

## 1. Introduction

### 1.1 Database Management System Overview
A **Database Management System (DBMS)** provides structured storage, ACID transaction guarantees, concurrency control, indexing, and integrity enforcement over persistent operational data (PostgreSQL Global Development Group, 2024). In Euro Bangla IT's cotton ring spinning platform, the DBMS persists every uploaded ERP production batch, cell-level validation defect, remediated production record, ratio-of-sums KPI value, scoped threshold configuration, detected performance exception, machine maintenance incident, in-app alert, and immutable audit trail event.

### 1.2 Purpose of Database Management
The analytical platform operates **independently alongside the factory's existing Spinning ERP** under a strict **Zero-ERP Mutation Guarantee**. It reads finalized shift production exports (`.csv`, `.xls`, `.xlsx`) and stores analytical governance state inside its own dedicated **Supabase PostgreSQL** database so that:
- Quarantined records can be edited or soft-deleted in the Validation Lab without ever mutating the factory ERP.
- Multiple historical upload batches can be retained, switched (`is_active_scope`), revalidated, or deleted independently.
- Authoritative Role-Based Access Control (`admin`, `production_manager`, `operator`) and append-only audit trails persist reliably across sessions and deployments.

### 1.3 Database Requirements
1. **Strict Relational Persistence:** Reject local/embedded SQLite (`normalize_database_url()` raises `ValueError` on `sqlite://`) and require PostgreSQL.
2. **Quarantine vs. Released Data Isolation:** Separate valid records (`is_valid=True, is_deleted=False` inside `validated` active batches) from defective or soft-deleted rows so dashboards and exports never leak unverified metrics.
3. **Traceable Provenance:** Retain `import_batch_id`, `parent_batch_id`, `raw_record_json`, `original_value`, `corrected_value`, and `system_audit_logs` records for ISO 9001 quality traceability.
4. **Cloud Pooler Compatibility:** Operate reliably behind Supabase Supavisor/PgBouncer transaction poolers over TLS (`sslmode=require`, `prepare_threshold=None`).

### 1.4 Database Technology Used
Verified from `backend/requirements.txt`, `backend/app/database/supabase_client.py`, and `alembic/`:
- **Hosted RDBMS:** Supabase PostgreSQL 15+
- **ORM & Query Layer:** SQLAlchemy `>=2.0.0,<2.2.0` (`declarative_base`, `SessionLocal`)
- **Database Driver:** Psycopg 3 (`psycopg[binary]>=3.1.18,<3.4.0`, dialect `postgresql+psycopg://`)
- **Schema Migration Engine:** Alembic `>=1.13.0,<2.0.0` (single consolidated baseline revision: `0001_initial_migration`, `down_revision = None`)
- **Reference SQL Scripts:** `database/supabase_schema.sql` (authoritative DDL + 14 indexes + optional audit trigger) and `database/seed_data.sql` (idempotent baseline seeds)

### 1.5 Supabase and PostgreSQL Overview
**PostgreSQL** is an enterprise open-source object-relational DBMS supporting full ACID transactions, `TIMESTAMPTZ` timezone-aware timestamps, B-tree indexing, and `PL/pgSQL` procedural triggers. **Supabase** provides managed cloud PostgreSQL hosting, connection pooling (PgBouncer), and an independent **Supabase Auth** JWT identity provider (`/auth/v1`). In this codebase, Supabase Auth handles user sign-in/password recovery, while Supabase PostgreSQL is accessed exclusively by the FastAPI server tier.

### 1.6 Database Architecture Used in This Application
The platform enforces a **server-mediated 3-tier persistence boundary**:
- The **React 19 Browser SPA** never connects directly to PostgreSQL or PostgREST data tables.
- All reads and writes travel over HTTPS REST endpoints (`/api/*`) with a Supabase Bearer JWT to **Python FastAPI**.
- FastAPI verifies the JWT (`core/security.py`), resolves the user's authoritative database role (`core/dependencies.py`), opens a request-scoped SQLAlchemy session (`get_db()`), executes domain services (`backend/app/services/`), and commits or rolls back transactions against **Supabase PostgreSQL**.

---

## 2. Existing System Analysis

Prior to introducing this web application, spinning production monitoring at Euro Bangla IT relied on manual post-export spreadsheet workflows beside the legacy factory ERP:

1. **Existing Spinning ERP:** Records raw shift-end machine tallies, cotton lot codes, production order IDs, and operator assignments across 6 stages (`Blow Room` -> `Carding` -> `Drawing` -> `Simplex` -> `Ring Spinning` -> `Winding`). The ERP acts as the transactional system of record and remains locked against external modification.
2. **Production Data Entry:** Floor clerks or shift leads enter bale input weights, yarn output weights, target outputs, and downtime minutes into the ERP after each 8-hour shift (`Shift A`, `Shift B`, `Shift C`).
3. **Shift Finalization:** Production managers review shift tallies inside the ERP and finalize the shift log before exporting analytical sheets.
4. **CSV / Excel Export:** Authorized personnel export finalized shift records from the ERP into `.csv`, `.xls`, or `.xlsx` files.
5. **Manual Spreadsheet Analysis:** Analysts open exported files in Microsoft Excel, manually reconcile inconsistent column headers (`Date` vs. `log_date`, `Machine` vs. `machine_id`), and insert manual formulas (`=Output/Target*100`, `=Input-Output`).
6. **Production Performance Monitoring:** Management receives static weekly or end-of-day Excel summaries that lack interactive filtering by date range, stage, shift, or machine pair.
7. **Identification of Data Inconsistencies:** Scale-tare glitches (`output > input`), zero/negative targets (`target <= 0`), malformed dates, and duplicate `(log_date, stage_name, machine_id, shift_name)` rows cause silent `#DIV/0!` errors or inflated yield metrics unless spotted manually row by row.
8. **Manual Identification of Unusual Production Conditions:** Excessive fiber wastage or sudden machine downtime spikes (`> 45` or `> 75` mins) are noticed hours or days late, with no centralized exception triage status, review notes, or MTTR tracking.

---

## 3. Rich Picture Diagrams

### A. Rich Picture — AS-IS (Current Manual Workflow & Pain Points)

```mermaid
flowchart TB
    Title["Rich Picture (AS-IS) — Manual Spreadsheet Workflow Beside Spinning ERP"]
    style Title fill:none,stroke:none,font-weight:bold

    OP["Production Operator<br/>(Records Shift Weights & Stoppages)"] -->|"Submits Shift Log"| ERP[("Existing Spinning ERP<br/>(Locked Transactional Core)")]
    SUP["Production Manager<br/>(Finalizes & Exports Data)"] -->|"Finalizes Shift & Exports"| CSV["Disconnected Excel / CSV Files<br/>(Inconsistent Header Names)"]
    ERP -->|"Manual Export"| CSV

    CSV -->|"Opened Manually"| XLS["Manual Spreadsheet Analysis<br/>(Fragile Formulas, Manual Filtering)"]

    XLS -. "Pain: #DIV/0! & Output > Input<br/>Undetected Mass-Balance Errors" .-> PROB1["Silent Data Corruption<br/>(Unverified Rows Skew KPIs)"]
    XLS -. "Pain: Untracked Manual Cell Edits<br/>No Audit Trail or Justification" .-> PROB2["Zero Provenance / Audit Gap"]
    XLS -. "Pain: Delayed Downtime &<br/>Wastage Spotting Across Shifts" .-> PROB3["Late Exception Discovery & Fiber Loss"]

    XLS -->|"Ad-Hoc Email / Printouts"| MGMT["Mill Management<br/>(Delayed Visibility, No MTTR Trend)"]
```
*Explanation:* In the AS-IS environment, finalized CSV/Excel exports leave the Spinning ERP and enter fragmented manual Excel analysis. Operators and production managers lack automated Tier-1/Tier-2 validation gates, causing physical anomalies (`output > input`), `#DIV/0!` errors, untracked cell overrides, and delayed downtime/wastage escalations before summaries reach management.

### B. Rich Picture — TO-BE (Improved Workflow with Web Application)

```mermaid
flowchart TB
    Title["Rich Picture (TO-BE) — Non-Invasive Analytical Governance Platform"]
    style Title fill:none,stroke:none,font-weight:bold

    subgraph ERPBoundary["External Factory ERP Boundary (Zero-Mutation Read-Only)"]
        ERP[("Existing Spinning ERP")] -->|"Shift Finalization"| EXP["Finalized Production Data<br/>(CSV / XLS / XLSX Export)"]
    end

    subgraph WebApp["Web Application (React SPA + FastAPI + Supabase PostgreSQL)"]
        IMP["1. Data Import<br/>(2-Step Staging + Raw Archive)"] --> VAL["2. Validation Lab<br/>(Tier 1/2 Gate, Fix/Edit/Delete,<br/>KPI Release Gate)"]
        VAL --> KPI["3. KPI Calculation<br/>(Safe Ratio-of-Sums Engine)"]
        RULES["4. Threshold Configuration<br/>(Global + Scoped Rules + Approvals)"] --> EXC["5. Exception Detection<br/>(4-Stage Triage + In-App Alerts)"]
        KPI --> EXC
        KPI --> MACH["6. Machine Analysis & Maintenance<br/>(16 Machines + MTTR)"]
        KPI --> DASH["7. Production Dashboard<br/>(Active Dataset Scope + Filters)"]
        EXC --> REP["8. Reports & Audit Trail<br/>(10 Reports: CSV/XLSX/PDF + Immutable Log)"]
        MACH --> REP
        DASH --> REP
    end

    EXP -->|"Authorized File Upload"| IMP
    WebApp -. "STRICTLY BLOCKED:<br/>Zero ERP Writeback / Zero Direct DB Sync" .-> ERP
    PM["Production Manager<br/>(Remediates, Triages, Logs Maintenance, Monitors Rules)"] <-->|"Supabase Auth + RBAC"| WebApp
    ADM["Admin<br/>(Configures Rules, Approves Thresholds, Audits, Reviews KPIs)"] <-->|"Supabase Auth + RBAC"| WebApp
```
*Explanation:* In the TO-BE workflow, the Spinning ERP remains completely isolated (zero direct DB integration or writeback). Finalized CSV/Excel exports flow into the web platform's Data Import and Validation Lab gates, feeding verified ratio-of-sums KPIs, scoped threshold checking, 4-stage exception triage, machine MTTR comparisons, live dashboards, and multi-format executive reports for Operators, Production Managers, and Admins.

---

## 4. Existing System vs. Proposed System

| Comparison Dimension | Existing Manual System (AS-IS) | Proposed / Implemented Web Application (TO-BE) |
| :--- | :--- | :--- |
| **Data Handling** | Disconnected `.csv`/`.xlsx` files scattered across local PCs; manual header renaming. | Centralized upload staging (`POST /api/upload-file/stage`), canonical alias mapping (`HEADER_ALIAS_MAP`), raw file archival (`database/uploads/`), and single active batch isolation (`is_active_scope`). |
| **Production Analysis** | Static Excel sheets requiring manual pivot tables per stage or date range. | Interactive React + Chart.js analytics across 6 spinning stages, multi-stage filters, date ranges, and active batch switching. |
| **Data Validation** | Manual spot-checking; invalid rows silently remain inside averages. | Automated **Two-Tier Validation Gate** quarantining missing fields, bad dates, duplicate keys, `target <= 0`, and `output > input` mass-balance violations into `validation_quarantine_log` until resolved and released. |
| **KPI Calculation** | Cell-by-cell Excel ratios prone to `#DIV/0!`, average-of-averages distortion, and `NaN` propagation. | Authoritative Pandas/NumPy **ratio-of-sums** KPIs (`SUM(output)/SUM(target)`, `(SUM(input)-SUM(output))/SUM(input)`) with safe-zero guards (`No Data Available`). |
| **Machine-Wise Analysis** | Ad-hoc manual comparisons across tabs; inconsistent machine naming. | Dedicated `MachineComparisonSection` across 16 canonical machines (`BR-01..WN-02`) plus automated downtime reconciliation and MTTR (`maintenance_incidents`). |
| **Shift-Wise Analysis** | Mixed shift labels (`A`, `Morning`, `Shift-1`) causing lookup mismatches. | Canonical shift normalization (`Shift A`, `Shift B`, `Shift C`) with standardized display labels (`Shift A (Morning Shift)` etc.) and shift breakdown charts. |
| **Exception Identification** | Late manual inspection after shift end; no severity tiers or review log. | Automated rule evaluation (`PRF-01/02`, `WST-01/02`, `DWN-01/02`), 4-stage exception lifecycle, review notes, and in-app notification counters (`app_notifications`). |
| **Reporting** | Manual copy-paste into Word/Excel/PDF templates each week. | 10 dynamic report categories previewed and exported directly as CSV, multi-sheet OpenPyXL `.xlsx`, and US Letter landscape `%PDF-1.4` plus browser print. |
| **Manual Effort** | High repetitive clerical effort cleaning headers, fixing formulas, and emailing tables. | Automated parsing, validation diagnostics, guided Quick-Fix swap (`output <-> input`), one-click clean export, and automated maintenance sync. |
| **Data Consistency** | Unlogged overwrites destroy original values; no role boundaries. | Append-only `system_audit_logs` (`HTTP 403` immutability), `original_value` vs `corrected_value` history, mandatory edit/delete justifications, and server-side RBAC. |

---

## 5. Database Architecture

### 5.1 Database Management Architecture
The application uses a **centralized single-database analytical schema** hosted on **Supabase PostgreSQL 15+** inside the `public` schema, governed by SQLAlchemy 2.x ORM models (`backend/app/models/*.py`) and the consolidated Alembic migration (`alembic/versions/0001_initial_migration.py`).

### 5.2 Application-to-Database Communication
```text
React 19 Browser SPA (frontend/src/utils/api.ts)
   └── HTTPS REST + Authorization: Bearer <Supabase JWT>
          └── FastAPI App (backend/app/main.py)
                 ├── core/security.py (JWKS ES256/RS256 or HS256 JWT verify)
                 ├── core/dependencies.py (get_db + DB RBAC check on `users`)
                 └── services/*.py (SQLAlchemy ORM queries & Pandas transforms)
                        └── database/supabase_client.py (Engine + SessionLocal)
                               └── Supabase PgBouncer / PostgreSQL 15+ (10 Tables)
```

### 5.3 Frontend and Backend Interaction with the Database
- **Frontend:** Never holds database credentials or `service_role` keys; interacts strictly with FastAPI REST endpoints via `apiFetch()` and authenticates users via `@supabase/supabase-js` (`anon` key).
- **Backend:** Holds `DATABASE_URL` server-side in environment variables, verifies incoming user tokens, queries PostgreSQL via SQLAlchemy ORM sessions, and returns serialized Pydantic JSON or downloadable CSV/XLSX/PDF streams.

### 5.4 Supabase PostgreSQL Integration & Connection Management
Verified in `backend/app/core/config.py` and `backend/app/database/supabase_client.py`:
- **URL Normalization (`normalize_database_url`):** Converts `postgres://`, `postgresql://`, or libpq key-value strings to `postgresql+psycopg://`, strips malformed `,hostname` pooler suffixes, enforces `?sslmode=require` on non-localhost hosts, and explicitly raises `ValueError` if `sqlite://` is passed.
- **Engine Pooling (`build_postgres_engine`):** Configures `pool_pre_ping=True`, `pool_recycle=300`, `pool_size=5`, `max_overflow=10`, and sets `connect_args={"prepare_threshold": None}` whenever `pooler.supabase.com` is detected or `DB_DISABLE_PREPARED_STATEMENTS=true` so Supavisor/PgBouncer transaction poolers never fail with duplicate prepared statement errors.
- **Timezone Normalization (`FlexibleUTCDateTime` in `models/base.py`):** Custom SQLAlchemy `TypeDecorator` ensuring `TIMESTAMPTZ` values stored and read across drivers normalize consistently to UTC `datetime`.

### 5.5 Query Execution
- **Active Scope Filtering (`backend/app/utils/dataset_scope.py` & `production_service.py`):** Queries apply `_kpi_eligible_record_filter()` (`is_valid == True`, `is_deleted == False`, belonging to a `validated` batch with `valid_rows > 0` and `invalid_rows == 0`, excluding `BATCH-TEST-*` sandbox batches) scoped by default to the single batch where `is_active_scope == True`.
- **Selective Indexing:** 14 B-tree indexes accelerate batch scoping (`idx_prod_rec_batch`, `idx_validation_batch`), stage/shift/date aggregations (`idx_prod_rec_stage_shift_date`), validity filtering (`idx_prod_rec_validity`), exception triage (`idx_exceptions_status_sev`), maintenance lookups (`idx_maintenance_machine_date`), and audit timeline queries (`idx_audit_logs_timestamp`).

### 5.6 Transaction Management
`SessionLocal` in `supabase_client.py` configures `autocommit=False, autoflush=False`. Route handlers and services perform multi-table mutations atomically within the request session (`db.add(...)`, `db.flush()`, `db.commit()`), issuing `db.rollback()` on integrity or validation failures (for example, `IntegrityError` handling in `dependencies.py` and `validation_workflow_service.py`), and `get_db()` guarantees `db.close()` in `finally:`.

### 5.7 Authentication and Access Control
- **Implemented:** Supabase Auth issues signed JWTs (`ES256`/`RS256`/`HS256`). FastAPI `core/security.py` verifies signature, `aud`, `iss`, `exp`, `sub`, and `role == "authenticated"` (blocking `anon` keys). `core/dependencies.py` looks up or auto-provisions the matching row in PostgreSQL `users` (`supabase_user_id` or lowercase `email`), ignores client JWT `app_metadata` roles, and enforces `admin` / `production_manager` / `operator` permissions on every protected route.
- **Not Implemented at DB Layer:** PostgreSQL Row-Level Security (**RLS**) is **not enabled** in Alembic or `database/supabase_schema.sql` because browser clients do not query PostgreSQL directly via PostgREST.

---

## 6. Database Design Models

### A. Conceptual Database Model
At the conceptual level, Euro Bangla IT's analytical governance domain revolves around **ten core business concepts**:
1. **User Profile (`users`)** represents plant personnel (`Admin`, `Production Manager`, `Operator`) authorized to inspect or govern production metrics.
2. **Import Batch (`import_batches`)** represents a single ERP spreadsheet ingestion event, including re-import/correction version lineage.
3. **Production Record (`production_records`)** represents one machine-shift production observation within an Import Batch.
4. **Validation Quarantine Issue (`validation_quarantine_log`)** captures a specific cell-level schema or mass-balance defect on a Production Record.
5. **Threshold Rule Profile (`threshold_rules`)** holds factory-wide and scoped performance/wastage/downtime tolerances plus alert settings.
6. **Threshold Approval Request (`threshold_approval_requests`)** represents a Production Manager's formal justification to adjust a tolerance threshold pending Admin decision.
7. **Performance Exception (`performance_exceptions`)** captures a rule violation detected on a valid Production Record.
8. **Maintenance Incident (`maintenance_incidents`)** captures scheduled, preventive, or unscheduled machine stoppages for MTTR analysis.
9. **In-App Notification (`app_notifications`)** alerts production managers and admins about newly detected critical/warning exceptions or threshold requests.
10. **System Audit Log (`system_audit_logs`)** forms an append-only ledger recording every user and system action.

```mermaid
flowchart LR
    Title["Conceptual Database Model — Core Domain Entities & Business Relationships"]
    style Title fill:none,stroke:none,font-weight:bold
    U["User Profile"] -->|"uploads"| B["Import Batch"]
    U -->|"submits / reviews"| TAR["Threshold Approval Request"]
    U -->|"generates"| AUD["System Audit Log"]
    B -->|"contains"| PR["Production Record"]
    B -->|"replaces / supersedes (lineage)"| B
    PR -->|"isolates cell defects in"| VQ["Validation Quarantine Issue"]
    PR -->|"triggers"| EX["Performance Exception"]
    PR -->|"syncs downtime into"| MI["Maintenance Incident"]
    TR["Threshold Rule Profile"] -->|"governs evaluation of"| EX
    EX -->|"dispatches"| N["In-App Notification"]
    TAR -->|"dispatches"| N
```
*Explanation:* The conceptual model maps the real textile governance lifecycle: authorized Users upload Import Batches containing Production Records, which undergo cell-level Quarantine checks, Threshold-driven Exception detection, Maintenance downtime synchronization, Notification alerting, and immutable Audit logging.

---

### B. Logical Database Model
In the logical model, every entity exposes explicit Primary Keys (`PK`), Unique Keys (`UK`), attributes, and **logical Foreign Keys (`Logical FK`)** with business cardinalities. *(Important implementation fact: the physical PostgreSQL schema uses `0` DDL `FOREIGN KEY` constraints so batches, quarantine logs, and historical audit snapshots can be safely managed and unlinked at the service layer; FastAPI ORM queries enforce all logical relationships.)*

- **`users`** (`PK: id`, `UK: supabase_user_id, username, email`)
  - `1 : 0..*` with `import_batches` via `import_batches.uploaded_by_id -> users.id`
  - `1 : 0..*` with `threshold_approval_requests` via `threshold_approval_requests.user_id -> users.id`
  - `1 : 0..*` with `system_audit_logs` via `system_audit_logs.user_id -> users.id`
- **`import_batches`** (`PK: id`)
  - `1 : 0..*` self-referential lineage via `import_batches.parent_batch_id -> import_batches.id`
  - `1 : 0..*` with `production_records` via `production_records.import_batch_id -> import_batches.id`
  - `1 : 0..*` with `validation_quarantine_log` via `validation_quarantine_log.import_batch_id -> import_batches.id`
  - `1 : 0..*` with `system_audit_logs` via `system_audit_logs.related_batch_id -> import_batches.id` (optional logical provenance; preserved on batch deletion)
- **`production_records`** (`PK: id`)
  - `1 : 0..*` with `validation_quarantine_log` via `validation_quarantine_log.record_id -> production_records.id`
  - `1 : 0..*` with `performance_exceptions` via `performance_exceptions.record_id -> production_records.id`
  - `1 : 0..1` deterministic downtime sync with `maintenance_incidents` (`id = "MAINT-PROD-" + production_records.id` when `downtime_mins > 0`, while manual `MAINT-*` incidents exist independently without a record link)
- **`threshold_rules`** (`PK: id`, singleton `'default'`)
  - Logically governs evaluation of `production_records` -> `performance_exceptions` and captures approved updates from `threshold_approval_requests`.
- **`performance_exceptions`** (`PK: id`) and **`threshold_approval_requests`** (`PK: id`)
  - `1 : 0..*` logical reference into `app_notifications.related_record_id` (polymorphic logical target identified alongside `app_notifications.related_module`).

---

### C. Physical Database Model
The physical PostgreSQL 15+ schema is defined equivalently in `database/supabase_schema.sql`, `alembic/versions/0001_initial_migration.py`, and `backend/app/models/*.py`:
- **Tables:** `10` (`users`, `threshold_rules`, `import_batches`, `production_records`, `validation_quarantine_log`, `performance_exceptions`, `threshold_approval_requests`, `maintenance_incidents`, `app_notifications`, `system_audit_logs`)
- **Total Columns:** `181`
- **Data Types Used:** `VARCHAR(n)`, `TEXT`, `INTEGER`, `DOUBLE PRECISION`, `BOOLEAN`, `TIMESTAMPTZ`
- **Indexes:** `14` (`1` unique B-tree index `uq_users_supabase_user_id` + `13` non-unique analytical B-tree indexes)
- **Procedural Trigger (Optional Defense-in-Depth in `database/supabase_schema.sql`):** `trg_prevent_mutation_system_audit_logs` executing `prevent_audit_log_mutation()` (`BEFORE UPDATE OR DELETE ON system_audit_logs`).

*(All 10 physical tables, column data types, nullability, defaults, constraints, and indexes are documented completely in **Sections 8 and 10** below.)*

---

## 7. Entity Relationship Diagram (ERD)

The following Crow's Foot ER diagram matches the exact `10` tables and columns in `database/supabase_schema.sql`. Because the schema enforces logical links in FastAPI/SQLAlchemy without SQL DDL `FOREIGN KEY` constraints, logical links are labeled `Logical FK`.

```mermaid
erDiagram
    users {
        varchar id PK
        varchar supabase_user_id UK
        varchar username UK
        varchar email UK
        varchar full_name
        varchar role
        boolean is_active
        timestamptz created_at
        timestamptz last_login_at
    }

    import_batches {
        varchar id PK
        varchar filename
        timestamptz upload_date
        varchar uploaded_by
        varchar uploaded_by_id "Logical FK -> users.id"
        varchar parent_batch_id "Logical FK -> import_batches.id"
        integer total_rows
        integer valid_rows
        integer invalid_rows
        varchar status
        boolean is_active_scope
    }

    production_records {
        varchar id PK
        varchar import_batch_id "Logical FK -> import_batches.id"
        integer row_index
        varchar production_order_id
        varchar log_date
        varchar stage_name
        varchar machine_id
        varchar shift_name
        double output_qty_kg
        double target_qty_kg
        double input_qty_kg
        integer downtime_mins
        double target_achievement_pct
        double wastage_qty_kg
        double wastage_pct
        double efficiency_pct
        boolean is_valid
        boolean is_deleted
    }

    validation_quarantine_log {
        varchar id PK
        varchar record_id "Logical FK -> production_records.id"
        varchar import_batch_id "Logical FK -> import_batches.id"
        integer row_index
        varchar field_name
        text observed_value
        text corrected_value
        varchar error_code
        varchar severity
        boolean is_resolved
        timestamptz created_at
    }

    performance_exceptions {
        varchar id PK
        varchar record_id "Logical FK -> production_records.id"
        varchar category
        varchar severity
        varchar machine_id
        varchar stage_name
        varchar shift_name
        varchar triggering_rule
        varchar status
        timestamptz created_at
        timestamptz resolved_at
    }

    threshold_rules {
        varchar id PK
        double min_target_achievement_critical
        double min_target_achievement_warning
        integer max_downtime_warning_mins
        integer max_downtime_critical_mins
        text stage_wastage_thresholds
        text scoped_rules_json
        text notification_settings_json
        boolean flag_negative_wastage
        boolean enforce_unique_shift_machine_stage
    }

    threshold_approval_requests {
        varchar id PK
        varchar user_id "Logical FK -> users.id"
        varchar submitted_by
        varchar parameter_name
        varchar stage_or_scope
        double previous_value
        double proposed_value
        varchar status
        varchar reviewed_by
    }

    maintenance_incidents {
        varchar id PK
        varchar machine_id
        varchar stage_name
        varchar shift_name
        varchar log_date
        integer duration_mins
        varchar downtime_type
        varchar reason_code
        varchar status
        varchar production_order_id
    }

    app_notifications {
        varchar id PK
        varchar category
        varchar severity
        varchar title
        varchar related_record_id "Logical FK -> exception / request / record"
        varchar related_module
        varchar read_status
        boolean acknowledged
        timestamptz created_at
    }

    system_audit_logs {
        varchar id PK
        timestamptz timestamp
        varchar user_id "Logical FK -> users.id"
        varchar category
        varchar action
        varchar target_resource
        varchar status
        varchar related_batch_id "Logical FK -> import_batches.id"
        varchar ip_address
    }

    users ||--o{ import_batches : "uploads (uploaded_by_id)"
    users ||--o{ threshold_approval_requests : "submits (user_id)"
    users ||--o{ system_audit_logs : "performs (user_id)"
    import_batches ||--o{ import_batches : "supersedes (parent_batch_id)"
    import_batches ||--o{ production_records : "contains (import_batch_id)"
    import_batches ||--o{ validation_quarantine_log : "quarantines (import_batch_id)"
    import_batches ||--o{ system_audit_logs : "referenced_in (related_batch_id)"
    production_records ||--o{ validation_quarantine_log : "flags_cells (record_id)"
    production_records ||--o{ performance_exceptions : "triggers (record_id)"
    production_records o|--o| maintenance_incidents : "syncs_downtime (MAINT-PROD-{id})"
    threshold_rules ||--o{ performance_exceptions : "evaluates_against"
    threshold_rules ||--o{ threshold_approval_requests : "calibrates"
    performance_exceptions ||--o{ app_notifications : "emits_alert (related_record_id)"
    threshold_approval_requests ||--o{ app_notifications : "emits_request_alert (related_record_id)"
```
*Explanation:* Every Crow's Foot relationship reflects verified SQLAlchemy ORM and service query bindings: users upload batches (`1:N`), submit threshold requests (`1:N`), and generate audit entries (`1:N`); batches contain production rows (`1:N`) and quarantine logs (`1:N`); production rows trigger performance exceptions (`1:N`) and sync downtime incidents (`0..1:0..1` for `MAINT-PROD-*` keys); exceptions and threshold requests emit in-app notifications (`1:N`).

---

## 8. Relational Schema Diagram

Below is the complete relational schema representation using the exact table and column names from `database/supabase_schema.sql`:

```text
users(
    id [PK],
    supabase_user_id [UK],
    username [UK],
    email [UK],
    full_name,
    role,
    role_title,
    department,
    avatar_initials,
    password_hash,
    is_active,
    created_at,
    last_login_at
)

threshold_rules(
    id [PK],
    min_target_achievement_critical,
    min_target_achievement_warning,
    max_downtime_warning_mins,
    max_downtime_critical_mins,
    stage_wastage_thresholds,
    selected_scope_json,
    scoped_rules_json,
    notification_settings_json,
    flag_negative_wastage,
    enforce_unique_shift_machine_stage,
    last_modified_at,
    last_modified_by
)

import_batches(
    id [PK],
    filename,
    upload_date,
    uploaded_by,
    uploaded_by_id [Logical FK -> users.id],
    user_role,
    total_rows,
    valid_rows,
    invalid_rows,
    exceptions_detected,
    status,
    parent_batch_id [Logical FK -> import_batches.id],
    version,
    correction_cycle,
    is_corrected_batch,
    original_columns_json,
    column_mapping_json,
    format_verified,
    format_verification_json,
    warning_rows,
    passed_rows,
    is_active_scope
)

production_records(
    id [PK],
    import_batch_id [Logical FK -> import_batches.id],
    row_index,
    production_order_id,
    log_date,
    stage_name,
    machine_id,
    shift_name,
    output_qty_kg,
    target_qty_kg,
    input_qty_kg,
    downtime_mins,
    batch_no,
    operator_name,
    yarn_count,
    target_achievement_pct,
    wastage_qty_kg,
    wastage_pct,
    efficiency_pct,
    is_valid,
    validation_errors_json,
    raw_record_json,
    manually_edited,
    edit_note,
    is_deleted,
    deleted_at,
    deleted_by,
    deletion_reason
)

validation_quarantine_log(
    id [PK],
    record_id [Logical FK -> production_records.id],
    import_batch_id [Logical FK -> import_batches.id],
    row_index,
    production_order_id,
    machine_id,
    field_name,
    observed_value,
    original_value,
    corrected_value,
    correction_status,
    error_code,
    error_message,
    expected_guidance,
    severity,
    suggested_action,
    is_resolved,
    resolved_by,
    resolved_at,
    resolution_action,
    created_at
)

performance_exceptions(
    id [PK],
    record_id [Logical FK -> production_records.id],
    category,
    severity,
    title,
    description,
    log_date,
    stage_name,
    machine_id,
    shift_name,
    production_order_id,
    triggering_rule,
    metric_name,
    threshold_value,
    actual_value,
    status,
    created_at,
    updated_at,
    assigned_to,
    resolved_at,
    resolved_by,
    resolution_summary,
    review_notes_json
)

threshold_approval_requests(
    id [PK],
    submitted_by,
    user_role,
    user_id [Logical FK -> users.id],
    submitted_at,
    parameter_name,
    stage_or_scope,
    previous_value,
    proposed_value,
    justification,
    status,
    reviewed_by,
    reviewed_at,
    review_notes
)

maintenance_incidents(
    id [PK],
    machine_id,
    stage_name,
    shift_name,
    log_date,
    duration_mins,
    downtime_type,
    reason_code,
    reason_category,
    description,
    corrective_action,
    technician_name,
    status,
    production_order_id,
    estimated_output_loss_kg,
    created_at,
    resolved_at
)

app_notifications(
    id [PK],
    category,
    severity,
    title,
    description,
    related_record_id [Logical FK -> performance_exceptions.id / threshold_approval_requests.id / production_records.id],
    related_module,
    created_at,
    read_status,
    recipient_role,
    acknowledged,
    acknowledged_at,
    acknowledged_by,
    metadata_json
)

system_audit_logs(
    id [PK],
    timestamp,
    user_id [Logical FK -> users.id],
    user_name,
    user_role,
    category,
    action,
    details,
    target_resource,
    status,
    previous_value,
    new_value,
    action_result,
    related_batch_id [Logical FK -> import_batches.id],
    ip_address,
    metadata_json
)
```

---

## 9. Database Normalization

Database normalization minimizes data redundancy and prevents insertion, update, and deletion anomalies by decomposing relations using functional dependencies (Codd, 1970; GeeksforGeeks, 2024). Below is an exact normalization walkthrough grounded in Euro Bangla IT's spinning dataset and actual 10-table PostgreSQL design.

### 9.1 Unnormalized Form (UNF)
In a raw, unnormalized ERP production + inspection log spreadsheet, a single row or sheet bundles upload metadata, shift metrics, multiple semicolon-separated validation defects, and multiple detected exceptions into repeating multi-valued cells:

| `batch_filename` | `uploaded_by` | `log_date` | `stage_name` | `machine_id` | `shift_name` | `output_qty_kg` | `input_qty_kg` | `validation_errors` *(multi-valued)* | `exceptions` *(repeating group)* |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `oct_log.xlsx` | `Jugumaya Saha Disha` | `2026-10-26` | `Ring Spinning` | `RF-08` | `Shift A` | `410.0` | `400.0` | `INCONSISTENT_WASTAGE; NEG_CHECK` | `PRF-01 (Warning), WST-02 (Critical)` |

**Why UNF Fails:** Repeating comma/semicolon lists prevent SQL filtering by individual `error_code` or `exception.status`, and repeating `batch_filename` / `uploaded_by` on every row wastes storage and causes update anomalies if batch metadata changes.

---

### 9.2 First Normal Form (1NF)
**Rule:** Every column must hold atomic values (no repeating groups), each column has a consistent domain type, and each row is uniquely identified by a Primary Key.

**Transformation:**
- Assign surrogate primary keys (`id`) to each entity.
- Decompose repeating validation defects out of a single cell into dedicated rows in **`validation_quarantine_log`** (one row per `field_name` + `error_code` failure), and move repeating performance alerts into **`performance_exceptions`** (one row per triggered rule `PRF-01`/`WST-02`/`DWN-02`).

| Table After 1NF Split | Primary Key | Atomic Attributes Guaranteed |
| :--- | :--- | :--- |
| `production_records` | `id` (`REC-...`) | Single scalar `log_date`, `stage_name`, `machine_id`, `shift_name`, `output_qty_kg`, `input_qty_kg`, `target_qty_kg` |
| `validation_quarantine_log` | `id` (`ERR-...`) | One row per `(record_id, field_name, error_code)` with atomic `observed_value`, `original_value`, `corrected_value` |
| `performance_exceptions` | `id` (`EX-...`) | One row per triggered `triggering_rule` on `record_id` |

**Honest Physical Schema Note on Hybrid JSON Columns:** In the physical PostgreSQL schema, diagnostic/payload columns such as `production_records.validation_errors_json`, `production_records.raw_record_json`, `threshold_rules.stage_wastage_thresholds`, `threshold_rules.scoped_rules_json`, `performance_exceptions.review_notes_json`, and `system_audit_logs.metadata_json` store serialized JSON strings inside `TEXT` columns as intentional pragmatic payload/snapshot storage alongside the normalized relational columns. Specifically for cell errors, `validation_quarantine_log` provides the true 1NF normalized row-per-error table used by the Validation Lab.

---

### 9.3 Second Normal Form (2NF)
**Rule:** Must satisfy 1NF, and every non-key attribute must be **fully functionally dependent** on the whole Primary Key (no partial dependencies on a subset of a composite key).

**Functional Dependencies in a Composite Staging Table `(import_batch_id, row_index)`:**
- `import_batch_id -> filename, upload_date, uploaded_by, uploaded_by_id, user_role, status, is_active_scope` *(partial dependency on `import_batch_id` alone!)*
- `(import_batch_id, row_index) -> production_order_id, log_date, stage_name, machine_id, shift_name, output_qty_kg, input_qty_kg, target_qty_kg, downtime_mins`

**Transformation (2NF):**
- Move batch-level attributes depending only on `import_batch_id` into **`import_batches` (`PK: id`)**.
- Keep row-level production measurements in **`production_records` (`PK: id`)** linked via `import_batch_id`.
- Every single table in the physical schema uses a **single-attribute Primary Key (`id`)**, so partial dependency on a composite PK is structurally eliminated across all 10 tables.

---

### 9.4 Third Normal Form (3NF)
**Rule:** Must satisfy 2NF, and no non-key attribute may be **transitively dependent** on the Primary Key (`PK -> NonKey_A -> NonKey_B`).

**Transitive Dependencies Eliminated by the Implemented 10-Table Design:**
1. **`import_batches` vs. `users`:** `uploaded_by_id -> username, email, role, department` would create a transitive chain if user account profile details lived inside `import_batches` or `production_records`. Separating **`users`** removes account-profile transitive dependencies.
2. **`performance_exceptions` vs. `threshold_rules`:** Threshold configuration defaults (`min_target_achievement_warning`, `max_downtime_critical_mins`) depend on `threshold_rules.id`, not on an individual `production_records.id` or `performance_exceptions.id`. Keeping rule configuration in **`threshold_rules`** and rule-change governance in **`threshold_approval_requests`** removes rule-baseline duplication across millions of shift rows.
3. **`production_records` vs. `maintenance_incidents`:** Repair technician details (`technician_name`, `reason_code`, `reason_category`, `corrective_action`) depend on maintenance ticket `maintenance_incidents.id`, not on production batch rows.

**Honest Physical Note on Denormalized Audit/Snapshot Columns:**
Tables such as `system_audit_logs` (`user_name`, `user_role`), `import_batches` (`uploaded_by`, `user_role`), and `performance_exceptions` (`machine_id`, `stage_name`, `shift_name`, `threshold_value`) intentionally store point-in-time scalar snapshots alongside logical IDs (`user_id`, `record_id`). In analytical audit ledgers, preserving historical display values prevents retroactive alteration if a user's title or a factory threshold rule changes months later. Likewise, `production_records` persists pre-computed row KPIs (`target_achievement_pct`, `wastage_qty_kg`, `wastage_pct`, `efficiency_pct`) for fast row-level inspection while global/stage/shift KPIs are computed cleanly from base sums (`output_qty_kg`, `input_qty_kg`, `target_qty_kg`) in `kpi_service.py`.

---

### 9.5 Boyce-Codd Normal Form (BCNF)
**Rule:** For every non-trivial functional dependency $X \to Y$, $X$ must be a **superkey** of the relation.

**Evaluation Against Actual Tables:**
- **`users`:** Candidate keys are `{id}`, `{supabase_user_id}`, `{username}`, and `{email}`. All functional dependencies have one of these unique superkeys as their determinant, satisfying **BCNF**.
- **`threshold_rules`:** Single-row configuration entity keyed by `{id}` (`'default'`); `{id}` is the sole determinant of all scalar columns, satisfying **BCNF**.
- **`validation_quarantine_log`:** Keyed by `{id}`; attributes describe the exact cell anomaly on `(record_id, field_name, error_code)`. Snapshot hints (`production_order_id`, `machine_id`) are retained intentionally for fast triage table filtering without extra joins.
- **`maintenance_incidents`, `threshold_approval_requests`, `app_notifications`:** All non-trivial dependencies on core relational attributes are determined by their respective Primary Key `id`, satisfying BCNF on relational columns.

---

## 10. Data Dictionary

Complete column-level specification verified directly against `database/supabase_schema.sql` (`10` tables, `181` columns).

### 10.1 `users` (13 Columns) — `backend/app/models/user.py` (`DBUser`)
| Column Name | Data Type | Key | Nullable | Default | Description & Relationships |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `id` | `VARCHAR(50)` | **PK** | No | — | Internal profile ID (e.g., `USR-QA-01`); referenced logically by `import_batches.uploaded_by_id`, `threshold_approval_requests.user_id`, `system_audit_logs.user_id`. |
| `supabase_user_id` | `VARCHAR(64)` | **UK** | Yes | `NULL` | External Supabase Auth JWT `sub` UUID (`uq_users_supabase_user_id`). |
| `username` | `VARCHAR(100)` | **UK** | No | — | Unique handle used for lookup and display. |
| `email` | `VARCHAR(255)` | **UK** | No | — | Account email linked with Supabase Auth login. |
| `full_name` | `VARCHAR(150)` | — | No | — | Full display name shown in UI and audit trails. |
| `role` | `VARCHAR(30)` | — | No | — | Authoritative RBAC role: `admin` \| `production_manager` \| `operator` (`chk_users_role_allowed`). |
| `role_title` | `VARCHAR(150)` | — | No | — | Human-readable designation title. |
| `department` | `VARCHAR(150)` | — | No | — | Assigned mill division or shift unit. |
| `avatar_initials` | `VARCHAR(10)` | — | No | — | 2-character badge initials rendered in UI header. |
| `password_hash` | `TEXT` | — | Yes | `NULL` | Legacy nullable field (`0001_initial_migration`; auth handled by Supabase). |
| `is_active` | `BOOLEAN` | — | Yes | `true` | Gate flag checked by `get_current_user()` to block deactivated accounts. |
| `created_at` | `TIMESTAMPTZ` | — | No | `NOW()` | UTC timestamp of profile creation. |
| `last_login_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | Updated on `/api/auth/sync` and session validation. |

### 10.2 `threshold_rules` (13 Columns) — `backend/app/models/threshold.py` (`DBConfigRule`)
| Column Name | Data Type | Key | Nullable | Default | Description & Relationships |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `id` | `VARCHAR(50)` | **PK** | No | `'default'` | Singleton factory rule profile key (`'default'`). |
| `min_target_achievement_critical` | `DOUBLE PRECISION` | — | Yes | `75.0` | Critical target achievement floor (%). |
| `min_target_achievement_warning` | `DOUBLE PRECISION` | — | Yes | `85.0` | Warning target achievement floor (%). |
| `max_downtime_warning_mins` | `INTEGER` | — | Yes | `45` | Shift downtime warning ceiling (minutes). |
| `max_downtime_critical_mins` | `INTEGER` | — | Yes | `75` | Shift downtime critical ceiling (minutes). |
| `stage_wastage_thresholds` | `TEXT` | — | Yes | `'{}'` | JSON map of warning/critical wastage % per spinning stage. |
| `selected_scope_json` | `TEXT` | — | Yes | `'{}'` | JSON UI rule-editor scope selection (`0001_initial_migration`). |
| `scoped_rules_json` | `TEXT` | — | Yes | `'{}'` | JSON `Stage\|\|Shift\|\|Machine` override tolerances (`0001_initial_migration`). |
| `notification_settings_json` | `TEXT` | — | Yes | `'{}'` | JSON in-app alert & audio preferences (`0001_initial_migration`). |
| `flag_negative_wastage` | `BOOLEAN` | — | Yes | `true` | Controls physical mass-balance validation (`output > input`). |
| `enforce_unique_shift_machine_stage` | `BOOLEAN` | — | Yes | `true` | Enforces composite key uniqueness per date+stage+machine+shift. |
| `last_modified_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | Timestamp of last rules or notification settings update. |
| `last_modified_by` | `VARCHAR(100)` | — | Yes | `NULL` | Actor name who last updated rule configuration. |

### 10.3 `import_batches` (22 Columns) — `backend/app/models/batch.py` (`DBImportBatch`)
| Column Name | Data Type | Key | Nullable | Default | Description & Relationships |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `id` | `VARCHAR(100)` | **PK** | No | — | Batch ID (e.g., `BATCH-20261026-XXXXXX` or QA `BATCH-TEST-*`). |
| `filename` | `VARCHAR(255)` | — | No | — | Original `.csv`, `.xls`, or `.xlsx` filename. |
| `upload_date` | `TIMESTAMPTZ` | — | No | `NOW()` | UTC upload/staging timestamp. |
| `uploaded_by` | `VARCHAR(100)` | — | No | — | Uploader full name snapshot. |
| `uploaded_by_id` | `VARCHAR(50)` | **Logical FK** | Yes | `NULL` | Logical link to `users.id`. |
| `user_role` | `VARCHAR(100)` | — | Yes | `NULL` | Uploader role title snapshot. |
| `total_rows` | `INTEGER` | — | Yes | `0` | Total non-empty ERP rows parsed. |
| `valid_rows` | `INTEGER` | — | Yes | `0` | Count of valid non-deleted rows in batch. |
| `invalid_rows` | `INTEGER` | — | Yes | `0` | Count of active quarantined rows requiring fixes. |
| `exceptions_detected` | `INTEGER` | — | Yes | `0` | Count of active performance exceptions generated for batch. |
| `status` | `VARCHAR(50)` | — | Yes | `'completed'` | Lifecycle state (`staged`, `validation_required`, `partially_validated`, `validated`, `completed`, `failed`, `superseded`). |
| `parent_batch_id` | `VARCHAR(100)` | **Logical FK** | Yes | `NULL` | Self-referential link to parent/superseded `import_batches.id`. |
| `version` | `INTEGER` | — | Yes | `1` | Sequential import version counter. |
| `correction_cycle` | `INTEGER` | — | Yes | `0` | Number of remediation/revalidation cycles executed. |
| `is_corrected_batch` | `BOOLEAN` | — | Yes | `false` | True if batch completed Validation Lab remediation. |
| `original_columns_json` | `TEXT` | — | Yes | `'[]'` | JSON array of raw ERP headers from uploaded file. |
| `column_mapping_json` | `TEXT` | — | Yes | `'{}'` | JSON mapping from raw header aliases to canonical fields. |
| `format_verified` | `BOOLEAN` | — | Yes | `false` | True once all 8 mandatory ERP fields pass header check. |
| `format_verification_json` | `TEXT` | — | Yes | `'{}'` | JSON summary of matched, missing, and extra columns. |
| `warning_rows` | `INTEGER` | — | Yes | `0` | Count of valid rows containing non-blocking warnings. |
| `passed_rows` | `INTEGER` | — | Yes | `0` | Count of clean rows with zero errors and zero warnings. |
| `is_active_scope` | `BOOLEAN` | — | Yes | `false` | Marks the single active dataset driving Dashboard KPIs. |

### 10.4 `production_records` (28 Columns) — `backend/app/models/production.py` (`DBProductionRecord`)
| Column Name | Data Type | Key | Nullable | Default | Description & Relationships |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `id` | `VARCHAR(100)` | **PK** | No | — | Unique record ID (`REC-...`). |
| `import_batch_id` | `VARCHAR(100)` | **Logical FK** | Yes | `'BATCH-INITIAL-01'` | Logical link to `import_batches.id` (indexed `idx_prod_rec_batch`). |
| `row_index` | `INTEGER` | — | No | — | 0-based spreadsheet row index. |
| `production_order_id` | `VARCHAR(50)` | — | No | — | ERP production order identifier. |
| `log_date` | `VARCHAR(20)` | — | No | — | Normalized `YYYY-MM-DD` date string. |
| `stage_name` | `VARCHAR(50)` | — | No | — | Canonical spinning stage (`Blow Room`..`Winding`). |
| `machine_id` | `VARCHAR(50)` | — | No | — | Machine ID (e.g., `BR-01`, `RF-08`, indexed `idx_prod_rec_machine`). |
| `shift_name` | `VARCHAR(50)` | — | No | — | Canonical shift (`Shift A`, `Shift B`, `Shift C`). |
| `output_qty_kg` | `DOUBLE PRECISION` | — | No | — | Actual yarn/sliver output weight (kg). |
| `target_qty_kg` | `DOUBLE PRECISION` | — | No | — | Planned shift output target (kg). |
| `input_qty_kg` | `DOUBLE PRECISION` | — | No | — | Raw cotton/sliver/roving input fed (kg). |
| `downtime_mins` | `INTEGER` | — | Yes | `0` | Shift downtime minutes (`0..480`). |
| `batch_no` | `VARCHAR(50)` | — | Yes | `'BATCH-STD'` | Raw cotton mixing/lot batch reference. |
| `operator_name` | `VARCHAR(100)` | — | Yes | `'Unassigned'` | Floor operator snapshot. |
| `yarn_count` | `VARCHAR(50)` | — | Yes | `'30s Ne Combed'` | Yarn count specification. |
| `target_achievement_pct` | `DOUBLE PRECISION` | — | Yes | `NULL` | Row KPI: `(output_qty_kg / target_qty_kg) * 100`. |
| `wastage_qty_kg` | `DOUBLE PRECISION` | — | Yes | `NULL` | Row KPI: `input_qty_kg - output_qty_kg`. |
| `wastage_pct` | `DOUBLE PRECISION` | — | Yes | `NULL` | Row KPI: `(wastage_qty_kg / input_qty_kg) * 100`. |
| `efficiency_pct` | `DOUBLE PRECISION` | — | Yes | `NULL` | Row spinning yield: `(output_qty_kg / input_qty_kg) * 100`. |
| `is_valid` | `BOOLEAN` | — | Yes | `true` | `false` when quarantined by Tier 1/Tier 2 rules. |
| `validation_errors_json` | `TEXT` | — | Yes | `'[]'` | JSON list of row diagnostic summaries. |
| `raw_record_json` | `TEXT` | — | Yes | `NULL` | JSON snapshot of raw original ERP row. |
| `manually_edited` | `BOOLEAN` | — | Yes | `false` | `true` once modified via Validation Lab edit. |
| `edit_note` | `TEXT` | — | Yes | `NULL` | Mandatory justification recorded during edit. |
| `is_deleted` | `BOOLEAN` | — | Yes | `false` | Soft-delete flag excluding row from KPIs/exports. |
| `deleted_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | UTC timestamp of soft deletion. |
| `deleted_by` | `VARCHAR(100)` | — | Yes | `NULL` | User who performed soft deletion. |
| `deletion_reason` | `TEXT` | — | Yes | `NULL` | Mandatory deletion justification text. |

### 10.5 `validation_quarantine_log` (21 Columns) — `backend/app/models/batch.py` (`DBValidationError`)
| Column Name | Data Type | Key | Nullable | Default | Description & Relationships |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `id` | `VARCHAR(100)` | **PK** | No | — | Unique quarantine error ID. |
| `record_id` | `VARCHAR(100)` | **Logical FK** | Yes | `NULL` | Logical link to `production_records.id`. |
| `import_batch_id` | `VARCHAR(100)` | **Logical FK** | Yes | `NULL` | Logical link to `import_batches.id` (indexed `idx_validation_batch`). |
| `row_index` | `INTEGER` | — | No | — | 0-based spreadsheet row index containing defect. |
| `production_order_id` | `VARCHAR(64)` | — | Yes | `NULL` | Snapshot of order ID for UI search. |
| `machine_id` | `VARCHAR(50)` | — | Yes | `NULL` | Snapshot of machine ID for UI filtering. |
| `field_name` | `VARCHAR(64)` | — | No | — | Specific failing field (`output_qty_kg`, `log_date`, etc.). |
| `observed_value` | `TEXT` | — | Yes | `NULL` | Current failing cell value. |
| `original_value` | `TEXT` | — | Yes | `NULL` | Original raw value captured on ingestion. |
| `corrected_value` | `TEXT` | — | Yes | `NULL` | Remediated value applied in Validation Lab. |
| `correction_status` | `VARCHAR(32)` | — | Yes | `'pending'` | State: `pending` \| `corrected` \| `ignored` \| `deleted`. |
| `error_code` | `VARCHAR(64)` | — | No | — | Rule code (e.g., `INVALID_DATE`, `INCONSISTENT_WASTAGE`). |
| `error_message` | `TEXT` | — | No | — | Detailed diagnostic failure description. |
| `expected_guidance` | `TEXT` | — | Yes | `NULL` | Expected format or physical constraint guidance. |
| `severity` | `VARCHAR(32)` | — | Yes | `'critical'` | Severity level: `critical` (blocking) \| `warning`. |
| `suggested_action` | `TEXT` | — | Yes | `NULL` | Recommended fix instruction for production manager. |
| `is_resolved` | `BOOLEAN` | — | Yes | `false` | `true` when fixed, soft-deleted, or resolved. |
| `resolved_by` | `VARCHAR(128)` | — | Yes | `NULL` | User who resolved/dismissed the error. |
| `resolved_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | UTC resolution timestamp. |
| `resolution_action` | `VARCHAR(64)` | — | Yes | `NULL` | Action taken (`edited`, `deleted`, `revalidated`, etc.). |
| `created_at` | `TIMESTAMPTZ` | — | No | `NOW()` | UTC timestamp when error was logged. |

### 10.6 `performance_exceptions` (23 Columns) — `backend/app/models/exception.py` (`DBPerformanceException`)
| Column Name | Data Type | Key | Nullable | Default | Description & Relationships |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `id` | `VARCHAR(100)` | **PK** | No | — | Exception identifier. |
| `record_id` | `VARCHAR(100)` | **Logical FK** | Yes | `NULL` | Logical link to `production_records.id` (indexed `idx_exceptions_record`). |
| `category` | `VARCHAR(50)` | — | No | — | Category (`Low Target Achievement`, `High Wastage`, `High Downtime`, etc.). |
| `severity` | `VARCHAR(20)` | — | No | — | `warning` \| `critical`. |
| `title` | `VARCHAR(200)` | — | No | — | Concise alert headline. |
| `description` | `TEXT` | — | No | — | Diagnostic detail comparing actual vs threshold. |
| `log_date` | `VARCHAR(20)` | — | No | — | Production date (`YYYY-MM-DD`). |
| `stage_name` | `VARCHAR(50)` | — | No | — | Spinning stage name. |
| `machine_id` | `VARCHAR(50)` | — | No | — | Machine identifier (indexed `idx_exceptions_machine`). |
| `shift_name` | `VARCHAR(50)` | — | No | — | Shift identifier. |
| `production_order_id` | `VARCHAR(50)` | — | No | — | Related production order reference. |
| `triggering_rule` | `VARCHAR(50)` | — | No | — | Rule code (`PRF-01`, `PRF-02`, `WST-01`, `WST-02`, `DWN-01`, `DWN-02`). |
| `metric_name` | `VARCHAR(50)` | — | No | — | Evaluated KPI metric name. |
| `threshold_value` | `VARCHAR(50)` | — | No | — | Formatted configured threshold cutoff. |
| `actual_value` | `VARCHAR(50)` | — | No | — | Formatted measured KPI value. |
| `status` | `VARCHAR(50)` | — | Yes | `'New Alert'` | 4-stage lifecycle: `New Alert` \| `Under Investigation` \| `Action Taken` \| `Resolved`. |
| `created_at` | `TIMESTAMPTZ` | — | No | `NOW()` | UTC creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | — | No | `NOW()` | Last status/review modification timestamp. |
| `assigned_to` | `VARCHAR(100)` | — | Yes | `NULL` | Assigned production manager / engineer name. |
| `resolved_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | UTC timestamp when marked `Resolved`. |
| `resolved_by` | `VARCHAR(100)` | — | Yes | `NULL` | User who resolved the exception. |
| `resolution_summary` | `TEXT` | — | Yes | `NULL` | Corrective action closure summary. |
| `review_notes_json` | `TEXT` | — | Yes | `'[]'` | JSON list of chronological investigation comments. |

### 10.7 `threshold_approval_requests` (14 Columns) — `backend/app/models/threshold.py` (`DBThresholdApprovalRequest`)
| Column Name | Data Type | Key | Nullable | Default | Description & Relationships |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `id` | `VARCHAR(100)` | **PK** | No | — | Request identifier (`REQ-THR-...`). |
| `submitted_by` | `VARCHAR(100)` | — | No | — | Submitter full name snapshot. |
| `user_role` | `VARCHAR(100)` | — | No | — | Submitter role title snapshot. |
| `user_id` | `VARCHAR(50)` | **Logical FK** | No | — | Logical link to `users.id`. |
| `submitted_at` | `TIMESTAMPTZ` | — | No | `NOW()` | UTC submission timestamp. |
| `parameter_name` | `VARCHAR(100)` | — | No | — | Threshold parameter requested for change. |
| `stage_or_scope` | `VARCHAR(100)` | — | No | — | Target scope (`Global` or stage/machine key). |
| `previous_value` | `DOUBLE PRECISION` | — | No | — | Baseline threshold value prior to request. |
| `proposed_value` | `DOUBLE PRECISION` | — | No | — | Proposed updated threshold value. |
| `justification` | `TEXT` | — | No | — | Engineering rationale submitted by production manager. |
| `status` | `VARCHAR(50)` | — | Yes | `'pending'` | Lifecycle: `pending` \| `approved` \| `rejected`. |
| `reviewed_by` | `VARCHAR(100)` | — | Yes | `NULL` | Reviewing Admin full name. |
| `reviewed_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | UTC review decision timestamp. |
| `review_notes` | `TEXT` | — | Yes | `NULL` | Reviewer approval or rejection note. |

### 10.8 `maintenance_incidents` (17 Columns) — `backend/app/models/maintenance.py` (`DBMaintenanceIncident`)
| Column Name | Data Type | Key | Nullable | Default | Description & Relationships |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `id` | `VARCHAR(100)` | **PK** | No | — | Ticket ID (`MAINT-PROD-{record.id}` when auto-synced, or `MAINT-...`). |
| `machine_id` | `VARCHAR(50)` | — | No | — | Machine identifier (indexed `idx_maintenance_machine_date`). |
| `stage_name` | `VARCHAR(50)` | — | No | — | Spinning stage name. |
| `shift_name` | `VARCHAR(50)` | — | No | — | Shift identifier. |
| `log_date` | `VARCHAR(20)` | — | No | — | Stoppage date (`YYYY-MM-DD`). |
| `duration_mins` | `INTEGER` | — | Yes | `0` | Downtime duration used in MTTR calculations. |
| `downtime_type` | `VARCHAR(50)` | — | Yes | `'unscheduled'` | Classification: `scheduled` \| `unscheduled` \| `preventive`. |
| `reason_code` | `VARCHAR(50)` | — | No | — | Standardized downtime reason code. |
| `reason_category` | `VARCHAR(100)` | — | No | — | Failure category label. |
| `description` | `TEXT` | — | No | — | Fault/maintenance event description. |
| `corrective_action` | `TEXT` | — | Yes | `''` | Action taken to restore machine operation. |
| `technician_name` | `VARCHAR(100)` | — | Yes | `'TBD'` | Assigned technician name. |
| `status` | `VARCHAR(50)` | — | Yes | `'Resolved'` | Ticket state: `Open` \| `In Progress` \| `Scheduled` \| `Resolved`. |
| `production_order_id` | `VARCHAR(50)` | — | Yes | `''` | Linked ERP order reference if synced from production. |
| `estimated_output_loss_kg` | `DOUBLE PRECISION` | — | Yes | `0.0` | Estimated yarn output lost during stoppage. |
| `created_at` | `TIMESTAMPTZ` | — | No | `NOW()` | UTC ticket creation timestamp. |
| `resolved_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | UTC ticket resolution timestamp. |

### 10.9 `app_notifications` (14 Columns) — `backend/app/models/notification.py` (`DBAppNotification`)
| Column Name | Data Type | Key | Nullable | Default | Description & Relationships |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `id` | `VARCHAR(100)` | **PK** | No | — | Notification ID (`NOTIF-...`). |
| `category` | `VARCHAR(50)` | — | No | — | `PRODUCTION_EXCEPTION` \| `THRESHOLD_APPROVAL` \| `SYSTEM`. |
| `severity` | `VARCHAR(20)` | — | No | — | `critical` \| `warning` \| `info`. |
| `title` | `VARCHAR(255)` | — | No | — | Short alert title displayed in `NotificationModal`. |
| `description` | `TEXT` | — | No | — | Alert message body. |
| `related_record_id` | `VARCHAR(100)` | **Logical FK** | Yes | `NULL` | Logical target ID (`performance_exceptions.id`, `threshold_approval_requests.id`, or `production_records.id`). |
| `related_module` | `VARCHAR(50)` | — | Yes | `'exceptions'` | Deep-link UI module (`exceptions`, `rules`, `validation`). |
| `created_at` | `TIMESTAMPTZ` | — | No | `NOW()` | UTC notification timestamp. |
| `read_status` | `VARCHAR(20)` | — | Yes | `'unread'` | `unread` \| `read` (indexed `idx_notifications_read`). |
| `recipient_role` | `VARCHAR(100)` | — | Yes | `'Production Managers'` | Target audience label. |
| `acknowledged` | `BOOLEAN` | — | Yes | `false` | True once acknowledged by production manager / admin. |
| `acknowledged_at` | `TIMESTAMPTZ` | — | Yes | `NULL` | UTC acknowledgment timestamp. |
| `acknowledged_by` | `VARCHAR(100)` | — | Yes | `NULL` | Actor who acknowledged the notification. |
| `metadata_json` | `TEXT` | — | Yes | `'{}'` | JSON structured metadata (`machine_id`, `stage_name`, `shift_name`). |

### 10.10 `system_audit_logs` (16 Columns) — `backend/app/models/audit.py` (`DBAuditEvent`)
| Column Name | Data Type | Key | Nullable | Default | Description & Relationships |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `id` | `VARCHAR(100)` | **PK** | No | — | Audit event ID (`AUD-...`). |
| `timestamp` | `TIMESTAMPTZ` | — | No | `NOW()` | UTC timestamp of logged event (indexed `idx_audit_logs_timestamp`). |
| `user_id` | `VARCHAR(50)` | **Logical FK** | No | — | Logical link to `users.id` or `'USR-SYS'` (indexed `idx_audit_logs_user`). |
| `user_name` | `VARCHAR(100)` | — | No | — | Actor display name snapshot. |
| `user_role` | `VARCHAR(100)` | — | No | — | Actor role title snapshot. |
| `category` | `VARCHAR(50)` | — | No | — | Event category (`AUTH`, `DATA_IMPORT`, `VALIDATION`, `THRESHOLD`, etc., indexed `idx_audit_logs_category`). |
| `action` | `VARCHAR(100)` | — | No | — | Canonical action verb (`UPLOAD_BATCH`, `REPORT_EXPORTED`, etc.). |
| `details` | `TEXT` | — | No | — | Human-readable narrative of what occurred. |
| `target_resource` | `VARCHAR(100)` | — | Yes | `NULL` | Affected filename, batch ID, or entity ID. |
| `status` | `VARCHAR(50)` | — | Yes | `'SUCCESS'` | Outcome status (`SUCCESS`, `WARNING`, `FAILURE`). |
| `previous_value` | `TEXT` | — | Yes | `NULL` | Serialized state before change. |
| `new_value` | `TEXT` | — | Yes | `NULL` | Serialized state after change. |
| `action_result` | `VARCHAR(100)` | — | Yes | `NULL` | Outcome summary tag. |
| `related_batch_id` | `VARCHAR(100)` | **Logical FK** | Yes | `NULL` | Optional logical link to `import_batches.id` (preserved intact on batch delete). |
| `ip_address` | `VARCHAR(50)` | — | Yes | `'127.0.0.1'` | Client IP extracted by FastAPI request context. |
| `metadata_json` | `TEXT` | — | Yes | `'{}'` | JSON structured context details. |

---

## 11. Database Integrity and Security

| Integrity / Security Dimension | Implemented Status in Codebase & Schema | Recommended Hardening / Future Improvement |
| :--- | :--- | :--- |
| **Entity Integrity** | **Implemented:** All 10 tables define non-null `PRIMARY KEY` columns (`id`) in SQLAlchemy models, Alembic migrations, and `database/supabase_schema.sql`. | Keep deterministic unique ID builders (`uuid4`/prefixed keys) to avoid collision under concurrent requests. |
| **Referential Integrity** | **Implemented at Application Tier (`0` SQL DDL FKs):** `data_import_service.py` cascade-cleans linked `production_records`, `validation_quarantine_log`, `performance_exceptions`, and `MAINT-PROD-*` rows in one transaction when deleting a batch while preserving `system_audit_logs` intact. | If strict database-level orphan prevention is desired later, add deferred `FOREIGN KEY` constraints (`ON DELETE RESTRICT` / `SET NULL`)—excluding `system_audit_logs` so immutability triggers are never violated. |
| **Domain Integrity** | **Implemented:** PostgreSQL column types (`DOUBLE PRECISION`, `INTEGER`, `BOOLEAN`, `TIMESTAMPTZ`), Pydantic v2 validators (`backend/app/schemas/`), `chk_users_role_allowed` (`role IN ('admin','production_manager','operator')`), and Tier 1/2 rules in `validation_service.py` (`YYYY-MM-DD`, canonical stages/shifts, `0 <= downtime_mins <= 480`, `output <= input`, `target > 0`). | Add SQL `CHECK` constraints (`downtime_mins BETWEEN 0 AND 480`) via a future Alembic migration for defense-in-depth. |
| **Unique Constraints** | **Implemented:** `users.id` (PK), `users.username` (`UNIQUE`), `users.email` (`UNIQUE`), and `users.supabase_user_id` (`uq_users_supabase_user_id` unique index). Composite `(log_date, stage_name, machine_id, shift_name)` uniqueness within a batch is enforced by `validation_service.py` when `enforce_unique_shift_machine_stage=true`. | Consider partial unique SQL indexes on active non-deleted rows inside a batch if database-level duplicate blocking is desired. |
| **Check Constraints** | **Partially Implemented (`users.role`):** Alembic `0001_initial_migration` adds `chk_users_role_allowed` restricting `users.role` to `('admin','production_manager','operator')`; status/severity checks run in Pydantic and `validation_service.py`. | Add PostgreSQL `CHECK` constraints on status/severity enumerations (`status IN (...)`) in a future Alembic revision. |
| **Row-Level Security (RLS)** | **Not Implemented:** Neither Alembic nor `database/supabase_schema.sql` enables `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`. All access flows exclusively through FastAPI rather than browser PostgREST. | Keep Supabase `anon` key blocked from PostgREST tables (`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;` in SQL Editor) or enable restrictive RLS policies if direct PostgREST access is ever introduced. |
| **Authentication & Authorization** | **Implemented:** Supabase Auth (`ES256`/`RS256` JWKS + `HS256`) verified by `core/security.py`, rejecting `anon` role tokens. `core/dependencies.py` enforces DB-backed `admin`, `production_manager`, and `operator` RBAC and ignores JWT `app_metadata`. | Enforce MFA on Admin and Production Manager accounts in Supabase Auth dashboard for production mill rollout. |
| **Database Transaction Handling** | **Implemented:** `SessionLocal(autocommit=False, autoflush=False)` with explicit `db.commit()` / `db.rollback()` per workflow step and `try/finally: db.close()` in `get_db()`. | Wrap multi-step batch replacement (`DELETE` + `INSERT`) cleanly with explicit `SERIALIZABLE` or advisory locks if high concurrent upload volume occurs. |
| **Audit Immutability & Consistency** | **Implemented:** `PUT`/`PATCH`/`DELETE /api/audit-events/{id}` unconditionally raise `HTTP 403 AUDIT_IMMUTABILITY_ENFORCED`; `database/supabase_schema.sql` also defines `trg_prevent_mutation_system_audit_logs` (`BEFORE UPDATE OR DELETE`). Batch deletion never updates `system_audit_logs.related_batch_id`. | Install `database/supabase_schema.sql` Section 12 trigger in Supabase SQL Editor and include it in a future Alembic revision so DB-level immutability applies across all deployments. |

---

## 12. Database Workflow

The diagram below traces only verified database read/write operations executed across FastAPI routers (`backend/app/api/*.py`), services (`backend/app/services/*.py`), and the 10 PostgreSQL tables (`database/supabase_schema.sql`).

```mermaid
flowchart TD
    Title["End-to-End Database Workflow — Verified PostgreSQL Operations"]
    style Title fill:none,stroke:none,font-weight:bold

    U["1. Data Import<br/>(POST /api/upload-file/stage -> POST /api/upload)"] -->|"INSERT batch + raw_record_json"| IB[("import_batches")]
    U -->|"INSERT rows (is_valid=true/false)"| PR[("production_records")]
    U -->|"INSERT cell defects"| VQ[("validation_quarantine_log")]

    VQ -->|"2. Validation Lab<br/>PUT /records/edit · DELETE /records/by-index<br/>POST /validation/revalidate · /release-kpi"| PR
    PR -->|"UPDATE is_valid, is_deleted, edit_note,<br/>and row KPI columns"| PR
    PR -->|"UPDATE batch counters & is_active_scope=true"| IB

    IB -->|"3. Active Dataset Scope Query<br/>(_kpi_eligible_record_filter)"| PR
    TR[("threshold_rules")] -->|"Read global + scoped overrides"| EXC["4. KPI & Exception Engine<br/>(kpi_service + threshold_service)"]
    PR -->|"Aggregate SUM(output/input/target)"| EXC

    EXC -->|"INSERT / RECALCULATE alerts"| PEX[("performance_exceptions")]
    PEX -->|"INSERT high-severity alerts"| NOTIF[("app_notifications")]
    PR -->|"Sync downtime_mins > 0<br/>(MAINT-PROD-{id})"| MAINT[("maintenance_incidents")]

    PR -->|"5. Machine Analysis & Reports<br/>(GET /summary, /records, /reports/preview, /export)"| REP["Dashboard Charts &<br/>CSV / XLSX / PDF Exports"]
    PEX --> REP
    MAINT --> REP

    U -.->|"APPEND ONLY"| AUD[("system_audit_logs<br/>(HTTP 403 + Optional Trigger Lock)")]
    EXC -.->|"APPEND ONLY"| AUD
    REP -.->|"Log REPORT_EXPORTED"| AUD
```
*Explanation:* Every stage maps strictly to actual database writes and reads in `data_import_service.py`, `validation_workflow_service.py`, `production_service.py`, `kpi_service.py`, `threshold_service.py`, `exception_service.py`, `maintenance_service.py`, `notification_service.py`, `report_service.py`, and `audit_service.py`. Only rows marked `is_valid=True, is_deleted=False` inside an active `validated` batch feed Dashboard KPIs, Machine Analysis, and Reports, while every operational mutation appends to `system_audit_logs`.

---

## 13. References

| # | Source Title | Organization / Author | Source URL | Relevant Topic |
| :--- | :--- | :--- | :--- | :--- |
| 1 | *PostgreSQL 16/17 Documentation — Data Definition, Constraints & Triggers* | PostgreSQL Global Development Group | https://www.postgresql.org/docs/current/ddl-constraints.html | Primary keys, unique constraints, check constraints, and `PL/pgSQL` triggers |
| 2 | *PostgreSQL Trigger Behavior & Integrity Reference* | PostgreSQL Global Development Group | https://www.postgresql.org/docs/current/triggers.html | Row-level `BEFORE UPDATE OR DELETE` trigger mechanics (`prevent_audit_log_mutation`) |
| 3 | *Supabase Official Documentation — Auth, JWTs & Row-Level Security* | Supabase Inc. | https://supabase.com/docs/guides/auth | JWT verification (`auth.uid()`, `sub`), PgBouncer connection pooling, and RLS boundaries |
| 4 | *SQLAlchemy 2.0 & Psycopg 3 Engine/Session Documentation* | SQLAlchemy Authors | https://docs.sqlalchemy.org/en/20/orm/session_basics.html | Explicit transaction boundaries (`autocommit=False`, `commit`/`rollback`) |
| 5 | *Alembic Database Migrations Documentation* | SQLAlchemy Authors | https://alembic.sqlalchemy.org/en/latest/ | Consolidated PostgreSQL DDL baseline (`0001_initial_migration`) |
| 6 | *A Relational Model of Data for Large Shared Data Banks* / Normalization Principles | E. F. Codd (ACM) / GeeksforGeeks Database Normalization | https://www.geeksforgeeks.org/dbms/normal-forms-in-dbms/ | 1NF, 2NF, 3NF, BCNF functional dependency decomposition |
| 7 | *Repository DDL & Technical Schema (`database/supabase_schema.sql`, `DATABASE_TECHNICAL_DOCUMENTATION.md`)* | Euro Bangla IT — Spinning Division | [../database/supabase_schema.sql](../database/supabase_schema.sql) | Authoritative 10 tables, 181 columns, 14 indexes, and audit trigger |

