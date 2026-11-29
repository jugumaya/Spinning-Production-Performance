# Project Proposal (`PROJECT_PROPOSAL.md`)

## Spinning Production Performance Monitoring, Analysis and Exception Detection System
### An Independent Analytical Governance and Quality Auditing Web-Based Platform for Industrial Cotton Ring Spinning Operations

**Author:** Jugumaya Saha Disha  
**Student ID:** 2320434  
**Department:** Department of Computer Science & Engineering (CSE)  
**Institution:** Independent University, Bangladesh (IUB)  
**Host Organization / Industry Partner:** EuroBangla IT — Spinning Division  
**Project Type:** Web-Based Software Application  
**Academic Program:** Senior Capstone & Industrial Project  
**Original Proposal Date:** November 2026  
**Synchronization Status:** Preserves original academic proposal framing and objectives, annotated for accurate alignment with the verified implemented repository (`API v2.2.0`, `Schema v2.4.0`, Alembic `0005`).

---

## Architecture Synchronization Summary (Implemented vs. Planned Scope)

To maintain academic transparency between the original capstone proposal (`Project Proposal.md`) and the verified implemented codebase:

| Proposal Topic | Original Proposal Framing | Verified Implemented Status in Repository |
| --- | --- | --- |
| **Authentication** | Server-side `scrypt` password hashing against `users.password_hash` | **Supabase Auth** (`@supabase/supabase-js` + FastAPI `ES256`/`RS256` JWKS & `HS256` JWT verification); `users.password_hash` nullable in `0001_initial_migration` |
| **Authorization & RLS** | PostgreSQL Row-Level Security (RLS) + 3-tier RBAC | **Implemented in FastAPI RBAC** (`backend/app/core/dependencies.py` reading PostgreSQL `users` table across `admin`, `production_manager`, `operator`); **PostgreSQL RLS not enabled** |
| **Audit Immutability** | PostgreSQL `plpgsql` triggers rejecting `UPDATE`/`DELETE` | **Implemented at FastAPI API layer** (`HTTP 403 AUDIT_IMMUTABILITY_ENFORCED` in `audit.py`); optional `plpgsql` trigger `trg_prevent_mutation_system_audit_logs` provided in `database/supabase_schema.sql` (not in Alembic) |
| **Database Features** | `STORED` generated columns & composite SQL unique constraints | **Standard columns + 14 indexes** across **10 tables / 181 columns** (`alembic/versions/0001_initial_migration.py`); uniqueness & derived KPIs evaluated in FastAPI/Pandas (`0` SQL FKs / `0` generated columns) |
| **Stage Wastage Defaults** | Blow Room `4.5/6.5`, Carding `5.5/7.5`, Drawing `1.2/2.0`, Simplex `1.2/2.0`, Ring `2.5/4.0`, Winding `2.0/3.5` | **Verified exact match** in `backend/app/utils/constants.py` and `frontend/src/utils/spinningConstants.ts` (note: Chapter 5.7 early draft prose listed differing Simplex/Ring/Winding examples; authoritative code defaults are preserved below) |
| **UI Navigation & Print** | 12–14 modules, A4 PDF reports + `print.css` | **11 canonical workspace tabs** (`VALID_TABS` in `App.tsx`) + Public Landing & Login; server PDF (`_BlueWhitePdfDocument` US Letter landscape `%PDF-1.4`), client `jsPDF`/SheetJS, and consolidated `@media print` rules in `frontend/src/index.css` (without hardcoded `@page` A4 limits) |
| **Deployment** | Local + Cloud Blueprint | Local dual-process dev (`Vite :3000` + `FastAPI :8000`); `vercel.json` & `render.yaml` blueprints committed (`live deployment pending verification`) |

---

## Abstract

In modern industrial textile manufacturing, cotton ring spinning mills operate continuous 24/7 transformation processes converting baled raw cotton into finished yarn cones across sequential physical stages: Blow Room, Carding, Drawing, Simplex (Roving), Ring Spinning, and Winding (Autoconer). While transactional Enterprise Resource Planning (ERP) systems record shift outputs and raw material tallies, operational data in developing textile manufacturing environments routinely suffers from data hygiene vulnerabilities. Transactional CSV and Excel exports frequently contain missing mandatory attributes, scale tare calibration anomalies (where physical output is recorded as exceeding raw input), non-numeric artifacts, inverted records, duplicate machine shift logs, and zero or negative production targets. Furthermore, critical Key Performance Indicators (KPIs)—including stage-specific target achievements, fiber mass loss percentages, net spinning yields, machine stoppage ratios, and Mean Time To Repair (MTTR)—are frequently computed through fragile, unstandardized manual spreadsheets. Performance exceptions and machine breakdowns are often detected hours or days after shift conclusion, resulting in substantial fiber waste, compromised yarn quality, and severe revenue loss.

To resolve these operational and computational vulnerabilities without risking the transactional integrity of locked proprietary factory ERPs, this project implements the **Spinning Production Performance Monitoring, Analysis and Exception Detection System**. The system functions as an external, decoupled, non-invasive analytical governance platform governed by a strict **Zero-ERP Mutation Guarantee**. Operating upon finalized `.csv`, `.xls`, and `.xlsx` exports, the platform enforces a **Two-Tier Validation Gate** comprising Tier 1 structural schema validation and Tier 2 physical mass-balance verification. An interactive **Validation Lab and Quarantine Facility** isolates defective records and guides production managers through remediation (guided Quick Fix, full Edit, and audited Soft Deletion), capturing cell-level correction deltas and mandatory operational justifications before batch revalidation and KPI release. Clean datasets are evaluated through a Pandas/NumPy calculation engine implementing defensive safe-math ratio-of-sums formulas against zero-division errors. A configurable global and scoped rule engine evaluates performance anomalies, directing incidents into a four-stage exception triage pipeline (*New Alert → Under Investigation → Action Taken → Resolved*). Threshold adjustments support Production Manager justification requests and an Admin Approval Workflow. The architecture integrates an append-only **Audit Tracker & User Activity Tracker** enforcing HTTP `403` immutability (plus optional PostgreSQL `plpgsql` trigger defense-in-depth in `database/supabase_schema.sql`), **Supabase Auth + FastAPI RBAC** across three role tiers, an on-screen **In-App Notification Hub**, and multi-format CSV, Excel (`.xlsx`), and PDF reporting.

---

## Keywords

Cotton Ring Spinning, Textile Data Governance, Two-Tier Data Validation, Physical Mass Balance, Vectorized KPI Computation, Rule-Based Exception Detection, Immutable Audit Trail, Zero-ERP Mutation, Role-Based Access Control (RBAC), Mean Time To Repair (MTTR), Linked Processing Batches, In-App Notifications, Admin Approval Workflow, Supabase Auth, FastAPI, PostgreSQL.

---

## Research Questions

1. **RQ1 (Data Integrity & Hygiene):** *How can an external analytical system effectively isolate, quarantine, and remediate structural and physical mass-balance anomalies in finalized ERP production exports without mutating underlying enterprise transactional databases?*
2. **RQ2 (Computational Reliability & Safe-Math):** *How can analytical engines be mathematically guarded against operational edge cases—such as zero production targets, negative input weights, and missing shift stoppage durations—to ensure high-throughput, deterministic KPI calculations across multi-stage spinning sequences?*
3. **RQ3 (Operational Traceability & Non-Repudiation):** *What architectural mechanisms can guarantee permanent, non-repudiable auditability and data provenance across multi-cycle record remediation and dynamic threshold adjustments within industrial textile environments?*
4. **RQ4 (Granular Access Control & Security):** *How can Supabase Auth JWT verification paired with database-backed Role-Based Access Control (RBAC) and immutable audit gates prevent unauthorized operational modifications while maintaining transparent dashboards across Admins, Production Managers, and Operators?*

---

# Chapter 1: Introduction

## 1.1 Why the Project is Needed

The ready-made garment (RMG) and textile sector forms the industrial backbone of Bangladesh's export economy, contributing over 80% of national merchandise exports. At the primary stage of this manufacturing pipeline stands the spinning sub-sector, wherein raw natural cotton fibers are mechanically processed through sequential stages to produce yarn cones of specified counts (e.g., 20s, 30s combed, 40s carded Ne). Spinning operations run 24/7 across three rotating 8-hour shifts (`Shift A (Morning Shift)`, `Shift B (Evening Shift)`, `Shift C (Night Shift)`), where raw cotton fiber accounts for roughly 60%–70% of production cost. Minute deviations in fiber conversion efficiency, machine utilization, or waste extraction directly impact profitability.

## 1.2 Central Problem

The central problem addressed is the **absence of an automated, non-invasive analytical validation and governance pipeline capable of systematically intercepting, quarantining, and correcting defective ERP production data while guaranteeing strict operational traceability, mathematical safety, and rapid exception detection in industrial cotton spinning operations**.

## 1.3 Background of the Project

EuroBangla IT develops analytics software for spinning mills across six sequential cotton ring spinning stages (exact implemented stage wastage defaults in `backend/app/utils/constants.py` and `frontend/src/utils/spinningConstants.ts`):

1. **Blow Room:** Bale opening, heavy impurity extraction, blending. *(Default wastage limits: `4.5%` warning / `6.5%` critical)*
2. **Carding:** Fiber individualization, micro-dust/nep removal, card sliver formation. *(Default wastage limits: `5.5%` warning / `7.5%` critical)*
3. **Drawing:** Doubling and drafting slivers for count uniformity. *(Default wastage limits: `1.2%` warning / `2.0%` critical)*
4. **Simplex:** Roving frame attenuation and protective twist onto bobbins. *(Default wastage limits: `1.2%` warning / `2.0%` critical)*
5. **Ring Spinning:** Final drafting, spindle twist insertion, winding onto cops. *(Default wastage limits: `2.5%` warning / `4.0%` critical)*
6. **Winding:** Autoconer electronic fault clearing, splicing, and package cone winding. *(Default wastage limits: `2.0%` warning / `3.5%` critical)*

## 1.4 Problem Statement

Industrial cotton spinning mills face financial losses and governance risks due to:
1. **Corrupt ERP Exports:** Missing columns/fields, unparseable dates, `target <= 0`, negative weights, duplicate machine shift entries, and `output > input` scale tare violations.
2. **Mathematical Fragility:** Unprotected spreadsheets fail with `#DIV/0!`, `#VALUE!`, or `NaN` propagation.
3. **Delayed Exception Triage:** Stoppages and yield drops discovered too late without centralized investigation notes.
4. **Lack of Provenance & Auditability:** Ad-hoc manual edits destroy change history and fail buyer/ISO 9001 audit traceability.
5. **Unregulated Threshold Drift:** Unapproved tolerance edits obscure real machine underperformance.

## 1.5 Proposed Solution

The platform implements a decoupled three-tier analytical governance architecture (**React 19 SPA** + **Python FastAPI** + **Supabase Auth & PostgreSQL 15+**) governed by an uncompromising **Zero-ERP Mutation Guarantee**:

```text
┌─────────────────────────────────┐                 ┌──────────────────────────────────────────┐
│      EuroBangla Mill ERP        │                 │   Spinning Performance Monitoring &      │
│  (Transactional Core Database)  │                 │        Exception Governance System       │
│                                 │                 │                                          │
│   • Production Orders           │  Export Final   │   • Two-Tier Validation Gate             │
│   • Machine Shift Tallies       │  CSV/XLS/XLSX   │   • Validation Lab & Quarantine Log      │
│   • Scale Weights & Downtimes   │ ──────────────► │   • Pandas Ratio-of-Sums KPI Engine      │
│                                 │  (Read-Only)    │   • Rule-Based Exception Triage Board    │
│   [STRICT ZERO-MUTATION ZONE]   │                 │   • Immutable Audit Trail & FastAPI RBAC │
│   No incoming write operations  │ ◄────────────── │   • Threshold Approval Workflow          │
│   No API database modifications │    BLOCKED      │   • In-App Notifications & Multi-Export  │
└─────────────────────────────────┘                 └──────────────────────────────────────────┘
```

## 1.6 Project Objectives

1. **Two-Tier Validation Gate:** Screen file-level structural integrity (Tier 1) and physical mass-balance/uniqueness rules (Tier 2).
2. **Validation Lab & Quarantine Remediation:** Isolate invalid rows with guided Quick Fixes (including inverted output/input swap), full row editing, audited soft deletion (`is_deleted=True`), mandatory operational justifications, batch revalidation, and an explicit KPI Release Gate.
3. **Safe-Math Ratio-of-Sums KPI Engine:** Compute Target Achievement %, Net Fiber Wastage kg, Wastage %, Spinning Yield %, Downtime, and MTTR using ratio-of-sums math guarded against zero denominators.
4. **Rule-Based Exception Detection & Lifecycle:** Detect breaches across configurable global and `Stage||Shift||Machine` scoped limits and track them through *New Alert → Under Investigation → Action Taken → Resolved*.
5. **Threshold Governance:** Enable Production Manager change requests (`POST /api/threshold-requests`) with an Admin-only approval workflow (`PATCH/PUT /api/threshold-requests/{id}`) and immediate exception recalculation.
6. **Immutable Audit Trail:** Log authentication, uploads, edits, soft deletions, rule modifications, exception transitions, notifications, and exports with HTTP `403 AUDIT_IMMUTABILITY_ENFORCED` (plus optional PostgreSQL trigger in `database/supabase_schema.sql`).
7. **In-App Notification Hub & Multi-Format Reporting:** Deliver live unread alert badges and export CSV, multi-sheet Excel (`.xlsx`), and PDF reports without external SMTP dependencies.

## 1.7 Project Scope

### In-Scope (Verified Implemented)
- Public Landing Page + Supabase Auth Login & Password Recovery (`PublicLandingView.tsx`, `LoginPage.tsx`)
- Two-step ERP Data Import with raw byte archiving (`database/uploads/`), Replace/Append modes, and isolated QA Sandbox (`BATCH-TEST-*`)
- Six-stage spinning coverage and 16 canonical plant machines (`BR-01` through `WN-02`)
- Validation Lab remediation, batch revalidation, KPI Release Gate, and clean CSV/XLSX downloads
- Ratio-of-sums KPI engine, Performance Trends, Same-Stage Machine Comparison, and Maintenance MTTR CRUD
- Global + `Stage||Shift||Machine` scoped thresholds + Threshold Approval Requests
- In-App Notification Hub, Immutable Audit Tracker, and 10 dynamic report categories (CSV/XLSX/PDF + Browser Print)

### Out-of-Scope / Not Implemented
- Direct transactional ERP database writes or live ERP polling
- Outbound SMTP email alerts (in-app notifications only)
- Direct PLC/SCADA/IoT machine telemetry streaming
- Automated mechanical root-cause AI diagnosis
- PostgreSQL Row-Level Security (RLS) policies (access control enforced at FastAPI API layer)

---

# Chapter 2: Existing System and Problem Analysis

- **Existing Approach:** Manual exports from legacy ERP systems reviewed in disconnected Excel spreadsheets.
- **Limitations:** Formula fragility (`#DIV/0!`), delayed breakdown visibility across shifts, untracked manual patching of weights, and unregulated tolerance changes.
- **Research Gap:** Commercial MES suites require expensive PLC hardware retrofits; mills need a lightweight, external, read-only analytical governance platform.

---

# Chapter 3: Proposed & Implemented System

## 3.1 User Journey & Workspace Navigation

1. **Public Landing (`PublicLandingView.tsx`):** System introduction, 6-stage spinning workflow, Zero-ERP Mutation architecture, and portal entry.
2. **Authentication (`LoginPage.tsx`):** Split-screen Supabase Auth portal with email/password sign-in, show/hide password toggle, **Remember Me** persistence, **Forgot password?** email recovery, and `/api/auth/sync` DB RBAC profile sync. Public self-registration is omitted from the UI, and any unrecognized Supabase email auto-provisions strictly with least-privilege `operator` role.
3. **11 Canonical Workspace Tabs (`VALID_TABS` in `frontend/src/App.tsx`):**
   - `dashboard` (Production Dashboard)
   - `import` (Data Import)
   - `validation` (Validation Lab)
   - `analysis` (KPI Calculation & Analysis)
   - `rules` (Threshold Configuration — Admin Write / Production Manager Monitoring & Requests)
   - `exceptions` (Exception Detection)
   - `comparison` (Machine Analysis)
   - `maintenance` (Maintenance Analysis)
   - `reports` (Reports & Export)
   - `audit` (Audit Tracker & Activity Log — Admin / Production Manager)
   - `security` (Security & RBAC Matrix — Admin / Production Manager)

## 3.2 User Roles & Permissions (`backend/app/core/dependencies.py`)

| Role | DB Role Key | Implemented Access Level |
| --- | --- | --- |
| **Admin** | `admin` | Full application administration: user/role governance, threshold configuration (`PUT /api/rules`), threshold approval decisions (`PATCH/PUT /api/threshold-requests/{id}`), system settings, plus full Validation Lab, exception, maintenance, audit, and export access |
| **Production Manager** | `production_manager` | Production performance & KPI monitoring, machine analysis, Validation Lab remediation & KPI release, exception triage, maintenance CRUD, notification acknowledgments, read-only threshold monitoring & change requests (`POST /api/threshold-requests`), audit logs, and report exports |
| **Operator** | `operator` | Authenticated operational access: production dashboards, KPI/machine analysis, data import staging & staged-file upload, active dataset switching, clean exports, and report previews; administrative configuration, Validation Lab remediation, and audit logs blocked (`HTTP 403`) |

---

# Chapter 4: Methodology & Implementation Approach

- **Methodology:** Agile/iterative engineering increments across schema design, ingestion/validation gates, KPI math, exception rules, maintenance MTTR, reporting, and security hardening.
- **Frontend:** React `19.0.1` + TypeScript `7.0.2` + Vite `8.3.0` + Tailwind CSS `4.3.3` + Chart.js `4.6.1` + `@supabase/supabase-js` `2.119.2`.
- **Backend:** Python `3.11+` + FastAPI + Pydantic v2 + Pandas + NumPy + OpenPyXL + `xlrd` + pure-Python `%PDF-1.4` generator.
- **Database:** Supabase PostgreSQL 15+ managed via SQLAlchemy 2.x, Psycopg 3 (`prepare_threshold=None`, `sslmode=require`), and Alembic (`0001_initial_migration`).

---

# Chapter 5: Major System Functionalities (Synchronized Reference)

- **ERP Staging & Ingestion:** Supports `.csv`, `.xls`, and `.xlsx` (`<= 20 MB`), preserving untouched raw files in `database/uploads/{batch_id}__{filename}` (`POST /api/upload-file/stage` -> `POST /api/upload`), Replace vs. Append modes, and isolated `BATCH-TEST-*` sandbox (`ENABLE_QA_IMPORT_TESTS=true`).
- **Two-Tier Validation Gate:**
  - Tier 1: Extension, size, 8 mandatory columns (`HEADER_ALIAS_MAP`), `YYYY-MM-DD`, canonical stage/shift, numeric types, `0 <= downtime_mins <= 480`.
  - Tier 2: `output >= 0`, `input >= 0`, `target > 0`, composite key `(log_date, machine_id, shift_name, stage_name)` uniqueness, mass balance `output_qty_kg <= input_qty_kg`.
- **KPI Formulations (Ratio-of-Sums):**
  - $\text{Target Achievement \%} = \frac{\sum \text{Output}}{\sum \text{Target}} \times 100 \quad (\sum \text{Target} > 0)$
  - $\text{Net Fiber Wastage (kg)} = \sum \text{Input} - \sum \text{Output}$
  - $\text{Fiber Wastage \%} = \frac{\sum \text{Net Wastage}}{\sum \text{Input}} \times 100 \quad (\sum \text{Input} > 0)$
  - $\text{Spinning Yield \%} = \frac{\sum \text{Output}}{\sum \text{Input}} \times 100 \quad (\sum \text{Input} > 0)$
  - $\text{MTTR (mins)} = \frac{\sum \text{Unscheduled Breakdown Duration}}{\text{Unscheduled Incident Count}} \quad (\text{Count} > 0)$
- **Exception Engine:** Evaluates `PERFORMANCE_ACHIEVEMENT` (`PRF-01`/`PRF-02`), `EXCESSIVE_WASTAGE` (`WST-01`/`WST-02`), and `HIGH_DOWNTIME` (`DWN-01`/`DWN-02`) on valid records using `resolve_effective_thresholds()`. (`DATA_QUALITY` and `NEGATIVE_WASTAGE` are intercepted upstream at the Validation Gate.)
- **Multi-Format Reporting:** 10 dynamic report categories across `/api/reports/preview/{type}` and `/api/reports/export/{type}` (`csv`, `xlsx`, and US Letter landscape `%PDF-1.4` binary) plus browser `@media print` and client Chart.js `jsPDF`/SheetJS helpers.

---

# Chapter 6: Technology Stack Summary

See [TECH_STACK_AND_SYSTEM_WORKFLOW.md](./TECH_STACK_AND_SYSTEM_WORKFLOW.md) and [FILE_STRUCTURE_DOCUMENTATION.md](../FILE_STRUCTURE_DOCUMENTATION.md) for the complete package-version and module inventory.

---

# Chapter 7–9: Outcomes, Limitations, Feasibility & 7-Week Timeline

### Expected & Delivered Outcomes
- Zero-ERP mutation analytical governance across all 6 spinning stages and 16 canonical machines.
- Deterministic ratio-of-sums KPI engine eliminating spreadsheet `#DIV/0!` failures.
- Full quarantine remediation workflow with mandatory justification notes and append-only audit tracking.

### Known Current Limitations (Synchronized)
1. **Manual Export Upload:** No automated SFTP watcher or direct ERP/PLC telemetry.
2. **Ephemeral Raw File Disk on Stateless PaaS:** `database/uploads/` is local filesystem storage (persistent disk or Supabase Storage recommended for Render deployments).
3. **No Automated Browser E2E Suite:** Verified via `tsc --noEmit`, `vite build`, and 17 backend `pytest` integration tests (`backend/tests/test_api.py`).

### Risk Analysis Matrix

| Risk Identified | Severity | Likelihood | Implemented / Planned Mitigation |
| :--- | :--- | :--- | :--- |
| **Corrupt ERP File Formats** | High | High | Two-Tier Validation Gate + Validation Lab Quarantine |
| **Zero-Division Crashes** | High | Medium | Guarded ratio-of-sums formulas returning `None` / `"No Data Available"` |
| **Unauthorized Audit Alterations** | High | Low | FastAPI HTTP `403` lock + optional PostgreSQL `plpgsql` trigger in `database/supabase_schema.sql` |
| **Threshold Baseline Tampering** | Medium | Medium | Admin-only rule writes (`PUT /api/rules`) + Production Manager -> Admin approval workflow |
| **External Email Outages** | Medium | Low | 100% on-screen In-App Notification Hub (`app_notifications`) |

### 7-Week Capstone Work Breakdown Structure (Preserved)

| Week | Phase / Milestone | Core Activities |
| :---: | :--- | :--- |
| **Week 1** | Requirement Analysis, System Architecture & Database Design | Spinning domain study, Zero-ERP Mutation boundary, Two-Tier validation rules, PostgreSQL schema design |
| **Week 2** | Auth, Landing Page, Dashboard Shell & Data Import | Public Landing, Login + Auth sync, sidebar layout, two-step file staging/upload |
| **Week 3** | Two-Tier Validation, Quarantine & Remediation | Structural & physical mass-balance gates, Validation Lab, Quick Fix/Edit/Soft Delete, KPI Release Gate |
| **Week 4** | KPI Calculation & Performance Analysis | Pandas ratio-of-sums engine, stage/shift breakdowns, Chart.js trends & filters |
| **Week 5** | Threshold Configuration & Exception Detection | Scoped threshold configuration, Approval workflow, exception detection & 4-stage triage |
| **Week 6** | Machine Analysis, Maintenance MTTR, Audit & Reports | Same-stage machine comparison, Maintenance CRUD & MTTR, Audit Trail, Notification Hub, PDF/XLSX/CSV exports |
| **Week 7** | Integration Testing, Documentation & Deployment Prep | `pytest` PostgreSQL integration suite, `docs/` software documentation suite, Vercel/Render blueprints |

---

## References and Bibliography

1. Klein, W. (2014). *The Technology of Short-Staple Spinning*. The Textile Institute, Manchester, UK.
2. Lord, P. R. (2003). *Handbook of Yarn Production: Technology, Nutrition and Economics*. Woodhead Publishing, Cambridge.
3. ISO 9001:2015. *Quality Management Systems — Requirements*. International Organization for Standardization, Geneva.
4. ISO/IEC/IEEE 29148:2018. *Systems and software engineering — Life cycle processes — Requirements engineering*.
5. McKinney, W. (2022). *Python for Data Analysis: Data Wrangling with pandas, NumPy, and Jupyter* (3rd ed.). O'Reilly Media.
6. Bass, L., Clements, P., & Kazman, R. (2021). *Software Architecture in Practice* (4th ed.). Addison-Wesley Professional.
7. Bangladesh Textile Mills Association (BTMA). (2024). *Annual Report on Cotton Spinning Capacity and Production Efficiency*. Dhaka, Bangladesh.
8. Official Framework Docs: React (`https://react.dev/`), FastAPI (`https://fastapi.tiangolo.com/`), SQLAlchemy (`https://docs.sqlalchemy.org/`), Alembic (`https://alembic.sqlalchemy.org/`), Supabase (`https://supabase.com/docs`).
