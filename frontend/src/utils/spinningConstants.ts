/**
 * Canonical spinning stage sequence, shift display formatters, plant machine catalog,
 * ERP import column specifications, and factory default threshold rules.
 */
import { ConfigurableRules, ShiftName, SpinningStage } from '../types/index.ts';

// Canonical six-stage cotton spinning process sequence from fiber opening to cone winding
export const SPINNING_STAGES: SpinningStage[] = [
  'Blow Room',
  'Carding',
  'Drawing',
  'Simplex',
  'Ring Spinning',
  'Winding'
];

// Standardized shift select options for forms, rules filters, and reports
export const SHIFT_OPTIONS: { value: ShiftName; label: string; shortLabel: string }[] = [
  { value: 'Shift A', label: 'Shift A (Morning Shift)', shortLabel: 'Morning Shift' },
  { value: 'Shift B', label: 'Shift B (Evening Shift)', shortLabel: 'Evening Shift' },
  { value: 'Shift C', label: 'Shift C (Night Shift)', shortLabel: 'Night Shift' }
];

// Full display label lookup keyed by canonical ERP shift code
const SHIFT_DISPLAY_LABELS: Record<ShiftName, string> = {
  'Shift A': 'Shift A (Morning Shift)',
  'Shift B': 'Shift B (Evening Shift)',
  'Shift C': 'Shift C (Night Shift)'
};

/** Normalize ERP shift codes ('Shift A', 'morning', etc.) into standard display labels. */
export function formatShiftLabel(shiftName?: string | null): string {
  if (shiftName === null || shiftName === undefined) return '';
  const raw = String(shiftName).trim();
  if (!raw) return '';
  if (raw in SHIFT_DISPLAY_LABELS) {
    return SHIFT_DISPLAY_LABELS[raw as ShiftName];
  }
  const lowered = raw.toLowerCase();
  if (
    lowered === 'shift a' ||
    lowered === 'shift a (morning shift)' ||
    lowered === 'morning' ||
    lowered === 'morning shift' ||
    lowered.startsWith('shift a')
  ) {
    return SHIFT_DISPLAY_LABELS['Shift A'];
  }
  if (
    lowered === 'shift b' ||
    lowered === 'shift b (evening shift)' ||
    lowered === 'evening' ||
    lowered === 'evening shift' ||
    lowered.startsWith('shift b')
  ) {
    return SHIFT_DISPLAY_LABELS['Shift B'];
  }
  if (
    lowered === 'shift c' ||
    lowered === 'shift c (night shift)' ||
    lowered === 'night' ||
    lowered === 'night shift' ||
    lowered.startsWith('shift c')
  ) {
    return SHIFT_DISPLAY_LABELS['Shift C'];
  }
  return raw;
}

// Default plant machine roster grouped by spinning stage
export const DEFAULT_STAGE_MACHINES: Record<SpinningStage, string[]> = {
  'Blow Room': ['BR-01', 'BR-02'],
  'Carding': ['CD-01', 'CD-02', 'CD-03'],
  'Drawing': ['DR-01', 'DR-02'],
  'Simplex': ['SX-01', 'SX-02'],
  'Ring Spinning': ['RF-01', 'RF-02', 'RF-03', 'RF-04', 'RF-08'],
  'Winding': ['WN-01', 'WN-02']
};

// Reverse index mapping each canonical machine ID back to its assigned spinning stage
export const CANONICAL_MACHINE_STAGE_MAP: Record<string, SpinningStage> = Object.entries(
  DEFAULT_STAGE_MACHINES
).reduce((acc, [stage, machines]) => {
  machines.forEach((m) => {
    acc[m] = stage as SpinningStage;
  });
  return acc;
}, {} as Record<string, SpinningStage>);

// Baseline plant threshold configuration mirrored from backend constants until DB rules load
export const DEFAULT_RULES: ConfigurableRules = {
  min_target_achievement_critical: 75.0, // Alert if < 75%
  min_target_achievement_warning: 85.0,  // Warning if < 85%
  max_downtime_warning_mins: 45,         // Warning if downtime > 45 mins/shift
  max_downtime_critical_mins: 75,        // Critical if downtime > 75 mins/shift
  flag_negative_wastage: true,           // Flag when Output > Input (physical impossibility without moisture addition)
  enforce_unique_shift_machine_stage: true, // Prevent duplicate shift entries for same machine on same date
  stage_wastage_thresholds: {
    'Blow Room': { warning_pct: 4.5, critical_pct: 6.5 },
    'Carding': { warning_pct: 5.5, critical_pct: 7.5 },
    'Drawing': { warning_pct: 1.2, critical_pct: 2.0 },
    'Simplex': { warning_pct: 1.2, critical_pct: 2.0 },
    'Ring Spinning': { warning_pct: 2.5, critical_pct: 4.0 },
    'Winding': { warning_pct: 2.0, critical_pct: 3.5 }
  },
  selected_stage: 'Ring Spinning',
  selected_stages: ['Ring Spinning'],
  selected_shifts: ['Shift A', 'Shift B', 'Shift C'],
  selected_machines: ['RF-01', 'RF-02', 'RF-03', 'RF-04', 'RF-08'],
  scoped_rules: {}
};

// Eight mandatory ERP export columns required for batch staging and validation
export const EXPECTED_COLUMNS = [
  'production_order_id',
  'log_date',
  'stage_name',
  'machine_id',
  'shift_name',
  'output_qty_kg',
  'target_qty_kg',
  'input_qty_kg'
];

// Supplementary ERP columns preserved and used for downtime, lot traceability, and yarn count checks
export const OPTIONAL_COLUMNS = [
  'downtime_mins',
  'batch_no',
  'operator_name',
  'yarn_count'
];

export const ERP_REQUIRED_FIELD_SPECS = [
  {
    field: 'production_order_id',
    required: true,
    format: 'String',
    description: 'Unique ERP production order ID (e.g., PO-2026-1042)'
  },
  {
    field: 'log_date',
    required: true,
    format: 'YYYY-MM-DD',
    description: 'Production log date'
  },
  {
    field: 'stage_name',
    required: true,
    format: 'String',
    description: 'Blow Room, Carding, Drawing, Simplex, Ring Spinning, Winding'
  },
  {
    field: 'machine_id',
    required: true,
    format: 'String',
    description: 'Spinning machine ID (e.g., BR-01, CD-02, RF-01)'
  },
  {
    field: 'shift_name',
    required: true,
    format: 'String',
    description: 'Shift A (Morning Shift), Shift B (Evening Shift), or Shift C (Night Shift) (ERP codes: Shift A, Shift B, Shift C)'
  },
  {
    field: 'output_qty_kg',
    required: true,
    format: 'Decimal',
    description: 'Non-negative output quantity (kg)'
  },
  {
    field: 'target_qty_kg',
    required: true,
    format: 'Decimal',
    description: 'Positive planned target quantity (> 0 kg)'
  },
  {
    field: 'input_qty_kg',
    required: true,
    format: 'Decimal',
    description: 'Non-negative input material quantity (kg)'
  }
];
