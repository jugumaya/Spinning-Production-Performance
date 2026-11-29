/**
 * Same-stage machine benchmarking utilities, shift-level KPI aggregations,
 * and maintenance downtime reconciliation helpers.
 */
import {
  MaintenanceIncident,
  PerformanceException,
  ProductionRecord
} from '../types/index.ts';
import { isInvalidMachineId } from './engine.ts';
import { DEFAULT_STAGE_MACHINES } from './spinningConstants.ts';

// Canonical sequential spinning flow order used when sorting machine comparison dropdowns
export const STAGE_ORDER: Record<string, number> = {
  'Blow Room': 1,
  'Carding': 2,
  'Drawing': 3,
  'Simplex': 4,
  'Ring Spinning': 5,
  'Winding': 6
};

export const SHIFT_NAMES = ['Shift A', 'Shift B', 'Shift C'] as const;
export type CanonicalShiftName = typeof SHIFT_NAMES[number];

export interface DateRangeFilter {
  startDate?: string;
  endDate?: string;
}

export interface MachineListItem {
  machine_id: string;
  stage_name: string;
}

export interface SameStagePresetPair {
  label: string;
  stage: string;
  a: string;
  b: string;
}

export interface ShiftMetricBreakdown {
  shiftName: CanonicalShiftName;
  recordCount: number;
  output: number | null;
  target: number | null;
  downtime: number | null;
  achievementPct: number | null;
}

export interface MachineComparisonMetrics {
  machineId: string;
  stageName: string | null;
  hasData: boolean;
  output: number | null;
  target: number | null;
  input: number | null;
  wastage: number | null;
  downtime: number | null;
  scheduledDowntime: number | null;
  unscheduledDowntime: number | null;
  unclassifiedDowntime: number | null;
  recordDowntimeRaw: number | null;
  downtimeReconciledFromMaintenance: boolean;
  hasDowntimeBreakdown: boolean;
  downtimeBreakdownSource: 'records' | 'maintenance' | 'unclassified' | 'none';
  runCount: number;
  shiftCount: number;
  achievementPct: number | null;
  wastagePct: number | null;
  yieldPct: number | null;
  avgDowntime: number | null;
  avgOutput: number | null;
  hasExceptionData: boolean;
  activeExceptionCount: number | null;
  exceptions: PerformanceException[];
  shiftMetrics: Record<CanonicalShiftName, ShiftMetricBreakdown>;
}

export interface MachineComparisonVariances {
  isSameStage: boolean;
  bothHaveData: boolean;
  diffOutput: number | null;
  diffTargetAch: number | null;
  diffInput: number | null;
  diffWastage: number | null;
  diffWastagePct: number | null;
  diffDowntime: number | null;
  diffScheduledDowntime: number | null;
  diffUnscheduledDowntime: number | null;
  diffUnclassifiedDowntime: number | null;
  diffAvgDowntime: number | null;
  diffYield: number | null;
  diffExceptions: number | null;
}

export interface ComputeMachineMetricsOptions {
  dateRange?: DateRangeFilter;
  exceptionsAvailable?: boolean;
}

/**
 * Strictly parses numeric inputs: returns null for null, undefined, empty string, or NaN,
 * while preserving actual zero (0) values cleanly.
 */
export function parseNumericValue(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

/**
 * Normalizes a date string to YYYY-MM-DD when possible without timezone shifting.
 */
export function normalizeDateISO(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/** Filter a date string against optional inclusive YYYY-MM-DD start/end bounds. */
export function isWithinDateRange(
  dateStr?: string | null,
  range?: DateRangeFilter
): boolean {
  const start = range?.startDate?.trim() || '';
  const end = range?.endDate?.trim() || '';
  if (!start && !end) return true;
  const normalized = normalizeDateISO(dateStr);
  if (!normalized) return false;
  if (start && normalized < start) return false;
  if (end && normalized > end) return false;
  return true;
}

/** Map raw shift labels ('Morning', 'Shift A (Morning Shift)', etc.) to canonical Shift A/B/C. */
export function normalizeShiftName(rawShift?: string): CanonicalShiftName | null {
  if (!rawShift) return null;
  const s = rawShift.trim().toLowerCase();
  if (s === 'shift a' || s === 'a' || s === 'morning' || s.startsWith('shift a')) return 'Shift A';
  if (s === 'shift b' || s === 'b' || s === 'evening' || s.startsWith('shift b')) return 'Shift B';
  if (s === 'shift c' || s === 'c' || s === 'night' || s.startsWith('shift c')) return 'Shift C';
  return null;
}

/** Keep only valid, non-deleted records with genuine machine IDs inside the requested date range. */
export function getValidatedRecords(
  records: ProductionRecord[] = [],
  dateRange?: DateRangeFilter
): ProductionRecord[] {
  return records.filter(
    r =>
      r &&
      r.is_valid === true &&
      r.is_deleted !== true &&
      !isInvalidMachineId(r.machine_id) &&
      isWithinDateRange(r.log_date, dateRange)
  );
}

/** Filter performance exceptions by optional date range, preserving null when exception data is unavailable. */
export function filterExceptionsByDateRange(
  exceptions?: PerformanceException[] | null,
  dateRange?: DateRangeFilter
): PerformanceException[] | null {
  if (!Array.isArray(exceptions)) return null;
  return exceptions.filter(e => e && isWithinDateRange(e.log_date, dateRange));
}

export function filterMaintenanceByDateRange(
  incidents?: MaintenanceIncident[] | null,
  dateRange?: DateRangeFilter
): MaintenanceIncident[] | null {
  if (!Array.isArray(incidents)) return null;
  return incidents.filter(inc => inc && isWithinDateRange(inc.log_date, dateRange));
}

export function getAvailableDateBounds(records: ProductionRecord[] = []): {
  minDate: string;
  maxDate: string;
  dates: string[];
} {
  const uniqueDates = new Set<string>();
  records.forEach(r => {
    if (r && r.is_valid !== false) {
      const iso = normalizeDateISO(r.log_date);
      if (iso) uniqueDates.add(iso);
    }
  });
  const sorted = Array.from(uniqueDates).sort();
  return {
    minDate: sorted[0] || '',
    maxDate: sorted[sorted.length - 1] || '',
    dates: sorted
  };
}

/** Build a stage-sorted deduplicated catalog of machines from records, aggregates, alerts, and maintenance logs. */
export function buildMachineList(
  records: ProductionRecord[] = [],
  machinesData: any[] = [],
  exceptions?: PerformanceException[] | null,
  maintenanceIncidents?: MaintenanceIncident[] | null,
  options?: { includeCanonical?: boolean }
): MachineListItem[] {
  const map = new Map<string, MachineListItem>();

  // Prioritize validated production records for authoritative machine -> stage mapping
  getValidatedRecords(records).forEach(r => {
    const id = r.machine_id.trim();
    if (!isInvalidMachineId(id) && !map.has(id)) {
      map.set(id, {
        machine_id: id,
        stage_name: (r.stage_name || '').trim() || 'Unknown Stage'
      });
    }
  });

  // Include non-deleted records with valid machine IDs (excluding UNKNOWN/NULL/missing)
  records.forEach(r => {
    if (r?.is_deleted) return;
    const id = (r?.machine_id || '').trim();
    if (!isInvalidMachineId(id) && !map.has(id)) {
      map.set(id, {
        machine_id: id,
        stage_name: (r.stage_name || '').trim() || 'Unknown Stage'
      });
    }
  });

  machinesData.forEach(m => {
    const id = (m?.machine_id || '').trim();
    if (!isInvalidMachineId(id) && !map.has(id)) {
      map.set(id, {
        machine_id: id,
        stage_name: (m.stage_name || '').trim() || 'Unknown Stage'
      });
    }
  });

  if (Array.isArray(exceptions)) {
    exceptions.forEach(ex => {
      const id = (ex?.machine_id || '').trim();
      if (!isInvalidMachineId(id) && !map.has(id)) {
        map.set(id, {
          machine_id: id,
          stage_name: (ex.stage_name || '').trim() || 'Unknown Stage'
        });
      }
    });
  }

  if (Array.isArray(maintenanceIncidents)) {
    maintenanceIncidents.forEach(inc => {
      const id = (inc?.machine_id || '').trim();
      if (!isInvalidMachineId(id) && !map.has(id)) {
        map.set(id, {
          machine_id: id,
          stage_name: (inc.stage_name || '').trim() || 'Unknown Stage'
        });
      }
    });
  }

  if (options?.includeCanonical) {
    Object.entries(DEFAULT_STAGE_MACHINES).forEach(([stageName, machineIds]) => {
      machineIds.forEach(id => {
        if (!map.has(id)) {
          map.set(id, {
            machine_id: id,
            stage_name: stageName
          });
        }
      });
    });
  }

  return Array.from(map.values()).sort((a, b) => {
    const orderA = STAGE_ORDER[a.stage_name] || 99;
    const orderB = STAGE_ORDER[b.stage_name] || 99;
    if (orderA !== orderB) return orderA - orderB;
    return a.machine_id.localeCompare(b.machine_id);
  });
}

/** Generate quick-select comparison pairs strictly between machines operating in the same spinning stage. */
export function getSameStagePairs(machineList: MachineListItem[]): SameStagePresetPair[] {
  const byStage = new Map<string, MachineListItem[]>();
  machineList.forEach(item => {
    if (!item.stage_name || item.stage_name === 'Unknown Stage') return;
    const group = byStage.get(item.stage_name) || [];
    group.push(item);
    byStage.set(item.stage_name, group);
  });

  const pairs: SameStagePresetPair[] = [];
  Array.from(byStage.entries())
    .sort(([stageA], [stageB]) => (STAGE_ORDER[stageA] || 99) - (STAGE_ORDER[stageB] || 99))
    .forEach(([stage, machines]) => {
      if (machines.length < 2) return;
      const ids = machines.map(m => m.machine_id);
      if (stage === 'Ring Spinning' && ids.includes('RF-01') && ids.includes('RF-03')) {
        pairs.push({
          label: `${stage} (RF-01 vs RF-03)`,
          stage,
          a: 'RF-01',
          b: 'RF-03'
        });
      }
      const first = machines[0].machine_id;
      for (let i = 1; i < machines.length; i++) {
        const second = machines[i].machine_id;
        const alreadyAdded = pairs.some(p => p.a === first && p.b === second);
        if (!alreadyAdded) {
          pairs.push({
            label: `${stage} (${first} vs ${second})`,
            stage,
            a: first,
            b: second
          });
        }
      }
    });

  return pairs;
}

function createEmptyShiftMetrics(): Record<CanonicalShiftName, ShiftMetricBreakdown> {
  return {
    'Shift A': { shiftName: 'Shift A', recordCount: 0, output: null, target: null, downtime: null, achievementPct: null },
    'Shift B': { shiftName: 'Shift B', recordCount: 0, output: null, target: null, downtime: null, achievementPct: null },
    'Shift C': { shiftName: 'Shift C', recordCount: 0, output: null, target: null, downtime: null, achievementPct: null }
  };
}

/**
 * Aggregate production KPIs, shift breakdowns, active exceptions, and reconciled
 * scheduled/unscheduled/unclassified downtime totals for a single machine.
 */
export function computeMachineMetrics(
  machineId: string,
  records: ProductionRecord[] = [],
  exceptions?: PerformanceException[] | null,
  maintenanceIncidents?: MaintenanceIncident[] | null,
  machineList: MachineListItem[] = [],
  options?: ComputeMachineMetricsOptions
): MachineComparisonMetrics {
  const dateRange = options?.dateRange;
  const validRecords = getValidatedRecords(records, dateRange);
  const machRecords = validRecords.filter(r => r.machine_id.trim() === machineId);

  const knownMachine = machineList.find(m => m.machine_id === machineId);
  const stageName = machRecords[0]?.stage_name || knownMachine?.stage_name || null;

  const emptyShifts = createEmptyShiftMetrics();

  if (machRecords.length === 0) {
    return {
      machineId,
      stageName,
      hasData: false,
      output: null,
      target: null,
      input: null,
      wastage: null,
      downtime: null,
      scheduledDowntime: null,
      unscheduledDowntime: null,
      unclassifiedDowntime: null,
      recordDowntimeRaw: null,
      downtimeReconciledFromMaintenance: false,
      hasDowntimeBreakdown: false,
      downtimeBreakdownSource: 'none',
      runCount: 0,
      shiftCount: 0,
      achievementPct: null,
      wastagePct: null,
      yieldPct: null,
      avgDowntime: null,
      avgOutput: null,
      hasExceptionData: false,
      activeExceptionCount: null,
      exceptions: [],
      shiftMetrics: emptyShifts
    };
  }

  let outputSum = 0;
  let targetSum = 0;
  let inputSum = 0;
  let pairedInputSum = 0;
  let pairedOutputSum = 0;
  let downtimeSum = 0;

  let hasAnyOutput = false;
  let hasAnyTarget = false;
  let hasAnyInput = false;
  let hasAnyPairedMass = false;
  let hasAnyDowntime = false;

  // Optional record-level scheduled/unscheduled downtime columns if uploaded via CSV/Excel
  let recordScheduledSum = 0;
  let recordUnscheduledSum = 0;
  let hasRecordDowntimeBreakdown = false;

  const validDowntimeShiftKeys = new Set<string>();

  const shiftAcc: Record<
    CanonicalShiftName,
    {
      count: number;
      outputSum: number;
      outputCount: number;
      targetSum: number;
      targetCount: number;
      downtimeSum: number;
      downtimeCount: number;
    }
  > = {
    'Shift A': { count: 0, outputSum: 0, outputCount: 0, targetSum: 0, targetCount: 0, downtimeSum: 0, downtimeCount: 0 },
    'Shift B': { count: 0, outputSum: 0, outputCount: 0, targetSum: 0, targetCount: 0, downtimeSum: 0, downtimeCount: 0 },
    'Shift C': { count: 0, outputSum: 0, outputCount: 0, targetSum: 0, targetCount: 0, downtimeSum: 0, downtimeCount: 0 }
  };

  machRecords.forEach((r, idx) => {
    const outVal = parseNumericValue(r.output_qty_kg);
    const tgtVal = parseNumericValue(r.target_qty_kg);
    const inpVal = parseNumericValue(r.input_qty_kg);
    const dwnVal = parseNumericValue(r.downtime_mins);

    if (outVal !== null) {
      outputSum += outVal;
      hasAnyOutput = true;
    }
    if (tgtVal !== null) {
      targetSum += tgtVal;
      hasAnyTarget = true;
    }
    if (inpVal !== null) {
      inputSum += inpVal;
      hasAnyInput = true;
    }
    if (inpVal !== null && outVal !== null) {
      pairedInputSum += inpVal;
      pairedOutputSum += outVal;
      hasAnyPairedMass = true;
    }
    if (dwnVal !== null) {
      downtimeSum += Math.max(0, dwnVal);
      hasAnyDowntime = true;
    }

    const rawRecord = r as unknown as Record<string, unknown>;
    const recSched = parseNumericValue(rawRecord.scheduled_downtime_mins);
    const recUnsched = parseNumericValue(rawRecord.unscheduled_downtime_mins);
    if (recSched !== null || recUnsched !== null) {
      hasRecordDowntimeBreakdown = true;
      recordScheduledSum += recSched !== null ? Math.max(0, recSched) : 0;
      recordUnscheduledSum += recUnsched !== null ? Math.max(0, recUnsched) : 0;
    }

    const canonicalShift = normalizeShiftName(r.shift_name);
    if (canonicalShift) {
      const bucket = shiftAcc[canonicalShift];
      bucket.count += 1;
      if (outVal !== null) {
        bucket.outputSum += outVal;
        bucket.outputCount += 1;
      }
      if (tgtVal !== null) {
        bucket.targetSum += tgtVal;
        bucket.targetCount += 1;
      }
      if (dwnVal !== null) {
        bucket.downtimeSum += Math.max(0, dwnVal);
        bucket.downtimeCount += 1;
      }

      if (dwnVal !== null) {
        const isoDate = normalizeDateISO(r.log_date);
        const shiftInstanceKey = isoDate
          ? `${isoDate}::${canonicalShift}`
          : `row::${r.id || r.row_index || idx}::${canonicalShift}`;
        validDowntimeShiftKeys.add(shiftInstanceKey);
      }
    }
  });

  const output = hasAnyOutput ? Number(outputSum.toFixed(2)) : null;
  const target = hasAnyTarget ? Number(targetSum.toFixed(2)) : null;
  const input = hasAnyInput ? Number(inputSum.toFixed(2)) : null;
  // KPI Formula: Fiber Wastage = Input Quantity - Output Quantity
  const wastage = hasAnyPairedMass ? Number((pairedInputSum - pairedOutputSum).toFixed(2)) : null;

  const runCount = machRecords.length;
  const shiftCount = validDowntimeShiftKeys.size;

  // KPI Formulas with safe zero/missing denominator guards
  const achievementPct =
    output !== null && target !== null && target > 0
      ? Number(((output / target) * 100).toFixed(1))
      : null;

  const wastagePct =
    wastage !== null && input !== null && input > 0
      ? Number(((wastage / input) * 100).toFixed(2))
      : null;

  const yieldPct =
    output !== null && input !== null && input > 0
      ? Number(((output / input) * 100).toFixed(1))
      : null;

  const avgOutput = output !== null ? Math.round(output / runCount) : null;

  // Shift Breakdown
  const shiftMetrics = createEmptyShiftMetrics();
  SHIFT_NAMES.forEach(sName => {
    const b = shiftAcc[sName];
    if (b.count > 0) {
      const sOut = b.outputCount > 0 ? Number(b.outputSum.toFixed(2)) : null;
      const sTgt = b.targetCount > 0 ? Number(b.targetSum.toFixed(2)) : null;
      const sDwn = b.downtimeCount > 0 ? Math.round(b.downtimeSum) : null;
      shiftMetrics[sName] = {
        shiftName: sName,
        recordCount: b.count,
        output: sOut,
        target: sTgt,
        downtime: sDwn,
        achievementPct: sOut !== null && sTgt !== null && sTgt > 0 ? Number(((sOut / sTgt) * 100).toFixed(1)) : null
      };
    }
  });

  // Downtime Reconciliation:
  // Total Downtime === Scheduled Downtime + Unscheduled Downtime + Unclassified Downtime
  const filteredIncidents = filterMaintenanceByDateRange(maintenanceIncidents, dateRange);
  const machineIncidents = (filteredIncidents || []).filter(
    inc => inc.machine_id === machineId && (!stageName || !inc.stage_name || inc.stage_name === stageName)
  );

  const recordDowntimeRaw = hasAnyDowntime ? Math.round(downtimeSum) : null;
  let scheduledDowntime: number | null = null;
  let unscheduledDowntime: number | null = null;
  let unclassifiedDowntime: number | null = null;
  let downtime: number | null = null;
  let hasDowntimeBreakdown = false;
  let downtimeBreakdownSource: 'records' | 'maintenance' | 'unclassified' | 'none' = 'none';
  let downtimeReconciledFromMaintenance = false;

  if (hasRecordDowntimeBreakdown) {
    hasDowntimeBreakdown = true;
    downtimeBreakdownSource = 'records';
    scheduledDowntime = Math.round(recordScheduledSum);
    unscheduledDowntime = Math.round(recordUnscheduledSum);
    const classifiedSum = scheduledDowntime + unscheduledDowntime;
    const baseTotal = recordDowntimeRaw ?? 0;
    const reconciledTotal = Math.max(baseTotal, classifiedSum);
    unclassifiedDowntime = reconciledTotal - classifiedSum;
    downtime = scheduledDowntime + unscheduledDowntime + unclassifiedDowntime;
  } else if (machineIncidents.length > 0) {
    hasDowntimeBreakdown = true;
    downtimeBreakdownSource = 'maintenance';
    scheduledDowntime = Math.round(
      machineIncidents
        .filter(inc => inc.downtime_type === 'scheduled')
        .reduce((sum, inc) => sum + Math.max(0, parseNumericValue(inc.duration_mins) ?? 0), 0)
    );
    unscheduledDowntime = Math.round(
      machineIncidents
        .filter(inc => inc.downtime_type === 'unscheduled')
        .reduce((sum, inc) => sum + Math.max(0, parseNumericValue(inc.duration_mins) ?? 0), 0)
    );
    const classifiedSum = scheduledDowntime + unscheduledDowntime;
    const baseTotal = recordDowntimeRaw ?? 0;
    if (classifiedSum > baseTotal) {
      downtimeReconciledFromMaintenance = true;
    }
    const reconciledTotal = Math.max(baseTotal, classifiedSum);
    unclassifiedDowntime = reconciledTotal - classifiedSum;
    downtime = scheduledDowntime + unscheduledDowntime + unclassifiedDowntime;
  } else if (recordDowntimeRaw !== null) {
    hasDowntimeBreakdown = true;
    downtimeBreakdownSource = 'unclassified';
    scheduledDowntime = 0;
    unscheduledDowntime = 0;
    unclassifiedDowntime = recordDowntimeRaw;
    downtime = recordDowntimeRaw;
  }

  // Average Downtime per Shift:
  // Computed using actual number of shifts with valid records (N/A if shift data unavailable)
  const avgDowntime =
    downtime !== null && shiftCount > 0
      ? Number((downtime / shiftCount).toFixed(1))
      : null;

  // Active Exceptions:
  // Distinguish unavailable exception data (null) from genuine 0 active exceptions
  const filteredExceptions = filterExceptionsByDateRange(exceptions, dateRange);
  const hasExceptionData = options?.exceptionsAvailable !== false && filteredExceptions !== null;
  const machExceptions = hasExceptionData
    ? filteredExceptions.filter(e => e.machine_id === machineId && e.status !== 'Resolved')
    : [];
  const activeExceptionCount = hasExceptionData ? machExceptions.length : null;

  return {
    machineId,
    stageName,
    hasData: true,
    output,
    target,
    input,
    wastage,
    downtime,
    scheduledDowntime,
    unscheduledDowntime,
    unclassifiedDowntime,
    recordDowntimeRaw,
    downtimeReconciledFromMaintenance,
    hasDowntimeBreakdown,
    downtimeBreakdownSource,
    runCount,
    shiftCount,
    achievementPct,
    wastagePct,
    yieldPct,
    avgDowntime,
    avgOutput,
    hasExceptionData,
    activeExceptionCount,
    exceptions: machExceptions,
    shiftMetrics
  };
}

/** Compute (Machine A - Machine B) metric variances only when both belong to the same stage and have data. */
export function computeComparisonVariances(
  dataA: MachineComparisonMetrics,
  dataB: MachineComparisonMetrics
): MachineComparisonVariances {
  const isSameStage = Boolean(dataA.stageName && dataB.stageName && dataA.stageName === dataB.stageName);
  const bothHaveData = isSameStage && dataA.hasData && dataB.hasData;

  const diff = (a: number | null, b: number | null, decimals?: number): number | null => {
    if (!bothHaveData || a === null || b === null) return null;
    const raw = a - b;
    return decimals !== undefined ? Number(raw.toFixed(decimals)) : raw;
  };

  return {
    isSameStage,
    bothHaveData,
    diffOutput: diff(dataA.output, dataB.output, 2),
    diffTargetAch: diff(dataA.achievementPct, dataB.achievementPct, 1),
    diffInput: diff(dataA.input, dataB.input, 2),
    diffWastage: diff(dataA.wastage, dataB.wastage, 2),
    diffWastagePct: diff(dataA.wastagePct, dataB.wastagePct, 2),
    diffDowntime: diff(dataA.downtime, dataB.downtime, 0),
    diffScheduledDowntime:
      bothHaveData && dataA.hasDowntimeBreakdown && dataB.hasDowntimeBreakdown
        ? diff(dataA.scheduledDowntime, dataB.scheduledDowntime, 0)
        : null,
    diffUnscheduledDowntime:
      bothHaveData && dataA.hasDowntimeBreakdown && dataB.hasDowntimeBreakdown
        ? diff(dataA.unscheduledDowntime, dataB.unscheduledDowntime, 0)
        : null,
    diffUnclassifiedDowntime:
      bothHaveData && dataA.hasDowntimeBreakdown && dataB.hasDowntimeBreakdown
        ? diff(dataA.unclassifiedDowntime, dataB.unclassifiedDowntime, 0)
        : null,
    diffAvgDowntime: diff(dataA.avgDowntime, dataB.avgDowntime, 1),
    diffYield: diff(dataA.yieldPct, dataB.yieldPct, 1),
    diffExceptions:
      bothHaveData &&
      dataA.hasExceptionData &&
      dataB.hasExceptionData &&
      dataA.activeExceptionCount !== null &&
      dataB.activeExceptionCount !== null
        ? dataA.activeExceptionCount - dataB.activeExceptionCount
        : null
  };
}
