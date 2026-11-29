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

export const SHIFT_OPTIONS: { value: ShiftName; label: string; shortLabel: string }[] = [
  { value: 'Shift A', label: 'Shift A (Morning Shift)', shortLabel: 'Morning Shift' },
  { value: 'Shift B', label: 'Shift B (Evening Shift)', shortLabel: 'Evening Shift' },
  { value: 'Shift C', label: 'Shift C (Night Shift)', shortLabel: 'Night Shift' }
];

export const SHIFT_DISPLAY_LABELS: Record<ShiftName, string> = {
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

export const DEFAULT_STAGE_MACHINES: Record<SpinningStage, string[]> = {
  'Blow Room': ['BR-01', 'BR-02'],
  'Carding': ['CD-01', 'CD-02', 'CD-03'],
  'Drawing': ['DR-01', 'DR-02'],
  'Simplex': ['SX-01', 'SX-02'],
  'Ring Spinning': ['RF-01', 'RF-02', 'RF-03', 'RF-04', 'RF-08'],
  'Winding': ['WN-01', 'WN-02']
};

export const CANONICAL_MACHINE_STAGE_MAP: Record<string, SpinningStage> = Object.entries(
  DEFAULT_STAGE_MACHINES
).reduce((acc, [stage, machines]) => {
  machines.forEach((m) => {
    acc[m] = stage as SpinningStage;
  });
  return acc;
}, {} as Record<string, SpinningStage>);

/** Reverse lookup returning the canonical spinning stage for a plant machine ID, if known. */
export function getCanonicalStageForMachine(machineId?: string | null): SpinningStage | null {
  if (!machineId) return null;
  const trimmed = machineId.trim();
  return CANONICAL_MACHINE_STAGE_MAP[trimmed] || null;
}

export const STAGE_DESCRIPTIONS: Record<SpinningStage, { desc: string; inputDesc: string; outputDesc: string; typicalYield: string }> = {
  'Blow Room': {
    desc: 'Bale opening, cleaning, blending raw cotton fiber, and removing heavy impurities.',
    inputDesc: 'Raw Cotton Bales (kg)',
    outputDesc: 'Cleaned Tuft / Chute Lap (kg)',
    typicalYield: '94% - 96%'
  },
  'Carding': {
    desc: 'Separation of fibers into individual state, trash extraction, and carded sliver formation.',
    inputDesc: 'Chute Lap / Tuft (kg)',
    outputDesc: 'Carded Sliver (kg)',
    typicalYield: '92% - 95%'
  },
  'Drawing': {
    desc: 'Doubling and drafting slivers to parallelize fibers and equalize sliver count linear density.',
    inputDesc: 'Carded Sliver (kg)',
    outputDesc: 'Drawn Sliver (kg)',
    typicalYield: '98.5% - 99.5%'
  },
  'Simplex': {
    desc: 'Roving frame drafting drawn sliver, inserting gentle protective twist onto roving bobbins.',
    inputDesc: 'Drawn Sliver (kg)',
    outputDesc: 'Roving Bobbins (kg)',
    typicalYield: '98.8% - 99.6%'
  },
  'Ring Spinning': {
    desc: 'Final ring-frame drafting of roving to target yarn count (Ne 30/1, 40/1), twist insertion, and spinning onto cops.',
    inputDesc: 'Roving Bobbins (kg)',
    outputDesc: 'Yarn on Ring Cops (kg)',
    typicalYield: '96.5% - 98.2%'
  },
  'Winding': {
    desc: 'Autoconer electronic clearing of yarn faults, splicing, and high-speed winding onto package delivery cones.',
    inputDesc: 'Ring Cops (kg)',
    outputDesc: 'Combed Yarn Delivery Cones (kg)',
    typicalYield: '97.5% - 98.8%'
  }
};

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
