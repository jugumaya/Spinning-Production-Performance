# System & Cloud Integration Architecture (`INTEGRATION.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System

---

## 1. Overview of Verified Integrations

The platform connects four verified layers without any intermediate Node.js/Express gateway:

| Integration Point | Direction | Protocol / Library | Authoritative Source Files |
| :--- | :--- | :--- | :--- |
| **ERP Production Exports -> Ingestion Pipeline** | Inbound (File Upload) | Multipart HTTP (`CSV`, `.xls`, `.xlsx` via `Pandas`, `OpenPyXL`, `xlrd`; max `20 MB`) | `DataImportView.tsx`, `data_import.py`, `data_import_service.py`, `validation_service.py` |
| **React SPA <-> FastAPI REST API** | Bidirectional JSON + Binary Streams | HTTPS REST + `Authorization: Bearer <JWT>` (`apiFetch`) | `frontend/src/utils/api.ts`, `backend/app/main.py` |
| **React SPA & FastAPI <-> Supabase Auth** | Auth & Cryptographic Verification | `@supabase/supabase-js` + JWKS (`ES256`/`RS256`) / `HS256` | `supabaseClient.ts`, `security.py`, `dependencies.py` |
| **FastAPI <-> Supabase PostgreSQL 15+** | Relational Persistence | `SQLAlchemy 2.x` + `Psycopg 3` (`postgresql+psycopg://`, `sslmode=require`, `prepare_threshold=None`) | `config.py`, `supabase_client.py`, `alembic/env.py` |
| **Vercel & Render Deployment Hosting** | Cloud Runtime | `vercel.json` (SPA build + fallback) & `render.yaml` (`uvicorn` Python `3.11.9`) | `vercel.json`, `render.yaml` |

---

## 2. End-to-End Integration Flow

```mermaid
flowchart LR
    ERP["External ERP Export<br/>(.csv / .xls / .xlsx)"] -->|"Zero-ERP Mutation Upload"| STAGE["POST /api/upload-file/stage<br/>database/uploads/ Raw Disk Save"]
    STAGE -->|"Explicit Commit"| VAL["validation_service.py<br/>Tier 1 & Tier 2 Gate"]
    SPA["React 19 + Vite SPA<br/>(Vercel / :3000)"] <-->|"Supabase Login & Recovery"| AUTH["Supabase Auth<br/>(JWKS ES256/RS256)"]
    SPA <-->|"Bearer JWT + JSON/Blob (apiFetch)"| API["FastAPI Backend<br/>(Render / :8000)"]
    AUTH -.->|"JWKS Public Key Verification"| API
    VAL --> API
    API <-->|"SQLAlchemy 2.x + Psycopg 3<br/>sslmode=require, prepare_threshold=None"| PG["Supabase PostgreSQL 15+<br/>(9 Active ORM Tables · Alembic 0001_initial_migration)"]
```

---

## 3. ERP Column Alias Normalization (`HEADER_ALIAS_MAP`)

`backend/app/services/validation_service.py` accepts flexible ERP column exports by normalizing case/punctuation variants into **8 mandatory** and **4 optional** canonical fields before running Two-Tier validation:
- **Required (8):** `production_order_id`, `log_date`, `stage_name`, `machine_id`, `shift_name`, `output_qty_kg`, `target_qty_kg`, `input_qty_kg`
- **Optional (4):** `downtime_mins`, `batch_no`, `operator_name`, `yarn_count`

For full API payloads see [API_DOCUMENTATION.md](../API_DOCUMENTATION.md); for Supabase Auth/PostgreSQL details see [SUPABASE.md](./SUPABASE.md); for cloud deployment setup see [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md).
