"""Pydantic v2 schemas for global and scoped KPI threshold rules."""

# Typing utilities for stage/scope dictionaries and optional strings
from typing import Dict, List, Optional

# Pydantic BaseModel and Field factory defaults
from pydantic import BaseModel, Field

# Authoritative default wastage tolerances per spinning stage
from backend.app.utils.constants import DEFAULT_STAGE_WASTAGE_DICT


class StageWastageThresholdSchema(BaseModel):
    """Warning and critical wastage percentage limits for a single spinning stage."""

    warning_pct: float  # Wastage % above which a Warning alert triggers
    critical_pct: float  # Wastage % above which a Critical alert triggers


class ScopedThresholdRuleSchema(BaseModel):
    """Granular KPI threshold override targeting a specific stage, shift, and/or machine scope."""

    stage_name: str  # Target stage name
    shift_name: str  # Target shift (or 'ALL')
    machine_id: str  # Target machine ID (or 'ALL')
    min_target_achievement_warning: float = 85.0  # Minimum target % before Warning fires
    min_target_achievement_critical: float = 75.0  # Minimum target % before Critical fires
    wastage_warning_pct: float = 3.0  # Max wastage % before Warning fires
    wastage_critical_pct: float = 5.0  # Max wastage % before Critical fires
    max_downtime_warning_mins: int = 45  # Max downtime minutes before Warning fires
    max_downtime_critical_mins: int = 75  # Max downtime minutes before Critical fires
    updated_at: Optional[str] = None  # ISO timestamp of last rule override update
    updated_by: Optional[str] = None  # Admin who saved the override


class ConfigurableRulesSchema(BaseModel):
    """Complete governance configuration payload combining global defaults, stage wastage limits, and scoped overrides."""

    min_target_achievement_critical: float = 75.0  # Global critical target achievement threshold (%)
    min_target_achievement_warning: float = 85.0  # Global warning target achievement threshold (%)
    max_downtime_warning_mins: int = 45  # Global warning downtime cap (minutes)
    max_downtime_critical_mins: int = 75  # Global critical downtime cap (minutes)
    stage_wastage_thresholds: Dict[str, StageWastageThresholdSchema] = {
        k: StageWastageThresholdSchema(**v) for k, v in DEFAULT_STAGE_WASTAGE_DICT.items()
    }  # Per-stage wastage limits initialized from constants.py
    selected_stage: str = "Ring Spinning"  # Primary UI-selected stage in RulesConfigView
    selected_stages: List[str] = Field(default_factory=lambda: ["Ring Spinning"])  # Multi-stage scope selection
    selected_shifts: List[str] = Field(default_factory=lambda: ["Shift A", "Shift B", "Shift C"])  # Multi-shift scope selection
    selected_machines: List[str] = Field(default_factory=list)  # Selected machine IDs for scoped overrides
    scoped_rules: Dict[str, ScopedThresholdRuleSchema] = Field(default_factory=dict)  # Composite-keyed override dictionary
    flag_negative_wastage: bool = True  # Flags rows where output_qty_kg > input_qty_kg
    enforce_unique_shift_machine_stage: bool = True  # Detects duplicate stage+machine+shift+date combinations
    last_modified_at: Optional[str] = None  # ISO timestamp of last rules update
    last_modified_by: Optional[str] = None  # User who performed last modification
