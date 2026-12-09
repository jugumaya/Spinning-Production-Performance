# System Diagrams (`DIAGRAMS.md`)

All architectural diagrams reside inside **`docs/diagrams/`** (18 `.svg` vector renders paired 1:1 with 18 editable Mermaid `.mmd` sources), alongside the editable Draw.io ERD at [`DATABASE_ERD.drawio`](./DATABASE_ERD.drawio).

---

## 1. Architecture, UML & Workflow Diagrams (`docs/diagrams/` — 18 Diagrams)

### Core Architecture & Design Diagrams (01–10)
| # | Diagram Title | Vector File (`.svg`) | Mermaid Source (`.mmd`) | Codebase Scope Verified |
| :---: | :--- | :--- | :--- | :--- |
| 01 | System Context Diagram | [`System_Context.svg`](./diagrams/System_Context.svg) | [`System_Context.mmd`](./diagrams/System_Context.mmd) | Upstream ERP Export (Zero Write-Back), Admin, Production Manager, Supabase Auth/DB |
| 02 | High-Level System Architecture | [`System_Architecture.svg`](./diagrams/System_Architecture.svg) | [`System_Architecture.mmd`](./diagrams/System_Architecture.mmd) | React 19 SPA, FastAPI Routers/Services/Models, Supabase PostgreSQL |
| 03 | Use Case Diagram | [`Use_Case_Diagram.svg`](./diagrams/Use_Case_Diagram.svg) | [`Use_Case_Diagram.mmd`](./diagrams/Use_Case_Diagram.mmd) | Two-Role Actor Capabilities (`admin`, `production_manager`) |
| 04 | Entity Relationship Diagram (ERD) | [`ERD.svg`](./diagrams/ERD.svg) | [`ERD.mmd`](./diagrams/ERD.mmd) | 9 Tables, 163 Columns, Logical Relationships, `downtime_mins`, No IP, No `maintenance_incidents` |
| 05 | Data Flow Diagram (DFD Level 0) | [`DFD_Level_0.svg`](./diagrams/DFD_Level_0.svg) | [`DFD_Level_0.mmd`](./diagrams/DFD_Level_0.mmd) | Context boundaries between External Mill Files/Users and System |
| 06 | Data Flow Diagram (DFD Level 1) | [`DFD_Level_1.svg`](./diagrams/DFD_Level_1.svg) | [`DFD_Level_1.mmd`](./diagrams/DFD_Level_1.mmd) | Auth, Upload Staging, Tier 1/2 Quarantine, KPI Engine, Exceptions, Reports, Audit |
| 07 | Activity Diagram — Data Import & Validation | [`Data_Validation_Workflow.svg`](./diagrams/Data_Validation_Workflow.svg) | [`Data_Validation_Workflow.mmd`](./diagrams/Data_Validation_Workflow.mmd) | Stage `<=20MB`, Tier 1/2 Checks, Edit/Soft Delete, Revalidate, Release to KPI |
| 08 | Sequence Diagram — Upload to KPI & Exception | [`Sequence_Diagram.svg`](./diagrams/Sequence_Diagram.svg) | [`Sequence_Diagram.mmd`](./diagrams/Sequence_Diagram.mmd) | End-to-End Browser -> FastAPI -> Services -> PostgreSQL lifecycle |
| 09 | Authentication & RBAC Flow Diagram | [`Authentication_Flow.svg`](./diagrams/Authentication_Flow.svg) | [`Authentication_Flow.mmd`](./diagrams/Authentication_Flow.mmd) | Supabase JWT (`ES256`/`HS256`), `/api/auth/sync`, Zero Auto-Provisioning, 2-Role Enforcement |
| 10 | Deployment Architecture Diagram | [`Deployment_Diagram.svg`](./diagrams/Deployment_Diagram.svg) | [`Deployment_Diagram.mmd`](./diagrams/Deployment_Diagram.mmd) | Vercel Vite CDN, Render FastAPI + Alembic, Supabase Cloud PostgreSQL + Auth |

### Analytical & Governance Diagrams (11–18)
| # | Diagram Title | Vector File (`.svg`) | Mermaid Source (`.mmd`) | Codebase Scope Verified |
| :---: | :--- | :--- | :--- | :--- |
| 11 | Component Diagram (Frontend & Backend) | [`Component_Diagram.svg`](./diagrams/Component_Diagram.svg) | [`Component_Diagram.mmd`](./diagrams/Component_Diagram.mmd) | `App.tsx` + 21 Components <-> 11 Routers + 14 Services + 9 ORM Models |
| 12 | State Machine — Validation Batch Lifecycle | [`Validation_Batch_State_Machine.svg`](./diagrams/Validation_Batch_State_Machine.svg) | [`Validation_Batch_State_Machine.mmd`](./diagrams/Validation_Batch_State_Machine.mmd) | `uploaded` -> `quarantined` -> `validated` -> `completed` / Active Scope |
| 13 | State Machine — Exception Lifecycle | [`Exception_Lifecycle_State_Machine.svg`](./diagrams/Exception_Lifecycle_State_Machine.svg) | [`Exception_Lifecycle_State_Machine.mmd`](./diagrams/Exception_Lifecycle_State_Machine.mmd) | `New Alert` -> `Under Investigation` -> `Action Taken` -> `Resolved` + Reopen |
| 14 | Threshold Approval Workflow Diagram | [`Threshold_Approval_Workflow.svg`](./diagrams/Threshold_Approval_Workflow.svg) | [`Threshold_Approval_Workflow.mmd`](./diagrams/Threshold_Approval_Workflow.mmd) | Manager Proposal -> Admin Notification -> Approve/Reject -> Exception Recalculation |
| 15 | Report Export & Sanitization Workflow | [`Report_Export_Workflow.svg`](./diagrams/Report_Export_Workflow.svg) | [`Report_Export_Workflow.mmd`](./diagrams/Report_Export_Workflow.mmd) | 10 `report_type` endpoints -> Formula Sanitization -> PDF / XLSX / CSV + Audit |
| 16 | Audit Logging & Immutability Flow | [`Audit_Immutability_Flow.svg`](./diagrams/Audit_Immutability_Flow.svg) | [`Audit_Immutability_Flow.mmd`](./diagrams/Audit_Immutability_Flow.mmd) | Server Attribution, Zero IP Storage, `403 AUDIT_IMMUTABILITY_ENFORCED`, Optional DB Trigger |
| 17 | Frontend Navigation & View Hierarchy | [`Frontend_Navigation_Hierarchy.svg`](./diagrams/Frontend_Navigation_Hierarchy.svg) | [`Frontend_Navigation_Hierarchy.mmd`](./diagrams/Frontend_Navigation_Hierarchy.mmd) | Public Landing -> Login -> 10 `VALID_TABS` Workspace Hierarchy (`AuditTrackerView` + Admin Users) |
| 18 | Exception Detection & Scoring Workflow | [`Exception_Detection_Workflow.svg`](./diagrams/Exception_Detection_Workflow.svg) | [`Exception_Detection_Workflow.mmd`](./diagrams/Exception_Detection_Workflow.mmd) | Valid Row -> Scoped Rule Precedence -> `PRF`/`WST`/`DWN` Scoring -> Alerts |

---

## 2. Source & Editable Diagram Standards

- Editable Draw.io ERD source resides at [`DATABASE_ERD.drawio`](./DATABASE_ERD.drawio) alongside [`DATABASE_ERD.md`](./DATABASE_ERD.md).
- Every `.mmd` file uses standard Mermaid v10+ syntax (`flowchart`, `sequenceDiagram`, `erDiagram`, `stateDiagram-v2`).
