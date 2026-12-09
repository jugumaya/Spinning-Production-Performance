/**
 * Client-side KPI, threshold-resolution, and machine-status evaluator utilities.
 * Views actively call `calculate*`, `isEligibleProductionRecord`, `isInvalidMachineId`,
 * `safeFiniteNumber`, `evaluateMachinePerformanceStatus`, and `buildScopeKey`.
 */
// Shared TypeScript interfaces for rules, machine status, exceptions, and production logs
import {
  ConfigurableRules,
  MachinePerformanceEvaluation,
  MachinePerformanceStatus,
  PerformanceException,
  ProductionRecord
} from '../types/index.ts';
// Shared shift label formatter
import { formatShiftLabel } from './spinningConstants.ts';

// Placeholder tokens rejected by isInvalidMachineId checks
const INVALID_MACHINE_ID_TOKENS = new Set([
  '',
  'UNKNOWN',
  'M-UNKNOWN',
  'NULL',
  'NONE',
  'NAN',
  'N/A',
  'NA',
  'TBD',
  '-',
  '?',
  'UNDEFINED',
  'UNASSIGNED'
]);

/**
 * Converts mixed spreadsheet cell values into finite numbers, returning `fallback`
 * for null, blank, NaN, or infinite inputs so KPI totals never break.
 */
export function safeFiniteNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

/**
 * Flags missing or placeholder machine identifiers (such as UNKNOWN, N/A, or TBD)
 * so unassigned frames are quarantined during validation.
 */
export function isInvalidMachineId(machineId?: string | null): boolean {
  if (machineId === null || machineId === undefined) return true;
  const normalized = String(machineId).trim().toUpperCase();
  return INVALID_MACHINE_ID_TOKENS.has(normalized);
}

/**
 * Determines whether a production row is clean enough to participate in KPI totals:
 * it must be valid, not soft-deleted, free of critical errors, and have sane quantities.
 */
export function isEligibleProductionRecord(r: ProductionRecord | null | undefined): boolean {
  if (!r) return false;
  if (r.is_valid !== true || r.is_deleted === true) return false;
  if (Array.isArray(r.validation_errors) && r.validation_errors.some(e => e.severity === 'critical')) {
    return false;
  }
  const out = Number(r.output_qty_kg);
  const tgt = Number(r.target_qty_kg);
  const inp = Number(r.input_qty_kg);
  if (!Number.isFinite(out) || !Number.isFinite(tgt) || !Number.isFinite(inp)) return false;
  if (out < 0 || tgt <= 0 || inp < 0) return false;
  return true;
}

/** Computes `(actual / target) * 100` rounded to 2 decimals, or `null` when target <= 0. */
export function calculateTargetAchievementPct(actualOutputKg: number, targetOutputKg: number): number | null {
  if (!Number.isFinite(actualOutputKg) || !Number.isFinite(targetOutputKg) || targetOutputKg <= 0) {
    return null;
  }
  const val = (actualOutputKg / targetOutputKg) * 100;
  return Number.isFinite(val) ? Number(val.toFixed(2)) : null;
}

/** Computes net fiber loss in kg (`input - output`) rounded to 2 decimals. */
export function calculateNetWastageKg(inputQtyKg: number, outputQtyKg: number): number {
  if (!Number.isFinite(inputQtyKg) || !Number.isFinite(outputQtyKg)) {
    return 0;
  }
  const val = inputQtyKg - outputQtyKg;
  return Number.isFinite(val) ? Number(val.toFixed(2)) : 0;
}

/** Computes wastage rate percentage (`(netWastage / input) * 100`) when input > 0. */
export function calculateWastagePct(netWastageKg: number, inputQtyKg: number): number | null {
  if (!Number.isFinite(netWastageKg) || !Number.isFinite(inputQtyKg) || inputQtyKg <= 0) {
    return null;
  }
  const val = (netWastageKg / inputQtyKg) * 100;
  return Number.isFinite(val) ? Number(val.toFixed(2)) : null;
}

/** Computes spinning yield percentage (`(output / input) * 100`) when input > 0. */
export function calculateSpinningYieldPct(outputQtyKg: number, inputQtyKg: number): number | null {
  if (!Number.isFinite(outputQtyKg) || !Number.isFinite(inputQtyKg) || inputQtyKg <= 0) {
    return null;
  }
  const val = (outputQtyKg / inputQtyKg) * 100;
  return Number.isFinite(val) ? Number(val.toFixed(2)) : null;
}

/** Builds the canonical `stage||shift||machine` lookup key used by scoped threshold overrides. */
export function buildScopeKey(stageName: string, shiftName: string, machineId: string): string {
  return `${String(stageName || '').trim()}||${String(shiftName || '').trim()}||${String(machineId || '').trim()}`;
}

/**
 * Resolves the effective achievement, wastage, and downtime thresholds for a record
 * by checking machine+shift+stage overrides first and falling back to stage/global rules.
 */
function resolveEffectiveThresholds(
  rules: ConfigurableRules,
  stageName: string,
  shiftName: string,
  machineId: string
): {
  min_target_achievement_critical: number;
  min_target_achievement_warning: number;
  wastage_warning_pct: number;
  wastage_critical_pct: number;
  max_downtime_warning_mins: number;
  max_downtime_critical_mins: number;
  has_wastage_rule: boolean;
  is_scoped: boolean;
} {
  const key = buildScopeKey(stageName, shiftName, machineId);
  const scoped = rules.scoped_rules?.[key];
  const stageDefault = rules.stage_wastage_thresholds?.[stageName];
  const defaultWarnWst = stageDefault ? stageDefault.warning_pct : 3.0;
  const defaultCritWst = stageDefault ? stageDefault.critical_pct : 5.0;

  if (scoped) {
    return {
      min_target_achievement_critical: Number(scoped.min_target_achievement_critical),
      min_target_achievement_warning: Number(scoped.min_target_achievement_warning),
      wastage_warning_pct: Number(scoped.wastage_warning_pct),
      wastage_critical_pct: Number(scoped.wastage_critical_pct),
      max_downtime_warning_mins: Number(scoped.max_downtime_warning_mins),
      max_downtime_critical_mins: Number(scoped.max_downtime_critical_mins),
      has_wastage_rule: true,
      is_scoped: true
    };
  }

  return {
    min_target_achievement_critical: Number(rules.min_target_achievement_critical),
    min_target_achievement_warning: Number(rules.min_target_achievement_warning),
    wastage_warning_pct: defaultWarnWst,
    wastage_critical_pct: defaultCritWst,
    max_downtime_warning_mins: Number(rules.max_downtime_warning_mins),
    max_downtime_critical_mins: Number(rules.max_downtime_critical_mins),
    has_wastage_rule: Boolean(stageDefault),
    is_scoped: false
  };
}

/**
 * Canonical Machine Performance Status Evaluator
 * Shares exact thresholds and non-Resolved performance exception alignment with Exception Detection.
 * Evaluates achievement, stage-specific wastage, and downtime independently.
 * Overall status always reflects the highest triggered severity with identifiable rule reasons.
 */
export function evaluateMachinePerformanceStatus(params: {
  machineId: string;
  stageName: string;
  records: ProductionRecord[];
  aggregatedAchievementPct: number | null;
  aggregatedWastagePct: number | null;
  rules: ConfigurableRules;
  exceptions?: PerformanceException[];
}): MachinePerformanceEvaluation {
  const {
    machineId,
    stageName,
    records,
    aggregatedAchievementPct,
    aggregatedWastagePct,
    rules,
    exceptions = []
  } = params;

  const validRecords = records.filter(isEligibleProductionRecord);
  const recordIds = new Set(validRecords.map(r => r.id));
  const recordKeys = new Set(
    validRecords.map(r => `${r.log_date}|${r.machine_id}|${r.shift_name}|${r.stage_name}`)
  );

  // 1. Direct rule evaluation on aggregated KPIs and individual eligible shift logs
  const reasons: string[] = [];
  let hasRuleCritical = false;
  let hasRuleWarning = false;

  // Evaluate global KPI aggregates against factory-level rules
  if (aggregatedAchievementPct !== null && Number.isFinite(aggregatedAchievementPct)) {
    if (aggregatedAchievementPct < rules.min_target_achievement_critical) {
      hasRuleCritical = true;
      reasons.push(
        `Target achievement ${aggregatedAchievementPct.toFixed(1)}% < ${rules.min_target_achievement_critical}% critical threshold`
      );
    } else if (aggregatedAchievementPct < rules.min_target_achievement_warning) {
      hasRuleWarning = true;
      reasons.push(
        `Target achievement ${aggregatedAchievementPct.toFixed(1)}% < ${rules.min_target_achievement_warning}% warning threshold`
      );
    }
  }

  // Evaluate stage-level wastage against stage thresholds
  const stageAggRule = rules.stage_wastage_thresholds?.[stageName];
  if (stageAggRule && aggregatedWastagePct !== null && Number.isFinite(aggregatedWastagePct)) {
    if (aggregatedWastagePct > stageAggRule.critical_pct) {
      hasRuleCritical = true;
      reasons.push(
        `${stageName} wastage ${aggregatedWastagePct.toFixed(2)}% > ${stageAggRule.critical_pct}% critical ceiling`
      );
    } else if (aggregatedWastagePct > stageAggRule.warning_pct) {
      hasRuleWarning = true;
      reasons.push(
        `${stageName} wastage ${aggregatedWastagePct.toFixed(2)}% > ${stageAggRule.warning_pct}% warning tolerance`
      );
    }
  }

  // Evaluate each eligible shift record using scoped overrides (stage+shift+machine) when configured
  for (const r of validRecords) {
    const eff = resolveEffectiveThresholds(rules, r.stage_name || stageName, r.shift_name, r.machine_id || machineId);
    const rowAch =
      r.target_achievement_pct !== null && Number.isFinite(r.target_achievement_pct)
        ? r.target_achievement_pct
        : calculateTargetAchievementPct(safeFiniteNumber(r.output_qty_kg), safeFiniteNumber(r.target_qty_kg));

    if (rowAch !== null) {
      if (rowAch < eff.min_target_achievement_critical) {
        hasRuleCritical = true;
        reasons.push(
          `${formatShiftLabel(r.shift_name)} (${r.log_date}) achievement ${rowAch.toFixed(1)}% < ${eff.min_target_achievement_critical}% critical`
        );
      } else if (rowAch < eff.min_target_achievement_warning) {
        hasRuleWarning = true;
        reasons.push(
          `${formatShiftLabel(r.shift_name)} (${r.log_date}) achievement ${rowAch.toFixed(1)}% < ${eff.min_target_achievement_warning}% warning`
        );
      }
    }

    const rowWst =
      r.wastage_pct !== null && Number.isFinite(r.wastage_pct)
        ? r.wastage_pct
        : calculateWastagePct(
            calculateNetWastageKg(safeFiniteNumber(r.input_qty_kg), safeFiniteNumber(r.output_qty_kg)),
            safeFiniteNumber(r.input_qty_kg)
          );

    if (eff.has_wastage_rule && rowWst !== null) {
      if (rowWst > eff.wastage_critical_pct) {
        hasRuleCritical = true;
        reasons.push(
          `${formatShiftLabel(r.shift_name)} (${r.log_date}) wastage ${rowWst.toFixed(2)}% > ${eff.wastage_critical_pct}% critical`
        );
      } else if (rowWst > eff.wastage_warning_pct) {
        hasRuleWarning = true;
        reasons.push(
          `${formatShiftLabel(r.shift_name)} (${r.log_date}) wastage ${rowWst.toFixed(2)}% > ${eff.wastage_warning_pct}% warning`
        );
      }
    }

    const downtime = safeFiniteNumber(r.downtime_mins);
    if (downtime > eff.max_downtime_critical_mins) {
      hasRuleCritical = true;
      reasons.push(
        `${formatShiftLabel(r.shift_name)} (${r.log_date}) downtime ${downtime}m > ${eff.max_downtime_critical_mins}m critical limit`
      );
    } else if (downtime > eff.max_downtime_warning_mins) {
      hasRuleWarning = true;
      reasons.push(
        `${formatShiftLabel(r.shift_name)} (${r.log_date}) downtime ${downtime}m > ${eff.max_downtime_warning_mins}m warning limit`
      );
    }
  }

  // 2. Check active (non-Resolved) performance exceptions tied strictly to these eligible records (exclude DATA_QUALITY)
  const matchingActiveExceptions = validRecords.length > 0
    ? exceptions.filter(ex => {
        if (ex.status === 'Resolved' || ex.category === 'DATA_QUALITY' || ex.machine_id !== machineId) {
          return false;
        }
        if (ex.record_id) {
          return recordIds.has(ex.record_id);
        }
        const compKey = `${ex.log_date}|${ex.machine_id}|${ex.shift_name}|${ex.stage_name}`;
        return recordKeys.has(compKey);
      })
    : [];

  const activeCriticalEx = matchingActiveExceptions.filter(ex => ex.severity === 'critical');
  const activeWarningEx = matchingActiveExceptions.filter(ex => ex.severity === 'warning');

  matchingActiveExceptions.forEach(ex => {
    if (ex.triggering_rule || ex.title) {
      reasons.push(`${ex.triggering_rule ? `${ex.triggering_rule}: ` : ''}${ex.title}`);
    }
  });

  let status: MachinePerformanceStatus = 'Nominal';
  if ((activeCriticalEx.length > 0 || hasRuleCritical) && reasons.length > 0) {
    status = 'Critical';
  } else if ((activeWarningEx.length > 0 || hasRuleWarning) && reasons.length > 0) {
    status = 'Warning';
  }

  const dedupedReasons = Array.from(new Set(reasons));
  return {
    status,
    reasons: dedupedReasons,
    activeCriticalCount: activeCriticalEx.length,
    activeWarningCount: activeWarningEx.length
  };
}
