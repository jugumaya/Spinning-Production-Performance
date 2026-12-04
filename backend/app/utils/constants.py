"""Canonical spinning stages, shift display labels, plant machines, and production benchmark constants."""

# Baseline wastage tolerance thresholds (%) per spinning stage used for default rule initialization.
DEFAULT_STAGE_WASTAGE_DICT = {
    "Blow Room": {"warning_pct": 4.5, "critical_pct": 6.5},
    "Carding": {"warning_pct": 5.5, "critical_pct": 7.5},
    "Drawing": {"warning_pct": 1.2, "critical_pct": 2.0},
    "Simplex": {"warning_pct": 1.2, "critical_pct": 2.0},
    "Ring Spinning": {"warning_pct": 2.5, "critical_pct": 4.0},
    "Winding": {"warning_pct": 2.0, "critical_pct": 3.5},
}

VALID_SHIFT_NAMES = ["Shift A", "Shift B", "Shift C"]

SHIFT_DISPLAY_LABELS = {
    "Shift A": "Shift A (Morning Shift)",
    "Shift B": "Shift B (Evening Shift)",
    "Shift C": "Shift C (Night Shift)",
}


def format_shift_label(shift_name) -> str:
    """Normalize shift variants (e.g., 'morning', 'Shift A') into canonical display labels."""
    if shift_name is None:
        return ""
    raw = str(shift_name).strip()
    if not raw:
        return ""
    if raw in SHIFT_DISPLAY_LABELS:
        return SHIFT_DISPLAY_LABELS[raw]
    lowered = raw.lower()
    if lowered in {"shift a", "shift a (morning shift)", "morning", "morning shift"} or lowered.startswith("shift a"):
        return SHIFT_DISPLAY_LABELS["Shift A"]
    if lowered in {"shift b", "shift b (evening shift)", "evening", "evening shift"} or lowered.startswith("shift b"):
        return SHIFT_DISPLAY_LABELS["Shift B"]
    if lowered in {"shift c", "shift c (night shift)", "night", "night shift"} or lowered.startswith("shift c"):
        return SHIFT_DISPLAY_LABELS["Shift C"]
    return raw

# Registered machine IDs grouped by their authoritative spinning stage.
DEFAULT_STAGE_MACHINES = {
    "Blow Room": ["BR-01", "BR-02"],
    "Carding": ["CD-01", "CD-02", "CD-03"],
    "Drawing": ["DR-01", "DR-02"],
    "Simplex": ["SX-01", "SX-02"],
    "Ring Spinning": ["RF-01", "RF-02", "RF-03", "RF-04", "RF-08"],
    "Winding": ["WN-01", "WN-02"],
}

VALID_STAGE_NAMES = list(DEFAULT_STAGE_WASTAGE_DICT.keys())


def get_canonical_machine_stage_map() -> dict[str, str]:
    """Invert `DEFAULT_STAGE_MACHINES` into a `{machine_id: stage_name}` lookup dictionary."""
    mapping: dict[str, str] = {}
    for stage_name, machines in DEFAULT_STAGE_MACHINES.items():
        for machine_id in machines:
            mapping[machine_id] = stage_name
    return mapping

# Optional benchmark production records seeded only when ENABLE_DEMO_SEED=true.
INITIAL_RAW_BENCHMARK = [
    {"production_order_id": "PO-2026-1020", "log_date": "2026-10-24", "stage_name": "Blow Room", "machine_id": "BR-01", "shift_name": "Shift A", "output_qty_kg": 3450.0, "target_qty_kg": 3500.0, "input_qty_kg": 3650.0, "downtime_mins": 15, "batch_no": "LOT-CTN-401", "operator_name": "Mohammad Ali", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1021", "log_date": "2026-10-24", "stage_name": "Blow Room", "machine_id": "BR-02", "shift_name": "Shift B", "output_qty_kg": 3380.0, "target_qty_kg": 3500.0, "input_qty_kg": 3620.0, "downtime_mins": 25, "batch_no": "LOT-CTN-401", "operator_name": "Sohel Rana", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1022", "log_date": "2026-10-25", "stage_name": "Carding", "machine_id": "CD-01", "shift_name": "Shift A", "output_qty_kg": 3210.0, "target_qty_kg": 3300.0, "input_qty_kg": 3380.0, "downtime_mins": 10, "batch_no": "LOT-CTN-401", "operator_name": "Rafiqul Islam", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1023", "log_date": "2026-10-25", "stage_name": "Carding", "machine_id": "CD-02", "shift_name": "Shift B", "output_qty_kg": 3150.0, "target_qty_kg": 3300.0, "input_qty_kg": 3350.0, "downtime_mins": 35, "batch_no": "LOT-CTN-401", "operator_name": "Kamal Hossain", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1024", "log_date": "2026-10-26", "stage_name": "Carding", "machine_id": "CD-03", "shift_name": "Shift A", "output_qty_kg": 3050.0, "target_qty_kg": 3300.0, "input_qty_kg": 3340.0, "downtime_mins": 40, "batch_no": "LOT-CTN-402", "operator_name": "Jashim Uddin", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1025", "log_date": "2026-10-24", "stage_name": "Drawing", "machine_id": "DR-01", "shift_name": "Shift A", "output_qty_kg": 3180.0, "target_qty_kg": 3200.0, "input_qty_kg": 3230.0, "downtime_mins": 5, "batch_no": "LOT-CTN-401", "operator_name": "Abdul Jabbar", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1026", "log_date": "2026-10-25", "stage_name": "Drawing", "machine_id": "DR-02", "shift_name": "Shift B", "output_qty_kg": 3120.0, "target_qty_kg": 3200.0, "input_qty_kg": 3175.0, "downtime_mins": 20, "batch_no": "LOT-CTN-401", "operator_name": "Harun-or-Rashid", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1027", "log_date": "2026-10-26", "stage_name": "Simplex", "machine_id": "SX-01", "shift_name": "Shift A", "output_qty_kg": 3080.0, "target_qty_kg": 3100.0, "input_qty_kg": 3125.0, "downtime_mins": 10, "batch_no": "LOT-CTN-401", "operator_name": "Shahidul Islam", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1028", "log_date": "2026-10-26", "stage_name": "Simplex", "machine_id": "SX-02", "shift_name": "Shift C", "output_qty_kg": 2990.0, "target_qty_kg": 3100.0, "input_qty_kg": 3045.0, "downtime_mins": 30, "batch_no": "LOT-CTN-401", "operator_name": "Anwar Hossain", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1029", "log_date": "2026-10-24", "stage_name": "Ring Spinning", "machine_id": "RF-01", "shift_name": "Shift A", "output_qty_kg": 3010.0, "target_qty_kg": 3100.0, "input_qty_kg": 3085.0, "downtime_mins": 20, "batch_no": "LOT-CTN-401", "operator_name": "Karim Uddin", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1030", "log_date": "2026-10-25", "stage_name": "Ring Spinning", "machine_id": "RF-02", "shift_name": "Shift B", "output_qty_kg": 2980.0, "target_qty_kg": 3100.0, "input_qty_kg": 3055.0, "downtime_mins": 15, "batch_no": "LOT-CTN-401", "operator_name": "Azizul Haque", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1031", "log_date": "2026-10-25", "stage_name": "Ring Spinning", "machine_id": "RF-03", "shift_name": "Shift C", "output_qty_kg": 2850.0, "target_qty_kg": 3100.0, "input_qty_kg": 2930.0, "downtime_mins": 50, "batch_no": "LOT-CTN-401", "operator_name": "Karim Uddin", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1032", "log_date": "2026-10-26", "stage_name": "Ring Spinning", "machine_id": "RF-08", "shift_name": "Shift A", "output_qty_kg": 2420.0, "target_qty_kg": 3100.0, "input_qty_kg": 2510.0, "downtime_mins": 85, "batch_no": "LOT-CTN-402", "operator_name": "Selim Reza", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1033", "log_date": "2026-10-26", "stage_name": "Winding", "machine_id": "WN-01", "shift_name": "Shift A", "output_qty_kg": 2980.0, "target_qty_kg": 3000.0, "input_qty_kg": 3020.0, "downtime_mins": 10, "batch_no": "LOT-CTN-401", "operator_name": "Babul Akter", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-1034", "log_date": "2026-10-26", "stage_name": "Winding", "machine_id": "WN-02", "shift_name": "Shift B", "output_qty_kg": 2940.0, "target_qty_kg": 3000.0, "input_qty_kg": 2985.0, "downtime_mins": 15, "batch_no": "LOT-CTN-401", "operator_name": "Nasir Uddin", "yarn_count": "30s Ne Combed"},
]

# Intentional multi-defect test rows used by `/api/production/run-validation-tests` when QA test mode is enabled.
VALIDATION_TEST_SAMPLE_RECORDS = [
    {"production_order_id": "PO-2026-TEST1", "log_date": "2026-10-26", "stage_name": "Ring Spinning", "machine_id": "RF-01", "shift_name": "Shift A", "output_qty_kg": 590, "target_qty_kg": 600, "input_qty_kg": 605, "downtime_mins": 10, "batch_no": "TEST-B1", "operator_name": "Jahid Hasan", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-TEST2", "log_date": "2026-10-26", "stage_name": "Ring Spinning", "machine_id": "RF-02", "shift_name": "Shift A", "output_qty_kg": -450, "target_qty_kg": 600, "input_qty_kg": 500, "downtime_mins": 15, "batch_no": "TEST-B2", "operator_name": "Faruk Hossain", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-TEST3", "log_date": "2026-10-26", "stage_name": "Carding", "machine_id": "CD-01", "shift_name": "Shift A", "output_qty_kg": 1200, "target_qty_kg": 0, "input_qty_kg": 1260, "downtime_mins": 20, "batch_no": "TEST-B3", "operator_name": "Mizanur Rahman", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-TEST4", "log_date": "2026-10-26", "stage_name": "", "machine_id": "CD-02", "shift_name": "Shift A", "output_qty_kg": 1180, "target_qty_kg": 1250, "input_qty_kg": 1240, "downtime_mins": 15, "batch_no": "TEST-B4", "operator_name": "Selim Mia", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-TEST5", "log_date": "2026-10-26", "stage_name": "Blow Room", "machine_id": "BR-01", "shift_name": "Shift A", "output_qty_kg": 5200, "target_qty_kg": 5000, "input_qty_kg": 4900, "downtime_mins": 10, "batch_no": "TEST-B5", "operator_name": "Habibur Rahman", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-TEST6", "log_date": "2026-10-26", "stage_name": "Ring Spinning", "machine_id": "RF-01", "shift_name": "Shift A", "output_qty_kg": 585, "target_qty_kg": 600, "input_qty_kg": 600, "downtime_mins": 12, "batch_no": "TEST-B6", "operator_name": "Jahid Hasan", "yarn_count": "30s Ne Combed"},
    {"production_order_id": "PO-2026-TEST7", "log_date": "invalid-date", "stage_name": "Simplex", "machine_id": "SX-01", "shift_name": "Shift B", "output_qty_kg": 1150, "target_qty_kg": 1200, "input_qty_kg": 1170, "downtime_mins": 18, "batch_no": "TEST-B7", "operator_name": "Kabir Hossain", "yarn_count": "30s Ne Combed"}
]

