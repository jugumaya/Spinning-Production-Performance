# Complete Project Planning, System Analysis, UML and Technical Diagrams (`diagram.md`)

**Project Title:** Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Organization:** Euro Bangla IT — Spinning Division  
**Technology Baseline:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 | Python 3.11+ FastAPI (`v2.2.0`) | SQLAlchemy 2.x + Alembic (`0001_initial_migration`) | Supabase Auth & Supabase PostgreSQL 15+  
**Cross-References:** See [model.md](./model.md) for SDLC & system models; see [database_management_system.md](./database_management_system.md) for Rich Pictures, ERD, Relational Schema, Normalization, and Data Dictionary.

---

## SECTION A: Project Management Diagrams

*Schedule Integrity Note:* All project management timelines below are derived strictly from the **7-Week Capstone Work Breakdown Structure** preserved in [PROJECT_PROPOSAL.md](./PROJECT_PROPOSAL.md). Because the repository does not record wall-clock sprint start/end timestamps or three-point $(O, M, P)$ statistical estimates, weeks `W1..W7` reflect the documented baseline plan rather than fabricated actual completion logs.

### A.1 Work Breakdown Structure (WBS)

```mermaid
flowchart TB
    Title["Work Breakdown Structure (WBS) — 7-Week Capstone Deliverables"]
    style Title fill:none,stroke:none,font-weight:bold

    ROOT["1.0 Spinning Production Governance Platform"]
    ROOT --> W1["1.1 Domain Analysis & DB Design<br/>(Week 1)"]
    ROOT --> W2["1.2 Auth, Shell & ERP Import<br/>(Week 2)"]
    ROOT --> W3["1.3 Two-Tier Validation Lab<br/>(Week 3)"]
    ROOT --> W4["1.4 KPI & Performance Analytics<br/>(Week 4)"]
    ROOT --> W5["1.5 Rules & Exception Detection<br/>(Week 5)"]
    ROOT --> W6["1.6 Machine MTTR, Audit & Reports<br/>(Week 6)"]
    ROOT --> W7["1.7 QA Testing, Docs & Deployment<br/>(Week 7)"]

    W1 --> W1A["1.1.1 Zero-ERP Boundary & 6 Stages"]
    W1 --> W1B["1.1.2 10-Table PostgreSQL & Alembic"]
    W2 --> W2A["1.2.1 Landing, Login & Supabase Auth"]
    W2 --> W2B["1.2.2 Two-Step File Staging & Upload"]
    W3 --> W3A["1.3.1 Tier 1/2 Validation Rules"]
    W3 --> W3B["1.3.2 Edit, Soft Delete & KPI Release"]
    W4 --> W4A["1.4.1 Safe Ratio-of-Sums KPI Engine"]
    W4 --> W4B["1.4.2 Stage/Shift Charts & Trends"]
    W5 --> W5A["1.5.1 Scoped Rules & Approvals"]
    W5 --> W5B["1.5.2 Exception Engine & 4-Stage Triage"]
    W6 --> W6A["1.6.1 16-Machine Compare & MTTR CRUD"]
    W6 --> W6B["1.6.2 Audit Ledger, Alerts & CSV/XLSX/PDF"]
    W7 --> W7A["1.7.1 17 PostgreSQL Pytest Cases"]
    W7 --> W7B["1.7.2 Docs Suite, Vercel & Render Config"]
```
*Explanation:* Decomposes 100% of project deliverables hierarchically down to verifiable work packages matching the 7-week plan in `docs/PROJECT_PROPOSAL.md` and current codebase modules.

### A.2 Gantt Chart (Planned 7-Week Schedule)

```mermaid
gantt
    title Planned 7-Week Capstone Schedule (Baseline WBS from PROJECT_PROPOSAL.md)
    dateFormat  YYYY-MM-DD
    axisFormat  W%W

    section Foundation & Data
    W1 Domain, Architecture & 10-Table Schema :w1, 2026-10-05, 7d
    W1 Milestone - Schema & Scope Frozen      :milestone, m1, after w1, 0d

    section Core Pipeline
    W2 Auth, Landing, Shell & ERP Data Import :w2, after w1, 7d
    W3 Two-Tier Validation Lab & Release Gate :w3, after w2, 7d
    W4 Ratio-of-Sums KPI Engine & Trends      :w4, after w3, 7d
    W4 Milestone - Core Analytics Operational :milestone, m2, after w4, 0d

    section Governance & Telemetry
    W5 Scoped Thresholds, Approvals & Alerts  :w5, after w4, 7d
    W6 Machine MTTR, Audit Trail & Exports    :w6, after w5, 7d

    section Verification & Delivery
    W7 Pytest Integration, Docs & Deploy Prep :w7, after w6, 7d
    W7 Milestone - Audit & Release Readiness  :milestone, m3, after w7, 0d
```
*Explanation:* Visualizes the sequential 7-week capstone schedule (Weeks 1–7 mapped sequentially from `2026-10-05` as relative 7-day blocks), displaying dependencies and three primary milestone gates (`M1..M3`).

### A.3 Project Network Diagram & Critical Path Method (CPM)

*PERT/CPM Applicability Note:* Because `PROJECT_PROPOSAL.md` provides deterministic 1-week baseline durations without Optimistic/Most Likely/Pessimistic $(O, M, P)$ ranges, a **Critical Path Method (CPM)** network with exact Early Start/Finish (`ES/EF`) weeks is shown rather than inventing artificial PERT variance numbers.

```mermaid
flowchart LR
    Title["Project CPM Network Diagram — Activity Sequencing & Critical Path (7 Weeks)"]
    style Title fill:none,stroke:none,font-weight:bold

    A["W1: Domain & DB Schema<br/>Dur: 1w | ES:0 EF:1 | Float:0"] ==> B["W2: Auth & ERP Import<br/>Dur: 1w | ES:1 EF:2 | Float:0"]
    B ==> C["W3: Two-Tier Validation Lab<br/>Dur: 1w | ES:2 EF:3 | Float:0"]
    C ==> D["W4: KPI Engine & Dashboard<br/>Dur: 1w | ES:3 EF:4 | Float:0"]
    D ==> E["W5: Rules & Exception Triage<br/>Dur: 1w | ES:4 EF:5 | Float:0"]
    E ==> F["W6: Machine MTTR, Audit & Reports<br/>Dur: 1w | ES:5 EF:6 | Float:0"]
    F ==> G["W7: Integration Tests & Deploy Prep<br/>Dur: 1w | ES:6 EF:7 | Float:0"]

    A -. "Parallel Doc Prep (Float > 0)" .-> H["Ongoing Docs & SRS Drafting<br/>(Aligned Alongside Core Build)"]
    H -.-> G
```
*Explanation:* Thick double arrows indicate the **Critical Path (`W1 -> W2 -> W3 -> W4 -> W5 -> W6 -> W7`, total duration = 7 weeks, 0 float)** where each analytical pipeline stage builds directly on the prior module's schema and state.

### A.4 Project Timeline (Capstone Through Modular Refactoring)

```mermaid
flowchart LR
    Title["Project Evolution Timeline — Proposal Baseline Through Audited Modular Codebase"]
    style Title fill:none,stroke:none,font-weight:bold

    T1["Week 1–2<br/>Zero-ERP Architecture,<br/>Schema & Auth/Import"] --> T2["Week 3–4<br/>Validation Lab &<br/>Ratio-of-Sums KPIs"]
    T2 --> T3["Week 5–6<br/>Scoped Rules, Exceptions,<br/>MTTR, Audit & Reports"]
    T3 --> T4["Week 7<br/>17 PostgreSQL Pytest Cases<br/>& Cloud Blueprints"]
    T4 --> T5["Post-Baseline Refinement<br/>11 Modular Routers / 14 Services,<br/>Consolidated 0001_initial_migration & Code Audit"]
```
*Explanation:* Connects the 7-week capstone timeline directly to the verified post-baseline engineering refinements (layer-based backend modularization, consolidated `0001_initial_migration` baseline schema, and codebase audit documented in `PROJECT_CODE_AUDIT.md`).

### A.5 Project Milestone Diagram

```mermaid
flowchart TD
    Title["Project Milestone Gates"]
    style Title fill:none,stroke:none,font-weight:bold

    M1(["M1 (End W1): Schema & Zero-ERP Boundary Approved"]) --> M2(["M2 (End W2): Supabase Auth + Two-Step ERP Import Live"])
    M2 --> M3(["M3 (End W3): Quarantine & KPI Release Gate Verified"])
    M3 --> M4(["M4 (End W4): Safe-Math Dashboard & Trends Operational"])
    M4 --> M5(["M5 (End W5): Scoped Rules & 4-Stage Exceptions Live"])
    M5 --> M6(["M6 (End W6): Machine MTTR, Audit & CSV/XLSX/PDF Ready"])
    M6 --> M7(["M7 (End W7): 17 Pytest Cases, Typecheck & Build Passing"])
```
*Explanation:* Defines the seven verifiable completion gates across architecture, ingestion, quality gating, KPI visualization, governance, reporting, and automated verification.

---

## SECTION B: System Analysis Diagrams

### B.1 System Context Diagram

```mermaid
flowchart LR
    Title["System Context Diagram — External Boundaries & Actors"]
    style Title fill:none,stroke:none,font-weight:bold

    ERP["Existing Spinning ERP<br/>(External Transactional System)"] -->|"Finalized CSV/XLS/XLSX Exports"| SYS(("Spinning Production<br/>Monitoring & Exception<br/>Detection System"))
    SYS -. "Zero Writeback (Blocked)" .-> ERP

    OP["Operator<br/>(Operational Role)"] <-->|"View KPIs, Analysis, Clean Exports,<br/>Stage ERP Imports"| SYS
    PM["Production Manager<br/>(Performance & Exception Governance)"] <-->|"Remediate Validation, Triage Exceptions,<br/>Log Maintenance, Monitor & Request Thresholds"| SYS
    ADM["Admin<br/>(Full System Governance)"] <-->|"Configure Rules, Approve Thresholds,<br/>Manage Users/System, Audit & Export"| SYS

    AUTH["Supabase Auth Service<br/>(/auth/v1 & JWKS)"] <-->|"Sign-In, Recovery, JWT Signing"| SYS
    DB[("Supabase PostgreSQL<br/>(10 Application Tables)")] <-->|"SQLAlchemy / Psycopg 3 Persistence"| SYS
```
*Explanation:* Establishes strict system boundaries: the Spinning ERP provides read-only spreadsheet exports with zero inbound mutation, Supabase Auth handles credential tokens, PostgreSQL persists analytical state, and three internal RBAC actors interact according to server-verified roles.

### B.2 Data Flow Diagram (DFD) — Level 0

```mermaid
flowchart LR
    Title["DFD Level 0 (Context Data Flows)"]
    style Title fill:none,stroke:none,font-weight:bold

    EXT_ERP["Spinning ERP"] -->|"Finalized Shift Export File"| P0(("0.0<br/>Spinning Performance<br/>Monitoring & Exception<br/>Detection System"))
    EXT_PM["Production Manager"] -->|"Validation Fixes, Exception Triage,<br/>MTTR Logs, Threshold Requests"| P0
    EXT_ADM["Admin"] -->|"Threshold Config & Approvals,<br/>System Config, Audit Queries"| P0
    EXT_OP["Operator"] -->|"Dashboard Queries, Stage Imports,<br/>Report Previews"| P0

    P0 -->|"KPI Summaries, Charts,<br/>Clean Exports"| EXT_OP
    P0 -->|"Validation Diagnostics, Alerts,<br/>Exception & KPI Reports"| EXT_PM
    P0 -->|"Audit Trail, Approval Queue,<br/>PDF/XLSX/CSV Reports"| EXT_ADM
```
*Explanation:* Represents the entire software application as a single process (`0.0`) showing net input and output data flows between external entities (`Spinning ERP`, `Operator`, `Production Manager`, `Admin`).

### B.3 Data Flow Diagram (DFD) — Level 1

```mermaid
flowchart TD
    Title["DFD Level 1 — Major Subprocesses & Verified Data Stores"]
    style Title fill:none,stroke:none,font-weight:bold

    ERP["Spinning ERP"] -->|"CSV/XLS/XLSX"| P1["1.0 Auth & ERP Staging<br/>(auth.py, data_import.py)"]
    PM["Production Manager / Admin"] <-->|"Credentials / Edits / Requests"| P1
    PM <-->|"Fixes & Releases"| P2["2.0 Two-Tier Validation<br/>& Remediation (validation.py)"]
    P1 -->|"Raw Bytes & Staged Rows"| D1[("D1: import_batches +<br/>database/uploads")]
    P1 -->|"Parsed Rows"| P2

    P2 -->|"Valid/Quarantined Rows"| D2[("D2: production_records +<br/>validation_quarantine_log")]
    D2 -->|"Released Valid Rows"| P3["3.0 KPI & Analytics Engine<br/>(kpi_service, dashboard.py)"]
    P3 -->|"Stage/Shift/Machine KPIs"| PM
    P3 -->|"Valid Rows + Downtime > 0"| P5["5.0 Maintenance & MTTR<br/>(maintenance.py)"]
    P5 <-->|"Maintenance Tickets"| D5[("D5: maintenance_incidents")]

    D3[("D3: threshold_rules +<br/>approval_requests")] <-->|"Scoped Rules / Reviews"| P4["4.0 Thresholds & Exception<br/>Detection (threshold.py, exception.py)"]
    P3 -->|"Calculated Row Metrics"| P4
    P4 -->|"Detected Alerts & Status"| D4[("D4: performance_exceptions +<br/>app_notifications")]

    D2 --> P6["6.0 Report & Clean Exporter<br/>(reports.py, report_service)"]
    D4 --> P6
    D5 --> P6
    P6 -->|"CSV / XLSX / PDF"| PM

    P1 -.->|"Append Events"| D6[("D6: system_audit_logs")]
    P2 -.->|"Append Events"| D6
    P4 -.->|"Append Events"| D6
    P6 -.->|"Append Export Log"| D6
```
*Explanation:* Decomposes process `0.0` into six functional processes (`1.0` through `6.0`) backed by actual PostgreSQL data stores (`D1..D6`), highlighting how validated data drives KPIs, exceptions, maintenance sync, reports, and append-only auditing.

### B.4 Data Flow Diagram (DFD) — Level 2 (Validation Lab & Exception Detection)

```mermaid
flowchart LR
    Title["DFD Level 2 — Subprocesses 2.0 (Validation Lab) & 4.0 (Exception Detection)"]
    style Title fill:none,stroke:none,font-weight:bold

    subgraph Sub2["2.0 Validation Lab Breakdown"]
        P21["2.1 Tier 1 Structural Check<br/>(Headers, Types, Date, Downtime <=480)"] --> P22["2.2 Tier 2 Mass Balance & Key Check<br/>(Output <= Input, Target > 0, Unique Key)"]
        P22 -->|"Failed Rows"| P23["2.3 Quarantine & Edit/Fix/Delete<br/>(Mandatory Edit/Delete Reason)"]
        P23 -->|"Revalidate"| P24["2.4 Revalidation & Clean Export<br/>(Clean CSV / XLSX)"]
        P24 -->|"0 Active Errors"| P25["2.5 KPI Release Gate<br/>(Activate Batch Scope)"]
    end

    subgraph Sub4["4.0 Exception Detection & Triage Breakdown"]
        P41["4.1 Resolve Scoped Rule<br/>(Machine -> Stage -> Global)"] --> P42["4.2 Evaluate KPI Breaches<br/>(PRF-01/02, WST-01/02, DWN-01/02)"]
        P42 -->|"Rule Violated"| P43["4.3 Emit Exception & In-App Alert<br/>(New Alert)"]
        P43 -->|"Production Manager Review"| P44["4.4 4-Stage Triage & Audit<br/>(Investigate -> Action -> Resolve)"]
    end

    P25 --> P41
```
*Explanation:* Zooms into the two governance-critical modules (`2.0` Validation Lab and `4.0` Exception Engine), matching the exact steps in `validation_service.py`, `validation_workflow_service.py`, `threshold_service.py`, and `exception_service.py`.

### B.5 System Workflow Diagram

```mermaid
flowchart TD
    Title["System Workflow Diagram — End-to-End Platform Execution"]
    style Title fill:none,stroke:none,font-weight:bold

    L["Public Landing -> LoginPage<br/>(Supabase Auth Sign-In)"] --> S["POST /api/auth/sync<br/>(Resolve DB RBAC Profile)"]
    S --> D{"User Role?"}
    D -- "Operator" --> R["Operational & Read Workspace:<br/>Dashboard, Analysis, Machine Compare,<br/>Stage ERP Import, Clean Exports, Previews"]
    D -- "Production Manager" --> W["Performance & Governance:<br/>Validation Lab -> Release KPI, Exceptions Triage,<br/>Maintenance CRUD, Threshold Monitoring/Requests"]
    D -- "Admin" --> A["Full System Administration:<br/>Threshold Configuration, Approval Decisions,<br/>System Settings & User Governance"]
    W --> E["Reports Preview & Download<br/>(CSV / XLSX / PDF) + Audit Trail"]
    A --> E
```
*Explanation:* Summarizes how authenticated users enter the system via Supabase Auth, branch by database RBAC role (`operator`, `production_manager`, `admin`), and progress through operational, analytical, and administrative tasks.

### B.6 Business Process Flowchart (Cross-Functional Swimlanes)

```mermaid
flowchart TB
    Title["Business Process Flowchart — Spinning Mill Governance Across Roles"]
    style Title fill:none,stroke:none,font-weight:bold

    subgraph ERP["Mill ERP / Floor"]
        E1["Record Shift Weights & Stoppages"] --> E2["Finalize & Export CSV/Excel"]
    end

    subgraph PM["Production Manager & Operator Operations"]
        S1["Stage & Upload ERP File"] --> S2{"Validation Errors?"}
        S2 -- "Yes" --> S3["Open Validation Lab:<br/>Quick Fix / Edit / Soft Delete"]
        S3 --> S4["Revalidate & Release Batch to KPI"]
        S2 -- "No" --> S4
        S4 --> S5["Monitor KPIs, Triage Exceptions & Log Maintenance"]
        S5 --> S6["Propose Threshold Change Request if Needed"]
    end

    subgraph SYS["Automated Analytical Engine"]
        A1["Archive Raw File + Run Tier 1/2 Checks"]
        A2["Compute Safe Ratio-of-Sums KPIs"]
        A3["Detect PRF/WST/DWN Exceptions & Alerts"]
        A4["Log All Actions to system_audit_logs"]
    end

    subgraph ADM["Admin Governance"]
        M1["Configure Rules & Review Threshold Requests"] --> M2["Inspect Audit Trail & Executive PDF/XLSX"]
    end

    E2 --> S1 --> A1 --> S2
    S4 --> A2 --> A3 --> S5
    S6 --> M1
    A1 -.-> A4
    A3 -.-> A4
    M1 -.-> A4
```
*Explanation:* Illustrates handoffs across the four organizational responsibilities—Factory ERP export, Operator/Production Manager ingestion & Production Manager remediation/triage, automated FastAPI computation/auditing, and Admin threshold configuration & approval governance.

### B.7 Use Case Diagram

```mermaid
flowchart LR
    Title["UML Use Case Diagram — Actors & System Boundaries"]
    style Title fill:none,stroke:none,font-weight:bold

    OP(["Operator"])
    PM(["Production Manager"])
    ADM(["Admin"])
    ERP(["Spinning ERP [Read-Only Source]"])
    AUTH(["Supabase Auth"])

    subgraph Boundary["Spinning Production Monitoring & Exception Governance System"]
        UC1(("UC-01 Sign In & Password Recovery"))
        UC2(("UC-02 View Dashboard, KPIs & Machine Compare"))
        UC3(("UC-03 Switch Active Dataset Scope & Clean Exports"))
        UC4(("UC-04 Stage & Upload ERP CSV/XLSX"))
        UC5(("UC-05 Remediate Quarantine & Release KPI"))
        UC6(("UC-06 Triage Exceptions & Update Notes"))
        UC7(("UC-07 CRUD Maintenance & MTTR Logs"))
        UC8(("UC-08 Monitor Rules & Submit Threshold Request"))
        UC9(("UC-09 Configure Rules & Approve Requests"))
        UC10(("UC-10 Inspect Audit Trail & Export PDF/XLSX/CSV"))
    end

    OP --- UC1
    OP --- UC2
    OP --- UC3
    OP --- UC4

    PM --- UC1
    PM --- UC2
    PM --- UC3
    PM --- UC4
    PM --- UC5
    PM --- UC6
    PM --- UC7
    PM --- UC8
    PM --- UC10

    ADM --- UC1
    ADM --- UC2
    ADM --- UC4
    ADM --- UC5
    ADM --- UC6
    ADM --- UC7
    ADM --- UC9
    ADM --- UC10

    ERP -.->|"supplies finalized file"| UC4
    UC1 -.->|"verifies JWT via"| AUTH
```
*Explanation:* Maps actual RBAC permissions verified in `backend/app/core/dependencies.py` and `App.tsx`: Operators hold authenticated viewing, dataset switching, clean exports, and staged ERP data import (`UC-01..04`); Production Managers additionally remediate Validation Lab batches, triage exceptions, manage maintenance MTTR, monitor thresholds read-only, submit threshold change requests, view audits, and export reports (`UC-05..08, UC-10`); Admins hold full system administration, threshold configuration (`PUT /api/rules`), and threshold approval authority (`UC-09`).

### B.8 Functional Decomposition Diagram

```mermaid
flowchart TB
    Title["Functional Decomposition Diagram — Platform Modules"]
    style Title fill:none,stroke:none,font-weight:bold

    SYS["Spinning Governance Platform"]
    SYS --> M1["Auth & RBAC<br/>(Landing, Login, /api/auth/*)"]
    SYS --> M2["Data Ingestion<br/>(Stage, Upload, Active Scope, QA Sandbox)"]
    SYS --> M3["Validation Lab<br/>(Tier 1/2 Checks, Fix/Edit/Delete, Clean Export)"]
    SYS --> M4["KPI & Performance<br/>(Dashboard, 6-Stage Breakdown, Trends)"]
    SYS --> M5["Machine & Maintenance<br/>(16-Machine Compare, MTTR CRUD, Sync)"]
    SYS --> M6["Thresholds & Exceptions<br/>(Global/Scoped Rules, Approvals, 4-Stage Triage)"]
    SYS --> M7["Governance & Reporting<br/>(Notifications, Immutable Audit, 10 Reports)"]
```
*Explanation:* Breaks the platform down cleanly from top-level capability into seven functional subsystems mirroring the 11 UI tabs and 11 FastAPI routers.

---

## SECTION C: UML Structural Diagrams

### C.1 Class Diagram — Backend ORM Persistence Models (`backend/app/models/`)

```mermaid
---
title: Backend SQLAlchemy 2.x ORM Classes (backend/app/models/)
---
classDiagram
    class DBUser {
        +str id
        +str supabase_user_id
        +str username
        +str email
        +str full_name
        +str role
        +bool is_active
        +datetime created_at
        +datetime last_login_at
    }
    class DBImportBatch {
        +str id
        +str filename
        +str uploaded_by_id
        +str parent_batch_id
        +int total_rows
        +int valid_rows
        +int invalid_rows
        +str status
        +bool is_active_scope
    }
    class DBProductionRecord {
        +str id
        +str import_batch_id
        +int row_index
        +str log_date
        +str stage_name
        +str machine_id
        +str shift_name
        +float output_qty_kg
        +float target_qty_kg
        +float input_qty_kg
        +int downtime_mins
        +bool is_valid
        +bool is_deleted
    }
    class DBValidationError {
        +str id
        +str record_id
        +str import_batch_id
        +str field_name
        +str error_code
        +str severity
        +bool is_resolved
    }
    class DBConfigRule {
        +str id
        +float min_target_achievement_critical
        +float min_target_achievement_warning
        +int max_downtime_warning_mins
        +int max_downtime_critical_mins
        +str stage_wastage_thresholds
        +str scoped_rules_json
        +str notification_settings_json
    }
    class DBThresholdApprovalRequest {
        +str id
        +str user_id
        +str parameter_name
        +str stage_or_scope
        +float previous_value
        +float proposed_value
        +str status
    }
    class DBPerformanceException {
        +str id
        +str record_id
        +str category
        +str severity
        +str triggering_rule
        +str status
    }
    class DBMaintenanceIncident {
        +str id
        +str machine_id
        +str stage_name
        +int duration_mins
        +str downtime_type
        +str reason_code
        +str status
    }
    class DBAppNotification {
        +str id
        +str category
        +str severity
        +str related_record_id
        +str read_status
        +bool acknowledged
    }
    class DBAuditEvent {
        +str id
        +datetime timestamp
        +str user_id
        +str category
        +str action
        +str related_batch_id
    }

    DBUser "1" --> "0..*" DBImportBatch : uploads
    DBUser "1" --> "0..*" DBThresholdApprovalRequest : submits
    DBUser "1" --> "0..*" DBAuditEvent : records
    DBImportBatch "1" --> "0..*" DBProductionRecord : contains
    DBImportBatch "1" --> "0..*" DBValidationError : isolates
    DBProductionRecord "1" --> "0..*" DBValidationError : flags
    DBProductionRecord "1" --> "0..*" DBPerformanceException : triggers
    DBProductionRecord "0..1" --> "0..1" DBMaintenanceIncident : syncs_downtime
```
*Explanation:* Shows the exact 10 SQLAlchemy 2.x ORM model classes defined across `backend/app/models/*.py` (note: `FlexibleUTCDateTime` in `models/base.py` provides UTC `TIMESTAMPTZ` normalization across their timestamp fields).

### C.2 Class Diagram — Backend Services, Export Helpers & Frontend Type Contracts

```mermaid
---
title: Key Runtime Helper Classes & Frontend TypeScript Domain Interfaces
---
classDiagram
    class _BlueWhitePdfDocument {
        +float width
        +float height
        +str title
        +list pages
        +add_section_header(title)
        +add_table(headers, rows)
        +build_bytes() bytes
    }
    class NotificationMetadataLoader {
        <<interface>>
        +parse(raw) dict
    }
    class JsonNotificationMetadataLoader {
        +parse(raw) dict
    }
    class UserSession {
        <<TypeScript interface>>
        +string userId
        +string role
        +boolean isAdmin
    }
    class ProductionRecord {
        <<TypeScript interface>>
        +string id
        +string stage_name
        +string machine_id
        +number output_qty_kg
        +number target_qty_kg
        +boolean is_valid
    }
    class ConfigurableRules {
        <<TypeScript interface>>
        +number min_target_achievement_warning
        +number min_target_achievement_critical
        +number max_downtime_warning_mins
        +number max_downtime_critical_mins
    }

    NotificationMetadataLoader <|.. JsonNotificationMetadataLoader : implements
```
*Explanation:* Captures the actual concrete Python service classes (`_BlueWhitePdfDocument` in `report_service.py` and `NotificationMetadataLoader` / `JsonNotificationMetadataLoader` in `notification_service.py`) alongside core TypeScript interfaces (`frontend/src/types/index.ts`), reflecting the project's functional Python service module style paired with typed DTO contracts.

### C.3 Component Diagram

```mermaid
flowchart TB
    Title["UML Component Diagram — Frontend SPA, FastAPI Backend & Persistence"]
    style Title fill:none,stroke:none,font-weight:bold

    subgraph FE["Frontend Component Package (frontend/src/)"]
        APP["App.tsx Shell"]
        VIEWS["22 UI View & Modal Components"]
        API_C["utils/api.ts (apiFetch)"]
        SUPA_C["utils/supabaseClient.ts"]
        ENG["utils/engine.ts & machineComparison.ts"]
        APP --> VIEWS
        VIEWS --> API_C
        VIEWS --> SUPA_C
        VIEWS --> ENG
    end

    subgraph BE["FastAPI Component Package (backend/app/)"]
        MAIN["main.py Composition Root"]
        CORE["core/ (config, security, dependencies)"]
        ROUTERS["11 Modular API Routers (api/)"]
        SVCS["14 Domain Services (services/)"]
        MODELS["9 ORM Model Files & 7 Schema Files"]
        DBMOD["database/supabase_client.py"]
        MAIN --> ROUTERS
        ROUTERS --> CORE
        ROUTERS --> SVCS
        SVCS --> MODELS
        SVCS --> DBMOD
    end

    subgraph DATA["External & Storage Nodes"]
        SUPA_AUTH["Supabase Auth API / JWKS"]
        PG[("Supabase PostgreSQL 15+")]
        FS[("database/uploads/ Raw Files")]
    end

    SUPA_C <--> SUPA_AUTH
    API_C <--> MAIN
    CORE -.-> SUPA_AUTH
    DBMOD <--> PG
    SVCS --> FS
```
*Explanation:* Depicts physical module components and dependency wiring across the React SPA, FastAPI layered backend, local raw file archive, Supabase Auth, and Supabase PostgreSQL.

### C.4 Package Diagram

```mermaid
flowchart LR
    Title["UML Package Diagram — Verified Repository Namespace Dependencies"]
    style Title fill:none,stroke:none,font-weight:bold

    subgraph PY["backend.app"]
        P_API["backend.app.api"] --> P_SVC["backend.app.services"]
        P_API --> P_SCH["backend.app.schemas"]
        P_API --> P_CORE["backend.app.core"]
        P_SVC --> P_MOD["backend.app.models"]
        P_SVC --> P_UTL["backend.app.utils"]
        P_SVC --> P_DB["backend.app.database"]
        P_CORE --> P_DB
        P_CORE --> P_MOD
        P_MOD --> P_DB
    end

    subgraph TS["frontend.src"]
        F_CMP["components"] --> F_UTL["utils"]
        F_CMP --> F_TYP["types"]
        F_UTL --> F_TYP
    end

    F_UTL -->|"REST JSON / Binary"| P_API
```
*Explanation:* Verifies strict unidirectional layering inside `backend.app` (`api -> services -> models -> database` with zero circular imports) and clean `frontend.src` separation (`components -> utils -> types`).

### C.5 Deployment Diagram

```mermaid
flowchart TB
    Title["UML Deployment Diagram — Runtime Execution Nodes"]
    style Title fill:none,stroke:none,font-weight:bold

    subgraph Browser["<<device>> Client Browser"]
        SPA["<<artifact>> React 19 + Vite Bundle<br/>(Chart.js, jsPDF, SheetJS, Supabase SDK)"]
    end

    subgraph Vercel["<<cloud>> Vercel Static Hosting (vercel.json)"]
        DIST["<<artifact>> dist/ Static SPA Assets"]
    end

    subgraph Render["<<cloud>> Render Python Web Service (render.yaml)"]
        UVI["<<executionEnvironment>> Uvicorn ASGI + FastAPI"]
        ALEMBIC["<<artifact>> Alembic 0001_initial_migration Startup Sync"]
        RAW["<<storage>> database/uploads/ Local Archive"]
    end

    subgraph Supabase["<<cloud>> Supabase Managed Infrastructure"]
        AUTH["<<service>> Supabase Auth (/auth/v1, JWKS)"]
        PGB["<<service>> Supavisor / PgBouncer Pooler"]
        PG[("<<database>> PostgreSQL 15+ (10 Tables)")]
    end

    Vercel -->|"Serves JS/HTML"| Browser
    Browser <-->|"HTTPS Auth + JWT"| AUTH
    Browser <-->|"HTTPS + Bearer JWT"| UVI
    UVI <-->|"TLS + Psycopg 3 (prepare_threshold=None)"| PGB
    PGB <--> PG
    UVI --- RAW
    ALEMBIC -->|"upgrade head"| PGB
```
*Explanation:* Shows the actual cloud deployment blueprint configured by `vercel.json`, `render.yaml`, and `backend/app/database/supabase_client.py` (in local dev, Vite runs on `:3000` proxying `/api` or calling Uvicorn on `:8000`).

### C.6 Object Diagram (Runtime Quarantine & Exception Instance Snapshot)

```mermaid
flowchart LR
    Title["UML Object Diagram — Representative Runtime Batch & Quarantine Instance"]
    style Title fill:none,stroke:none,font-weight:bold

    U1["usr_qa : DBUser<br/>id = USR-QA-01<br/>role = production_manager"] --> B1["batch_1 : DBImportBatch<br/>id = BATCH-20261026-A1<br/>status = validation_required<br/>valid_rows = 14, invalid_rows = 1<br/>is_active_scope = false"]
    B1 --> R1["rec_104 : DBProductionRecord<br/>id = REC-104<br/>machine_id = RF-08<br/>output_qty_kg = 410.0<br/>input_qty_kg = 400.0<br/>is_valid = false"]
    R1 --> V1["err_104 : DBValidationError<br/>id = ERR-104<br/>error_code = INCONSISTENT_WASTAGE<br/>severity = critical<br/>is_resolved = false"]
    B1 --> R2["rec_105 : DBProductionRecord<br/>id = REC-105<br/>machine_id = RF-02<br/>downtime_mins = 95<br/>is_valid = true"]
    R2 --> EX1["exc_201 : DBPerformanceException<br/>id = EX-201<br/>triggering_rule = DWN-02<br/>severity = critical<br/>status = New Alert"]
```
*Explanation:* Demonstrates concrete runtime object values matching actual schema rules: `rec_104` with `output > input` is quarantined (`is_valid=false`) under `validation_required`, while valid `rec_105` with `95` mins downtime (`> 75`) spawns `DWN-02` critical exception `exc_201`.

---

## SECTION D: UML Behavioral Diagrams

### D.1 Activity Diagram (Data Ingestion Through KPI Release & Exception Scan)

```mermaid
flowchart TD
    Title["UML Activity Diagram — ERP File Ingestion, Remediation & KPI Release"]
    style Title fill:none,stroke:none,font-weight:bold

    Start(( )) --> Select["Select .csv / .xls / .xlsx File"]
    Select --> Stage["Stage File (POST /api/upload-file/stage)"]
    Stage --> ValidHdr{"8 Required ERP<br/>Headers Present?"}
    ValidHdr -- "No" --> Fail["Mark Batch Failed & Show Missing Headers"] --> End(( ))
    ValidHdr -- "Yes" --> Commit["Confirm Upload (POST /api/upload)"]
    Commit --> TwoTier["Execute Tier 1 Structural & Tier 2 Physical Checks"]
    TwoTier --> HasErr{"Any Critical Row<br/>Errors Found?"}
    HasErr -- "Yes" --> Quar["Set status=validation_required &<br/>Quarantine Rows"]
    Quar --> Remediate["Validation Lab: Edit / Quick Fix / Soft Delete"]
    Remediate --> Reval["POST /api/validation/revalidate"]
    Reval --> ZeroErr{"Invalid Active<br/>Rows == 0?"}
    ZeroErr -- "No" --> Remediate
    ZeroErr -- "Yes" --> Release["POST /api/validation/release-kpi"]
    HasErr -- "No" --> Release
    Release --> Eval["Compute KPIs, Evaluate Scoped Rules,<br/>Sync Maintenance & Append Audit Log"]
    Eval --> End
```
*Explanation:* Models decision branches and remediation loops from initial ERP spreadsheet selection through Two-Tier quarantine resolution and final KPI release.

### D.2 Sequence Diagrams (All Core Workflows)

#### 1. User Login & RBAC Synchronization
```mermaid
sequenceDiagram
    title Sequence Diagram 1 — User Login & RBAC Sync
    actor User
    participant UI as React Frontend (LoginPage.tsx)
    participant Auth as Supabase Auth (/auth/v1)
    participant API as FastAPI Router (auth.py)
    participant Svc as auth_service + dependencies.py
    participant PG as Supabase PostgreSQL (users, system_audit_logs)

    User->>UI: Enter email & password + Remember Me
    UI->>Auth: signInWithPassword(email, password)
    Auth-->>UI: Signed Access JWT + Refresh Token
    UI->>API: POST /api/auth/sync (Bearer JWT)
    API->>Svc: verify_supabase_jwt() & resolve DBUser
    Svc->>PG: SELECT/UPDATE users & INSERT USER_LOGIN audit event
    PG-->>Svc: Committed RBAC profile
    Svc-->>API: UserSession + permissions flags
    API-->>UI: 200 OK JSON UserSession
    UI-->>User: Redirect to Authorized Dashboard Tab
```
*Explanation:* Verifies that login happens via Supabase Auth first, then FastAPI verifies the JWT signature and resolves authoritative roles from PostgreSQL `users`.

#### 2. CSV/Excel Data Import (Two-Step Staging & Upload)
```mermaid
sequenceDiagram
    title Sequence Diagram 2 — CSV/Excel Data Import
    actor Operator as Operator / Production Manager
    participant UI as React (DataImportView.tsx)
    participant Client as api.ts (XHR / apiFetch)
    participant Router as FastAPI (data_import.py)
    participant Svc as data_import_service.py + validation_service.py
    participant PG as Supabase PostgreSQL

    Operator->>UI: Drop ERP .xlsx / .csv file
    UI->>Client: Upload multipart FormData (Bearer JWT)
    Client->>Router: POST /api/upload-file/stage
    Router->>Svc: stage_uploaded_file_bytes()
    Svc->>Svc: Archive untouched bytes to database/uploads/
    Svc->>PG: INSERT staged import_batches row
    PG-->>Svc: Staged batch ID + header preview
    Router-->>UI: 200 JSON StagedImportPayload
    Operator->>UI: Confirm Mode (Replace/Append) & Process
    UI->>Client: POST /api/upload (staged_batch_id + batch metadata)
    Client->>Router: POST /api/upload
    Router->>Svc: process_upload_records() -> evaluate_raw_records()
    Svc->>PG: INSERT production_records, validation_quarantine_log, performance_exceptions, system_audit_logs
    PG-->>Svc: Committed batch summary
    Router-->>UI: 200 JSON BatchResult + status
```
*Explanation:* Shows the exact two-phase upload contract separating raw file staging/header verification (`/api/upload-file/stage`) from full row parsing, validation, and PostgreSQL commit (`/api/upload`).

#### 3. Correcting Validation Errors & Releasing KPIs
```mermaid
sequenceDiagram
    title Sequence Diagram 3 — Correcting Validation Errors & Releasing Batch
    actor PM as Production Manager
    participant UI as React (DataValidationView.tsx)
    participant Client as api.ts (apiFetch)
    participant Router as FastAPI (validation.py)
    participant Svc as validation_workflow_service.py
    participant PG as Supabase PostgreSQL

    PM->>UI: Edit quarantined row + enter edit_reason
    UI->>Client: PUT /api/records/edit (Bearer JWT)
    Client->>Router: PUT /api/records/edit
    Router->>Svc: edit_production_record()
    Svc->>Svc: Re-run validate_single_raw_record() & KPI formulas
    Svc->>PG: UPDATE production_records, validation_quarantine_log, system_audit_logs
    PG-->>Svc: Updated row & batch invalid count
    Router-->>UI: 200 JSON updated record
    PM->>UI: Click Revalidate & Release to KPI Engine
    UI->>Client: POST /api/validation/release-kpi
    Client->>Router: POST /api/validation/release-kpi
    Router->>Svc: release_batch_to_kpi()
    Svc->>PG: Set status=validated, is_active_scope=true & sync exceptions/maintenance
    PG-->>Svc: Released batch
    Router-->>UI: 200 JSON summary -> Dashboard refreshes
```
*Explanation:* Traces inline Validation Lab editing (with mandatory justification), immediate row re-scoring, and explicit batch promotion to the KPI engine.

#### 4. Threshold Configuration & Admin Approval Workflow
```mermaid
sequenceDiagram
    title Sequence Diagram 4 — Threshold Configuration & Approval
    actor PM as Production Manager
    actor Admin
    participant UI as React (RulesConfigView.tsx)
    participant Client as api.ts (apiFetch)
    participant Router as FastAPI (threshold.py)
    participant Svc as threshold_service.py
    participant PG as Supabase PostgreSQL

    PM->>UI: Submit justification for wastage limit change
    UI->>Client: POST /api/threshold-requests
    Client->>Router: POST /api/threshold-requests
    Router->>Svc: submit_threshold_request()
    Svc->>PG: INSERT threshold_approval_requests + app_notifications + system_audit_logs
    PG-->>Router: Request ID (pending)
    Admin->>UI: Open Rules / Notification Modal & Approve
    UI->>Client: PATCH /api/threshold-requests/{id} (status=approved)
    Client->>Router: PATCH /api/threshold-requests/{id}
    Router->>Svc: review_threshold_request()
    Svc->>PG: UPDATE request + threshold_rules & recalculate performance_exceptions
    PG-->>Router: Updated rules & recalculated exceptions
    Router-->>UI: 200 JSON updated rule state
```
*Explanation:* Captures the two-actor governance loop: Production Managers monitor rules read-only and propose tolerance adjustments with justification (`POST /api/threshold-requests`), creating pending requests and notifications until reviewed by an Admin (`PATCH /api/threshold-requests/{id}`), after which approved rules recalculate active exceptions.

#### 5. Exception Investigation & Resolution
```mermaid
sequenceDiagram
    title Sequence Diagram 5 — Exception Investigation & Resolution
    actor PM as Production Manager
    participant UI as React (ExceptionTrackerView / Modal)
    participant Client as api.ts (apiFetch)
    participant Router as FastAPI (exception.py)
    participant Svc as exception_service.py
    participant PG as Supabase PostgreSQL

    PM->>UI: Open exception & transition status + add review note
    UI->>Client: PATCH /api/exceptions/{id}
    Client->>Router: PATCH /api/exceptions/{id}
    Router->>Svc: update_single_exception()
    Svc->>PG: UPDATE performance_exceptions (status, review_notes_json, resolved_at)
    Svc->>PG: INSERT system_audit_logs (EXCEPTION_UPDATED)
    PG-->>Router: Updated exception row
    Router-->>UI: 200 JSON PerformanceException
```
*Explanation:* Demonstrates single-exception triage progression with persistent chronological review notes and immutable audit recording.

#### 6. Report Generation & Multi-Format Export
```mermaid
sequenceDiagram
    title Sequence Diagram 6 — Filtered Report Preview & Download
    actor User
    participant UI as React (ReportsView.tsx)
    participant Client as api.ts (apiFetch)
    participant Router as FastAPI (reports.py)
    participant Svc as report_service.py
    participant PG as Supabase PostgreSQL

    User->>UI: Select report type, stages, date window & format (PDF/XLSX/CSV)
    UI->>Client: GET /api/reports/preview/{report_type}?filters...
    Client->>Router: GET /api/reports/preview/{report_type}
    Router->>Svc: build_report_data()
    Svc->>PG: SELECT scoped production_records, exceptions, maintenance, audit
    PG-->>Svc: Aggregated rows
    Svc-->>Router: Preview DTO
    Router-->>UI: 200 JSON preview table
    User->>UI: Click Download PDF / XLSX / CSV
    UI->>Client: GET /api/reports/export/{report_type}?format=pdf
    Client->>Router: GET /api/reports/export/{report_type}
    Router->>Svc: Render _BlueWhitePdfDocument / OpenPyXL / CSV + log REPORT_EXPORTED
    Svc-->>Router: Binary StreamingResponse
    Router-->>UI: File download saved by browser
```
*Explanation:* Covers all 10 report categories (`production`, `wastage_analysis`, `downtime_maintenance`, `exception_summary`, `machine_comparison`, `shift_performance`, `validation_quality`, `threshold_compliance`, `audit_tracker`, `executive_summary`) via live JSON preview and server-side binary export.

### D.3 State Machine Diagrams

#### 1. Import Batch Lifecycle (`import_batches.status`)
```mermaid
---
title: State Machine — Import Batch Lifecycle (import_batches.status)
---
stateDiagram-v2
    [*] --> staged : POST /api/upload-file/stage
    staged --> failed : Missing Mandatory ERP Headers
    staged --> validation_required : POST /api/upload (Blocking Errors > 0)
    staged --> validated : POST /api/upload (0 Blocking Errors)
    validation_required --> partially_validated : Partial Fixes / Revalidate
    partially_validated --> validated : 0 Active Errors + POST /validation/release-kpi
    validation_required --> validated : All Errors Fixed/Deleted + Release KPI
    validated --> superseded : Replaced by Newer Upload Mode=Replace
```
*Explanation:* Models valid state transitions for uploaded ERP batches from initial byte staging through validation quarantine, partial remediation, KPI activation, or historical supersession.

#### 2. Performance Exception Lifecycle (`performance_exceptions.status`)
```mermaid
---
title: State Machine — 4-Stage Exception Lifecycle
---
stateDiagram-v2
    [*] --> NewAlert : Rule Breached (PRF / WST / DWN)
    NewAlert --> UnderInvestigation : Production Manager Assigns / Investigates
    UnderInvestigation --> ActionTaken : Corrective Action Logged
    ActionTaken --> Resolved : Verification & Closure Summary
    NewAlert --> Resolved : Bulk Status Resolution
```
*Explanation:* Tracks the four canonical statuses implemented in `exception_service.py` and `ExceptionTrackerView.tsx`.

#### 3. Threshold Approval Request Lifecycle (`threshold_approval_requests.status`)
```mermaid
---
title: State Machine — Threshold Approval Request Lifecycle
---
stateDiagram-v2
    [*] --> pending : Production Manager Submits Justification
    pending --> approved : Admin Approves (Updates Rules & Recalculates)
    pending --> rejected : Admin Rejects with Notes
```
*Explanation:* Shows single-step review resolution where approval immediately updates `threshold_rules` and triggers `_recalculate_exceptions()`.

### D.4 Communication Diagram (Collaborative Message Flow)

```mermaid
flowchart LR
    Title["UML Communication Diagram — Key Object Collaborations"]
    style Title fill:none,stroke:none,font-weight:bold

    SPA["React SPA<br/>(App.tsx + Views)"] <-->|"1: Auth Sync (POST /api/auth/sync)<br/>3: Stage & Upload (/api/upload*)<br/>5: Query KPIs (/api/summary)"| API["FastAPI Routers<br/>(auth, data_import, dashboard)"]
    API <-->|"2: Verify JWT & DB Role<br/>4: Validate & Compute KPIs"| SVC["Core & Domain Services<br/>(security, validation, kpi)"]
    SVC <-->|"2b: SELECT/UPDATE users<br/>4b: INSERT batches/records/exceptions<br/>5b: SELECT scoped KPI rows"| DB[("Supabase PostgreSQL")]
```
*Explanation:* Highlights structural collaboration links annotated with numbered sequential interactions across the login, upload, validation, and dashboard query paths.

---

## SECTION E: System Architecture Diagrams

### E.1 Overall System Architecture Diagram
```mermaid
flowchart TB
    Title["Overall 3-Tier System Architecture — Euro Bangla IT Spinning Platform"]
    style Title fill:none,stroke:none,font-weight:bold

    ERP["Existing Factory Spinning ERP<br/>(Read-Only CSV/XLS/XLSX Source)"] -->|"Manual Export"| FE

    subgraph FE["Tier 1: Frontend Presentation SPA (React 19 + TypeScript + Vite 8)"]
        SHELL["App.tsx (11 Canonical Tabs + ActiveDatasetBar)"]
        CHARTS["Chart.js 4 + Client jsPDF/SheetJS + Print CSS"]
        CLIENT["utils/api.ts (apiFetch) + supabaseClient.ts"]
        SHELL --- CHARTS
        SHELL --> CLIENT
    end

    subgraph IDP["Identity Provider"]
        SUPA_AUTH["Supabase Auth (/auth/v1 + JWKS)"]
    end

    subgraph BE["Tier 2: Backend REST & Analytics API (Python FastAPI)"]
        SEC["core/security.py + core/dependencies.py (JWT + DB RBAC)"]
        API["11 Modular Routers (backend/app/api/*.py)"]
        SVC["14 Domain Services (Pandas, NumPy, OpenPyXL, %PDF-1.4)"]
        ORM["9 SQLAlchemy 2.x Model Modules + 7 Pydantic Schema Modules"]
        RAW["database/uploads/ Raw File Archive"]
        SEC --> API --> SVC --> ORM
        SVC --> RAW
    end

    subgraph DB["Tier 3: Managed Persistence"]
        PG[("Supabase PostgreSQL 15+ via PgBouncer<br/>10 Tables · 14 Indexes · Alembic 0001_initial_migration")]
    end

    CLIENT <-->|"Sign-In / Refresh"| SUPA_AUTH
    CLIENT <-->|"HTTPS JSON & Binary + Bearer JWT"| SEC
    SEC -.->|"JWKS Keys"| SUPA_AUTH
    ORM <-->|"Psycopg 3 TLS (prepare_threshold=None)"| PG
```
*Explanation:* Summarizes the complete decoupled 3-tier topology verifying zero direct ERP mutation, zero direct browser-to-PostgreSQL queries, and strict separation of auth, API, domain services, and relational persistence.

### E.2 Frontend Architecture Diagram
```mermaid
flowchart TB
    Title["Frontend Architecture — React 19 SPA Structure (frontend/src/)"]
    style Title fill:none,stroke:none,font-weight:bold

    MAIN["main.tsx (StrictMode Root)"] --> APP["App.tsx (Session, Active Batch, 11-Tab Router)"]
    APP --> PUB["Public Views:<br/>PublicLandingView · LoginPage"]
    APP --> LAYOUT["Shell Layout:<br/>Header · Sidebar · ActiveDatasetBar · AppFooter"]
    APP --> MODS["Workspace Modules:<br/>Dashboard · DataImport · DataValidation · PerformanceAnalysis<br/>RulesConfig · ExceptionTracker · MachineComparison<br/>Maintenance · Reports · AuditTracker · SecurityRBAC"]
    APP --> MODALS["Modals & Filters:<br/>ExceptionDetailModal · NotificationModal<br/>DateRangeFilter · MultiSelectStageFilter"]

    MODS --> UTILS["Shared Utilities:<br/>api.ts · supabaseClient.ts · engine.ts<br/>machineComparison.ts · spinningConstants.ts · maintenanceConstants.ts · dateRange.ts · download.ts"]
    UTILS --> TYPES["types/index.ts (Domain DTO Contracts)"]
```
*Explanation:* Maps the exact React module hierarchy inside `frontend/src/`, showing how `App.tsx` coordinates public views, layout chrome, 11 canonical workspace modules, shared filters/modals, and utility helpers.

### E.3 Backend Layered Architecture Diagram
```mermaid
flowchart TB
    Title["Backend Layer-Based Architecture — Unidirectional Dependency Flow (backend/app/)"]
    style Title fill:none,stroke:none,font-weight:bold

    ENTRY["backend/app/main.py (FastAPI App, CORS, Lifespan, Global Exception Handlers)"]
    L1["1. API Router Layer (backend/app/api/ — 11 Routers)<br/>health, auth, dashboard, data_import, validation,<br/>exception, threshold, maintenance, notification, audit, reports"]
    L2["2. Schema Contract Layer (backend/app/schemas/ — 7 Files)<br/>Pydantic v2 Validation & Serialization DTOs"]
    L3["3. Service Layer (backend/app/services/ — 14 Services)<br/>auth, bootstrap, dashboard, data_import, validation, validation_workflow,<br/>kpi, threshold, exception, maintenance, notification, production, audit, report"]
    L4["4. ORM Model Layer (backend/app/models/ — 9 Files / 10 Entities)<br/>user, threshold, batch, production, exception, maintenance, notification, audit, base"]
    L5["5. Database & Core Infrastructure<br/>core/ (config, security, dependencies) · database/supabase_client.py · utils/ (7 modules)"]

    ENTRY --> L1
    L1 --> L2
    L1 --> L3
    L3 --> L4
    L1 --> L5
    L3 --> L5
    L4 --> L5
```
*Explanation:* Illustrates the refactored unidirectional architecture (`API -> Services -> Models -> Database`), isolating HTTP transport, Pydantic DTOs, business workflows, ORM entities, and cross-cutting security/DB utilities cleanly.

### E.4 Frontend–Backend Integration Diagram
```mermaid
flowchart LR
    Title["Frontend-Backend Integration — Auth Headers, Retries & Binary Streams"]
    style Title fill:none,stroke:none,font-weight:bold

    FE_SDK["@supabase/supabase-js<br/>(Single inFlightRefreshPromise)"] -->|"getSupabaseAccessToken()"| APIF["apiFetch() (frontend/src/utils/api.ts)"]
    APIF -->|"Attach Bearer JWT<br/>(+ 1x Retry on HTTP 401)"| REST["FastAPI /api/* Endpoints"]
    XHR["XMLHttpRequest Upload<br/>(DataImportView.tsx Progress + 1x 401 Retry)"] -->|"multipart/form-data"| REST
    REST -->|"JSON DTOs (Summary, Records, Rules)"| APIF
    REST -->|"StreamingResponse (CSV / XLSX / %PDF-1.4)"| DL["download.ts Blob Save"]
```
*Explanation:* Documents how `apiFetch()` and `DataImportView` upload XHR requests attach fresh Supabase Bearer tokens, transparently perform a single refresh retry on `401 Unauthorized`, and handle both JSON DTOs and binary report streams.

### E.5 API Request–Response Lifecycle Diagram
```mermaid
flowchart LR
    Title["FastAPI Request-Response Lifecycle"]
    style Title fill:none,stroke:none,font-weight:bold

    REQ["Incoming HTTP Request"] --> CORS["CORSMiddleware"]
    CORS --> SEC["Depends(get_current_user)<br/>JWT Sig + aud/iss + DB users"]
    SEC --> RBAC["Role Guard<br/>(admin / production_manager / operator)"]
    RBAC --> PYD["Pydantic v2 Request Parsing<br/>(422 on invalid input)"]
    PYD --> RT["Thin API Router -> Domain Service"]
    RT --> TX["SQLAlchemy Session (db.commit / rollback)"]
    TX --> RES["200 JSON / StreamingResponse<br/>(or 401/403/404/503 Structured Handler)"]
```
*Explanation:* Traces every HTTP request from CORS preflight through cryptographic JWT validation, PostgreSQL RBAC lookup, Pydantic validation, service execution, and explicit transaction handling.

### E.6 Database Communication Diagram
```mermaid
flowchart LR
    Title["Database Communication — SQLAlchemy Pooler & PostgreSQL Architecture"]
    style Title fill:none,stroke:none,font-weight:bold

    DEP["core/dependencies.py:get_db()"] -->|"Opens Request Session"| SESS["SessionLocal<br/>(autocommit=False, autoflush=False)"]
    SESS --> ENG["build_postgres_engine()<br/>pool_size=5, max_overflow=10,<br/>pool_pre_ping=True, pool_recycle=300"]
    ENG -->|"Psycopg 3 + sslmode=require<br/>prepare_threshold=None"| POOL["Supabase PgBouncer Pooler"]
    POOL --> PG[("Supabase PostgreSQL 15+<br/>10 Tables · 14 Indexes")]
```
*Explanation:* Shows exact connection settings in `backend/app/database/supabase_client.py` ensuring zero prepared-statement collisions under Supabase PgBouncer and reliable SSL pooling.

### E.7 Application Deployment Architecture Diagram
```mermaid
flowchart TB
    Title["Application Deployment Topology — Local Dev vs. Cloud Blueprint"]
    style Title fill:none,stroke:none,font-weight:bold

    subgraph Local["Local Development Mode"]
        LV["Vite Dev Server (:3000)"] -->|"VITE_API_BASE_URL"| LU["Uvicorn FastAPI (:8000)"]
    end

    subgraph Cloud["Cloud Deployment Blueprint (vercel.json + render.yaml)"]
        CV["Vercel Edge CDN<br/>(dist/ SPA + Rewrite Rules)"] -->|"HTTPS + CORS"| CR["Render Web Service<br/>(alembic upgrade head && uvicorn)"]
    end

    LU -->|"HTTPS / SQL"| SUPA["Supabase Cloud<br/>(Auth + PgBouncer PostgreSQL)"]
    CR -->|"HTTPS / SQL"| SUPA
```
*Explanation:* Contrasts the two-terminal local development layout (`Vite :3000` + `Uvicorn :8000`) with the committed production deployment manifests (`vercel.json` and `render.yaml`) sharing Supabase Cloud Auth and PostgreSQL.

---

## SECTION F: Application-Specific Workflow Diagrams

### F.1 Production Data Import Workflow
```mermaid
flowchart LR
    Title["Workflow 1 — Production Data Import Pipeline"]
    style Title fill:none,stroke:none,font-weight:bold

    ERP["Existing Spinning ERP"] -->|"Shift Finalization"| FIN["Finalized Production Data"]
    FIN -->|"Manual Export"| FILE["CSV / XLS / XLSX File"]
    FILE -->|"Upload (DataImportView)"| STG["Two-Step Staging<br/>(POST /api/upload-file/stage)"]
    STG -->|"Archive Raw File +<br/>Inspect Column Aliases"| PROC["Batch Processing<br/>(POST /api/upload -> import_batches)"]
```
*Explanation:* Reflects `DataImportView.tsx`, `data_import.py`, and `data_import_service.py`: ERP files are staged, verified against mandatory column aliases, archived untouched under `database/uploads/`, and committed into `import_batches` and `production_records`.

### F.2 Data Validation Workflow
```mermaid
flowchart LR
    Title["Workflow 2 — Two-Tier Data Validation & Clean Export Pipeline"]
    style Title fill:none,stroke:none,font-weight:bold

    UP["File Upload"] --> T1["Tier 1: Structural Validation<br/>(Headers, Types, Dates, Downtime <=480)"]
    T1 --> T2["Tier 2: Business & Physical Rules<br/>(Output <= Input, Target > 0, Unique Key)"]
    T2 --> ID["Error Identification<br/>(Quarantine to validation_quarantine_log)"]
    ID --> COR["Error Correction in Validation Lab<br/>(Quick Fix Swap, Full Edit, Soft Delete)"]
    COR -->|"Revalidate (0 Active Errors)"| CLN["Clean File & KPI Release<br/>(/validation/release-kpi, export-xlsx/csv)"]
```
*Explanation:* Traces the Validation Lab loop implemented across `validation_service.py` and `validation_workflow_service.py`, guaranteeing zero defective rows leak into KPI totals or clean exports.

### F.3 KPI Calculation Workflow
```mermaid
flowchart LR
    Title["Workflow 3 — Safe-Math Ratio-of-Sums KPI Pipeline"]
    style Title fill:none,stroke:none,font-weight:bold

    VAL["Validated Production Records<br/>(is_valid=true, is_deleted=false)"] --> CALC["Ratio-of-Sums KPI Engine<br/>(kpi_service.py: Achievement, Wastage, Yield)"]
    CALC --> AGG["Filtered Aggregation<br/>(Active Batch + Date Range + Stage Scope)"]
    AGG --> MACH["Machine-Wise Analysis<br/>(16 Machines + MTTR Sync)"]
    AGG --> SHIFT["Shift-Wise Analysis<br/>(Shift A / B / C Breakdowns)"]
    MACH --> DASH["Dashboard & Trends UI<br/>(DashboardView + Chart.js)"]
    SHIFT --> DASH
```
*Explanation:* Depicts `kpi_service.py` and `dashboard_service.py` computing weighted ratio-of-sums formulas across active validated records before feeding machine comparisons, shift tables, and Chart.js dashboards.

### F.4 Exception Detection Workflow
```mermaid
flowchart LR
    Title["Workflow 4 — Threshold Evaluation & Exception Detection"]
    style Title fill:none,stroke:none,font-weight:bold

    KPI["Calculated Row KPIs<br/>(Achievement %, Wastage %, Downtime)"] --> CMP["Resolve Effective Thresholds<br/>(Machine -> Stage -> Global)"]
    CMP --> RULE["Rule Evaluation<br/>(PRF-01/02, WST-01/02, DWN-01/02)"]
    RULE --> EXC["Exception Identification<br/>(INSERT performance_exceptions)"]
    EXC --> CLS["Alert Classification & Notification<br/>(Warning vs Critical -> app_notifications)"]
```
*Explanation:* Follows `resolve_effective_thresholds()` (`validation_service.py`) and `_recalculate_exceptions()` (`threshold_service.py`), which detect breaches cleanly using machine-specific, stage-specific, or factory default cutoffs.

### F.5 Exception Management Workflow
```mermaid
flowchart LR
    Title["Workflow 5 — 4-Stage Exception Triage & Resolution"]
    style Title fill:none,stroke:none,font-weight:bold

    S1["1. New Alert"] -->|"Assign Production Manager & Open Modal"| S2["2. Under Investigation"]
    S2 -->|"Log Review Notes & Corrective Plan"| S3["3. Action Taken"]
    S3 -->|"Confirm Fix & Save Summary"| S4["4. Resolved (+ Audit Event)"]
```
*Explanation:* Shows the operational lifecycle handled by `ExceptionTrackerView.tsx`, `ExceptionDetailModal.tsx`, `exception.py`, and `exception_service.py`.

### F.6 Reporting Workflow
```mermaid
flowchart LR
    Title["Workflow 6 — Dynamic Filtering, Analysis & Multi-Format Export"]
    style Title fill:none,stroke:none,font-weight:bold

    SEL["Data Selection<br/>(10 Report Types + Active Batch Scope)"] --> FLT["Filtering<br/>(Date Range, Multi-Stage, Shift, Search)"]
    FLT --> ANA["Analytical Aggregation<br/>(report_service.build_report_data)"]
    ANA --> GEN["Report Generation & Preview<br/>(GET /api/reports/preview/{type})"]
    GEN --> EXP["Export & Audit Log<br/>(CSV / OpenPyXL XLSX / %PDF-1.4 / Browser Print)"]
```
*Explanation:* Traces end-to-end execution across `ReportsView.tsx`, `reports.py`, and `report_service.py`, logging every download (`REPORT_EXPORTED`) into `system_audit_logs`.

---

## References

| # | Source Title | Organization / Author | Source URL | Relevant Topic |
| :--- | :--- | :--- | :--- | :--- |
| 1 | *Unified Modeling Language (UML) Specification v2.5.1* | Object Management Group (OMG) | https://www.omg.org/spec/UML/2.5.1/ | Class, Component, Package, Deployment, Object, Activity, Sequence, and State Machine standards |
| 2 | *PMBOK Guide & Practice Standard for Work Breakdown Structures* | Project Management Institute (PMI) | https://www.pmi.org/standards | WBS 100% rule, Gantt chart scheduling, and Critical Path Method (CPM) conventions |
| 3 | *UML Diagrams & Cloud Reference Architectures* | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/ | 3-tier system topology and structural/behavioral modeling conventions |
| 4 | *Mermaid Diagram Syntax Reference* | Mermaid.js | https://mermaid.js.org/intro/ | Verified `flowchart`, `sequenceDiagram`, `classDiagram`, `stateDiagram-v2`, and `gantt` syntax |
| 5 | *FastAPI, SQLAlchemy & React Official Docs* | Tiangolo / SQLAlchemy / Meta React | https://fastapi.tiangolo.com/ | REST router lifecycle, SQLAlchemy session pooling, and React SPA architecture |
| 6 | *Project Proposal (`PROJECT_PROPOSAL.md`) & Architecture (`ARCHITECTURE.md`)* | Euro Bangla IT — Spinning Division | [./PROJECT_PROPOSAL.md](./PROJECT_PROPOSAL.md) | Authoritative 7-week capstone WBS, 11 workspace tabs, and verified 3-tier pipeline |
