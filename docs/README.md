# Documentation Hub (`docs/`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Organization:** EuroBangla IT — Spinning Division  
**Single Source of Truth:** Verified directly against `/frontend/src/`, `/backend/app/`, `/alembic/versions/0001_initial_migration.py`, `/database/supabase_schema.sql`, and `/backend/tests/test_api.py`.

All project documentation is centralized strictly inside **`docs/`** (Markdown guides at `docs/*.md`, architecture diagrams in [`docs/diagrams/`](./diagrams/), and compiled academic/defense PDF & LaTeX deliverables in [`docs/academic-report/`](./academic-report/)).

---

## 1. Root Guides

| Document | Description |
| :--- | :--- |
| [`README.md`](../README.md) | Repository overview, core architecture summary, key capabilities, and quick verification commands |
| [`COMMANDS.md`](../COMMANDS.md) | Step-by-step PowerShell/Bash installation, Supabase setup, Alembic `0001` runbook, and verification commands |
| [`AGENTS.md`](../AGENTS.md) | Repository architectural boundaries, coding standards, and verification instructions |

---

## 2. Project Fundamentals & Requirements

| Document | Scope Covered |
| :--- | :--- |
| [`PROJECT_OVERVIEW.md`](./PROJECT_OVERVIEW.md) | Project Overview, Problem Statement, Objectives, Scope, Existing vs. Proposed System, Implementation Status Matrix, Zero-ERP Mutation Guarantee, and Stakeholders |
| [`SRS.md`](./SRS.md) | Software Requirements Specification (`FR-01`–`FR-15`, `NFR-01`–`NFR-05`), User/Hardware/Software Requirements, Two-Role Permissions Matrix, Use Cases (`UC-01`–`UC-09`), Feasibility, and System Constraints |

---

## 3. Architecture & Technical Implementation

| Document | Scope Covered |
| :--- | :--- |
| [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md) | Three-Tier System Architecture, SDD Design Rationale, Component Relationships, Complete File & Folder Structure, Startup Lifecycle, and Deployment Topology |
| [`SYSTEM_WORKFLOW.md`](./SYSTEM_WORKFLOW.md) | End-to-End Operational & Technical Workflows A–F (Auth/RBAC, Staging, Quarantine Remediation, KPIs/Exceptions, Reports, Audit) |
| [`FRONTEND_IMPLEMENTATION.md`](./FRONTEND_IMPLEMENTATION.md) | React 19 + TypeScript 7 + Vite 8 + Tailwind CSS v4 Implementation (`App.tsx`, 10 `VALID_TABS`, 21 components, and 7 utilities) |
| [`BACKEND_IMPLEMENTATION.md`](./BACKEND_IMPLEMENTATION.md) | Python FastAPI 4-Layer Implementation (11 routers / 57 endpoints, 14 domain services, 8 ORM model modules, 5 Pydantic schema modules, 7 utilities) |
| [`API_REFERENCE.md`](./API_REFERENCE.md) | Complete REST API Endpoint Reference (57 handlers across 11 routers), Authentication Headers, Query/Body Contracts, and HTTP Status Taxonomy |
| [`DATABASE_ERD.md`](./DATABASE_ERD.md) | Supabase PostgreSQL 15+ Architecture, Mermaid `erDiagram`, Logical Relationships (`0` DDL FKs), 13 Indexes, PgBouncer Safety, No-RLS Boundary, and Single Alembic `0001_initial_migration` Governance |
| [`DATABASE_ERD.drawio`](./DATABASE_ERD.drawio) | Editable Draw.io (`mxGraph` XML) Entity-Relationship Diagram |
| [`DATA_DICTIONARY.md`](./DATA_DICTIONARY.md) | Authoritative Table-by-Table Column Specification across all 9 Tables and 163 Columns |
| [`SECURITY_AND_ACCESS_CONTROL.md`](./SECURITY_AND_ACCESS_CONTROL.md) | Supabase Auth JWT/JWKS/HS256 Verification, Strict Two-Role PostgreSQL RBAC (`admin`, `production_manager`), Zero Auto-Provisioning, Zero IP Tracking, Audit Immutability (`403`), and Formula-Safe Exports |

---

## 4. Business Logic, Quality Assurance & Operations

| Document | Scope Covered |
| :--- | :--- |
| [`BUSINESS_LOGIC_AND_VALIDATION.md`](./BUSINESS_LOGIC_AND_VALIDATION.md) | Data Import Staging & Alias Mapping, Two-Tier Data Validation & Quarantine Lab, Vectorized Ratio-of-Sums KPI Formulas, Production & Machine Analysis (`16` machines, `downtime_mins`), Thresholds & Exception Detection, Audit Tracking, and Reports & Exports |
| [`CODE_ANALYSIS.md`](./CODE_ANALYSIS.md) | Codebase Inventory, Static Type/Syntax & Unused-Symbol Audit (`0` dead imports/code), and Inline Documentation Standards |
| [`TESTING_AND_QA.md`](./TESTING_AND_QA.md) | Testing Strategy, Static Check Results (`PASSED`), 18 PostgreSQL Integration Test Cases (`test_api.py`, execution boundaries), Error Handling, Requirements Traceability Matrix, and Known Limitations |
| [`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md) | Prerequisites, Local Installation, Environment Variables (`.env.example`), Vercel Frontend Deployment, Render Backend Deployment, Supabase PostgreSQL & Alembic Setup, and Troubleshooting |
| [`USER_MANUAL.md`](./USER_MANUAL.md) | Step-by-Step Operational Guide for Plant Administrators and Production Managers with Sample Datasets |

---

## 5. System Diagrams & Academic Deliverables

| Document / Folder | Scope Covered |
| :--- | :--- |
| [`DIAGRAMS.md`](./DIAGRAMS.md) | Master Index of all 18 System/UML Diagrams ([`docs/diagrams/`](./diagrams/)) |
| [`FINAL_ACADEMIC_REPORT.md`](./FINAL_ACADEMIC_REPORT.md) | Complete Final Academic & Internship Defense Report including References and Appendices |
| [`DEFENSE_PRESENTATION.md`](./DEFENSE_PRESENTATION.md) | Complete 23-Slide Academic Defense Presentation Deck with Speaker Notes |
| [`docs/diagrams/`](./diagrams/) | 18 Mermaid (`.mmd`) definitions + 18 vector `.svg` architecture, ERD, DFD, state-machine, and workflow diagrams |
| [`docs/academic-report/`](./academic-report/) | Compiled LaTeX source (`FINAL_ACADEMIC_REPORT.tex`) and PDF artifacts (`FINAL_ACADEMIC_REPORT.pdf`, `EuroBangla_Defense_Presentation.pdf`, `Internship_Final_Report.pdf`) |
