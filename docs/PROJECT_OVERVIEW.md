# Project Overview (`PROJECT_OVERVIEW.md`)

**Project Title:** Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Host Organization:** EuroBangla IT — Spinning Division  
**Author:** Jugumaya Saha Disha (`Student ID: 2320434`), Department of Computer Science & Engineering (CSE), Independent University, Bangladesh (IUB)  
**Repository Baseline:** React 19 + TypeScript 7 + Vite 8 + Tailwind CSS v4 | Python 3.11+ FastAPI + SQLAlchemy 2.x + Psycopg 3 + Pandas/NumPy | Supabase Auth + Supabase PostgreSQL 15+ (single consolidated Alembic migration `0001_initial_migration`)

---

## 1. Executive Summary & Introduction

The **EuroBangla IT Spinning Production Performance Monitoring, Analysis & Exception Detection System** is a full-stack analytical governance, quality-auditing, and operational exception-tracking web platform built for industrial cotton ring-spinning manufacturing. It ingests finalized `.csv`, `.xls`, and `.xlsx` production exports generated outside proprietary mill ERP software (**Zero-ERP Mutation Guarantee**), isolates malformed or physically impossible rows inside an interactive Quarantine Lab before metrics enter executive dashboards, executes weighted ratio-of-sums KPI calculations via Pandas and NumPy, flags threshold breaches across **6 spinning stages** and **16 registered plant machines**, records stoppage duration natively via `production_records.downtime_mins`, maintains an immutable audit trail without collecting client IP addresses, and exports filtered management reports in `PDF`, `XLSX`, and `CSV` formats.

---

## 2. Industrial Context & Problem Statement

In industrial cotton ring-spinning mills, raw cotton fiber passes sequentially through six physical manufacturing departments operating across three rotating 8-hour shifts (**Shift A (Morning Shift)**, **Shift B (Evening Shift)**, and **Shift C (Night Shift)**):

1. **Blow Room** (`BR-01`, `BR-02`) — Fiber opening, cleaning, and blending.
2. **Carding** (`CD-01`, `CD-02`, `CD-03`) — Fiber individualization and short-fiber trash extraction.
3. **Drawing** (`DR-01`, `DR-02`) — Doubling and drafting sliver uniformity.
4. **Simplex (Speed Frame)** (`SX-01`, `SX-02`) — Attenuating sliver into roving bobbins.
5. **Ring Spinning** (`RF-01`, `RF-02`, `RF-03`, `RF-04`, `RF-08`) — High-speed drafting and twisting roving into yarn.
6. **Winding** (`WN-01`, `WN-02`) — Clearing slubs/imperfections and winding yarn onto finished cones.

Manual spreadsheet inspection of upstream ERP exports introduces five recurring operational defects:
1. **Unchecked Input Defects:** Missing log dates, invalid calendar dates (e.g., `2026-02-30`), placeholder machine IDs (`UNKNOWN`, `N/A`), negative quantities, duplicate `(log_date, machine_id, shift_name, stage_name)` records, and physical mass-balance violations (`output_qty_kg > input_qty_kg`, producing impossible negative cotton wastage) silently corrupt executive summaries.
2. **Average-of-Percentages Distortion:** Spreadsheet pivots often average row-level percentages rather than weighting totals by output, target, and input kilograms, over-representing small test lots and masking material losses on high-volume ring frames.
3. **Lack of Remediation Governance:** Ad-hoc edits inside Excel erase cell-level before/after provenance, soft-deletion rationale, and approval accountability.
4. **Static Alert Blindness:** Fixed plant-wide alerts generate false positives on high-waste stages (Carding `5.5%/7.5%`) while missing anomalies on low-waste stages (Drawing/Simplex `1.2%/2.0%`), and rule changes require controlled Admin oversight.
5. **Uncontrolled Access & Audit Exposure:** Operations require strict server-side authorization restricted to **Admin** and **Production Manager** accounts without auto-provisioning or seeded demo users, backed by a tamper-resistant audit ledger free of unnecessary client IP tracking.

---

## 3. Project Motivation & Core Objectives

Because raw cotton fiber represents a primary conversion cost in spinning mills and textile enterprises prohibit external analytics tools from executing write-back SQL against live factory ERPs, the platform satisfies six concrete engineering objectives:

1. **Non-Invasive ERP Ingestion (`DataImportView.tsx`, `data_import_service.py`):** Accept `.csv`, `.xls`, and `.xlsx` files up to `20 MB` (`MAX_UPLOAD_SIZE_BYTES = 20 * 1024 * 1024`), normalize 50+ header aliases (`erp_headers.py`) across 8 required and 4 optional canonical fields, and stage raw bytes before affecting KPIs.
2. **Strict Two-Tier Quality Gate (`validation_service.py`, `DataValidationView.tsx`):** Separate Tier 1 structural syntax validation from Tier 2 physical mass-balance and composite uniqueness validation, isolating defects into `validation_quarantine_log`.
3. **Audited Remediation Lifecycle (`validation_workflow_service.py`):** Require mandatory operational justifications and record cell-level provenance for **Edit** and soft **Delete** operations prior to running `POST /api/validation/revalidate` and `POST /api/validation/release-kpi`, blocking dirty exports with `HTTP 409 Conflict`.
4. **Defensive Vectorized KPI Calculation (`kpi_service.py`):** Compute Plant, Shift, Stage, Machine, and Date KPIs via Pandas/NumPy ratio-of-sums aggregation strictly over `is_valid = True AND is_deleted = False` rows.
5. **Scoped Threshold Governance & Exception Triage (`RulesConfigView.tsx`, `ExceptionTrackerView.tsx`):** Support global, stage, and `(stage, shift, machine)` overrides (`Admin` direct edits via `PUT /api/rules` vs. `Production Manager` approval requests via `POST /api/threshold-requests`) and route threshold breaches through a 4-stage lifecycle (`New Alert → Under Investigation → Action Taken → Resolved`).
6. **Non-Repudiable Security, Privacy & Reporting (`security.py`, `dependencies.py`, `audit.py`, `report_service.py`):** Enforce Supabase JWT cryptographic verification (`ES256`/`RS256` JWKS + `HS256`), PostgreSQL 2-role RBAC (`admin`, `production_manager`), manual Admin user management (`/api/users`), `HTTP 403` audit immutability, zero client IP tracking, and formula-sanitized `PDF`/`XLSX`/`CSV` reporting.

---

## 4. Zero-ERP Mutation Guarantee

The system operates strictly **downstream** of core mill ERP systems:
- **Zero Write-Back Connectors:** Neither FastAPI (`backend/app/`) nor React (`frontend/src/`) connects to external factory ERP databases, SAP/Odoo/custom mill APIs, PLC sensors, or MES endpoints (`GET /api/health` explicitly asserts `"zero_erp_mutation": true`).
- **Isolated Audit Copies:** Every uploaded snapshot creates versioned provenance headers in `import_batches` (`version`, `correction_cycle`, `parent_batch_id`) and persists records in `production_records`.
- **Non-Destructive Traceability:** Audited edits (`manually_edited = True`, `edit_note`) and soft deletions (`is_deleted = True`, `deleted_at`, `deleted_by`, `deletion_reason`) preserve historical raw snapshots (`raw_record_json`) and archived source files (`database/uploads/`) without touching upstream ERP data.

---

## 5. Existing Manual Workflow vs. Proposed System

| Dimension | Manual Spreadsheet Workflow | Proposed EuroBangla IT System |
| :--- | :--- | :--- |
| **Upstream ERP Safety** | Manual copy/paste; risk of spreadsheet drift | **Zero-ERP Mutation Guarantee:** Read-only staged `.csv`/`.xls`/`.xlsx` ingestion (`<= 20 MB`) |
| **Data Hygiene** | Missing dates, negative wastage, and duplicates distort charts silently | **Two-Tier Validation & Quarantine Lab:** Dirty batches stay blocked (`is_active_scope = False`) until remediated |
| **KPI Calculation** | Arithmetic average of row percentages (`AVG(%)`) | **Weighted Ratio-of-Sums (`SUM / SUM`)** via Pandas/NumPy strictly on validated rows |
| **Edits & Removals** | Overwritten Excel cells with zero change log | **Audited Remediation:** Mandatory notes, `raw_record_json`, `manually_edited`, and soft-delete tombstones |
| **Thresholds & Alerts** | Static spreadsheet formatting | **Scoped Rules & 4-Stage Triage:** Admin direct updates, Manager approval requests, `New Alert` -> `Resolved` |
| **Access & Auditability** | Shared desktop files | **Supabase Auth + PostgreSQL 2-Role RBAC (`admin`, `production_manager`)** + `HTTP 403` immutable audit log (zero IP tracking) |

---

## 6. Project Scope & Explicit Implementation Boundaries

### Included Scope
- React 19 + TypeScript 7 + Vite 8 + Tailwind CSS v4 SPA featuring `PublicLandingView`, `LoginPage`, and **9 primary workspace views** mapped across **10 canonical `VALID_TABS`**.
- FastAPI REST backend (`v2.2.0`) comprising **11 routers (57 route handlers)**, **14 domain services**, **8 ORM model files (9 PostgreSQL tables, 163 columns, 13 indexes)**, **5 Pydantic schema modules**, and **7 utilities**.
- Full support for staged import, header mapping, Two-Tier Quarantine remediation, Ratio-of-Sums analytics, 16-machine benchmarking, stoppage tracking via `production_records.downtime_mins`, scoped threshold governance, exception triage, in-app notifications, Admin `/api/users` management, immutable audit logging, and 10 backend report channels (`PDF`, `XLSX`, `CSV`).

### Implementation Status Matrix (Verified Against Source Files)

| Feature / Component | Classification | Primary Codebase Evidence | Notes & Boundaries |
| :--- | :--- | :--- | :--- |
| **Supabase Auth + JWT JWKS/HS256 Verification** | **Implemented** | `supabaseClient.ts`, `backend/app/core/security.py` | Verifies `ES256`/`RS256` JWKS (`300s` TTL cache) and optional `HS256` secret. |
| **PostgreSQL-Backed 2-Role RBAC (`admin`, `production_manager`)** | **Implemented** | `dependencies.py`, `models/user.py`, `api/users.py` | `chk_users_role_allowed` DB constraint; zero auto-provisioning (`HTTP 403`); Admin CRUD via `/api/users`. |
| **PostgreSQL Row-Level Security (RLS)** | **Deliberate Boundary** | `database/supabase_schema.sql`, `supabase_client.py` | RBAC lives exclusively in FastAPI; browser code never runs direct PostgREST `supabase.from(...)` table queries. |
| **Data Import Staging, Header Aliasing & 20 MB Cap** | **Implemented** | `api/data_import.py`, `erp_headers.py`, `upload_storage.py` | Persists raw bytes in container-local `database/uploads/`. |
| **Two-Tier Validation & Quarantine Lab** | **Implemented** | `validation_service.py`, `validation_workflow_service.py`, `DataValidationView.tsx` | Cell-level `validation_quarantine_log`, audited Edit/Soft Delete, revalidate, release gate, and `409` export gate. |
| **Pandas/NumPy Ratio-of-Sums KPI Engine** | **Implemented** | `kpi_service.py`, `dashboard_service.py` | Aggregates Plant, Shift, Stage, Machine, and Date slices on `is_valid=True AND is_deleted=False` rows. |
| **Global & Scoped Threshold Rules + Approval Requests** | **Implemented** | `api/threshold.py`, `threshold_service.py`, `RulesConfigView.tsx` | Admin saves (`PUT /api/rules`); Production Manager submits proposals (`POST /api/threshold-requests`). |
| **4-Stage Exception Triage & Bulk Updates** | **Implemented** | `api/exception.py`, `exception_service.py`, `ExceptionTrackerView.tsx` | `New Alert` -> `Under Investigation` -> `Action Taken` -> `Resolved` + review notes. |
| **In-App Notification Hub** | **Implemented** | `api/notification.py`, `notification_service.py`, `NotificationModal.tsx` | Read/unread toggles, mark-all-read, alert acknowledgments, and toggleable alert settings. |
| **Server-Side PDF, XLSX & CSV Reports + Formula Sanitization** | **Implemented** | `api/reports.py`, `report_service.py`, `upload_storage.py` | Pure-Python `_BlueWhitePdfDocument` (`%PDF-1.4`), OpenPyXL `.xlsx`, UTF-8 CSV, and `sanitize_spreadsheet_cell()`. |
| **Audit Immutability (`HTTP 403` + Optional SQL Trigger)** | **Implemented (API) / Optional (DB)** | `api/audit.py`, `database/supabase_schema.sql` | `PUT`/`PATCH`/`DELETE /api/audit-events/{id}` return `HTTP 403`; optional `plpgsql` trigger in SQL reference. |
| **Deployment Blueprints (`render.yaml`, `vercel.json`)** | **Configured** | `render.yaml`, `vercel.json` | Production manifests configured for Render + Vercel + Supabase. |
| **Excluded / Removed Artifacts** | **Removed** | `0001_initial_migration.py`, `supabase_schema.sql` | No ERP write-back, no PLC/SCADA feeds, no `maintenance_incidents` table, no `operator`/`supervisor` login roles, no `ip_address` tracking, no demo users, and no Express gateway. |

---

## 7. Stakeholders & Expected Outcomes

| Stakeholder | Access Level | Primary Responsibilities & Value |
| :--- | :--- | :--- |
| **System / Plant Administrator (`admin`)** | Full Access + User & Threshold Governance | Authorizes and manages users (`/api/users`), configures global & scoped thresholds (`PUT /api/rules`), approves/rejects threshold proposals, operates all analytical/import/remediation workflows, and audits system activity. |
| **Production Manager (`production_manager`)** | Operational Analytics, Validation & Exception Governance | Imports ERP spreadsheets, remediates quarantined defects, releases clean batches to KPIs, benchmarks stages/machines, triages exceptions (`New Alert → Resolved`), submits threshold proposals, reads audit trails, and exports reports. |
| **Floor / Machine Operators** | *Operational data subject only (no login role)* | Recorded via optional `production_records.operator_name` shift metadata while system access remains consolidated strictly to `admin` and `production_manager`. |
| **Mill Management & Academic Evaluators** | Report Recipients (`PDF` / `.xlsx` / `CSV`) | Receive accurate, weighted, formula-safe analytical, downtime, validation, exception, and audit reports. |

**Verified Project Outcomes:** Eliminates corrupted KPIs through quarantine release gating (`HTTP 409` on dirty clean-exports), establishes full cell-level remediation accountability, and standardizes performance benchmarking across all 6 spinning stages, 3 shifts, and 16 registered plant machines.
