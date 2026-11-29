"""Pydantic v2 schemas for global and scoped KPI thresholds and approval tickets."""

from typing import Dict, List, Optional

from pydantic import BaseModel, Field

from backend.app.utils.constants import DEFAULT_STAGE_WASTAGE_DICT


class StageWastageThresholdSchema(BaseModel):
    """Warning and critical wastage percentage limits for a single spinning stage."""

    warning_pct: float
    critical_pct: float


class ScopedThresholdRuleSchema(BaseModel):
    """Granular KPI threshold override targeting a specific stage, shift, and/or machine scope."""

    stage_name: str
    shift_name: str
    machine_id: str
    min_target_achievement_warning: float = 85.0
    min_target_achievement_critical: float = 75.0
    wastage_warning_pct: float = 3.0
    wastage_critical_pct: float = 5.0
    max_downtime_warning_mins: int = 45
    max_downtime_critical_mins: int = 75
    updated_at: Optional[str] = None
    updated_by: Optional[str] = None


class ConfigurableRulesSchema(BaseModel):
    """Complete governance configuration payload combining global defaults, stage wastage limits, and scoped overrides."""

    min_target_achievement_critical: float = 75.0
    min_target_achievement_warning: float = 85.0
    max_downtime_warning_mins: int = 45
    max_downtime_critical_mins: int = 75
    stage_wastage_thresholds: Dict[str, StageWastageThresholdSchema] = {
        k: StageWastageThresholdSchema(**v) for k, v in DEFAULT_STAGE_WASTAGE_DICT.items()
    }
    selected_stage: str = "Ring Spinning"
    selected_stages: List[str] = Field(default_factory=lambda: ["Ring Spinning"])
    selected_shifts: List[str] = Field(default_factory=lambda: ["Shift A", "Shift B", "Shift C"])
    selected_machines: List[str] = Field(default_factory=list)
    scoped_rules: Dict[str, ScopedThresholdRuleSchema] = Field(default_factory=dict)
    flag_negative_wastage: bool = True
    enforce_unique_shift_machine_stage: bool = True
    last_modified_at: Optional[str] = None
    last_modified_by: Optional[str] = None


class ThresholdApprovalRequestSchema(BaseModel):
    """Approval workflow ticket for proposed threshold modifications awaiting Admin sign-off."""

    id: str
    submitted_by: str
    user_role: str
    user_id: str
    submitted_at: str
    parameter_name: str
    stage_or_scope: str
    previous_value: float
    proposed_value: float
    justification: str
    status: str = "pending"
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[str] = None
    review_notes: Optional[str] = None
