# Internship Mock Presentation Speaker Kit (10-Minute Evaluation)

**Presenter:** Jugumaya Saha Disha (Student ID: `2320434`)  
**Organization:** EuroBangla IT — Spinning Division  
**Project:** Spinning Production Performance Monitoring, Analysis and Exception Detection System  
**Mock Presentation:** 12 December 2026, 11:00 AM  
**GitHub Repository:** `https://github.com/jugumaya/Spinning-Production-Performance`  
**Slide Deck:** [`EuroBangla_Internship_Mock_Presentation.pptx`](./EuroBangla_Internship_Mock_Presentation.pptx) · [`EuroBangla_Internship_Mock_Presentation.pdf`](./EuroBangla_Internship_Mock_Presentation.pdf)

---

## 1. Exact 10-Minute Time Allocation

| Segment | Target Duration | Cumulative Time |
| :--- | :---: | :---: |
| **Slide 1–2:** Overview & About the Project | `1 min 00 sec` | `0:00 – 1:00` |
| **Slide 3:** Project Modules (8 Modules) | `1 min 00 sec` | `1:00 – 2:00` |
| **Slide 4:** Major Functions & System Workflow | `1 min 15 sec` | `2:00 – 3:15` |
| **Slide 5:** Technologies Used | `0 min 45 sec` | `3:15 – 4:00` |
| **Slide 6:** GitHub Overview (Input to Output) | `0 min 45 sec` | `4:00 – 4:45` |
| **GitHub Walkthrough (Browser)** | `1 min 00 sec` | `4:45 – 5:45` |
| **Live Application Demo** | `2 min 00 sec` | `5:45 – 7:45` |
| **Slide 7:** Problems Faced During Internship | `0 min 55 sec` | `7:45 – 8:40` |
| **Slide 8:** Future Work & Conclusion | `1 min 20 sec` | `8:40 – 10:00` |

---

## 2. Complete 10-Minute Spoken English Presentation Script & Slide Guide

### Slide 1 — Project & Internship Overview *(0:00 – 0:25)*
> **Spoken Script:**  
> "Good morning, sir. I am Jugumaya Saha Disha, Student ID 2320434, and today I am presenting my internship project at EuroBangla IT: the Spinning Production Performance Monitoring, Analysis and Exception Detection System. My internship began on 15 September 2026, and over the next 10 minutes I will cover the system modules, workflow, technology stack, GitHub code path, live demo, technical challenges, and future roadmap."

- **Transition:** *"Let me start by explaining what this project does and why EuroBangla IT needs it on Slide 2."*
- **Key Terms:** Companion system, Cotton ring-spinning, Zero-ERP Mutation.
- **Possible Supervisor Q&A:**
  - *Q: Is this an ERP replacement?*  
    **A:** "No, sir. It is a downstream companion analytics system that reads exported CSV or Excel files without touching the existing ERP database."

---

### Slide 2 — About the Project *(0:25 – 1:00)*
> **Spoken Script:**  
> "EuroBangla IT's spinning operations run across six sequential stages—from Blow Room to Winding—and 16 default machines across three daily shifts. The existing textile ERP records transactions, and supervisors export production sheets in CSV, XLS, or XLSX format. However, reviewing those exports manually in Excel exposes dashboards to invalid dates, negative wastage where output exceeds input, skewed percentage averages, and zero audit trail. Our web application solves these problems strictly as a companion platform with zero write-back to ERP tables."

- **Transition:** *"Now let us look at the actual modules built into this application on Slide 3."*
- **Key Terms:** 6 spinning stages, 16 default machines, 3 shifts, Read-only ERP export.
- **Possible Supervisor Q&A:**
  - *Q: Does the app ever connect directly to the ERP database?*  
    **A:** "No, sir. `GET /api/health` even asserts `zero_erp_mutation: true`—ingestion begins strictly from user-uploaded CSV/XLS/XLSX files."

---

### Slide 3 — Project Modules *(1:00 – 2:00)*
> **Spoken Script:**  
> "Grouping related features cleanly, the codebase has 8 core functional modules. First, two-role Authentication and RBAC restricting login strictly to `admin` and `production_manager`. Second, Data Import and Batch Management supporting files up to 20 megabytes. Third, the Two-Tier Validation Lab for quarantining and fixing errors. Fourth, the Ratio-of-Sums KPI Engine. Fifth, Performance Trends and 16-Machine Comparison, which tracks machine stoppage in `production_records.downtime_mins` without needing a separate maintenance table. Sixth, Exception Detection and Scoped Threshold Rules. Seventh, the In-App Notification Hub—note these are in-app alerts, not email. Eighth, Reports and an immutable Audit Log. On GitHub, all 13 repository commits are under my username `jugumaya`, and exact team contribution boundaries can be confirmed with you."

- **Transition:** *"Next, Slide 4 shows how these modules work together from raw data to actionable insights."*
- **Key Terms:** 2-role RBAC (`admin`, `production_manager`), `downtime_mins`, Quarantine Lab, In-app notifications.
- **Possible Supervisor Q&A:**
  - *Q: Why are there only two user roles instead of operator or supervisor?*  
    **A:** "We consolidated system access to `admin` and `production_manager` enforced by a PostgreSQL CHECK constraint (`chk_users_role_allowed`); shift operator names are stored as optional `operator_name` metadata."

---

### Slide 4 — Major Functions & System Workflow *(2:00 – 3:15)*
> **Spoken Script:**  
> "Here is the exact data flow verified in code. Production data exported from the ERP enters through Data Import and goes immediately into Two-Tier Validation. Tier 1 checks structure like required fields, valid ISO dates, and valid machine IDs; Tier 2 checks physical mass balance such as output not exceeding input and duplicate keys. Notice the fork at Step 3: if any row fails, the batch enters the Quarantine Lab and stays blocked from shared KPIs until fixed with an audit note or soft-deleted with a reason and revalidated. Notice there is no extra supervisor approval gate in this normal release flow. Once `invalid_rows` equals zero, validated records feed Pandas Ratio-of-Sums KPI calculation, stage and machine performance analysis, rule-based exception detection—for low achievement, high wastage, or high downtime—and finally the Dashboard, in-app notifications, and PDF, Excel, or CSV reports. Underneath all steps, immutable audit logging and RBAC run continuously as cross-cutting controls."

- **Transition:** *"Let me now show the technology stack that powers this workflow on Slide 5."*
- **Key Terms:** Tier 1 & Tier 2 validation, `invalid_rows == 0`, Ratio-of-Sums, Cross-cutting audit logging.
- **Possible Supervisor Q&A:**
  - *Q: Do exceptions use machine learning or AI prediction?*  
    **A:** "No, sir. Exception detection is 100% deterministic and rule-based (`PRF-01/02`, `WST-01/02`, `DWN-01/02`) against configurable global and scoped thresholds."
  - *Q: Does the system send automated emails when an exception occurs?*  
    **A:** "No, sir—verified against `notification_service.py`, notifications are in-app alerts stored in `app_notifications` and shown in `NotificationModal.tsx`."

---

### Slide 5 — Technologies Used *(3:15 – 4:00)*
> **Spoken Script:**  
> "Slide 5 lists only the technologies verified in `package.json`, `requirements.txt`, and `alembic`. On the frontend, we use React 19, TypeScript 7, Vite 8, Tailwind CSS 4, and Chart.js 4. On the backend, Python 3.11+ runs FastAPI with Pydantic v2 schemas, Pandas, and NumPy for vectorized KPI math. Persistence uses Supabase PostgreSQL 15+ through SQLAlchemy 2.x, Psycopg 3, and Alembic migrations. Security uses REST APIs with Supabase Auth JWT verification and PostgreSQL two-role RBAC. For testing and tooling, we use `pytest`, TypeScript `tsc`, Git/GitHub, and Vercel/Render configs."

- **Transition:** *"Now let us trace how these technologies connect inside the actual GitHub source files on Slide 6."*
- **Key Terms:** FastAPI, Pydantic v2, Pandas/NumPy, SQLAlchemy 2.x, Psycopg 3, Alembic, JWKS JWT.
- **Possible Supervisor Q&A:**
  - *Q: Why did you choose FastAPI and Pandas instead of Node.js or Laravel?*  
    **A:** "FastAPI gives automatic Pydantic schema validation and OpenAPI docs, while Pandas and NumPy handle CSV/Excel parsing and Ratio-of-Sums aggregations cleanly in Python."

---

### Slide 6 — GitHub: From Input to Output *(4:00 – 4:45)*
> **Spoken Script:**  
> "Before opening GitHub, Slide 6 maps our exact input-to-output code path. Upload starts in `frontend/src/components/DataImportView.tsx`, which sends the spreadsheet via `App.tsx` to `backend/app/api/data_import.py` at `/api/upload-file/stage` and `/api/upload`. That router calls `data_import_service.py` and `validation_service.py` to execute Tier 1 and Tier 2 checks. Validated rows are stored via `backend/app/models/production.py` in PostgreSQL. Then `backend/app/services/kpi_service.py` computes weighted Ratio-of-Sums totals, which `backend/app/api/dashboard.py` serves at `/api/summary` back to `DashboardView.tsx`. Let me quickly open GitHub to show these exact files."

- **Transition:** *"Switching to GitHub for a 1-minute code walkthrough, followed by a 2-minute live demo."*
- **Key Terms:** `DataImportView.tsx`, `data_import.py`, `validation_service.py`, `production.py`, `kpi_service.py`, `dashboard.py`, `DashboardView.tsx`.
- **Possible Supervisor Q&A:**
  - *Q: Where is the `output <= input` rule actually enforced in code?*  
    **A:** "Inside `backend/app/services/validation_service.py` inside `validate_single_raw_record()`, which flags `INCONSISTENT_WASTAGE` if `output_qty_kg > input_qty_kg`."

---

### GitHub Code Walkthrough *(4:45 – 5:45)* & Live Demo *(5:45 – 7:45)*
*(Follow exact Checklists in Sections 4 & 5 below, then return to Slide 7.)*

---

### Slide 7 — Problems Faced During Internship *(7:45 – 8:40)*
> **Spoken Script:**  
> "Returning to the slides, Slide 7 summarizes five real technical problems I faced and solved. First, inconsistent Excel exports with bad dates and inverted weights (`output > input`) led us to build the Two-Tier Validation and Quarantine Lab. Second, averaging row percentages distorted unequal shift lots, which we fixed by computing Pandas Ratio-of-Sums (`SUM / SUM`) in `kpi_service.py`. Third, connecting SQLAlchemy and Psycopg 3 through Supabase PgBouncer caused prepared-statement errors, solved by setting `prepare_threshold=None` in `supabase_client.py`. Fourth, to stop client role spoofing, `dependencies.py` verifies roles directly against PostgreSQL. Fifth, `apiFetch()` handles `401` token refreshes while the backend blocks dirty exports with `HTTP 409`."

- **Transition:** *"Finally, Slide 8 outlines future improvements and my conclusion."*
- **Key Terms:** Ratio-of-Sums (`SUM/SUM`), `prepare_threshold=None` (PgBouncer), `HTTP 409 Conflict`, `401` token refresh.
- **Possible Supervisor Q&A:**
  - *Q: Why did `prepare_threshold=None` fix the Supabase database error?*  
    **A:** "Supabase's PgBouncer pooler operates in transaction mode and does not preserve Psycopg 3 server-side prepared statements across pooled connections, so disabling the threshold prevents duplicate prepared-statement crashes."

---

### Slide 8 — Future Work & Conclusion *(8:40 – 10:00)*
> **Spoken Script:**  
> "Slide 8 clearly distinguishes proposed future work from what is already built. First, if ERP API access is provided later, we can add read-only scheduled imports and move local `database/uploads/` staging to Supabase Storage or S3. Second, we can expand machine comparison analytics and dedicated maintenance tracking beyond `downtime_mins`. Third, we can add flexible report scheduling and optional email notifications on top of the current in-app alerts. Fourth, we plan to run our 18 authored `pytest` tests in CI/CD, add Playwright UI tests, and evaluate PostgreSQL Row-Level Security. In conclusion, the platform successfully turns raw spinning ERP exports into validated, weighted, and audit-traceable insights without modifying core ERP databases. Thank you, sir—I am happy to answer your questions."

- **Key Terms:** Supabase Storage/S3, CI/CD `pytest`, Playwright E2E, PostgreSQL RLS.
- **Possible Supervisor Q&A:**
  - *Q: What is the difference between your 18 `pytest` tests and your current verification status?*  
    **A:** "TypeScript `tsc`, Vite production build, Python `compileall`, and Alembic single-head checks all ran and passed; the 18 integration tests in `backend/tests/test_api.py` are authored and collected cleanly, and remain marked `NOT EXECUTED` offline because they require a live PostgreSQL database URL."

---

## 3. One-Page Paper Notes (Printable Speaking Cue Sheet)

- **0:00–1:00 (S1–S2):** Name: Jugumaya Saha Disha (`2320434`) | EuroBangla IT | Start: `15 Sep 2026` | Mock: `12 Dec 2026` | Companion app (NOT ERP replacement, Zero write-back) | 6 stages, 16 machines, 3 shifts.
- **1:00–2:00 (S3):** **8 Modules:** (1) 2-Role Auth/RBAC, (2) Data Import/Batches, (3) Validation Lab, (4) Ratio-of-Sums KPIs, (5) Trends & Machine Compare (`downtime_mins`), (6) Exceptions & Thresholds, (7) In-App Notifications, (8) Reports & Audit Log. *13 Git commits by `jugumaya`.*
- **2:00–3:15 (S4):** ERP Export → Import → Tier 1/2 Validation → **[Invalid → Quarantine Lab Edit/Delete → Revalidate]** | **[Valid (`invalid_rows==0`) → Ratio-of-Sums KPI → Analysis → Rule-Based Exceptions → Dashboard / In-App Alerts / PDF-XLSX-CSV]**. Audit & RBAC = cross-cutting! *No email, no real-time sensor, no AI.*
- **3:15–4:00 (S5):** React 19 + TS 7 + Vite 8 + Tailwind 4 + Chart.js | Python 3.11+ + FastAPI + Pydantic v2 + Pandas + NumPy | Supabase PostgreSQL 15+ + SQLAlchemy 2.x + Psycopg 3 + Alembic | JWT + 2-role RBAC | `pytest`, `tsc`, Git. *(No Laravel, No LLM.)*
- **4:00–4:45 (S6):** `DataImportView.tsx` → `App.tsx` → `data_import.py` → `validation_service.py` → `models/production.py` → `kpi_service.py` → `dashboard.py` → `DashboardView.tsx`.
- **4:45–5:45 (GitHub):** Open 5 tabs in browser: `DataImportView.tsx` → `data_import.py` → `validation_service.py` → `kpi_service.py` → `dashboard.py`.
- **5:45–7:45 (Live Demo):** Login/Dashboard → Import (`EuroBangla_Validation_Test_Sample.csv` / `Clean_Benchmark.csv`) → Validation Lab → KPI Analysis → Exceptions/Reports. *(Fallback: rendered PNGs in `docs/ui-svg`.)*
- **7:45–8:40 (S7):** Excel errors (`output>input`) → Quarantine | Avg-% skew → Ratio-of-Sums | PgBouncer crash → `prepare_threshold=None` | Role spoof → DB RBAC | 401 refresh + 409 export gate.
- **8:40–10:00 (S8):** Future = S3/Supabase Storage, CI `pytest` (18 tests) + Playwright, read-only ERP API, optional email & RLS. Close strong!

---

## 4. 1-Minute GitHub Walkthrough Checklist

**Repository:** `https://github.com/jugumaya/Spinning-Production-Performance`  
*(Pre-open these 5 files in browser tabs before 11:00 AM so you switch tabs instantaneously in 60 seconds!)*

1. **`0:00–0:12` — Tab 1 (`frontend/src/components/DataImportView.tsx`):**  
   Point to file upload dropzone and `stageSelectedFile` calling `/api/upload-file/stage` (shows where ERP CSV/XLSX enters).
2. **`0:12–0:24` — Tab 2 (`backend/app/api/data_import.py`):**  
   Point to `@router.post("/api/upload-file/stage")` and `@router.post("/api/upload")` (shows FastAPI receiving the file and delegating to `data_import_service`).
3. **`0:24–0:36` — Tab 3 (`backend/app/services/validation_service.py`):**  
   Point to `VALID_STAGES`, `validate_single_raw_record()`, and mass-balance check (`output_qty_kg > input_qty_kg` → `INCONSISTENT_WASTAGE`).
4. **`0:36–0:48` — Tab 4 (`backend/app/services/kpi_service.py`):**  
   Point to `compute_aggregates_from_records()` filtering `r.is_valid and not is_deleted` and computing `(tot_out / tot_tgt) * 100.0` (Ratio-of-Sums).
5. **`0:48–1:00` — Tab 5 (`backend/app/api/dashboard.py` & `frontend/src/components/DashboardView.tsx`):**  
   Point to `GET /api/summary` returning `{ aggregates, shifts, stages, machines }` directly into `DashboardView.tsx`.

---

## 5. 2-Minute Live Demo Checklist (With Safe Fallbacks)

**Pre-Check Before 11:00 AM:** Start backend (`uvicorn backend.app.main:app --port 8000`) and frontend (`npm run dev`), confirm `/api/health` returns `200`, and have `public/EuroBangla_Clean_Production_Benchmark.csv` and `public/EuroBangla_Validation_Test_Sample.csv` ready on Desktop.

1. **`0:00–0:25` — Login & Executive Dashboard:**  
   Show Supabase Auth login (or active session), point out the 6 KPI cards, shift comparison, and `ActiveDatasetBar`.
2. **`0:25–0:45` — Data Import:**  
   Open **Data Import**, show the 8 required + 4 optional ERP schema spec, and show staging / batch list.
3. **`0:45–1:15` — Validation Lab:**  
   Switch to **Validation Lab** on `EuroBangla_Validation_Test_Sample.csv` (or show an existing quarantined batch) to demonstrate defective rows blocked from KPIs (`NEGATIVE_QTY`, `INCONSISTENT_WASTAGE`, `INVALID_DATE`) and the audited **Edit** modal requiring an `audit_note`.
4. **`1:15–1:35` — KPI & Machine Analysis:**  
   Open **KPI Calculation & Analysis** / **Machine Analysis**, toggle a stage filter (`Ring Spinning`), and show `Chart.js` trends + `downtime_mins` comparison.
5. **`1:35–2:00` — Exception Detection & Reports:**  
   Show **Exception Detection** (`New Alert` → `Resolved` workflow) and **Reports & Export** preview (`PDF`/`XLSX`/`CSV`).
- **Safe Fallback Rule:** If Supabase/internet disconnects during the mock review, immediately open the verified high-res UI renders (`02_login_page`, `03_dashboard`, `04_data_import`, `05_validation_lab`, `06_kpi_analysis`, `08_exception_detection`, `10_reports_export`) without fabricating data.

---

## 6. Final List of Missing Information to Fill In Before Presenting

Please fill in these **3 placeholders** directly on **Slide 1** and **Slide 2** (and in your spoken script) before `12 December 2026, 11:00 AM`:

1. **Internship Supervisor Name:** Currently `[Placeholder: Internship Supervisor Name]` on Slide 1.
2. **Project Opening Date:** Currently `[Placeholder: Project Opening Date]` on Slide 2 (only GitHub start `30 Nov 2026` and benchmark CSV date `26 Oct 2026` exist in files).
3. **Official Internship End Date & Total Duration:** Currently `[Placeholder: End Date / Duration]` on Slide 2 (only start date `15 September 2026` and mock presentation `12 December 2026` are confirmed).
4. *(Optional confirmation)* **Personal Contribution Split on Slide 3:** Confirm whether all 8 modules were solely developed by you (`jugumaya` authored all 13 GitHub commits) or if any module was shared with a teammate.
