# Software Development Life Cycle (SDLC) and System Models (`model.md`)

**Project Title:** Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Organization:** Euro Bangla IT — Spinning Division  
**Technology Baseline:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 | Python 3.11+ FastAPI (`v2.2.0`) | SQLAlchemy 2.x + Alembic (`0001_initial_migration`) | Supabase Auth & Supabase PostgreSQL 15+  
**Cross-References:** See [database_management_system.md](./database_management_system.md) for full database design, ERD, relational schema, and normalization; see [diagram.md](./diagram.md) for WBS, Gantt/PERT/CPM, DFDs, UML Structural/Behavioral diagrams, and workflow diagrams.

---

## 1. Introduction

### 1.1 Project Overview
The **Spinning Production Performance Monitoring, Analysis and Exception Detection System** is an external, non-invasive analytical governance and quality auditing web platform built for cotton ring spinning mill operations at **Euro Bangla IT — Spinning Division**. Operating alongside an existing proprietary Spinning Enterprise Resource Planning (ERP) system under a strict **Zero-ERP Mutation Guarantee**, the application ingests finalized shift production exports (`.csv`, `.xls`, `.xlsx`) across six sequential spinning stages (**Blow Room**, **Carding**, **Drawing**, **Simplex**, **Ring Spinning**, and **Winding**) and **16 canonical machines** (`BR-01` through `WN-02`).

From the verified codebase (`backend/app/` and `frontend/src/`), the platform automates:
- **Two-Step ERP Ingestion (`POST /api/upload-file/stage` -> `POST /api/upload`)** with untouched raw file archival (`database/uploads/`), Replace/Append dataset modes, and isolated QA Sandbox testing (`BATCH-TEST-*`).
- **Two-Tier Data Validation & Validation Lab** combining Tier 1 structural/type validation with Tier 2 physical mass-balance checks (`output_qty_kg <= input_qty_kg`) and composite key uniqueness, isolating defective rows into `validation_quarantine_log` for guided Quick Fix, inline Edit, Soft Deletion, batch Revalidation, and KPI Release (`POST /api/validation/release-kpi`).
- **Safe-Math Ratio-of-Sums KPI Engine (`backend/app/services/kpi_service.py`)** calculating Target Achievement %, Net Fiber Wastage (kg), Fiber Wastage %, and Spinning Yield % guarded against zero denominators.
- **Scoped Threshold Configuration & Approval Governance (`threshold_rules`, `threshold_approval_requests`)** supporting plant-wide and `Stage||Shift||Machine` scoped limits.
- **Rule-Based Exception Detection (`performance_exceptions`)**, **In-App Notifications (`app_notifications`)**, **Append-Only Audit Logging (`system_audit_logs`)**, and **10 Dynamic Report Categories** exported as CSV, multi-sheet XLSX, and `%PDF-1.4` PDF.

### 1.2 Project Objectives
1. Enforce non-invasive **Zero-ERP Mutation** by consuming read-only ERP CSV/Excel exports without opening write connections to transactional ERP databases.
2. Quarantine malformed or physically impossible production rows before they distort management KPIs while keeping cell-level remediation traceable.
3. Replace fragile manual Excel formulas with deterministic, safe-division ratio-of-sums calculations across stages, shifts (`Shift A`, `Shift B`, `Shift C`), and machines.
4. Detect underperformance, excessive fiber wastage, and abnormal downtime early and track corrective actions across a 4-stage lifecycle (*New Alert -> Under Investigation -> Action Taken -> Resolved*).
5. Enforce server-side Role-Based Access Control (`admin`, `production_manager`, `operator`) backed by Supabase Auth JWT verification and an immutable audit ledger.
6. Provide executive multi-format reporting (CSV, XLSX, PDF, and browser print) tailored for production managers and plant administrators.

### 1.3 Software Development Approach
Software engineering methodologies define how requirements are elicited, modeled, implemented, verified, and evolved (IBM, 2024; ISO/IEC/IEEE 12207). Because this project combines **strict domain invariants** (cotton mass-balance physics, zero-division safety, immutable audit rules) with **evolving analytical UI and reporting views**, choosing an appropriate SDLC methodology prevents both premature design lock-in and unverified ad-hoc coding.

### 1.4 Project Development Lifecycle
Across the repository artifacts (`docs/PROJECT_PROPOSAL.md`, `alembic/versions/0001_initial_migration.py`, `backend/tests/test_api.py`, `PROJECT_CODE_AUDIT.md`, and `CODE_CLEANUP_CHANGELOG.md`), the system spans seven core lifecycle activities:
1. **Domain & Requirements Analysis:** Textile spinning process mapping, Zero-ERP boundary definition, and IEEE 29148 requirements specification (`docs/SRS.md`, `docs/PRD.md`).
2. **Database & API Design:** PostgreSQL schema (`database/supabase_schema.sql`, with 9 active application ORM & DDL tables), Alembic migrations (`0001_initial_migration` -> `0002_reconcile_roles` -> `0003_drop_maintenance_table`), and REST contract specification (`API_DOCUMENTATION.md`).
3. **Incremental Implementation:** Layer-based FastAPI backend (`10` routers, `13` domain services, `8` ORM entity files / `9` active models, `7` schema modules) and React 19 + TypeScript SPA (`App.tsx` + `21` components).
4. **Verification & Security Hardening:** Automated PostgreSQL integration tests (`17` tests in `backend/tests/test_api.py`), TypeScript strict checks (`tsc --noEmit`), Vite bundling, and JWT/RBAC hardening.
5. **Refactoring & Code Cleanup:** Decoupling monolithic backend handlers into layer-based modules and synchronizing code with technical documentation (`CLEANUP_CHANGELOG.md`, `PROJECT_CODE_AUDIT.md`).
6. **Deployment Blueprinting:** Environment standardization (`.env.example`, `vercel.json`, `render.yaml`, `docs/DEPLOYMENT_GUIDE.md`).
7. **Operational Governance & Maintenance:** Schema versioning (`alembic upgrade head`), audit trail monitoring, and debugging playbooks (`docs/DEBUGGING.md`).

### 1.5 Why Software Development Models Are Important
- **Predictable Scope & Risk Control:** Ensures high-risk domain constraints (such as `output_qty_kg <= input_qty_kg` validation and RBAC security) are verified early rather than patched after deployment.
- **Clear Quality Gates:** Links requirements (`FR-001..FR-020`) directly to test cases (`test_api.py`) and the consolidated database migration (`0001_initial_migration`).
- **Traceability for Academic & Industry Audits:** Provides Euro Bangla IT production managers, administrators, and academic reviewers with verifiable artifacts explaining why architectural decisions (such as decoupling from the ERP or enforcing server-side RBAC over JWT metadata) were made.
- **Controlled Evolution:** Allows future enhancements (such as extracting React controller hooks outlined in `MVC.md`) without breaking existing API contracts or PostgreSQL schemas.

---

## 2. Software Development Models

### 2.1 Waterfall Model

#### Definition
The **Waterfall Model** is a linear, sequential SDLC model in which each phase must be formally completed and reviewed before the next phase begins, with minimal backward iteration (Royce, 1970; IBM, 2024).

#### Main Phases
1. Requirements Specification -> 2. System & Database Design -> 3. Implementation -> 4. Integration & Testing -> 5. Deployment -> 6. Maintenance.

#### Working Procedure
Analysts freeze all functional and non-functional requirements upfront (`SRS.md`), derive complete database schemas and architecture specs (`DESIGN.md`), code every backend router and frontend view sequentially, run full system testing at the end, and deliver the finished package.

#### Advantages
- Simple milestone governance and clear document deliverables per phase.
- Strong fit when regulatory, physical, or hardware interfaces cannot change mid-build.
- Well-suited for fixed-scope academic/contract documentation checklists.

#### Disadvantages
- Late discovery of usability defects (e.g., Chart.js layout adjustments or Validation Lab Quick-Fix UX ergonomics).
- Rigid against changing factory KPI thresholds or newly discovered ERP export column aliases.
- Delayed integration risk if database, FastAPI, and React tiers are only connected late in the schedule.

#### Suitable Use Cases
Mission-critical embedded control systems, stable compliance software, and small projects with 100% locked requirements before coding starts.

#### Relevance to This Project
Low as the sole delivery model—while the **database invariants** and **Zero-ERP boundary** are stable enough for Waterfall-style upfront specification, the **React analytical views, 10 report layouts, and scoped threshold UI** benefited from iterative visual feedback.

#### Graphical Diagram: Waterfall Model
```mermaid
flowchart TD
    Title["Waterfall Model — Linear Sequential SDLC"]
    style Title fill:none,stroke:none,font-weight:bold
    P1["1. Requirements Analysis<br/>(SRS, Zero-ERP Scope, KPI Formulas)"] --> P2["2. System & DB Design<br/>(9-Table Schema, REST Contracts)"]
    P2 --> P3["3. Implementation<br/>(FastAPI Routers/Services + React Views)"]
    P3 --> P4["4. Verification & Testing<br/>(pytest Integration Suite + Type Check)"]
    P4 --> P5["5. Deployment<br/>(Supabase + Render + Vercel)"]
    P5 --> P6["6. Operations & Maintenance<br/>(Alembic Migrations + Audit Monitoring)"]
```
*Explanation:* Flow proceeds strictly downward from Requirements through Maintenance with formal handoff artifacts at each boundary and no parallel feedback loops between phases.

---

### 2.2 Agile Model

#### Definition
The **Agile Model** is an adaptive, people-centered software development philosophy prioritizing short time-boxed iterations, continuous stakeholder feedback, working software increments, and responsiveness to changing requirements (Agile Manifesto, 2001; IBM, 2024).

#### Main Phases
1. Product Backlog Prioritization -> 2. Sprint Planning -> 3. Time-Boxed Build & Pair/Peer Review -> 4. Automated Testing & Sprint Demo -> 5. Retrospective & Backlog Refinement.

#### Working Procedure
Cross-functional teams slice functionality into vertical user stories (e.g., "Quarantine invalid ERP rows and export clean XLSX"), deliver working increments every 1–2 weeks, gather production manager feedback during sprint reviews, and adjust upcoming backlog items continuously.

#### Advantages
- Rapid feedback from production managers on KPI cards, shift labels, and report formats.
- Early delivery of usable modules (Dashboard & Import working before Validation or Reports).
- Embraces changing factory requirements (e.g., adding `Stage||Shift||Machine` scoped rules).

#### Disadvantages
- Can cause architectural drift or documentation lag if refactoring and specs are neglected.
- Less predictable fixed-date budgeting without disciplined scope boundaries.
- Requires active daily/weekly stakeholder availability.

#### Suitable Use Cases
Interactive web applications, evolving analytics dashboards, and multi-module enterprise tools where user workflows are refined through visual demos.

#### Relevance to This Project
Moderately high conceptually for UI/analytics delivery, though **repository evidence does not show formal Scrum ceremonies** (no sprint backlog logs or velocity trackers exist). Instead, Agile-inspired vertical feature slices were delivered alongside structured specs.

#### Graphical Diagram: Agile Development Cycle
```mermaid
flowchart LR
    Title["Agile Development Cycle — Iterative Sprint Feedback Loop"]
    style Title fill:none,stroke:none,font-weight:bold
    PB["Product Backlog<br/>(PRD Features & Mill Needs)"] --> SP["Sprint Planning<br/>(Select Vertical Slice)"]
    SP --> DEV["Design, Code & Unit/API Check<br/>(FastAPI + React + Schema)"]
    DEV --> REV["Sprint Review / Demo<br/>(Production Manager Inspection)"]
    REV --> RET["Retrospective & Backlog Update<br/>(Refine Thresholds / UX)"]
    RET --> SP
    REV --> REL["Potentially Shippable Increment<br/>(Working Portal Module)"]
```
*Explanation:* Requirements enter a prioritized backlog and cycle repeatedly through sprint planning, vertical implementation, stakeholder review, and retrospective refinement, emitting verified software increments each cycle.

---

### 2.3 Iterative Model

#### Definition
The **Iterative Model** builds an initial working core of the entire system early and refines breadth, accuracy, performance, and architecture over successive planned iterations (Larman & Basili, 2003).

#### Main Phases
1. Initial Scope & Baseline Architecture -> 2. Iteration Planning -> 3. Design & Build Refinement -> 4. Evaluation & Verification -> 5. Repeat Until Acceptance Criteria Are Met.

#### Working Procedure
Developers establish a complete end-to-end skeleton (e.g., Auth -> Import -> PostgreSQL -> Dashboard), then revisit existing subsystems across cycles—for instance, replacing legacy single-file routing with 10 layer-based FastAPI routers and consolidating schema/auth/role governance into `0001_initial_migration`.

#### Advantages
- Architectural risks (like Supabase PgBouncer `prepare_threshold=None` or JWKS key verification) are resolved early.
- Supports systematic refactoring (`PROJECT_CODE_AUDIT.md`, `CODE_CLEANUP_CHANGELOG.md`) without rewriting from scratch.
- Produces testable builds at the end of every pass.

#### Disadvantages
- Early iterations may require rework of shared interfaces or schemas if boundaries shift.
- Needs disciplined regression testing (`test_api.py`) to guarantee refinements do not break prior behavior.

#### Suitable Use Cases
Data-intensive analytical platforms where calculation accuracy, validation edge cases, and security hardening mature over multiple refinement passes.

#### Relevance to This Project
**Very High.** The repository directly exhibits iterative refinement across backend modularization, code audits, and database governance—now consolidated into `alembic/versions/0001_initial_migration.py` (encompassing base tables, Supabase Auth mapping, scoped threshold rules, persisted notification settings, and Production Manager RBAC normalization).

#### Graphical Diagram: Iterative Model
```mermaid
flowchart LR
    Title["Iterative Model — Progressive System Refinement"]
    style Title fill:none,stroke:none,font-weight:bold
    Init["Baseline Scope<br/>(Zero-ERP + Core DB)"] --> I1["Iteration 1: Core Pipeline<br/>(Upload + Validation + KPIs)"]
    I1 --> E1["Evaluate & Test<br/>(Edge Cases & Math)"]
    E1 --> I2["Iteration 2: Governance & Auth<br/>(0001_initial_migration + RBAC + Audit)"]
    I2 --> E2["Evaluate & Harden<br/>(JWT / Validation Lab)"]
    E2 --> I3["Iteration 3: Modular Refactor & QA<br/>(10 Routers / 13 Services / 17 Pytest)"]
    I3 --> Final["Production-Ready Release"]
```
*Explanation:* Rather than abandoning prior code, each iteration revisits and strengthens the running system across schema fidelity, security boundaries, and modular code quality.

---

### 2.4 Incremental Model

#### Definition
The **Incremental Model** decomposes the complete system into independent functional increments (modules) that are designed, implemented, tested, and delivered sequentially until the full feature set is operational.

#### Main Phases
1. System Requirements & Partitioning -> 2. Increment 1 (Core Ingestion & Dashboard) -> 3. Increment 2 (Validation & KPIs) -> 4. Increment 3 (Thresholds & Exceptions) -> 5. Increment N (Machine Comparison, Audit & Reports).

#### Working Procedure
Following an upfront architectural blueprint, each operational module—corresponding directly to the platform's 10 workspace tabs—is built cleanly on top of the shared database and auth core, integrated, and tested independently.

#### Advantages
- Delivers measurable business value early (Data Import & Dashboard usable before full Reporting suite).
- Isolates defects to the newly added module rather than the whole codebase.
- Matches the 7-week capstone WBS schedule recorded in `docs/PROJECT_PROPOSAL.md`.

#### Disadvantages
- Requires careful upfront interface design (`api.ts`, `types/index.ts`, PostgreSQL schema) so later increments integrate cleanly.
- Shared components (`App.tsx`) can grow monolithic if incremental additions are not periodically modularized.

#### Suitable Use Cases
Multi-module enterprise web applications with distinct functional tabs (Import, Validation, KPIs, Thresholds, Exceptions, Machine Comparison, Reports).

#### Relevance to This Project
**Very High.** `docs/PROJECT_PROPOSAL.md` explicitly structures delivery into sequential weekly module increments (Week 2: Auth & Import -> Week 3: Validation Lab -> Week 4: KPIs -> Week 5: Thresholds & Exceptions -> Week 6: Machine Comparison, Audit & Reports -> Week 7: Integration Testing & Docs).

#### Graphical Diagram: Incremental Model
```mermaid
flowchart TD
    Title["Incremental Model — Module-by-Module Delivery"]
    style Title fill:none,stroke:none,font-weight:bold
    Arch["Core Architecture & PostgreSQL Schema"] --> Inc1["Increment 1: Auth, Landing & ERP Import"]
    Inc1 --> Inc2["Increment 2: Two-Tier Validation Lab & KPIs"]
    Inc2 --> Inc3["Increment 3: Threshold Rules & Exception Triage"]
    Inc3 --> Inc4["Increment 4: Machine Comparison, Production Downtime, Audit & Reports"]
    Inc4 --> Full["Complete Integrated Spinning Governance Platform"]
```
*Explanation:* Each increment delivers a complete vertical capability (UI + FastAPI router + service + DB operations) added cumulatively to the shared platform core.

---

### 2.5 Spiral Model

#### Definition
The **Spiral Model** (Boehm, 1988) is a risk-driven evolutionary process model combining iterative prototyping with systematic risk analysis across four repeating quadrants per cycle.

#### Main Phases (4 Quadrants per Loop)
1. **Determine Objectives, Alternatives & Constraints** -> 2. **Evaluate Alternatives, Identify & Resolve Risks** -> 3. **Develop & Verify Next-Level Product** -> 4. **Plan Next Cycle & Stakeholder Review**.

#### Working Procedure
Before committing to complex code, each spiral loop explicitly evaluates technical/operational risks—such as corrupt ERP exports, zero-division KPI crashes, unauthorized JWT role tampering, or audit log deletion—implements targeted mitigations, and verifies them before expanding scope.

#### Advantages
- Prioritizes high-impact operational, data-integrity, and security risks upfront.
- Naturally accommodates prototyping (e.g., staging preview before committing batches) alongside formal verification.
- Ideal for industrial governance platforms where bad data or security flaws carry financial consequences.

#### Disadvantages
- Higher planning overhead and specialized risk-assessment expertise required.
- Less transparent to non-technical stakeholders than linear milestone checklists.

#### Suitable Use Cases
Complex industrial, healthcare, financial, or data-governance systems with significant integrity, security, or integration risks.

#### Relevance to This Project
**High for Risk Governance.** `docs/PROJECT_PROPOSAL.md` explicitly includes a Risk Analysis Matrix addressing corrupt ERP files, zero-division errors, audit tampering, threshold baseline manipulation, and external notification outages—each mitigated architecturally.

#### Graphical Diagram: Spiral Model
```mermaid
flowchart TD
    Title["Spiral Model — Risk-Driven 4-Quadrant Cycles"]
    style Title fill:none,stroke:none,font-weight:bold
    subgraph Cycle1["Spiral Loop: Risk-Guided Engineering Cycle"]
        Q1["1. Determine Objectives & Constraints<br/>(Zero-ERP Mutation, Role Boundaries)"] --> Q2["2. Identify & Mitigate Risks<br/>(Bad ERP Files, Div-by-Zero, JWT Spoofing)"]
        Q2 --> Q3["3. Develop & Verify Product<br/>(Two-Tier Gate, Safe-Math KPIs, RBAC)"]
        Q3 --> Q4["4. Review & Plan Next Loop<br/>(Audit Results, Alembic Upgrades)"]
    end
    Q4 -->|"Next Risk / Feature Loop"| Q1
```
*Explanation:* Progress winds continuously through four quadrants—Objective Setting, Risk Analysis & Mitigation, Development & Verification, and Next-Cycle Planning—reducing project risk on every loop.

---

### 2.6 V-Model (Verification and Validation)

#### Definition
The **V-Model** extends the Waterfall model by pairing every specification/design phase on the left descending leg directly with a corresponding testing/validation phase on the right ascending leg (IEEE/ISO systems engineering standard).

#### Main Phases
- **Left Leg (Verification/Design):** Requirements Analysis (`SRS`) -> System Architecture (`ARCHITECTURE`) -> Module/DB Design (`DESIGN` & SQL Schema) -> Coding.
- **Right Leg (Validation/Testing):** Unit/Schema Checks -> Integration Testing (`test_api.py`) -> System E2E Validation -> User Acceptance Testing (UAT Checklist).

#### Working Procedure
Every requirement (`FR-001..FR-020`) and design contract (`API_DOCUMENTATION.md`) maps directly to an explicit test assertion (for example, `FR-003/004` Two-Tier validation maps directly to `test_validation_date_and_missing_fields` and `test_e2e_15_rows_10_valid_5_invalid_corrected_xlsx_export` in `backend/tests/test_api.py`).

#### Advantages
- Enforces early test planning and full requirements traceability (`SRS.md` Section 7).
- Ensures high mathematical and schema reliability for safety/quality-critical logic.
- Prevents untested security or boundary assumptions from reaching production.

#### Disadvantages
- Rigid if followed strictly without iterative feedback for UI/visual design.
- Does not natively guide exploratory UI prototyping.

#### Suitable Use Cases
Regulated manufacturing analytics, quality assurance software, and backend API/database suites requiring strict specification-to-test traceability.

#### Relevance to This Project
**High for Backend QA & Traceability.** The repository mirrors V-Model verification rigorously on the backend: `docs/SRS.md` maps functional requirements to tests, and `docs/TESTING_DOCUMENTATION.md` documents how all 17 PostgreSQL integration tests verify exact specifications.

#### Graphical Diagram: V-Model
```mermaid
flowchart TB
    Title["V-Model — Verification (Left) Paired with Validation (Right)"]
    style Title fill:none,stroke:none,font-weight:bold
    REQ["Requirements (SRS.md: FR-001..FR-020)"] -. "Verified by" .-> UAT["Acceptance Testing (Manual QA Checklist)"]
    ARCH["System Architecture (3-Tier + Zero-ERP)"] -. "Verified by" .-> SYS["System E2E API Flows (test_api.py E2E)"]
    MOD["Module & DB Design (9 Active ORM Entities + 13 Services)"] -. "Verified by" .-> INT["Integration & RBAC Tests (17 PostgreSQL Tests)"]
    REQ --> ARCH --> MOD --> CODE["Implementation<br/>(FastAPI + React + Alembic)"]
    CODE --> INT --> SYS --> UAT
```
*Explanation:* Moving down the left leg refines requirements into implementation; moving up the right leg validates code against each corresponding abstraction layer via integration, E2E, and acceptance tests.

---

### 2.7 Prototyping Model

#### Definition
The **Prototyping Model** builds rapid, inspectable UI or workflow prototypes early so end-users and domain experts can validate usability, layout, and data expectations before full backend/database hardening is finalized.

#### Main Phases
1. Initial Requirements Gathering -> 2. Quick Prototype Design -> 3. Stakeholder Evaluation -> 4. Prototype Refinement -> 5. Production Engineering & Testing.

#### Working Procedure
Frontend screens (Dashboard KPI cards, Chart.js graphs, Validation Lab edit/fix drawers) can be demonstrated visually with representative spinning data (`EuroBangla_Validation_Test_Sample.csv`), refined based on production manager feedback on shift labels or severity colors, and then wired permanently to FastAPI endpoints and PostgreSQL persistence.

#### Advantages
- Eliminates ambiguity around complex textile KPI visualizations and multi-stage filters.
- Surfaces UX bottlenecks (e.g., why operators need side-by-side original vs. corrected values in Validation Lab) before locking production workflows.

#### Disadvantages
- Risk of keeping prototype shortcuts ("throwaway code" or client-side mock math) inside production if cleanup is skipped—a hazard explicitly addressed during this project's `CODE_CLEANUP_CHANGELOG.md` and audit.

#### Suitable Use Cases
User-facing BI dashboards, complex data-remediation UIs, and stakeholder-driven visualization tools.

#### Relevance to This Project
**Moderate.** Visual UI workflows (`PublicLandingView`, `DashboardView`, `DataValidationView`, `ReportsView`) exhibit iterative UI refinement, paired with an intentional engineering push to replace client-side-only approximations with authoritative PostgreSQL-backed FastAPI calculations.

#### Graphical Diagram: Prototyping Model
```mermaid
flowchart TD
    Title["Prototyping Model — Stakeholder Feedback Before Final Hardening"]
    style Title fill:none,stroke:none,font-weight:bold
    R["1. Initial Mill Requirements"] --> B["2. Build UI / Workflow Prototype<br/>(Dashboard, Validation Lab, Sample CSV)"]
    B --> E["3. Production Manager Evaluation<br/>(Shift Labels, Chart Readability, Fix UX)"]
    E -- "Needs Refinement" --> R2["4. Refine Prototype Layout & Rules"]
    R2 --> B
    E -- "Approved Design" --> P["5. Engineer Production Backend & PostgreSQL<br/>(FastAPI + Alembic + Security Hardening)"]
```
*Explanation:* Early interactive prototypes circulate with production managers to validate UI clarity and workflow ergonomics before locking final production persistence and security gates.

---

### 2.8 Rapid Application Development (RAD) Model

#### Definition
The **Rapid Application Development (RAD)** model emphasizes fast component assembly, reusable UI/API frameworks, visual modeling, and short development cycles (typically 60–90 days) over lengthy specification-heavy phases (Martin, 1991).

#### Main Phases
1. Requirements Planning -> 2. User Design Workshop -> 3. Rapid Component Construction -> 4. Cutover & Deployment.

#### Working Procedure
Teams accelerate construction by assembling proven off-the-shelf ecosystems—here **Supabase Auth**, **Supabase PostgreSQL**, **FastAPI + Pydantic**, **React + Tailwind CSS v4**, and **Chart.js**—instead of building authentication servers, raw charting canvases, or SQL drivers from scratch.

#### Advantages
- Dramatically reduces time-to-working-system for small teams or 7-week capstone schedules.
- Leverages battle-tested libraries (`@supabase/supabase-js`, `chart.js`, `openpyxl`, `sqlalchemy`).

#### Disadvantages
- Tight dependence on chosen frameworks and third-party services (Supabase Auth/JWKS, Vite, Tailwind).
- Can accumulate monolithic frontend state (`App.tsx` at 1,581 lines) if rapid assembly outpaces modular architecture refactoring.

#### Suitable Use Cases
Time-constrained web applications, internal enterprise governance dashboards, and 1–3 developer full-stack projects.

#### Relevance to This Project
**High at Tooling Level.** Building a full 10-tab governance platform within a 7-week academic/industry window relied directly on RAD-style high-productivity tooling (FastAPI auto-OpenAPI, Supabase Auth, Tailwind CSS, Chart.js), followed by disciplined architectural refactoring.

#### Graphical Diagram: RAD Model
```mermaid
flowchart LR
    Title["Rapid Application Development (RAD) Model"]
    style Title fill:none,stroke:none,font-weight:bold
    RP["1. Requirements Planning<br/>(Scope & ERP Contract)"] --> UD["2. User Design<br/>(10 Workspace Views + KPI Spec)"]
    UD --> RC["3. Rapid Construction<br/>(React + Tailwind + FastAPI + Supabase Reuse)"]
    RC -->|"Quick UI/API Feedback"| UD
    RC --> CU["4. Cutover & Verification<br/>(Alembic + pytest + Build Checks)"]
```
*Explanation:* High-level planning feeds tight User Design and Rapid Construction loops powered by reusable frameworks, converging quickly into cutover testing.

---

## 3. Model Comparison

| Model Name | Development Approach | Flexibility | Testing Approach | Risk Management | Advantages | Limitations | Suitability for This Project |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Waterfall** | Linear, sequential phases | Very Low | End-of-cycle testing after coding completes | Weak for late requirements/UX changes | Clear milestones and upfront docs | Late UI/integration feedback; rigid | **Low** (useful only for fixed Zero-ERP constraint docs) |
| **Agile** | Adaptive, short sprint cycles | Very High | Continuous unit/integration checks per sprint | Managed via frequent backlog demos | Fast stakeholder feedback; early value | Risk of doc lag without discipline | **Medium–High** (good UI fit, though formal Scrum absent) |
| **Iterative** | Repeated refinement of whole core | High | Regression testing after each refinement pass | Resolves core architecture risks early | Ideal for schema & security hardening | Requires strong regression coverage | **Very High** (matches `0001_initial_migration` consolidation & audit passes) |
| **Incremental** | Sequential delivery of functional modules | Medium–High | Per-module tests plus cumulative integration | Isolates failures to newest module | Delivers usable features weekly | Early monolithic glue risk (`App.tsx`) | **Very High** (matches 7-week module delivery in WBS) |
| **Spiral** | Risk-driven 4-quadrant evolutionary loops | High | Risk-prioritized verification every cycle | **Strongest** explicit risk analysis | Mitigates bad-data & security hazards early | Planning/risk-tracking overhead | **High** (strong match for data-integrity & RBAC risks) |
| **V-Model** | Design leg paired directly to test leg | Low–Medium | Formal traceability (`SRS` -> `test_api.py`) | Strong specification coverage | High mathematical & API correctness | Less flexible for UI experimentation | **High** (strong fit for backend validation & KPI engine) |
| **Prototyping** | Quick visual/workflow mockups before final build | High (UI) | Informal user review during prototype stage | Reduces UX & column-mapping misunderstandings | Prevents misaligned dashboards | Risk of retaining prototype shortcuts | **Moderate** (helpful for Validation Lab & Chart UX) |
| **RAD** | Fast framework reuse + parallel assembly | Medium–High | Component & end-of-cycle smoke checks | Moderate (dependent on framework stability) | Fast delivery for small teams/7-week scope | Can cause monolithic UI files if unchecked | **High** (enabled FastAPI + React + Supabase speed) |

---

## 4. Recommended Development Model

### 4.1 Critical Distinction: Verified Repository Process vs. Recommended Model
To uphold strict factual accuracy:
- **What is objectively verifiable from the repository:**
  1. `docs/PROJECT_PROPOSAL.md` documents a **7-week incremental Work Breakdown Structure** moving module-by-module (Requirements/Schema -> Auth/Import -> Validation -> KPIs -> Thresholds/Exceptions -> Machine Comparison/Audit/Reports -> Integration Testing & Docs).
  2. `alembic/versions/0001_initial_migration.py` (consolidated baseline encompassing initial schema, Supabase Auth mapping, scoped threshold rules, persisted notification settings, and Production Manager RBAC normalization) and `PROJECT_CODE_AUDIT.md` / `CODE_CLEANUP_CHANGELOG.md` show **multi-pass iterative refinement** (decoupling `backend/app/` into 10 routers + 13 services and fixing edge-case bugs).
  3. Formal requirement and test traceability artifacts (`docs/SRS.md`, `backend/tests/test_api.py`, `DATABASE_TECHNICAL_DOCUMENTATION.md`) reflect **structured verification discipline**.
  4. **No Scrum/Agile project-management telemetry** (such as sprint backlogs, story points, burndown charts, or daily standup logs) exists in the repository; therefore, this documentation does **not** falsely claim that formal Scrum was executed.

### 4.2 Recommended Model: Hybrid Iterative–Incremental Model (with V-Model Verification Gates)
For ongoing evolution and future phases of this project at **Euro Bangla IT — Spinning Division**, the most appropriate methodology is a **Hybrid Iterative–Incremental Model reinforced by V-Model verification gates**:

1. **Incremental Module Delivery (Vertical Slices):** Each textile governance capability (Data Import, Validation Lab, KPI Engine, Scoped Rules, Exceptions, Machine Comparison, Reporting) is scoped, built, and stabilized as a distinct vertical increment across React + FastAPI + PostgreSQL.
2. **Iterative Technical & Schema Refinement:** Cross-cutting concerns (such as Alembic schema migrations, RBAC hardening, audit immutability, and frontend controller hook extraction proposed in `MVC.md`) evolve across clean iterative cycles without breaking existing modules.
3. **V-Model Verification Gates on Core Invariants:** Non-negotiable engineering boundaries—Zero-ERP Mutation, Two-Tier physical mass-balance math, safe-division KPIs, DB-backed RBAC, and immutable audit logs—must pass deterministic automated gates (`pytest backend/tests/test_api.py`, `tsc --noEmit`, `vite build`) before an increment is accepted.

### 4.3 Graphical Diagram: Recommended Hybrid Iterative–Incremental Model
```mermaid
flowchart TB
    Title["Recommended Model — Hybrid Iterative-Incremental SDLC with Verification Gates"]
    style Title fill:none,stroke:none,font-weight:bold
    Start["Upfront Domain Baseline<br/>(Zero-ERP Boundary, 6 Stages, Core Schema)"] --> Loop
    subgraph Loop["Iterative-Incremental Delivery Cycle"]
        direction LR
        Plan["1. Increment & Risk Scope<br/>(Select Module + Risk Check)"] --> Build["2. Full-Stack Build<br/>(Alembic + Services + Routers + React UI)"]
        Build --> Gate{"3. V-Model Quality Gate<br/>(pytest + tsc + vite build + Audit Check)"}
        Gate -- "Defects / Refactor Needed" --> Build
        Gate -- "Verified Pass" --> Release["4. Verified System Increment"]
    end
    Release -->|"Next Module / Refinement Pass"| Plan
```
*Explanation:* After locking the foundational Zero-ERP boundary and relational baseline, each feature module or architectural refactor advances through risk-scoped planning, full-stack construction, and mandatory automated verification gates before integration into the live release baseline.

---

## 5. Software Engineering System Models

In addition to process models (SDLC), comprehensive software engineering requires complementary **system models** describing *what* the software does, *how* it is structured, and *how* it behaves over time (Sommerville, 2016; OMG UML 2.5.1).

| System Model Type | Purpose in Software Engineering | Representation in This Project | Cross-Reference |
| :--- | :--- | :--- | :--- |
| **Functional Model** | Captures user-visible capabilities, actors, inputs, transformations, and outputs without exposing internal code syntax. | 3 actor roles (`Admin`, `Production Manager`, `Operator`), external read-only `Spinning ERP`, `Use Case` boundaries, and `Level 0 / Level 1 / Level 2 DFDs` covering Import -> Quarantine -> KPI -> Exception -> Report pipelines. | [diagram.md — Section B](./diagram.md#section-b-system-analysis-diagrams) |
| **Structural Model** | Defines static software modules, classes, interfaces, package dependencies, and runtime deployment nodes. | `9` active SQLAlchemy ORM classes (`8` entity modules in `backend/app/models/`), `13` Pydantic v2 schemas (`schemas/`), `10` FastAPI routers (`api/`), `13` domain services (`services/`), `21` React components + `App.tsx`, and deployment topology (Browser -> Vercel -> Render -> Supabase). | [diagram.md — Section C](./diagram.md#section-c-uml-structural-diagrams) & [Section E](./diagram.md#section-e-system-architecture-diagrams) |
| **Behavioral Model** | Illustrates dynamic runtime execution, chronological message passing, control flows, and entity state lifecycles. | Sequence diagrams (`Login`, `ERP Import`, `Validation Edit`, `Report Export`), Activity diagrams, and State Machine diagrams for `import_batches.status`, `performance_exceptions.status`, and `threshold_approval_requests.status`. | [diagram.md — Section D](./diagram.md#section-d-uml-behavioral-diagrams) |
| **Data Model** | Formalizes conceptual entities, logical keys/cardinalities, physical PostgreSQL DDL, normalization proofs, and column constraints. | `9` active application ORM tables (`users`, `threshold_rules`, `import_batches`, `production_records`, `validation_quarantine_log`, `performance_exceptions`, `threshold_approval_requests`, `app_notifications`, `system_audit_logs`) within the non-destructively preserved `10`-table / `181`-column / `14`-index PostgreSQL DDL. | [database_management_system.md — Sections 6–10](./database_management_system.md#6-database-design-models) |
| **Process Model** | Maps business & manufacturing operational workflows before and after system introduction plus SDLC steps. | AS-IS manual spreadsheet workflow vs. TO-BE automated governance workflow (Rich Pictures) and 6 application-specific pipeline workflows (`Import`, `Validation`, `KPI`, `Exception Detection`, `Exception Management`, `Reporting`). | [database_management_system.md — Section 3](./database_management_system.md#3-rich-picture-diagrams) & [diagram.md — Section F](./diagram.md#section-f-application-specific-workflow-diagrams) |
| **Architectural Model** | Establishes tier boundaries, security trust zones, protocol contracts, and dependency rules across deployment units. | 3-Tier decoupled web architecture (`React SPA` -> `FastAPI REST API + JWT/RBAC` -> `Supabase PostgreSQL via PgBouncer`) with strict unidirectional backend layer flow (`API -> Services -> Models -> DB`). | [diagram.md — Section E](./diagram.md#section-e-system-architecture-diagrams) & [ARCHITECTURE.md](./ARCHITECTURE.md) |
| **Testing Model** | Connects functional/non-functional specifications to deterministic verification artifacts and coverage boundaries. | Ephemeral per-test PostgreSQL schema isolation (`test_eb_<uuid>`), 17 FastAPI `TestClient` integration tests (`backend/tests/test_api.py`), `tsc --noEmit`, `vite build`, and manual UI QA checklist (`TESTING_DOCUMENTATION.md`). | [TESTING_DOCUMENTATION.md](./TESTING_DOCUMENTATION.md) |

### How These Models Relate
- **Process & Functional Models** drive **Data** and **Architectural** decisions (for instance, the *Zero-ERP Mutation* process constraint mandates an import-staging data model and read-only boundary).
- **Data** and **Architectural Models** constrain **Structural** implementation (SQLAlchemy models + Pydantic schemas + FastAPI dependency injection).
- **Behavioral Models** verify that runtime interactions satisfy **Functional** use cases and respect **Testing** invariants (every state change appends to `system_audit_logs` and enforces RBAC).

---

## 6. Consolidated Software Development Lifecycle (SDLC) Diagram

The seven process diagrams in **Section 2** (`Waterfall`, `Agile Development Cycle`, `Iterative`, `Incremental`, `Spiral`, `V-Model`, `Prototyping`, and `RAD`) alongside the **Recommended Hybrid Model** in **Section 4.3** capture all individual lifecycle paradigms. Below is the complete end-to-end **Software Development Lifecycle (SDLC)** instantiated specifically for this project's verified architecture and engineering workflow.

```mermaid
flowchart LR
    Title["Project Software Development Lifecycle (SDLC) — End-to-End Instantiation"]
    style Title fill:none,stroke:none,font-weight:bold
    S1["1. Planning & Domain Analysis<br/>(6 Spinning Stages, Zero-ERP Rule,<br/>7-Week WBS, PRD/SRS)"] --> S2["2. System & Database Design<br/>(3-Tier Spec, PostgreSQL Schema,<br/>Alembic 0001_initial_migration, REST DTOs)"]
    S2 --> S3["3. Modular Implementation<br/>(10 FastAPI Routers, 13 Services,<br/>React 19 + Tailwind + Chart.js)"]
    S3 --> S4["4. Verification & Hardening<br/>(17 PostgreSQL pytest Cases,<br/>tsc --noEmit, Vite Build, Code Audit)"]
    S4 --> S5["5. Deployment & Provisioning<br/>(Supabase Auth/DB, Render API,<br/>Vercel SPA, alembic upgrade head)"]
    S5 --> S6["6. Governance & Evolution<br/>(Immutable Audit Trail, Scoped Rules,<br/>Frontend MVC Hook Roadmap)"]
    S6 -. "Feedback, Schema Evolution & Bug Fixes" .-> S2
```
*Explanation:* This lifecycle diagram maps each universal SDLC stage directly onto the Euro Bangla IT Spinning platform's actual artifacts—connecting domain requirements (`SRS.md`), the consolidated baseline migration (`0001_initial_migration`), modular implementation, automated QA (`test_api.py`), cloud deployment manifests, and governed post-release evolution.

---

## 7. References

| # | Source Title | Organization / Author | Source URL | Relevant Topic |
| :--- | :--- | :--- | :--- | :--- |
| 1 | *What is SDLC (Software Development Lifecycle)?* | IBM | https://www.ibm.com/think/topics/sdlc | SDLC definitions, phase structure, and waterfall vs. iterative/agile guidance |
| 2 | *IBM Engineering Lifecycle Management (ELM) Documentation* | IBM | https://www.ibm.com/docs/en/elm | Requirements, modeling, verification, and workflow lifecycle traceability |
| 3 | *Unified Modeling Language (UML) Specification v2.5.1* | Object Management Group (OMG) | https://www.omg.org/spec/UML/2.5.1/ | Standard structural and behavioral system modeling taxonomy |
| 4 | *Software Engineering* (10th ed.) — Process & System Models | Ian Sommerville (Pearson) | https://iansommerville.com/software-engineering-book/ | Waterfall, Incremental, Spiral, V-Model, and architectural/system modeling concepts |
| 5 | *A Spiral Model of Software Development and Enhancement* | Barry W. Boehm (IEEE Computer, 1988) | https://ieeexplore.ieee.org/document/59 | Risk-driven four-quadrant spiral lifecycle methodology |
| 6 | *Iterative and Incremental Development: A Brief History* | Craig Larman & Victor R. Basili (IEEE Computer, 2003) | https://ieeexplore.ieee.org/document/1204375 | Foundations of iterative and incremental engineering |
| 7 | *Project Proposal (`PROJECT_PROPOSAL.md`)* | Jugumaya Saha Disha / Euro Bangla IT | [./PROJECT_PROPOSAL.md](./PROJECT_PROPOSAL.md) | 7-week capstone WBS, risk matrix, and spinning domain objectives |
| 8 | *Software Requirements Specification (`SRS.md`) & Testing (`TESTING_DOCUMENTATION.md`)* | Euro Bangla IT — Spinning Division | [./SRS.md](./SRS.md) | Verified `FR-001..FR-020` requirements and `backend/tests/test_api.py` traceability |
