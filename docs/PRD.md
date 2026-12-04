# Product Requirements Document (`PRD.md`)

**Project:** EuroBangla IT — Spinning Production Performance Monitoring, Analysis & Exception Detection System  
**Product Owner / Host:** EuroBangla IT (Spinning Mill Operations & QA Governance)  
**Version:** `2.2` (Aligned to Implemented SPA + FastAPI Platform)

---

## 1. Executive Summary & Problem Statement

Cotton ring spinning mills generate shift-level production records across six sequential manufacturing stages (`Blow Room`, `Carding`, `Drawing`, `Simplex`, `Ring Spinning`, `Winding`). In manual spreadsheet workflows:
1. Unweighted percentage averages mask major tonnage losses on high-volume lines.
2. Impossible ERP export rows (negative production, zero target, or yarn output exceeding fiber input) silently corrupt management KPIs.
3. Production Managers lack an auditable trail connecting raw ERP files, manual corrections, threshold changes, and corrective exception actions.

**Product Vision:** Provide a **non-invasive analytical governance portal** sitting downstream of ERP exports—enforcing Two-Tier validation before KPI release, computing mass-weighted ratio-of-sums metrics, detecting scoped exceptions (including production downtime breaches), and preserving an immutable audit trail.

---

## 2. Target User Personas

| Persona | Canonical DB Role | Daily Jobs-to-Be-Done |
| :--- | :--- | :--- |
| **Admin** | `admin` | Full application administration, user/role management, system & threshold configuration, approve/reject threshold proposals, audit compliance, export signed PDF/XLSX packs. |
| **Production Manager** | `production_manager` | Monitor production performance, analyze KPIs & machine benchmarking, remediate quarantined rows in the Validation Lab, investigate exceptions, export reports, monitor thresholds (read-only), and submit threshold change requests. |
| **Operator** | `operator` | View live production dashboards and KPIs, stage & upload ERP shift logs via permitted operational workflows, inspect machine comparisons and report previews (no administrative privileges). |

---

## 3. Core Product Capabilities (Implemented)

1. **Public Portal & Authenticated Access (`PublicLandingView`, `LoginPage`):** Branded entry view plus Supabase email/password login, Remember Me toggle, and email password recovery.
2. **Zero-ERP Mutation Import Pipeline (`DataImportView`):** Multipart staging (`/api/upload-file/stage`) preserves untouched source files on disk (`database/uploads/`), displays 5-row header-mapped previews, and commits explicitly via Replace or Append mode.
3. **Quarantine & Validation Lab (`DataValidationView`):** Isolates Tier 1/Tier 2 errors, guides cell fixes (including swap hints on `INCONSISTENT_WASTAGE`), requires written reasons on edits/soft deletes, and gates KPI activation until zero critical errors remain.
4. **Weighted KPI & Trend Analytics (`DashboardView`, `PerformanceAnalysisView`):** Computes ratio-of-sums achievement, net wastage kg, wastage %, yield %, downtime, and stage/shift/machine breakdowns via `kpi_service.py`.
5. **Scoped Threshold Governance (`RulesConfigView`):** Configures global defaults and composite `Stage||Shift||Machine` tolerances (Admin-only writes), paired with read-only threshold monitoring and Production-Manager-to-Admin change proposals (`threshold_approval_requests`).
6. **Exception & Machine Benchmarking Closure (`ExceptionTrackerView`, `MachineComparisonSection`):** Manages 4-stage exception triage (`New Alert -> Under Investigation -> Action Taken -> Resolved`) including `HIGH_DOWNTIME` (`DWN-01`/`DWN-02`) breaches, alongside same-stage machine comparison across output, wastage, and production downtime.
7. **Auditability & Multi-Format Reporting (`AuditTrackerView`, `NotificationModal`, `ReportsView`):** Enforces HTTP `403` audit immutability, live unread/acknowledged alerts, and dynamic filtered CSV/XLSX/PDF 1.4 exports across 10 report types.

---

## 4. Explicit Product Non-Goals (Out of Scope)

- **No Direct ERP Write-Back:** The application never connects to or modifies the factory's source ERP database.
- **No Machine PLC / Real-Time IoT Streaming:** Ingestion operates on finalized shift `.csv`/`.xls`/`.xlsx` exports (`<= 20 MB`).
- **No AI / LLM Chatbot or Predictive Black-Box:** All exceptions and KPIs are deterministic, auditable, formula-driven, and threshold-based.
- **No SQLite Runtime:** Production and integration tests strictly require Supabase PostgreSQL.

---

## 5. Success Metrics (Verifiable in Implementation)

- `0%` unvalidated critical rows admitted into active KPI aggregates (`release-kpi` blocks whenever `invalid_rows > 0`).
- `100%` mass-weighted mathematical consistency between `kpi_service.py` and `frontend/src/utils/engine.ts`.
- `100%` write-route RBAC protection and `HTTP 403` blocking on audit modification attempts (`PUT`/`PATCH`/`DELETE /api/audit-events/{id}`).
- Traceable cross-links: [SRS.md](./SRS.md) · [FEATURES.md](./FEATURES.md) · [ARCHITECTURE.md](./ARCHITECTURE.md).
