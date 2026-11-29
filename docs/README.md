# Documentation Hub (`docs/README.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Architecture Summary:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 | Python 3.11+ FastAPI (`v2.2.0`) | SQLAlchemy 2.x + Alembic (`0001_initial_migration`) + Psycopg 3 | Supabase Auth & Supabase PostgreSQL 15+

Canonical audit, structure, database, API, and cleanup documents live at the repository root alongside detailed architecture, academic, and operations guides in `docs/`.

---

## Root Technical & Audit Deliverables

| File | Scope |
| :--- | :--- |
| [../PROJECT_CODE_AUDIT.md](../PROJECT_CODE_AUDIT.md) | Complete code-level audit report: bugs/hooks fixed, security hardening, schema parity, and observed verification checks |
| [../FILE_STRUCTURE_DOCUMENTATION.md](../FILE_STRUCTURE_DOCUMENTATION.md) | Complete current repository tree with layer-by-layer and MVC responsibilities |
| [../DATABASE_TECHNICAL_DOCUMENTATION.md](../DATABASE_TECHNICAL_DOCUMENTATION.md) | Authoritative 10-table / 181-column / 14-index PostgreSQL schema, Alembic `0001_initial_migration`, triggers, and Supabase Auth UUID sync |
| [../API_DOCUMENTATION.md](../API_DOCUMENTATION.md) | Complete REST API endpoint catalog across all 11 FastAPI routers and 51 route handlers |
| [../CLEANUP_CHANGELOG.md](../CLEANUP_CHANGELOG.md) | Log of obsolete/duplicate markdown files and stale artifacts deleted during project cleanup |
| [../CODE_CLEANUP_CHANGELOG.md](../CODE_CLEANUP_CHANGELOG.md) | File-by-file log of dead code, unused imports/props, duplicate helpers, and bug/security fixes |
| [../walkthrough.md](../walkthrough.md) | End-to-end engineering walkthrough, Security Summary, and verification PoC record |
| [../README.md](../README.md) | Main project overview, setup summary, and quick start |
| [../COMMANDS.md](../COMMANDS.md) | Local development, Alembic migration, build, and test command reference |
| [../MVC.md](../MVC.md) | Mapping of existing FastAPI + React codebase layers to MVC architecture |
| [../frontend.md](../frontend.md) | Frontend React SPA architecture and page-by-page component breakdown |
| [../question.md](../question.md) | Assessment viva questions and technical answers |

---

## Detailed Guides in `docs/`

### Core Architecture, Code & Design
| File | Scope |
| :--- | :--- |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 3-tier system architecture, authentication & ingestion Mermaid flows, and implemented vs. roadmap boundaries |
| [WEBSITE_DOCUMENTATION.md](./WEBSITE_DOCUMENTATION.md) | Frontend SPA shell (`App.tsx`), canonical tabs, UI components, RBAC gates, charts, and client exports |
| [DESIGN.md](./DESIGN.md) | 4-part software design specification across UI, FastAPI backend, PostgreSQL schema, and end-to-end integration |
| [TECH_STACK_AND_SYSTEM_WORKFLOW.md](./TECH_STACK_AND_SYSTEM_WORKFLOW.md) | Verified package/version inventory and system workflow diagrams |
| [model.md](./model.md) | SDLC paradigms (8 models), comparison, hybrid recommended model, and 7 software engineering system models |
| [database_management_system.md](./database_management_system.md) | AS-IS/TO-BE Rich Pictures, 3-level DB design, ERD, relational schema, normalization, 181-column data dictionary, and DB security |
| [diagram.md](./diagram.md) | Complete WBS, Gantt/CPM, DFDs (Level 0–2), UML structural & behavioral diagrams, architecture, and workflow diagrams |

### Requirements, Product & Academic Evaluation
| File | Scope |
| :--- | :--- |
| [SRS.md](./SRS.md) | ISO/IEC/IEEE 29148:2018 Software Requirements Specification (`FR-001..FR-020`, `NFR-001..NFR-012`, traceability) |
| [PRD.md](./PRD.md) | Product Requirements Document: personas, industrial pain points, scope, KPI definitions, and explicit non-goals |
| [FEATURES.md](./FEATURES.md) | End-to-end operational feature catalog across all UI views and backend routers |
| [PROJECT_PROPOSAL.md](./PROJECT_PROPOSAL.md) | Preserved academic capstone proposal (`Jugumaya Saha Disha`, IUB) with architecture synchronization notes |
| [PRESENTATION.md](./PRESENTATION.md) | Faculty presentation script, live demo walkthrough targets, and Q&A bank |

### Integrations, Setup, Security, Testing & Operations
| File | Scope |
| :--- | :--- |
| [SUPABASE.md](./SUPABASE.md) | Supabase Auth JWT/JWKS flow, PgBouncer pooler config, DB RBAC, RLS boundary, and SQL Editor queries |
| [INTEGRATION.md](./INTEGRATION.md) | External & internal integration points (ERP CSV/XLS/XLSX, Supabase Auth/PostgreSQL, Render, Vercel) |
| [INSTALLATION_GUIDE.md](./INSTALLATION_GUIDE.md) | Step-by-step local installation guide for Windows PowerShell and macOS/Linux Bash |
| [VS_CODE.md](./VS_CODE.md) | Windows VS Code two-terminal launch guide, `.venv` setup, Tailwind CSS `files.associations`, and troubleshooting |
| [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md) | Production deployment guide for Vercel (`vercel.json`), Render (`render.yaml`), and Supabase |
| [AUTHORIZATION_SECURITY.md](./AUTHORIZATION_SECURITY.md) | Cryptographic JWT verification, DB RBAC matrix, audit log immutability, and environment hygiene |
| [TESTING_DOCUMENTATION.md](./TESTING_DOCUMENTATION.md) | Automated `pytest` integration suite (`test_api.py`), manual UI QA checklist, and test coverage notes |
| [DEBUGGING.md](./DEBUGGING.md) | Diagnostic playbook for FastAPI startup, PgBouncer, Auth `401/403`, quarantined uploads, and Vite CSS errors |
| [README.md](./README.md) | This centralized documentation navigation index |
