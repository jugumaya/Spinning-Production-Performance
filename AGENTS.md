# AGENTS.md

Repository instruction manual for AI coding agents working on **EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System**.  
Follows the open `AGENTS.md` convention (stewarded under the Agentic AI Foundation) as a concise, executable engineering specification.

---

## 1. Project Purpose & Architectural Boundaries

- **Domain:** Downstream industrial cotton ring-spinning production monitoring, Two-Tier spreadsheet validation (`Tier 1` structural + `Tier 2` mass balance), Quarantine Remediation Lab, Pandas/NumPy ratio-of-sums KPI computation, configurable threshold/exception governance, multi-format reports (`PDF`/`XLSX`/`CSV`), and immutable audit logging.
- **Zero-ERP Mutation Guarantee:** Never implement write-back logic to external mill ERP databases. All imports start from finalized `.csv`, `.xls`, or `.xlsx` exports staged via `POST /api/upload-file/stage` -> `POST /api/upload`.
- **Forbidden Technologies (Do Not Reintroduce):**
  - **Exclusive Database Standard:** **Supabase PostgreSQL 15+** via `postgresql+psycopg://` is the sole supported database (`backend/app/core/config.py` enforces PostgreSQL URIs).
  - **No Node.js/Express Gateway:** Never create `server.ts` or mount Express inside `vite.config.ts`. Frontend communicates directly with FastAPI (`VITE_API_BASE_URL`).
  - **No `maintenance_incidents` Table:** Permanently dropped; machine stoppage minutes live in `production_records.downtime_mins`.

---

## 2. Repository Map

- `frontend/src/` — React 19 + TypeScript 7 + Vite 8 + Tailwind CSS v4 SPA (`App.tsx` shell with 10 `VALID_TABS`, `components/`, `types/`, `utils/api.ts`, `utils/supabaseClient.ts`).
- `backend/app/api/` — 11 thin FastAPI routers (**57 route decorators**). Never place SQL queries or KPI math inside routers.
- `backend/app/services/` — 14 domain/computational services (`kpi_service.py`, `validation_service.py`, `data_import_service.py`, `validation_workflow_service.py`, `report_service.py`, `user_service.py`, etc.).
- `backend/app/models/` — 8 SQLAlchemy 2.x ORM model modules mapping 1:1 to **9 PostgreSQL tables (163 columns, 13 indexes)**.
- `backend/app/schemas/` — 5 domain Pydantic v2 schema modules (`exception.py`, `production.py`, `threshold.py`, `user.py`, `validation.py`).
- `backend/app/utils/` — Centralized helpers (`constants.py`, `dataset_scope.py`, `date_range.py`, `datetime_utils.py`, `erp_headers.py`, `spreadsheet_parser.py`, `upload_storage.py`).
- `backend/tests/` — `test_api.py` (18 PostgreSQL/FastAPI integration tests).
- `alembic/` — Single consolidated initial migration (`alembic/versions/0001_initial_migration.py`, `down_revision = None`). Keep `backend/requirements.txt` out of `alembic/versions/`.
- `database/` — `supabase_schema.sql` and `seed_data.sql`.
- `docs/` — Sole centralized documentation folder containing canonical Markdown specifications (`docs/*.md`), Draw.io ERD (`DATABASE_ERD.drawio`), diagrams (`docs/diagrams/`), and academic reports (`docs/academic-report/`).

---

## 3. Environment Setup & Verification Commands

See [`COMMANDS.md`](./COMMANDS.md) for step-by-step PowerShell/Bash installation and Supabase instructions. Core verification commands:

```bash
# Frontend static type-check & production build
npm run lint          # runs tsc --noEmit
npm run build         # builds Vite bundle into dist/

# Backend syntax check (offline)
python3 -m compileall -q backend alembic

# Backend full PostgreSQL/FastAPI integration suite (requires live TEST_DATABASE_URL or DATABASE_URL)
pytest backend/tests/test_api.py -v

# Single-head Alembic integrity check
alembic heads         # must output single head: 0001_initial_migration (head)
```

---

## 4. Coding, Security & Architecture Rules

1. **Authentication & Database-Backed Two-Role RBAC (`backend/app/core/`):**
   - Authenticate via Supabase Auth (`@supabase/supabase-js`) on the frontend and validate Bearer JWTs (`ES256`/`RS256` JWKS or `HS256`) in `security.py`.
   - Enforce permissions exclusively via `dependencies.py` (`get_current_user`, `require_admin`, `require_production_manager_or_admin`, `require_audit_reader`) reading PostgreSQL `users.role` strictly restricted to `'admin'` and `'production_manager'`.
   - Strictly **no auto-provisioning** and **no demo/pre-seeded users**: unrecognized or inactive Supabase Auth accounts receive HTTP `403`, and only Admins can manually authorize/manage users via `/api/users`. Never derive privileges from client payloads or `user_metadata`.
2. **Database & Alembic Governance:**
   - Keep **0 DDL `FOREIGN KEY` constraints**, `chk_users_role_allowed` (`CHECK (role IN ('admin', 'production_manager'))`), all **9 tables**, **163 columns**, and **13 indexes** aligned across `backend/app/models/*.py`, `alembic/versions/`, and `database/supabase_schema.sql`.
   - Connect through Supabase Pooler safely (`sslmode=require`, `prepare_threshold=None` in `supabase_client.py`). Never introduce direct browser-to-PostgreSQL (`supabase.from(...)`) queries unless PostgreSQL RLS policies are enabled.
   - Maintain a **single initial migration** (`0001_initial_migration.py`, `down_revision = None`). Never run `alembic downgrade base` against shared/live databases.
3. **Zero IP Address Tracking Policy:**
   - Do not collect, store, serialize, export, or display client IP addresses anywhere in PostgreSQL (`system_audit_logs`), FastAPI routers/services, exports, or React components.
4. **Audit Immutability & Export Safety:**
   - Preserve HTTP `403 AUDIT_IMMUTABILITY_ENFORCED` on `PUT`/`PATCH`/`DELETE /api/audit-events/{id}`.
   - Run all CSV/XLSX cell outputs through `sanitize_spreadsheet_cell()` and download filenames through `sanitize_download_filename()`. Keep PDF exports dependency-free via `_BlueWhitePdfDocument` (`%PDF-1.4`).
5. **UI, Environment Variables & Secrets:**
   - Preserve existing frontend layout, Tailwind CSS v4 tokens, and print styles (`frontend/src/index.css`).
   - Keep `DATABASE_URL`, `DB_PASSWORD`, `SUPABASE_JWT_SECRET`, and any `service_role` secret strictly out of Git (`.env` ignored) and out of `VITE_*` variables.
   - Do not introduce demo seed flags, demo user accounts, or demo login shortcuts.
6. **Documentation Sync Rule:**
   - Whenever adding routes, altering ORM columns, or changing RBAC/validation behavior, keep documentation strictly centralized under `docs/` and update [`docs/API_REFERENCE.md`](./docs/API_REFERENCE.md), [`docs/DATA_DICTIONARY.md`](./docs/DATA_DICTIONARY.md), [`docs/DATABASE_ERD.md`](./docs/DATABASE_ERD.md), [`docs/SECURITY_AND_ACCESS_CONTROL.md`](./docs/SECURITY_AND_ACCESS_CONTROL.md), [`docs/README.md`](./docs/README.md), and [`COMMANDS.md`](./COMMANDS.md) in the same change.
7. **Verification Before Reporting Completion:**
   - Run `npm run lint` and `python3 -m compileall -q backend alembic` after code edits; run `pytest backend/tests/test_api.py -v` whenever a PostgreSQL target is configured, and explicitly report any checks skipped for lack of DB credentials in the sandbox.

---

## 5. Authoritative Standard References

- **AGENTS.md Open Specification** — [`https://agents.md`](https://agents.md) & [`https://github.com/agentsmd/agents.md`](https://github.com/agentsmd/agents.md) *(accessed 2026-12-06)*: Minimal, executable Markdown guidance for coding agents without duplicating compiler/linter rules.
- **GitHub Copilot Custom Instructions & Agent Support** — [`https://github.com/copilot/agents`](https://github.com/copilot/agents) *(accessed 2026-12-06)*: Repository-wide `AGENTS.md` auto-discovery alongside path-specific custom instructions.
- **OpenAI Codex `AGENTS.md` Hierarchical Discovery** — Referenced via official [`https://agents.md`](https://agents.md) Codex adoption notes *(accessed 2026-12-06)*: Automatic root-to-working-directory instruction loading prioritizing concrete commands and strict architectural guardrails.
