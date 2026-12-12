"""Vectorized ratio-of-sums KPI aggregation service powered by Pandas and NumPy.

Architectural Role (Domain / Service Layer):
- Contains pure, stateless KPI calculation math decoupled from HTTP routes and SQLAlchemy sessions.
- Called by `services/dashboard_service.py`, `services/data_import_service.py`,
  `services/report_service.py` to keep KPI definitions identical across dashboards and exports.
- Core Formulas (ratio-of-sums across aggregated kg totals):
  * Target Achievement (%) = (SUM(output_qty_kg) / SUM(target_qty_kg)) * 100
  * Net Wastage (kg)       = SUM(input_qty_kg) - SUM(output_qty_kg)
  * Wastage (%)            = (Net Wastage kg / SUM(input_qty_kg)) * 100
  * Spinning Yield (%)     = (SUM(output_qty_kg) / SUM(input_qty_kg)) * 100
"""
# Standard library typing helpers
from typing import Any, Dict, List

# Vectorized numeric array and DataFrame aggregation engines
import numpy as np
import pandas as pd

# Shared Pydantic contract describing normalized production rows passed from DB/validation services
from backend.app.schemas import ProductionRecordSchema
from backend.app.utils.constants import is_valid_machine_id

def compute_aggregates_from_records(records: List[ProductionRecordSchema]) -> Dict[str, Any]:
    """Vectorized calculation of KPI aggregates using Pandas across plant, shift, stage, machine, and date slices."""
    # Return a zero-initialized KPI payload when no records exist so frontend cards render cleanly without NaN errors.
    if not records:
        return {
            "aggregates": {
                "total_output_kg": 0.0, "total_target_kg": 0.0, "average_achievement_pct": 0.0,
                "total_input_kg": 0.0, "net_wastage_kg": 0.0, "average_wastage_pct": 0.0,
                "spinning_yield_pct": 0.0, "unique_machines_count": 0,
                "total_downtime_mins": 0, "total_records": 0, "valid_records_count": 0,
                "invalid_records_count": 0, "active_exceptions_count": 0, "critical_exceptions_count": 0
            },
            "shifts": {}, "stages": {}, "machines": [], "dates": []
        }

    # Skip invalid or soft-deleted rows because quarantined data must never distort mill KPI totals.
    data = [
        r.dict() if hasattr(r, 'dict') else r.model_dump()
        for r in records
        if r.is_valid and not getattr(r, "is_deleted", False)
    ]
    # Return zeroed KPIs while still preserving the quarantined record count when all rows failed validation.
    if not data:
        return {
            "aggregates": {
                "total_output_kg": 0.0, "total_target_kg": 0.0, "average_achievement_pct": 0.0,
                "total_input_kg": 0.0, "net_wastage_kg": 0.0, "average_wastage_pct": 0.0,
                "spinning_yield_pct": 0.0, "unique_machines_count": 0,
                "total_downtime_mins": 0, "total_records": len(records), "valid_records_count": 0,
                "invalid_records_count": len(records), "active_exceptions_count": 0, "critical_exceptions_count": 0
            },
            "shifts": {}, "stages": {}, "machines": [], "dates": []
        }

    # Load validated records into Pandas so sum aggregations execute cleanly in C/NumPy vector loops.
    df = pd.DataFrame(data)
    # Coerce quantity columns defensively so non-finite numbers become 0.0 instead of poisoning sums.
    for col in ["output_qty_kg", "target_qty_kg", "input_qty_kg", "downtime_mins"]:
        df[col] = pd.to_numeric(df[col], errors="coerce").replace([np.inf, -np.inf], np.nan).fillna(0.0)

    # Plant-wide ratio-of-sums KPIs (never average of row percentages, which skews unequal batch sizes).
    tot_out = float(df["output_qty_kg"].sum())
    tot_tgt = float(df["target_qty_kg"].sum())
    tot_inp = float(df["input_qty_kg"].sum())
    net_wst = round(tot_inp - tot_out, 2)
    tot_dwn = int(df["downtime_mins"].sum())

    # Compute overall percentages using total kg denominators while guarding against zero divisors.
    avg_ach = round((tot_out / tot_tgt) * 100.0, 2) if tot_tgt > 0 else 0.0
    avg_wst = round((net_wst / tot_inp) * 100.0, 2) if tot_inp > 0 else 0.0
    spin_yld = round((tot_out / tot_inp) * 100.0, 2) if tot_inp > 0 else 0.0
    # Exclude placeholder machine tokens (e.g., UNKNOWN) before counting active mill assets.
    valid_machine_df = df[df["machine_id"].apply(is_valid_machine_id)]
    unique_machines = int(valid_machine_df["machine_id"].astype(str).str.strip().nunique())


    #Here, the function compute_aggregates_from_records() calculates the production KPIs using the Ratio-of-Sums method.
    # Group breakdowns (each slice recalculates ratio-of-sums independently)
    shifts = {}
    for shift, group in df.groupby("shift_name"):
        s_out = float(group["output_qty_kg"].sum())
        s_tgt = float(group["target_qty_kg"].sum())
        s_inp = float(group["input_qty_kg"].sum())
        s_wst = round(s_inp - s_out, 2)
        shifts[shift] = {
            "output_kg": s_out,
            "target_kg": s_tgt,
            "input_kg": s_inp,
            "achievement_pct": round((s_out / s_tgt) * 100.0, 2) if s_tgt > 0 else 0.0,
            "wastage_kg": s_wst,
            "wastage_pct": round((s_wst / s_inp) * 100.0, 2) if s_inp > 0 else 0.0,
            "spinning_yield_pct": round((s_out / s_inp) * 100.0, 2) if s_inp > 0 else 0.0,
            "yield_pct": round((s_out / s_inp) * 100.0, 2) if s_inp > 0 else 0.0,
            "downtime_mins": int(group["downtime_mins"].sum()),
            "count": len(group)
        }

    # Compute per-stage KPIs across the 6 spinning stages (Blow Room -> Winding).
    stages = {}
    for stg, group in df.groupby("stage_name"):
        stg_out = float(group["output_qty_kg"].sum())
        stg_tgt = float(group["target_qty_kg"].sum())
        stg_inp = float(group["input_qty_kg"].sum())
        stg_wst = round(stg_inp - stg_out, 2)
        stages[stg] = {
            "output_kg": stg_out,
            "target_kg": stg_tgt,
            "input_kg": stg_inp,
            "achievement_pct": round((stg_out / stg_tgt) * 100.0, 2) if stg_tgt > 0 else 0.0,
            "wastage_kg": stg_wst,
            "wastage_pct": round((stg_wst / stg_inp) * 100.0, 2) if stg_inp > 0 else 0.0,
            "spinning_yield_pct": round((stg_out / stg_inp) * 100.0, 2) if stg_inp > 0 else 0.0,
            "yield_pct": round((stg_out / stg_inp) * 100.0, 2) if stg_inp > 0 else 0.0,
            "downtime_mins": int(group["downtime_mins"].sum()),
            "count": len(group)
        }

    # Aggregate individual machine metrics strictly across validated machine IDs.
    machines = []
    for m_id, group in valid_machine_df.groupby("machine_id"):
        m_out = float(group["output_qty_kg"].sum())
        m_tgt = float(group["target_qty_kg"].sum())
        m_inp = float(group["input_qty_kg"].sum())
        m_wst = round(m_inp - m_out, 2)
        machines.append({
            "machine_id": str(m_id).strip(),
            "stage_name": str(group["stage_name"].iloc[0]),
            "output_kg": m_out,
            "target_kg": m_tgt,
            "input_kg": m_inp,
            "wastage_kg": m_wst,
            "achievement_pct": round((m_out / m_tgt) * 100.0, 2) if m_tgt > 0 else 0.0,
            "wastage_pct": round((m_wst / m_inp) * 100.0, 2) if m_inp > 0 else 0.0,
            "spinning_yield_pct": round((m_out / m_inp) * 100.0, 2) if m_inp > 0 else 0.0,
            "yield_pct": round((m_out / m_inp) * 100.0, 2) if m_inp > 0 else 0.0,
            "downtime_mins": int(group["downtime_mins"].sum()),
            "records_count": len(group)
        })

    # Build chronological daily trend points later sorted ascending by ISO date.
    dates = []
    for d_val, group in df.groupby("log_date"):
        d_out = float(group["output_qty_kg"].sum())
        d_tgt = float(group["target_qty_kg"].sum())
        d_inp = float(group["input_qty_kg"].sum())
        d_wst = round(d_inp - d_out, 2)
        dates.append({
            "date": str(d_val),
            "output_kg": d_out,
            "target_kg": d_tgt,
            "input_kg": d_inp,
            "wastage_kg": d_wst,
            "achievement_pct": round((d_out / d_tgt) * 100.0, 2) if d_tgt > 0 else 0.0,
            "wastage_pct": round((d_wst / d_inp) * 100.0, 2) if d_inp > 0 else 0.0,
            "spinning_yield_pct": round((d_out / d_inp) * 100.0, 2) if d_inp > 0 else 0.0,
            "yield_pct": round((d_out / d_inp) * 100.0, 2) if d_inp > 0 else 0.0,
            "downtime_mins": int(group["downtime_mins"].sum()),
            "records_count": len(group)
        })

    # Track total vs quarantined counts so dashboard callers can enrich exception counts afterwards.
    valid_cnt = len(data)
    inv_cnt = len(records) - valid_cnt

    return {
        "aggregates": {
            "total_output_kg": tot_out,
            "total_target_kg": tot_tgt,
            "average_achievement_pct": avg_ach,
            "total_input_kg": tot_inp,
            "net_wastage_kg": net_wst,
            "average_wastage_pct": avg_wst,
            "spinning_yield_pct": spin_yld,
            "unique_machines_count": unique_machines,
            "total_downtime_mins": tot_dwn,
            "total_records": len(records),
            "valid_records_count": valid_cnt,
            "invalid_records_count": inv_cnt,
            "active_exceptions_count": 0,
            "critical_exceptions_count": 0
        },
        "shifts": shifts,
        "stages": stages,
        "machines": machines,
        "dates": sorted(dates, key=lambda x: x["date"])
    }
