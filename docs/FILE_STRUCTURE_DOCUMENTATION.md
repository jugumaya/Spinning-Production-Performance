# Project File Structure & Architecture Map (`FILE_STRUCTURE_DOCUMENTATION.md`)

**Project:** Spinning Production Performance Monitoring, Analysis and Exception Detection System (Euro Bangla IT – Spinning Division)  
**Verified Snapshot:** Layer-based modular FastAPI backend + React 19 TypeScript Vite SPA + Alembic/Supabase PostgreSQL schema.

---

## 1. Repository Directory Tree

```text
.
├── .env.example                                # Root env template (Supabase URL, anon key, DATABASE_URL, CORS)
├── .gitignore                                  # Excludes node_modules, dist, .venv, __pycache__, .env, local uploads
├── COMMANDS.md                                 # Local dev, Alembic migration, test, and troubleshooting commands
├── CLEANUP_CHANGELOG.md                        # Record of deleted obsolete markdown files and stale caches
├── CODE_CLEANUP_CHANGELOG.md                   # File-by-file record of bug fixes and dead-code removal
├── PROJECT_CODE_AUDIT.md                       # Complete project audit report & verification outcomes
├── FILE_STRUCTURE_DOCUMENTATION.md             # This verified directory structure & MVC/layer map
├── DATABASE_TECHNICAL_DOCUMENTATION.md         # 10-table / 181-column / 14-index PostgreSQL schema & Alembic docs
├── API_DOCUMENTATION.md                        # Complete FastAPI REST API catalog across all 11 routers
├── MVC.md                                      # Mapping of codebase layers to Model-View-Controller architecture
├── README.md                                   # Repository overview, stack summary, and documentation index
├── frontend.md                                 # Detailed frontend SPA & component documentation
├── question.md                                 # Assessment viva questions & architectural answers
├── walkthrough.md                              # Engineering walkthrough, Security Summary, and verification PoC
├── alembic.ini                                 # Alembic migration runner configuration
├── backend.py                                  # Root ASGI shim exporting `backend.app.main:app` for Render/Uvicorn
├── index.html                                  # Vite HTML entry point & Tailwind/Chart assets metadata
├── package.json                                # Frontend dependencies & npm scripts (`dev`, `build`, `lint`)
├── bun.lock                                    # Package lockfile
├── pytest.ini                                  # Pytest discovery configuration (`backend/tests`)
├── render.yaml                                 # Render.com FastAPI service blueprint
├── tsconfig.json                               # Strict TypeScript compiler configuration
├── vercel.json                                 # Vercel static Vite build & SPA rewrite configuration
├── vite.config.ts                              # Vite 8 bundler, Tailwind CSS v4 plugin, and `/api` dev proxy (:8000)
│
├── alembic/
│   ├── env.py                                  # Alembic runtime importing all 10 ORM models via Base.metadata
│   ├── script.py.mako                          # Migration script template
│   └── versions/
│       └── 0001_initial_migration.py           # Consolidated 10-table, 181-column, 14-index schema, Supabase Auth mapping, scoped rules, notifications & chk_users_role_allowed
│
├── backend/
│   ├── .env.example                            # Backend-specific environment template
│   ├── __init__.py                             # Package marker
│   ├── backend.py                              # Secondary ASGI shim exporting `backend.app.main:app`
│   ├── requirements.txt                        # Python runtime & test deps (FastAPI, SQLAlchemy, Psycopg3, Pandas, OpenPyXL)
│   ├── app/
│   │   ├── __init__.py                         # Package docstring
│   │   ├── main.py                             # FastAPI app factory, CORS middleware, lifespan bootstrap, error handlers
│   │   ├── api/                                # Controller / HTTP Router Layer (11 routers)
│   │   │   ├── __init__.py                     # Exports `ALL_ROUTERS` registry
│   │   │   ├── audit.py                        # `/api/audit-events` GET/POST + HTTP 403 mutation block
│   │   │   ├── auth.py                         # `/api/auth/*` session, profile, login sync, logout, failure sim
│   │   │   ├── dashboard.py                    # `/api/summary`, `/api/records`
│   │   │   ├── data_import.py                  # `/api/import/*`, `/api/upload*`, `/api/imports*`, `/api/datasets/deactivate`, `/api/reset-sample`
│   │   │   ├── exception.py                    # `/api/exceptions*` listing, status updates, bulk triage
│   │   │   ├── health.py                       # `/api/health` public DB readiness probe
│   │   │   ├── maintenance.py                  # `/api/maintenance*` downtime & MTTR incident CRUD
│   │   │   ├── notification.py                 # `/api/notifications*` alert feed, read/ack, settings
│   │   │   ├── reports.py                      # `/api/reports/preview/*`, `/export/*`, `/csv`
│   │   │   ├── threshold.py                    # `/api/rules*`, `/api/threshold-requests*`
│   │   │   └── validation.py                   # `/api/records/edit`, `/by-index/*`, `/api/validation*`, `/api/export*`
│   │   ├── core/                               # Cross-Cutting Configuration, Auth & RBAC
│   │   │   ├── __init__.py                     # Exports `settings`
│   │   │   ├── config.py                       # Env parsing, PostgreSQL DSN normalization, PgBouncer & CORS settings
│   │   │   ├── dependencies.py                 # `get_db`, `get_current_user`, Supabase auto-provisioning, RBAC guards
│   │   │   └── security.py                     # Cryptographic Supabase JWT verifier (ES256/RS256 JWKS + HS256)
│   │   ├── database/                           # Persistence Connection Layer
│   │   │   ├── __init__.py                     # Exports `Base`, `SessionLocal`, `engine`
│   │   │   └── supabase_client.py              # SQLAlchemy engine (`psycopg`, PgBouncer SSL, pool_pre_ping) & SessionLocal
│   │   ├── models/                             # Model Layer — SQLAlchemy 2.x ORM Entities (10 tables)
│   │   │   ├── __init__.py                     # Exports all 10 ORM classes & `Base`
│   │   │   ├── audit.py                        # `DBAuditEvent` (`system_audit_logs`)
│   │   │   ├── base.py                         # Declarative `Base` & UTC-normalizing `FlexibleUTCDateTime`
│   │   │   ├── batch.py                        # `DBImportBatch` (`import_batches`), `DBValidationError` (`validation_quarantine_log`)
│   │   │   ├── exception.py                    # `DBPerformanceException` (`performance_exceptions`)
│   │   │   ├── maintenance.py                  # `DBMaintenanceIncident` (`maintenance_incidents`)
│   │   │   ├── notification.py                 # `DBAppNotification` (`app_notifications`)
│   │   │   ├── production.py                   # `DBProductionRecord` (`production_records`)
│   │   │   ├── threshold.py                    # `DBConfigRule` (`threshold_rules`), `DBThresholdApprovalRequest`
│   │   │   └── user.py                         # `DBUser` (`users`)
│   │   ├── schemas/                            # Pydantic v2 Validation & DTO Contracts
│   │   │   ├── __init__.py
│   │   │   ├── audit.py                        # `AuditEventSchema`
│   │   │   ├── data_import.py                  # `FormatVerificationSchema`, `ImportBatchSchema`
│   │   │   ├── exception.py                    # `ExceptionReviewNoteSchema`, `PerformanceExceptionSchema`
│   │   │   ├── notification.py                 # `AppNotificationSchema`
│   │   │   ├── production.py                   # `RawProductionRecordSchema`, `ProductionRecordSchema`
│   │   │   ├── threshold.py                    # `StageWastageThresholdSchema`, `ScopedThresholdRuleSchema`, `ConfigurableRulesSchema`, `ThresholdApprovalRequestSchema`
│   │   │   └── validation.py                   # `ValidationErrorSchema`
│   │   ├── services/                           # Business Logic & Workflow Layer (14 modules)
│   │   │   ├── __init__.py
│   │   │   ├── audit_service.py                # Audit filtering and server-attributed append-only persistence
│   │   │   ├── auth_service.py                 # Session projection, login/logout audit recording
│   │   │   ├── bootstrap_service.py            # Startup DDL compatibility checks & clean initial seeding
│   │   │   ├── dashboard_service.py            # KPI gating, scoped summaries, and record serialization
│   │   │   ├── data_import_service.py          # File staging, upload ingestion, batch switching, deletion, reset
│   │   │   ├── exception_service.py            # Exception filtering, lifecycle transitions, bulk triage
│   │   │   ├── kpi_service.py                  # Pandas/NumPy ratio-of-sums KPI engine (zero-denom safe)
│   │   │   ├── maintenance_service.py          # Maintenance ticket CRUD, MTTR summary, production-derived sync
│   │   │   ├── notification_service.py         # Alert feed aggregation, read/ack, settings persistence
│   │   │   ├── production_service.py           # Shared rules loader, recomputation, record/exception synchronization
│   │   │   ├── report_service.py               # 10-report filtered builders + pure-Python PDF (`_BlueWhitePdfDocument`) / OpenPyXL XLSX / CSV renderers
│   │   │   ├── threshold_service.py            # Global & scoped thresholds, dynamic machines list, approval workflow
│   │   │   ├── validation_service.py           # Pure Two-Tier structural/physical validation & rule exception evaluator
│   │   │   └── validation_workflow_service.py  # Validation Lab row edits, soft-delete, revalidation, release gate, clean exports
│   │   └── utils/                              # Stateless Domain & Parsing Utilities
│   │       ├── __init__.py
│   │       ├── constants.py                    # Canonical spinning stages, shifts, machine catalog (16 machines), defaults
│   │       ├── dataset_scope.py                # Active dataset scope resolver (`none`, `active`, `single`, `all`, `legacy_unbatched`)
│   │       ├── date_range.py                   # ISO date range validation & filtering helpers
│   │       ├── datetime_utils.py               # UTC timestamp helpers (`utc_now`, `as_utc_datetime`)
│   │       ├── erp_headers.py                  # Canonical ERP column definitions & 100+ header alias mapping
│   │       ├── spreadsheet_parser.py           # `.csv`/`.xls`/`.xlsx` reader, normalization & `sanitize_spreadsheet_cell`
│   │       └── upload_storage.py               # Raw uploaded file storage (<=20 MB) & `sanitize_download_filename`
│   └── tests/
│       └── test_api.py                         # 17 end-to-end PostgreSQL + FastAPI integration tests
│
├── database/
│   ├── seed_data.sql                           # Idempotent baseline seed SQL (config, RBAC users, audit init marker)
│   └── supabase_schema.sql                     # Authoritative DDL-only schema + 14 indexes + optional audit trigger (`v2.4.0`)
│
├── docs/                                       # Detailed Architecture, SRS, PRD, Setup, Security & Ops Guides (17 files)
│
├── frontend/src/                               # Presentation / View Layer (React 19 + TypeScript + Tailwind CSS v4)
│   ├── index.css                               # Tailwind v4 entrypoint & custom theme utilities
│   ├── main.tsx                                # ReactDOM root mount
│   ├── App.tsx                                 # Root SPA shell, Supabase session lifecycle, API loader & tab router
│   ├── assets/images/                          # Local static imagery (avatar, yarn cones, spinning mill facility)
│   ├── types/index.ts                          # Shared TypeScript interfaces matching backend JSON contracts
│   ├── components/                             # 22 UI views, layout chrome, charts & modals
│   │   ├── ActiveDatasetBar.tsx                # Active batch banner, quick batch switcher & date scope indicator
│   │   ├── AppFooter.tsx                       # Application footer & branding
│   │   ├── AuditTrackerView.tsx                # Immutable audit ledger viewer, filters & CSV/JSON export
│   │   ├── BrandLogo.tsx                       # EuroBangla IT SVG/image logo component (Sidebar, AppFooter, PublicLandingView, LoginPage)
│   │   ├── DashboardView.tsx                   # Executive plant overview, KPI cards, stage breakdown & trend mount
│   │   ├── DataImportView.tsx                  # Drag-and-drop ERP upload, staging preview, Replace/Append, Sandbox & History
│   │   ├── DataValidationView.tsx              # Two-Tier Validation Lab, inline cell Fix/Edit/Soft-Delete & KPI Release
│   │   ├── DateRangeFilter.tsx                 # Reusable date-range picker bar across analytical views
│   │   ├── ExceptionDetailModal.tsx            # Triage drawer/modal for status updates, assignee & review notes
│   │   ├── ExceptionTrackerView.tsx            # Exception queue filtering, KPI severity counters & bulk status actions
│   │   ├── Header.tsx                          # Top bar: active dataset badge, notification bell, user menu & sign-out
│   │   ├── LoginPage.tsx                       # Supabase email/password sign-in & password recovery UI
│   │   ├── MachineComparisonSection.tsx        # Same-stage multi-machine Chart.js benchmarking & metrics table
│   │   ├── MaintenanceView.tsx                 # Machine downtime logs, MTTR telemetry & maintenance ticket CRUD
│   │   ├── MultiSelectStageFilter.tsx         # Reusable spinning stage multi-select dropdown
│   │   ├── NotificationModal.tsx               # Unread alerts feed, acknowledgments, threshold approvals & alert settings
│   │   ├── PerformanceAnalysisView.tsx         # Shift/stage/yarn-count analytics, Chart.js graphs & production table
│   │   ├── ProductionPerformanceTrends.tsx     # Time-series efficiency/output/wastage Chart.js view & Excel/CSV export
│   │   ├── PublicLandingView.tsx               # Unauthenticated product showcase & sign-in gateway
│   │   ├── ReportsView.tsx                     # 10-type report previewer + CSV/XLSX/PDF/Print export workbench
│   │   ├── RulesConfigView.tsx                 # Global & scoped KPI thresholds editor (Admin) + monitoring & change proposal (Production Manager)
│   │   └── Sidebar.tsx                         # Persistent 11-module navigation rail with RBAC badge hints
│   └── utils/                                  # Frontend Client Utilities
│       ├── api.ts                              # `apiUrl()` & `apiFetch()` attaching live Supabase Bearer JWT tokens
│       ├── dateRange.ts                        # Client-side date window presets & validation helpers
│       ├── download.ts                         # Blob download, `sanitizeSpreadsheetValue`, RFC 4180 `escapeCsvCell`
│       ├── engine.ts                           # Client-side KPI/aggregate & filtering helpers matching backend ratios
│       ├── machineComparison.ts                # Same-stage machine ranking & outlier helpers
│       ├── maintenanceConstants.ts             # ISO stoppage reason codes & maintenance categories
│       ├── spinningConstants.ts                # Canonical 6 stages, 3 shifts, 16 machines & label formatters
│       └── supabaseClient.ts                   # Singleton `@supabase/supabase-js` client with session persistence
│
└── public/
    ├── EuroBangla_Clean_Production_Benchmark.csv
    ├── EuroBangla_Validation_Test_Sample.csv
    └── assets/
        ├── eurobangla-logo.png
        └── aistudio/                           # User-provided reference attachments preserved untouched
```

---

## 2. Architectural Layer / MVC Responsibility Summary

- **Model Layer:** `backend/app/models/*.py` (SQLAlchemy ORM table mappings), `backend/app/schemas/*.py` (Pydantic contracts), `database/*.sql`, and `alembic/versions/*.py`.
- **View Layer:** `frontend/src/App.tsx`, `frontend/src/components/*.tsx`, `frontend/src/types/index.ts`, and `frontend/src/utils/*` communicating over HTTPS JSON + Bearer JWTs.
- **Controller Layer:** `backend/app/api/*.py` (HTTP route handlers, query/body validation, RBAC guards) paired with `backend/app/services/*.py` (domain workflows, KPI aggregation, validation, persistence orchestration).

