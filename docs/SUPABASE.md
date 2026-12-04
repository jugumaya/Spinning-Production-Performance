# Supabase Auth & PostgreSQL Integration Guide (`SUPABASE.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Official Documentation:** https://supabase.com/docs · https://www.postgresql.org/docs/ · https://www.psycopg.org/psycopg3/docs/

---

## 1. Clear Separation of Responsibilities

This platform uses **two distinct Supabase services** with strict security boundaries:

| Supabase Capability | How It Is Used in This Project | Authoritative Source Files |
| :--- | :--- | :--- |
| **Supabase Auth** | Issues signed JWTs for email/password login (`signInWithPassword`), manages session persistence (`Remember Me`), and handles password recovery emails (`resetPasswordForEmail` / `updateUser`). | `frontend/src/utils/supabaseClient.ts`, `frontend/src/components/LoginPage.tsx`, `backend/app/core/security.py` |
| **Supabase PostgreSQL 15+** | Hosts all **9 application tables** (`164` columns, `13` analytical indexes) accessed exclusively from FastAPI via **SQLAlchemy 2.x + Psycopg 3**. | `backend/app/database/supabase_client.py`, `backend/app/models/*.py`, `alembic/versions/` |
| **FastAPI DB RBAC** | Maps verified JWT `sub`/`email` to PostgreSQL `users` (`admin`, `production_manager`, `operator`), ignores JWT `app_metadata`, and enforces endpoint permissions. | `backend/app/core/dependencies.py` |
| **PostgreSQL RLS (Row Level Security)** | **NOT ENABLED.** Neither Alembic migrations nor `database/supabase_schema.sql` enables RLS because all database queries execute server-side through FastAPI rather than direct browser PostgREST calls. | Verified across `alembic/versions/` and `database/supabase_schema.sql` |

> **Critical Security Rule:** Never expose your Supabase **`service_role`** key or PostgreSQL password in `VITE_*` frontend variables, Markdown docs, or Git commits. The browser only uses the public `VITE_SUPABASE_ANON_KEY`, and FastAPI rejects tokens whose JWT `role` claim is `"anon"`.

---

## 2. Database Connection Architecture (`config.py` & `supabase_client.py`)

`backend/app/core/config.py` (`normalize_database_url`) and `backend/app/database/supabase_client.py` (`build_postgres_engine`) enforce the following PostgreSQL safeguards:
1. **Strict SQLite Rejection:** Any `sqlite://` URL raises `ValueError("SQLite is not supported. Configure a Supabase PostgreSQL DATABASE_URL.")`.
2. **Automatic Driver Normalization:** Converts `postgres://`, `postgresql://`, or libpq key-value DSN strings (`host=... port=...`) into `postgresql+psycopg://...` (Psycopg 3).
3. **Pooler Username Sanitization:** Strips accidental `,hostname` suffixes copied from Supabase Dashboard connection snippets.
4. **Enforced SSL:** Automatically appends `?sslmode=require` for all non-local hosts (`localhost` / `127.0.0.1` / `::1` excluded).
5. **PgBouncer Prepared Statement Fix:** When `pooler.supabase.com` is detected (`IS_SUPABASE_POOLER`) or `DB_DISABLE_PREPARED_STATEMENTS=true`, SQLAlchemy passes `connect_args={"prepare_threshold": None}` with `pool_pre_ping=True`, `pool_recycle=300`, `pool_size=5`, and `max_overflow=10`.

### Recommended `.env` Connection Formats
```env
# Supabase Transaction / Session Pooler (Recommended for Render / IPv4 environments)
DATABASE_URL="postgresql+psycopg://postgres.<your-project-ref>:[YOUR-SUPABASE-DB-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require"

# Corresponding Supabase Auth Settings
SUPABASE_URL="https://<your-project-ref>.supabase.co"
SUPABASE_JWT_SECRET=""
SUPABASE_JWT_AUDIENCE="authenticated"
```

---

## 3. JWT Verification & RBAC Synchronization Flow

```mermaid
sequenceDiagram
    participant Browser as React SPA (supabaseClient.ts)
    participant SupaAuth as Supabase Auth (/auth/v1)
    participant FastAPI as FastAPI security.py + dependencies.py
    participant PG as Supabase PostgreSQL (users)

    Browser->>SupaAuth: signInWithPassword(email, password)
    SupaAuth-->>Browser: Access JWT (ES256/RS256/HS256) + Refresh Token
    Browser->>FastAPI: Request + Authorization: Bearer <JWT>
    FastAPI->>FastAPI: Read header alg/kid -> Verify via JWKS (300s cache) or HS256 secret
    FastAPI->>FastAPI: Reject if role != "authenticated" (blocks anon key)
    FastAPI->>PG: SELECT * FROM users WHERE supabase_user_id = sub OR lower(email) = email
    alt Pre-seeded email missing supabase_user_id
        FastAPI->>PG: UPDATE users SET supabase_user_id = sub
    else Brand-new authenticated Supabase email
        FastAPI->>PG: INSERT INTO users (..., role='operator', is_active=true)
    end
    FastAPI->>FastAPI: Enforce DB role ('admin' | 'production_manager' | 'operator')
```

### Seeded Profile Baseline (`backend/app/services/bootstrap_service.py` & `database/seed_data.sql`)
On first startup (`init_database_defaults()` in `bootstrap_service.py`), if `users` is empty, FastAPI inserts:
- `USR-QA-01` (`production_manager`)
- `USR-GM-02` (`admin`)
- `USR-SUP-03` (`production_manager`)
- `USR-OP-04` (`operator`)
- `USR-DEMO-DISHA` (`production_manager`, seeded in `bootstrap_service.py` when `users` is empty)

*(Create matching email users inside **Supabase Dashboard -> Authentication -> Users** so login succeeds and automatically binds `supabase_user_id`. New unknown Supabase emails always default to least-privilege `operator` until elevated directly in `users`.)*

---

## 4. Schema Provisioning: Alembic vs. `database/supabase_schema.sql` & `database/seed_data.sql`

- **Authoritative Runtime Path (Fresh Databases):** Run `alembic upgrade head` from the repository root. This executes `0001_initial_migration` -> `0002_reconcile_roles` -> `0003_drop_maintenance_table` and stamps `alembic_version`.
- **Safe Baselining (Existing Initialized Supabase Databases):** If your Supabase database already holds the legacy schema from the prior 5-file chain, do **not** drop or recreate active tables—run `alembic stamp 0001_initial_migration` and then `alembic upgrade head` to preserve all production rows, users, and configurations while running `0002_reconcile_roles` and `0003_drop_maintenance_table`.
- **Reference DDL & Baseline Seed Snapshots:** `database/supabase_schema.sql` (`v2.5.0` clean DDL) defines the 9 active application tables (`164` columns, `13` analytical indexes) aligned 1:1 with `backend/app/models/*.py` and Alembic head `0003_drop_maintenance_table`, and `database/seed_data.sql` holds idempotent baseline configuration/RBAC seed `INSERT`s separately from schema DDL.
- **Optional Audit Immutability Trigger:** `database/supabase_schema.sql` also defines `prevent_audit_log_mutation()` and trigger `trg_prevent_mutation_system_audit_logs` (`BEFORE UPDATE OR DELETE ON system_audit_logs`). Alembic does **not** install this trigger automatically; you may apply that block in Supabase SQL Editor for database-level defense-in-depth alongside FastAPI's HTTP `403` audit lock.

---

## 5. Read-Only Supabase SQL Editor Inspection Queries

Run these safe read-only queries inside **Supabase Dashboard -> SQL Editor** to audit live tables, columns, Alembic state, and triggers:

```sql
-- 1. List all public application tables and column counts
SELECT table_name, COUNT(*) AS column_count
FROM information_schema.columns
WHERE table_schema = 'public'
GROUP BY table_name
ORDER BY table_name;

-- 2. Verify active Alembic revision
SELECT version_num FROM alembic_version;

-- 3. Inspect all indexes across public tables
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

-- 4. Check whether optional audit immutability trigger is installed
SELECT trigger_name, event_manipulation, event_object_table
FROM information_schema.triggers
WHERE event_object_schema = 'public';

-- 5. Verify users table RBAC role distribution
SELECT id, email, role, is_active, supabase_user_id IS NOT NULL AS linked_to_auth
FROM users
ORDER BY created_at;
```

---

## 6. Safe Backup, Migration & Troubleshooting Practices

### Safe Backup & Migration Checklist
1. Take a Supabase backup/snapshot (or `pg_dump --schema-only` / logical backup) before running new Alembic upgrades against staging/production.
2. Check current revision first: `alembic current` -> `alembic history --verbose` -> `alembic upgrade head` (or `alembic stamp 0001_initial_migration` when baselining an already-initialized database).
3. Keep `ENABLE_DEMO_SEED="false"`, `ENABLE_DEMO_RESET="false"`, and `ENABLE_QA_IMPORT_TESTS="false"` in production.

### Common Supabase Errors & Fixes
| Symptom | Root Cause | Resolution |
| :--- | :--- | :--- |
| `DuplicatePreparedStatement` | PgBouncer pooler conflicting with prepared statements | Keep `pooler.supabase.com` in `DATABASE_URL` or `DB_DISABLE_PREPARED_STATEMENTS=true` (`prepare_threshold=None`) |
| `SSL SYSCALL error` / `connection requires SSL` | Missing `sslmode=require` | `normalize_database_url()` appends `?sslmode=require`; confirm `.env` is valid |
| `Invalid database scheme` / SQLite error | SQLite URL supplied | Supply a valid `postgresql+psycopg://` Supabase PostgreSQL URI |
| `HTTP 401` despite valid login | `SUPABASE_URL` mismatch, wrong `SUPABASE_JWT_AUDIENCE`, or `HS256` without `SUPABASE_JWT_SECRET` | Align `SUPABASE_URL` and `VITE_SUPABASE_URL`; set `SUPABASE_JWT_SECRET` only if project uses HS256 |
| User logs in but lacks Production Manager / Admin actions | User auto-provisioned as `operator` | Update `role = 'production_manager'` or `'admin'` in PostgreSQL `users` table for that email |
| Password recovery email opens broken URL | Local or Vercel origin missing from Supabase Auth **Redirect URLs** | Add `http://localhost:3000`, `http://127.0.0.1:3000`, and your Vercel URL in Supabase Auth URL Configuration |
