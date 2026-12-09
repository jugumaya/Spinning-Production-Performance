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

# Placeholder strings that must not be counted as real spinning machines in KPI or validation checks.
INVALID_MACHINE_TOKENS = {
    "", "UNKNOWN", "M-UNKNOWN", "NULL", "NONE", "NAN", "N/A", "NA", "TBD", "-", "?", "UNDEFINED", "UNASSIGNED"
}


def is_valid_machine_id(val) -> bool:
    """Return True only if `val` represents an actual machine identifier rather than a placeholder."""
    if val is None:
        return False
    return str(val).strip().upper() not in INVALID_MACHINE_TOKENS

