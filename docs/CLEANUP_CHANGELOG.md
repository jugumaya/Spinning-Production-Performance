# Repository Cleanup Changelog (`CLEANUP_CHANGELOG.md`)

**Project:** Spinning Production Performance Monitoring, Analysis and Exception Detection System (Euro Bangla IT – Spinning Division)  
**Scope:** Removal of obsolete, superseded, and duplicate markdown documentation files, stale Python bytecode caches, and broken documentation cross-references.

---

## 1. Deleted Obsolete & Duplicate Documentation Files (12 Files)

The following files were removed because they referenced superseded pre-refactor filenames (`production.py`, `spinning_models.py`, `spinning_schemas.py`, `reporting_service.py`, or legacy SQLite prototypes) or duplicated canonical documentation consolidated at the repository root:

| Deleted File | Reason for Removal | Canonical Replacement |
| :--- | :--- | :--- |
| `FILE_STRUCTURE.md` | Outdated root directory map referencing legacy module names | [`FILE_STRUCTURE_DOCUMENTATION.md`](./FILE_STRUCTURE_DOCUMENTATION.md) |
| `docs/API.md` | Duplicate quick-reference API stub referencing pre-refactor routers | [`API_DOCUMENTATION.md`](./API_DOCUMENTATION.md) |
| `docs/API_DOCUMENTATION.md` | Superseded API reference listing old 9-router layout | [`API_DOCUMENTATION.md`](./API_DOCUMENTATION.md) |
| `docs/DATABASE.md` | Duplicate quick-reference schema summary | [`DATABASE_TECHNICAL_DOCUMENTATION.md`](./DATABASE_TECHNICAL_DOCUMENTATION.md) |
| `docs/DATABASE_DOCUMENTATION.md` | Superseded database documentation consolidated into root technical doc | [`DATABASE_TECHNICAL_DOCUMENTATION.md`](./DATABASE_TECHNICAL_DOCUMENTATION.md) |
| `docs/CODE_DOCUMENTATION.md` | Referenced pre-refactor flat backend files (`production.py`, `spinning_models.py`) | [`FILE_STRUCTURE_DOCUMENTATION.md`](./FILE_STRUCTURE_DOCUMENTATION.md) & inline source docstrings |
| `docs/backend.md` | Pre-refactor backend notes superseded by modular layer structure | [`FILE_STRUCTURE_DOCUMENTATION.md`](./FILE_STRUCTURE_DOCUMENTATION.md) |
| `docs/PLAN.md` | Early milestone planning notes superseded by completed delivery audit | [`PROJECT_CODE_AUDIT.md`](./PROJECT_CODE_AUDIT.md) |
| `docs/SETUP.md` | Redundant setup checklist duplicating `COMMANDS.md` and `docs/INSTALLATION_GUIDE.md` | [`COMMANDS.md`](./COMMANDS.md) & [`docs/INSTALLATION_GUIDE.md`](./docs/INSTALLATION_GUIDE.md) |
| `docs/TESTING.md` | Duplicate testing stub duplicating `docs/TESTING_DOCUMENTATION.md` | [`docs/TESTING_DOCUMENTATION.md`](./docs/TESTING_DOCUMENTATION.md) |
| `docs/AGENT.md` | Obsolete meta-note file not required in project deliverables | [`PROJECT_CODE_AUDIT.md`](./PROJECT_CODE_AUDIT.md) |
| `docs/MCP.md` | Obsolete meta-note file not required in project deliverables | [`PROJECT_CODE_AUDIT.md`](./PROJECT_CODE_AUDIT.md) |

---

## 2. Removed Build & Bytecode Cache Artifacts

- Removed stale `__pycache__/` directories under `backend/`, `alembic/`, and subdirectories that still contained orphaned `.pyc` bytecode compiled from previously removed modules (`spinning_models`, `spinning_schemas`, `reporting_service`).

---

## 3. Preserved Documentation & Assets

- **Retained Root Guides:** `README.md`, `COMMANDS.md`, `MVC.md`, `frontend.md`, `question.md`.
- **Retained `docs/` Guides (17 files):** `ARCHITECTURE.md`, `AUTHORIZATION_SECURITY.md`, `DEBUGGING.md`, `DEPLOYMENT_GUIDE.md`, `DESIGN.md`, `FEATURES.md`, `INSTALLATION_GUIDE.md`, `INTEGRATION.md`, `PRD.md`, `PRESENTATION.md`, `PROJECT_PROPOSAL.md`, `README.md`, `SRS.md`, `SUPABASE.md`, `TECH_STACK_AND_SYSTEM_WORKFLOW.md`, `TESTING_DOCUMENTATION.md`, `VS_CODE.md`.
- **Updated Documentation Cross-References:** Fixed relative links across `README.md`, `docs/README.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`, `docs/INSTALLATION_GUIDE.md`, `docs/INTEGRATION.md`, `docs/PRESENTATION.md`, `docs/PROJECT_PROPOSAL.md`, `docs/SRS.md`, and `docs/TECH_STACK_AND_SYSTEM_WORKFLOW.md` so zero broken markdown links remain.
- **Preserved Static & Sample Assets:**
  - `frontend/src/assets/images/` (`avatar_supervisor_1793045552534.jpg`, `cotton_yarn_cones_1793045552437.jpg`, `spinning_mill_facility_1793045552260.jpg` — all actively imported in UI views).
  - `public/EuroBangla_Clean_Production_Benchmark.csv`, `public/EuroBangla_Validation_Test_Sample.csv`, `public/assets/eurobangla-logo.png`, and `public/assets/aistudio/` attachments.
