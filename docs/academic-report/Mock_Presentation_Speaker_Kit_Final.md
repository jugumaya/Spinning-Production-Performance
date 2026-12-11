# Internship Mock Presentation Speaker Kit (Final Revised Version)

**Student Name:** Jugumaya Saha Disha  
**Student ID:** `2320434`  
**Department & University:** Computer Science and Engineering, Independent University, Bangladesh (IUB)  
**Host Organization:** EuroBangla IT — Spinning Division  
**Company / Industry Supervisor:** Rizon Uddin  
**Academic Supervisor:** `[Placeholder: Academic Supervisor Name]`  
**Internship Period & Duration:** `15 September 2026 – 15 December 2026` (**3 Months**)  
**Project Opening Date:** Not separately specified *(GitHub history starts 30 November 2026)*  
**Mock Presentation Date:** `12 December 2026, 11:00 AM`  
**Project Title:** Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**GitHub Repository:** `https://github.com/jugumaya/Spinning-Production-Performance`  
**Final Slides:** [`EuroBangla_Internship_Mock_Presentation_Final.pptx`](./EuroBangla_Internship_Mock_Presentation_Final.pptx) · [`EuroBangla_Internship_Mock_Presentation_Final.pdf`](./EuroBangla_Internship_Mock_Presentation_Final.pdf)

---

## 1. Exact 10-Minute Time Allocation

| Segment | Target Duration | Cumulative Time |
| :--- | :---: | :---: |
| **Slide 1–2:** Introduction & Project Overview | `1 min 00 sec` | `0:00 – 1:00` |
| **Slide 3:** Project Modules (8 Modules) | `1 min 00 sec` | `1:00 – 2:00` |
| **Slide 4:** Major Functions & System Workflow | `1 min 15 sec` | `2:00 – 3:15` |
| **Slide 5:** Technologies Used | `0 min 45 sec` | `3:15 – 4:00` |
| **Slide 6:** GitHub Flow Explanation | `0 min 45 sec` | `4:00 – 4:45` |
| **GitHub Browser Demonstration** | `1 min 00 sec` | `4:45 – 5:45` |
| **Live Application Demonstration** | `2 min 00 sec` | `5:45 – 7:45` |
| **Slide 7:** Technical Challenges & Solutions | `0 min 55 sec` | `7:45 – 8:40` |
| **Slide 8:** Future Work & Conclusion | `1 min 20 sec` | `8:40 – 10:00` |

---

## 2. Complete 10-Minute Spoken English Script & Slide-by-Slide Guide

### Slide 1 — Project & Internship Overview *(0:00 – 0:25)*
> **Opening Speech:**  
> "Good morning, sir. I am Jugumaya Saha Disha, Student ID 2320434, from the Department of Computer Science and Engineering at Independent University, Bangladesh. My internship period at EuroBangla IT — Spinning Division is from 15 September 2026 to 15 December 2026, under the supervision of Rizon Uddin. Today, on 12 December 2026, I am presenting my 10-minute mock evaluation on the Spinning Production Performance Monitoring, Analysis and Exception Detection System."

- **Transition:** *"Let me move to Slide 2 to explain the project's purpose and how it fits alongside the existing ERP."*
- **Key Terms:** Companion analytics platform, Zero-ERP Mutation Guarantee, Cotton ring-spinning.
- **Possible Supervisor Q&A:**
  - *Q: Is this system meant to replace the company's textile ERP?*  
    **A:** "No, sir. It is a downstream companion platform that analyzes finalized CSV and Excel exports without altering the existing ERP database."

---

### Slide 2 — About the Project *(0:25 – 1:00)*
> **Spoken Script:**  
> "EuroBangla IT's spinning operations cover six sequential stages and 16 default machines across three daily shifts. The existing ERP handles core factory transactions, and users export shift production sheets in CSV, XLS, or XLSX format. Reviewing those files manually in Excel leaves KPIs vulnerable to bad dates, negative wastage where output exceeds input, skewed percentage averages, and untracked edits. Our application enforces a Zero-ERP Mutation Guarantee—never writing back to ERP tables—and covers my three-month internship period from 15 September to 15 December 2026 under Rizon Uddin. The separate project opening date is not specified in repository records, though our GitHub commits begin on 30 November 2026."

- **Transition:** *"Next, Slide 3 outlines the eight functional modules implemented in the project."*
- **Key Terms:** 6 spinning stages, 16 default machines, 3 daily shifts, Read-only ERP export.
- **Possible Supervisor Q&A:**
  - *Q: How do we verify the system never modifies ERP tables?*  
    **A:** "There are zero ERP write-back connectors anywhere in the backend or frontend, and `GET /api/health` explicitly reports `zero_erp_mutation: true`."

---

### Slide 3 — Project Modules *(1:00 – 2:00)*
> **Spoken Script:**  
> "Grouping related capabilities cleanly rather than counting every API route separately, the codebase implements eight functional modules: 1. Authentication and two-role RBAC (`admin` and `production_manager`); 2. Data Import and Batch Management; 3. Two-Tier Validation Lab; 4. Ratio-of-Sums KPI Engine; 5. Performance Trends and Machine Comparison—which tracks stoppage duration via `production_records.downtime_mins` without a separate maintenance table; 6. Exception Detection and Threshold Rules; 7. In-App Notifications stored in `app_notifications` (in-app only, not email); and 8. Reports and Immutable Audit Log. On GitHub, 13 commits appear under my username `jugumaya` as repository history attribution, and exact module-level contribution boundaries can be confirmed during evaluation."

- **Transition:** *"Slide 4 illustrates how these eight modules connect from data import to final insights."*
- **Key Terms:** 2-role RBAC (`admin`, `production_manager`), `downtime_mins`, `app_notifications`, Git history attribution.
- **Possible Supervisor Q&A:**
  - *Q: Why did the system standardize on only `admin` and `production_manager` roles?*  
    **A:** "Database access control is enforced by PostgreSQL constraint `chk_users_role_allowed` restricting login roles strictly to `admin` and `production_manager`, while floor operator names remain optional `operator_name` metadata."

---

### Slide 4 — Major Functions & System Workflow *(2:00 – 3:15)*
> **Spoken Script:**  
> "Slide 4 shows the actual data pipeline verified in source code. User-uploaded ERP exports enter Data Import and pass immediately into Two-Tier Validation. Tier 1 checks structure—required fields, ISO dates, and valid machine IDs—while Tier 2 checks physical mass balance such as output not exceeding input and duplicate keys. Look at the invalid-data branch: any defective batch routes to the Quarantine Lab, blocking shared KPIs until fixed via audited Edit or Soft Delete, revalidated, and released cleanly once `invalid_rows` equals zero—without needing a separate supervisor approval step in the normal release flow. Validated records then drive Ratio-of-Sums KPI Calculation, Performance Analysis, and deterministic Rule-Based Exception Detection—not AI prediction—feeding the Dashboard, In-App Notifications, and PDF, XLSX, or CSV Reports. Meanwhile, RBAC and Immutable Audit Logging act continuously as cross-cutting controls."

- **Transition:** *"Let me now present the verified technology stack behind this workflow on Slide 5."*
- **Key Terms:** Two-Tier validation, Quarantine Lab, `invalid_rows == 0`, Rule-based detection, Cross-cutting audit log.
- **Possible Supervisor Q&A:**
  - *Q: Does the system send automated emails or stream real-time machine sensors?*  
    **A:** "No, sir. Notifications are in-app alerts via `notification_service.py`, and monitoring analyzes user-uploaded dataset batches rather than live PLC or SCADA sensor streams."

---

### Slide 5 — Technologies Used *(3:15 – 4:00)*
> **Spoken Script:**  
> "Slide 5 lists only the technologies verified in `package.json`, `requirements.txt`, and `alembic`. Frontend uses React 19, TypeScript 7, Vite 8, Tailwind CSS 4, and Chart.js 4. Backend uses Python 3.11+, FastAPI, Pydantic v2, Pandas, and NumPy. Persistence uses Supabase PostgreSQL 15+ via SQLAlchemy 2.x, Psycopg, and Alembic—with zero database-level DDL foreign keys, using logical FastAPI service links instead. Security uses Supabase Auth JWTs, JWKS verification, and PostgreSQL two-role RBAC. Testing and tooling include `pytest`, `tsc`, Git/GitHub, and Vercel/Render blueprints—with no unrelated frameworks like Laravel or machine learning libraries."

- **Transition:** *"Now let us trace how these layers connect inside the actual GitHub source files on Slide 6."*
- **Key Terms:** FastAPI, Pydantic v2, Pandas/NumPy, SQLAlchemy 2.x, Psycopg, Alembic, JWKS JWT.
- **Possible Supervisor Q&A:**
  - *Q: Why are there zero DDL foreign keys in PostgreSQL?*  
    **A:** "Logical relationships coordinated by FastAPI services allow deleting staged batches or deactivating users without cascade-deleting immutable `system_audit_logs`."

---

### Slide 6 — GitHub Flow: From Production Input to Dashboard Output *(4:00 – 4:45)*
> **Spoken Script:**  
> "Slide 6 traces the exact input-to-output path in `github.com/jugumaya/Spinning-Production-Performance`. Upload starts in `DataImportView.tsx`, sending the spreadsheet to `data_import.py` at `/api/upload-file/stage` and `/api/upload`. Next, `validation_service.py` enforces Tier 1 and Tier 2 rules before `production.py` stores validated rows in PostgreSQL. Then `kpi_service.py` computes weighted Ratio-of-Sums KPIs, which `dashboard.py` returns at `/api/summary` to `DashboardView.tsx`. Let me open GitHub now for a one-minute code walkthrough."

- **Transition:** *"Switching to GitHub for the 1-minute walkthrough, then a 2-minute live demo."*
- **Key Terms:** `DataImportView.tsx`, `data_import.py`, `validation_service.py`, `production.py`, `kpi_service.py`, `dashboard.py`, `DashboardView.tsx`.
- **Possible Supervisor Q&A:**
  - *Q: Which file actually prevents negative cotton wastage from entering KPIs?*  
    **A:** "`backend/app/services/validation_service.py` flags `INCONSISTENT_WASTAGE` whenever `output_qty_kg > input_qty_kg`, and `kpi_service.py` aggregates strictly over `is_valid=True` and `is_deleted=False` rows."

---

### GitHub Browser Walkthrough *(4:45 – 5:45)* & Live Demo *(5:45 – 7:45)*
*(Follow Sections 4 and 5 below, then return to Slide 7.)*

---

### Slide 7 — Technical Challenges & Solutions During Project Development *(7:45 – 8:40)*
> **Spoken Script:**  
> "Returning to Slide 7, here are five technical challenges encountered during project development and how the codebase addresses them. First, inconsistent Excel exports with bad dates and inverted weights (`output > input`) are caught by Two-Tier validation and remediated inside the Quarantine Lab. Second, unweighted row-percentage averages distorted uneven lot sizes, which the KPI service resolves using Pandas Ratio-of-Sums (`SUM / SUM`) with zero-denominator guards. Third, Supabase PgBouncer transaction pooling triggered prepared-statement collisions in Psycopg 3, solved by setting `prepare_threshold=None` in `supabase_client.py`. Fourth, to prevent client role spoofing, `dependencies.py` verifies JWKS tokens and resolves roles directly from PostgreSQL. Fifth, `apiFetch()` handles `401` token refreshes while the backend blocks dirty exports with `HTTP 409`."

- **Transition:** *"Finally, Slide 8 presents proposed future work and my conclusion."*
- **Key Terms:** Ratio-of-Sums, `prepare_threshold=None`, JWKS verification, `401` retry, `HTTP 409 Conflict`.
- **Possible Supervisor Q&A:**
  - *Q: Why did `apiFetch()` need a 401 retry wrapper?*  
    **A:** "Short-lived Supabase JWTs can expire while a user has the SPA open; `apiFetch()` refreshes the Supabase session once and retries transparently."

---

### Slide 8 — Future Work & Conclusion *(8:40 – 10:00)*
> **Spoken Script:**  
> "Slide 8 clearly separates implemented functionality from proposed future improvements. Right now, ERP ingestion uses manual uploads, alerts are in-app only, static TypeScript, Vite build, Python compilation, and Alembic single-head checks have passed, while the 18 PostgreSQL `pytest` integration tests remain authored but NOT EXECUTED offline, and Vercel, Render, and Supabase files are deployment blueprints rather than proof of a live production rollout. For future work, the system can add: 1. Read-only ERP integration if API access is granted plus Supabase Storage or S3 uploads; 2. Deeper machine comparison and downtime tracking; 3. Flexible report scheduling and optional email notifications; and 4. CI/CD automation of the 18 `pytest` cases, Playwright UI tests, and PostgreSQL RLS. In conclusion, the platform delivers validated, weighted, and audit-ready spinning analytics without altering existing mill ERP systems. Thank you, sir—I welcome your questions."

- **Key Terms:** In-app notifications vs. optional email, `NOT EXECUTED` integration tests, Supabase Storage/S3, PostgreSQL RLS.
- **Possible Supervisor Q&A:**
  - *Q: Are the backend tests running in production right now?*  
    **A:** "To be completely transparent, `npm run lint`, `npm run build`, `compileall`, and `alembic heads` all passed, whereas the 18 integration tests in `backend/tests/test_api.py` require a live PostgreSQL URL and are documented as NOT EXECUTED offline."

---

## 3. One-Page Paper Notes (Quick Reference Cue Sheet)

- **Identity (S1–S2 | 0:00–1:00):** Jugumaya Saha Disha (`2320434`, CSE, IUB) | EuroBangla IT — Spinning Division | Supervisor: **Rizon Uddin** | Period: **15 Sep 2026 – 15 Dec 2026 (3 Months)** | Mock: **12 Dec 2026, 11:00 AM** | Companion platform (**Zero-ERP Mutation**, does NOT replace ERP) | Project Opening Date: *not separately specified*.
- **Modules (S3 | 1:00–2:00):** **8 Modules:** (1) Auth & 2-Role RBAC (`admin`, `production_manager`), (2) Data Import & Batches, (3) Two-Tier Validation Lab, (4) Ratio-of-Sums KPI Engine, (5) Trends & Machine Comparison (`downtime_mins`), (6) Exceptions & Threshold Rules, (7) In-App Notifications (`app_notifications`), (8) Reports & Immutable Audit Log. *13 Git commits by `jugumaya` = Git attribution, exact split to confirm.*
- **Workflow (S4 | 2:00–3:15):** `ERP Export` → `Data Import` → `Two-Tier Validation` → **[Valid (`invalid_rows==0`) → KPI Calc → Analysis → Rule-Based Exceptions → Dashboard, In-App Alerts, PDF/XLSX/CSV]** + **[Invalid → Quarantine Lab → Audited Edit/Soft Delete → Revalidate → Clean Release]**. **Cross-cutting:** RBAC & Immutable Audit Log. *(No email, no real-time sensor, no AI, no extra supervisor release gate.)*
- **Stack (S5 | 3:15–4:00):** React 19, TS 7, Vite 8, Tailwind 4, Chart.js 4 | Python 3.11+, FastAPI, Pydantic v2, Pandas, NumPy | Supabase PostgreSQL 15+, SQLAlchemy 2.x, Psycopg, Alembic | Supabase Auth JWT/JWKS, 2-role RBAC | `pytest`, `tsc`, Git/GitHub. *(No Laravel, no ML.)*
- **GitHub (S6 + Browser | 4:00–5:45):** `DataImportView.tsx` → `data_import.py` → `validation_service.py` → `production.py` → `kpi_service.py` → `dashboard.py` → `DashboardView.tsx`.
- **Demo (5:45–7:45):** Use `EuroBangla_Clean_Production_Benchmark.csv` & `EuroBangla_Validation_Test_Sample.csv` (or authentic rendered PNGs from `docs/ui-svg/` if DB offline).
- **Challenges & Future (S7–S8 | 7:45–10:00):** Challenges: Excel errors, skewed avg-%, PgBouncer (`prepare_threshold=None`), DB RBAC, 401/409 sync (neutral dev framing). Future: ERP API/S3, deeper downtime analytics, report schedules + optional email, CI `pytest`/Playwright/RLS.

---

## 4. 1-Minute GitHub Walkthrough Checklist

**Repository:** `https://github.com/jugumaya/Spinning-Production-Performance`  
*(Pre-open these 7 files or 5 combined browser tabs before `11:00 AM` so switching takes zero search time!)*

1. **`frontend/src/components/DataImportView.tsx`** (`0:00–0:08`): Show spreadsheet upload UI and `/api/upload-file/stage` call.
2. **`backend/app/api/data_import.py`** (`0:08–0:16`): Show `@router.post("/api/upload-file/stage")` and `@router.post("/api/upload")`.
3. **`backend/app/services/validation_service.py`** (`0:16–0:26`): Show `validate_single_raw_record()` enforcing Tier 1 dates/fields and Tier 2 `output_qty_kg > input_qty_kg` (`INCONSISTENT_WASTAGE`).
4. **`backend/app/models/production.py`** (`0:26–0:34`): Show `DBProductionRecord` (`production_records` table with `downtime_mins`, `is_valid`, `is_deleted`).
5. **`backend/app/services/kpi_service.py`** (`0:34–0:44`): Show `compute_aggregates_from_records()` filtering `is_valid` and `not is_deleted` for Pandas Ratio-of-Sums math.
6. **`backend/app/api/dashboard.py`** (`0:44–0:52`): Show `GET /api/summary` calling `dashboard_service.get_summary_data()`.
7. **`frontend/src/components/DashboardView.tsx`** (`0:52–1:00`): Show how `/api/summary` renders the KPI cards, stage breakdown, and trends.

---

## 5. 2-Minute Live Demo Checklist (Verified Repository Datasets)

**Official Sample Files in `public/`:**
- `public/EuroBangla_Clean_Production_Benchmark.csv` (`EuroBangla_Clean_Production_Benchmark.csv`)
- `public/EuroBangla_Validation_Test_Sample.csv` (`EuroBangla_Validation_Test_Sample.csv`)

**Demo Sequence (`2:00` total):**
1. **`0:00–0:20` — Login & Dashboard:** Open the application login/dashboard screen, showing active dataset context and KPI summary cards.
2. **`0:20–0:40` — Data Import:** Open **Data Import**, highlight the 8 required + 4 optional column specification and `20 MB` staging limit, and reference `EuroBangla_Clean_Production_Benchmark.csv`.
3. **`0:40–1:15` — Data Validation Lab:** Switch to **Validation Lab** on `EuroBangla_Validation_Test_Sample.csv` to show quarantined errors (`NEGATIVE_QTY`, `INCONSISTENT_WASTAGE`, `INVALID_DATE`) blocked from shared KPIs and the audited Edit dialog requiring an `audit_note`.
4. **`1:15–1:40` — KPI & Performance Analysis:** Open **KPI Calculation & Analysis** / **Machine Analysis** with `EuroBangla_Clean_Production_Benchmark.csv` to demonstrate stage filters, Chart.js trends, and `downtime_mins` across machines.
5. **`1:40–2:00` — Exception Detection & Reports:** Show **Exception Detection** (`New Alert` → `Resolved`) or **Reports & Export** (`PDF`/`XLSX`/`CSV` preview).

- **Safety Fallback Rule:** Only demonstrate live features that are verified running cleanly before 11:00 AM. If live Supabase/backend connectivity is unavailable during the mock call, immediately present the authentic UI renders from `docs/ui-svg/` (`02_login_page.svg`, `03_dashboard.svg`, `04_data_import.svg`, `05_validation_lab.svg`, `06_kpi_analysis.svg`, `08_exception_detection.svg`, `10_reports_export.svg`) without fabricating data.

---

## 6. Final Missing-Information Checklist (Verify Before 12 December 2026)

1. **Academic Supervisor Name:** Currently `[Placeholder: Academic Supervisor]` on Slide 1 (left editable so nothing is invented).
2. **Project Opening Date:** Not separately specified in repository documents; kept explicitly unmarked as equal to `15 September 2026`.
3. **Module Contribution Split (Slide 3):** Confirm with Rizon Uddin / academic supervisor which of the 8 modules you led directly vs. shared (the 13 Git commits under `jugumaya` reflect repository commit attribution).
