"""Canonical spinning stages, shift display labels, plant machines, and maintenance reason codes."""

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

# Standardized root-cause codes used by the maintenance incident log and downtime classification.
STANDARD_REASON_CODES = [
    {"code": "ELEC-INV", "category": "Electrical", "name": "VFD Inverter Frequency Trip", "description": "Variable frequency drive controller faulted due to thermal overload or voltage spike.", "default_type": "unscheduled"},
    {"code": "ELEC-MTR", "category": "Electrical", "name": "Main Spindle Motor Overheat", "description": "Motor winding temperature sensor exceeded safety cutoff limits.", "default_type": "unscheduled"},
    {"code": "ELEC-SEN", "category": "Electrical", "name": "Optical Sliver / End-Break Sensor Fault", "description": "Photoelectric stop-motion sensor misaligned or lens blinded by cotton fly.", "default_type": "unscheduled"},
    {"code": "ELEC-PWR", "category": "Electrical", "name": "Transformer Phase Fluctuation", "description": "Grid supply phase drop or power generator switchover delay.", "default_type": "unscheduled"},
    {"code": "MECH-BRG", "category": "Mechanical", "name": "Roller Bearing Failure / Seizure", "description": "High-speed drafting or spindle bolster bearing excessive vibration/noise.", "default_type": "unscheduled"},
    {"code": "MECH-BLT", "category": "Mechanical", "name": "Spindle Tape / Flat Drive Belt Snap", "description": "Transmission belt snapped or tensioner pulley jumped groove.", "default_type": "unscheduled"},
    {"code": "MECH-TRV", "category": "Mechanical", "name": "Ring Traveler Distortion / Track Jam", "description": "Worn traveler caught on ring flange resulting in repeated yarn breaks.", "default_type": "unscheduled"},
    {"code": "MECH-GEAR", "category": "Mechanical", "name": "Draft Gearbox Mesh Disengagement", "description": "Change gear teeth worn or pinion lock loosened during run.", "default_type": "unscheduled"},
    {"code": "PNEU-SUC", "category": "Pneumatic", "name": "Pneumafil Suction Drop", "description": "Negative suction pressure below 45 mbar threshold; broken end evacuation failed.", "default_type": "unscheduled"},
    {"code": "PNEU-VLV", "category": "Pneumatic", "name": "Doffing Arm Pneumatic Solenoid Valve Leak", "description": "Compressed air leakage on automatic cop gripper arm actuator.", "default_type": "unscheduled"},
    {"code": "PREV-CLOTH", "category": "Preventive / Routine", "name": "Card Clothing / Wire Grinding Cycle", "description": "Scheduled maintenance dressing of metallic card wire teeth and flats.", "default_type": "scheduled"},
    {"code": "PREV-COT", "category": "Preventive / Routine", "name": "Drafting Cot Buffing & Replacement", "description": "Top drafting cot grinding, eccentricity check, and shore hardness measurement.", "default_type": "scheduled"},
    {"code": "PREV-CAL", "category": "Preventive / Routine", "name": "Electronic Auto-leveler Calibration", "description": "Drawing sliver CV% sensor zero-point tuning using reference calibration sliver.", "default_type": "scheduled"},
    {"code": "PREV-LUB", "category": "Preventive / Routine", "name": "Spindle Bolster & Gearbox Lubrication", "description": "Synthetic spindle oil replenishment and high-temp grease application on main bearings.", "default_type": "scheduled"},
    {"code": "OPS-CLEAN", "category": "Operational / Cleaning", "name": "Chute Waste Evacuation & Filter Cleaning", "description": "Periodic clearing of opening roller trash chamber and micro-dust baghouse filter.", "default_type": "scheduled"}
]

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

# Optional demo maintenance log records seeded only when ENABLE_DEMO_SEED=true.
INITIAL_MAINTENANCE_INCIDENTS_DATA = [
    {
        "id": "MNT-2026-001", "machine_id": "RF-03", "stage_name": "Ring Spinning", "shift_name": "Shift A",
        "log_date": "2026-10-24", "duration_mins": 82, "downtime_type": "unscheduled", "reason_code": "ELEC-INV",
        "reason_category": "Electrical", "description": "Main spindle drafting motor VFD inverter tripped on thermal overload during high-speed cops spinning cycle.",
        "corrective_action": "Inverter cabinet cooling fan air intake filter descaled; thermal heatsink paste reapplied; frequency drive reset and load-tested for 15 mins at 18,500 RPM.",
        "technician_name": "Engr. Al-Amin (Lead Electrical Engr)", "status": "Resolved", "production_order_id": "PO-2026-1042",
        "estimated_output_loss_kg": 85, "created_at": "2026-10-24T09:12:00Z", "resolved_at": "2026-10-24T10:34:00Z"
    },
    {
        "id": "MNT-2026-002", "machine_id": "CD-02", "stage_name": "Carding", "shift_name": "Shift A",
        "log_date": "2026-10-24", "duration_mins": 25, "downtime_type": "scheduled", "reason_code": "PREV-CLOTH",
        "reason_category": "Preventive / Routine", "description": "Scheduled card cylinder metallic wire dressing, strip gauge check, and revolving flat sharpening.",
        "corrective_action": "Dual-pass motorized grinding stone pass executed across metallic cylinder teeth; flat-to-cylinder clearance verified with 0.15mm leaf gauge.",
        "technician_name": "Rashidul Hasan (Carding Specialist)", "status": "Resolved", "production_order_id": "PO-2026-1042",
        "estimated_output_loss_kg": 24, "created_at": "2026-10-24T11:00:00Z", "resolved_at": "2026-10-24T11:25:00Z"
    },
    {
        "id": "MNT-2026-003", "machine_id": "BR-01", "stage_name": "Blow Room", "shift_name": "Shift A",
        "log_date": "2026-10-24", "duration_mins": 20, "downtime_type": "scheduled", "reason_code": "OPS-CLEAN",
        "reason_category": "Operational / Cleaning", "description": "Shift-end trash evacuation and micro-dust filter cleaning under heavy chute feed.",
        "corrective_action": "Pneumatic waste duct emptied; heavy foreign matter magnetic trap inspected and cleaned.",
        "technician_name": "Habibur Rahman (Operator)", "status": "Resolved", "production_order_id": "PO-2026-1042",
        "estimated_output_loss_kg": 35, "created_at": "2026-10-24T13:40:00Z", "resolved_at": "2026-10-24T14:00:00Z"
    },
    {
        "id": "MNT-2026-004", "machine_id": "RF-02", "stage_name": "Ring Spinning", "shift_name": "Shift B",
        "log_date": "2026-10-24", "duration_mins": 40, "downtime_type": "unscheduled", "reason_code": "MECH-BLT",
        "reason_category": "Mechanical", "description": "Section 4 endless spindle driving tape frayed, slipped off tension jockey pulley, causing 24 spindles to stall.",
        "corrective_action": "Defective Habasit spindle tape cut out; new thermo-welded synthetic tape spliced and tension calibrated with tensiometer.",
        "technician_name": "Engr. Al-Amin", "status": "Resolved", "production_order_id": "PO-2026-1043",
        "estimated_output_loss_kg": 42, "created_at": "2026-10-24T17:15:00Z", "resolved_at": "2026-10-24T17:55:00Z"
    },
    {
        "id": "MNT-2026-005", "machine_id": "WN-01", "stage_name": "Winding", "shift_name": "Shift B",
        "log_date": "2026-10-24", "duration_mins": 30, "downtime_type": "unscheduled", "reason_code": "PNEU-SUC",
        "reason_category": "Pneumatic", "description": "Autoconer central suction vacuum chamber pressure dropped below 42 mbar, failing yarn end capture during automatic splicing.",
        "corrective_action": "Vacuum exhaust wire mesh cleaned of accumulated lint and fiber fly; suction booster damper seal replaced.",
        "technician_name": "Monir Hossain", "status": "Resolved", "production_order_id": "PO-2026-1043",
        "estimated_output_loss_kg": 28, "created_at": "2026-10-24T20:10:00Z", "resolved_at": "2026-10-24T20:40:00Z"
    },
    {
        "id": "MNT-2026-006", "machine_id": "SX-01", "stage_name": "Simplex", "shift_name": "Shift C",
        "log_date": "2026-10-25", "duration_mins": 35, "downtime_type": "scheduled", "reason_code": "PREV-COT",
        "reason_category": "Preventive / Routine", "description": "Scheduled drafting top roller cot inspection, hardness gauging, and micro-buffing cycle.",
        "corrective_action": "16 front top drafting cots replaced with precision buffed 68 Shore A nitrile rollers.",
        "technician_name": "Tariqul Islam", "status": "Resolved", "production_order_id": "PO-2026-1045",
        "estimated_output_loss_kg": 30, "created_at": "2026-10-25T03:00:00Z", "resolved_at": "2026-10-25T03:35:00Z"
    },
    {
        "id": "MNT-2026-007", "machine_id": "RF-04", "stage_name": "Ring Spinning", "shift_name": "Shift A",
        "log_date": "2026-10-26", "duration_mins": 55, "downtime_type": "unscheduled", "reason_code": "MECH-BRG",
        "reason_category": "Mechanical", "description": "Front bottom fluted drafting roller bearing overheating, producing excessive axial runout and vibration.",
        "corrective_action": "Bearing assembly extracted using hydraulic puller; new SKF sealed needle roller bearing seated and torqued to specification.",
        "technician_name": "Engr. Al-Amin", "status": "Resolved", "production_order_id": "PO-2026-1047",
        "estimated_output_loss_kg": 56, "created_at": "2026-10-26T08:20:00Z", "resolved_at": "2026-10-26T09:15:00Z"
    },
    {
        "id": "MNT-2026-008", "machine_id": "CD-03", "stage_name": "Carding", "shift_name": "Shift B",
        "log_date": "2026-10-26", "duration_mins": 45, "downtime_type": "scheduled", "reason_code": "PREV-CAL",
        "reason_category": "Preventive / Routine", "description": "Scheduled electronic silver count auto-leveler calibration and feed roll sensor tuning.",
        "corrective_action": "Electronic sensor displacement zeroed with 5k calibrated reference sliver test run.",
        "technician_name": "Rashidul Hasan", "status": "Resolved", "production_order_id": "PO-2026-1048",
        "estimated_output_loss_kg": 40, "created_at": "2026-10-26T16:00:00Z", "resolved_at": "2026-10-26T16:45:00Z"
    },
    {
        "id": "MNT-2026-009", "machine_id": "RF-01", "stage_name": "Ring Spinning", "shift_name": "Shift C",
        "log_date": "2026-10-26", "duration_mins": 35, "downtime_type": "unscheduled", "reason_code": "ELEC-MTR",
        "reason_category": "Electrical", "description": "Spindle motor thermal overload circuit breaker tripped due to excessive room temperature following humidification nozzle clog.",
        "corrective_action": "Investigation in progress: Humidification nozzle cluster purged; motor winding megger test underway before restart authorization.",
        "technician_name": "Engr. Al-Amin", "status": "In Progress", "production_order_id": "PO-2026-1049",
        "estimated_output_loss_kg": 38, "created_at": "2026-10-26T23:10:00Z"
    },
    {
        "id": "MNT-2026-010", "machine_id": "DR-02", "stage_name": "Drawing", "shift_name": "Shift A",
        "log_date": "2026-10-27", "duration_mins": 60, "downtime_type": "scheduled", "reason_code": "PREV-LUB",
        "reason_category": "Preventive / Routine", "description": "Bi-weekly planned coiler head gearbox fluid flush and differential drive lubrication.",
        "corrective_action": "Pending: Scheduled for maintenance team execution during planned morning shift shutdown window.",
        "technician_name": "Anisul Haque (Drawing Section Lead)", "status": "Scheduled", "production_order_id": "PO-2026-1051",
        "estimated_output_loss_kg": 50, "created_at": "2026-10-27T07:00:00Z"
    }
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

