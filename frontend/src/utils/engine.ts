/**
 * Client-side KPI, threshold-resolution, and machine-status evaluator utilities.
 * Views actively call `calculate*`, `isEligibleProductionRecord`, `resolveEffectiveThresholds`,
 * `evaluateMachinePerformanceStatus`, `buildScopeKey`, and `computeAggregates`;
 * `verifyErpFormat` and `processRawDataset` mirror backend `validation_service.py` rules.
 */
import {
  ConfigurableRules,
  FormatVerificationResult,
  KPIAggregates,
  MachinePerformanceEvaluation,
  MachinePerformanceStatus,
  PerformanceException,
  ProductionRecord,
  RawProductionRecord,
  ValidationError,
  ValidationErrorCode
} from '../types/index.ts';
import {
  EXPECTED_COLUMNS,
  OPTIONAL_COLUMNS,
  SPINNING_STAGES,
  formatShiftLabel
} from './spinningConstants.ts';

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

const VALID_STAGE_SET = new Set<string>(SPINNING_STAGES);
const VALID_SHIFT_SET = new Set<string>(['Shift A', 'Shift B', 'Shift C']);
const ALL_KNOWN_COLUMNS = new Set<string>([...EXPECTED_COLUMNS, ...OPTIONAL_COLUMNS]);

const HEADER_ALIAS_MAP: Record<string, string> = {
  productionorderid: 'production_order_id',
  orderid: 'production_order_id',
  poid: 'production_order_id',
  pono: 'production_order_id',
  orderno: 'production_order_id',
  productionorder: 'production_order_id',
  prodorderid: 'production_order_id',
  logdate: 'log_date',
  date: 'log_date',
  proddate: 'log_date',
  productiondate: 'log_date',
  shiftdate: 'log_date',
  entrydate: 'log_date',
  stagename: 'stage_name',
  stage: 'stage_name',
  department: 'stage_name',
  dept: 'stage_name',
  processstage: 'stage_name',
  spinningstage: 'stage_name',
  machineid: 'machine_id',
  machine: 'machine_id',
  machineno: 'machine_id',
  machinecode: 'machine_id',
  frameid: 'machine_id',
  shiftname: 'shift_name',
  shift: 'shift_name',
  shiftcode: 'shift_name',
  shiftid: 'shift_name',
  outputqtykg: 'output_qty_kg',
  outputkg: 'output_qty_kg',
  output: 'output_qty_kg',
  actualoutput: 'output_qty_kg',
  actualoutputkg: 'output_qty_kg',
  actualqty: 'output_qty_kg',
  prodqty: 'output_qty_kg',
  targetqtykg: 'target_qty_kg',
  targetkg: 'target_qty_kg',
  target: 'target_qty_kg',
  plannedqty: 'target_qty_kg',
  plannedqtykg: 'target_qty_kg',
  targetoutput: 'target_qty_kg',
  inputqtykg: 'input_qty_kg',
  inputkg: 'input_qty_kg',
  input: 'input_qty_kg',
  feedqty: 'input_qty_kg',
  feedkg: 'input_qty_kg',
  inputmaterialkg: 'input_qty_kg',
  rawinputkg: 'input_qty_kg',
  downtimemins: 'downtime_mins',
  downtime: 'downtime_mins',
  stoppagemins: 'downtime_mins',
  downtimeminutes: 'downtime_mins',
  batchno: 'batch_no',
  batch: 'batch_no',
  lotno: 'batch_no',
  lotnumber: 'batch_no',
  operatorname: 'operator_name',
  operator: 'operator_name',
  workername: 'operator_name',
  yarncount: 'yarn_count',
  count: 'yarn_count',
  necount: 'yarn_count'
};

/**
 * Strips whitespace and non-alphanumeric characters so varied ERP column headers
 * (e.g., "Output Qty (Kg)" vs "output_qty_kg") can be matched against known aliases.
 */
function normalizeHeaderToken(col: string): string {
  return String(col || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Validates that a date string uses strict YYYY-MM-DD formatting and represents
 * a real UTC calendar date (rejecting impossible dates like 2026-02-30).
 */
export function isStrictCalendarIsoDate(dateStr?: string | null): boolean {
  if (!dateStr) return false;
  const trimmed = String(dateStr).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [yStr, mStr, dStr] = trimmed.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Checks whether uploaded spreadsheet headers satisfy all 8 required ERP columns
 * (either directly or via explicit user mapping) and suggests canonical targets
 * for unrecognized columns using `HEADER_ALIAS_MAP`.
 */
export function verifyErpFormat(
  columns: string[],
  columnMapping: Record<string, string> = {}
): FormatVerificationResult {
  const foundColumns = Array.from(
    new Set(columns.map(c => String(c || '').trim()).filter(Boolean))
  );
  const mappedColumns: Record<string, string> = {};
  const mappedTargets = new Set<string>();

  for (const col of foundColumns) {
    const explicit = columnMapping[col];
    if (explicit && ALL_KNOWN_COLUMNS.has(explicit)) {
      mappedColumns[col] = explicit;
      mappedTargets.add(explicit);
    } else if (ALL_KNOWN_COLUMNS.has(col) && !(col in columnMapping)) {
      mappedColumns[col] = col;
      mappedTargets.add(col);
    }
  }

  const matchedColumns = EXPECTED_COLUMNS.filter(req => mappedTargets.has(req));
  const missingColumns = EXPECTED_COLUMNS.filter(req => !mappedTargets.has(req));
  const unexpectedColumns = foundColumns.filter(col => !mappedColumns[col]);

  const mappingSuggestions: Record<string, string> = {};
  const remainingMissing = new Set<string>(missingColumns);
  for (const col of unexpectedColumns) {
    const token = normalizeHeaderToken(col);
    const aliasTarget = HEADER_ALIAS_MAP[token];
    if (aliasTarget && (remainingMissing.has(aliasTarget) || !mappedTargets.has(aliasTarget))) {
      mappingSuggestions[col] = aliasTarget;
      remainingMissing.delete(aliasTarget);
    }
  }

  const isFormatValid = missingColumns.length === 0;
  const messages: string[] = [];
  if (isFormatValid) {
    messages.push(
      `All ${EXPECTED_COLUMNS.length} required ERP columns verified (${matchedColumns.length}/${EXPECTED_COLUMNS.length}).`
    );
  } else {
    messages.push(
      `Missing ${missingColumns.length} required ERP column(s): ${missingColumns.join(', ')}.`
    );
  }
  if (unexpectedColumns.length > 0) {
    messages.push(
      `Detected ${unexpectedColumns.length} unmapped/extra column(s): ${unexpectedColumns.join(', ')}.`
    );
  }

  return {
    is_format_valid: isFormatValid,
    can_proceed_to_validation: isFormatValid,
    required_columns: [...EXPECTED_COLUMNS],
    found_columns: foundColumns,
    mapped_columns: mappedColumns,
    matched_columns: matchedColumns,
    missing_columns: missingColumns,
    unexpected_columns: unexpectedColumns,
    mapping_suggestions: mappingSuggestions,
    messages
  };
}

/**
 * Copies user-selected source column values onto their canonical ERP field names
 * across every staged row before Two-Tier validation runs.
 */
export function applyColumnMappingToRecords<T extends Record<string, any>>(
  records: T[],
  columnMapping: Record<string, string> = {}
): T[] {
  if (!columnMapping || Object.keys(columnMapping).length === 0) {
    return records;
  }
  return records.map(row => {
    const mapped: Record<string, any> = { ...row };
    for (const [srcCol, targetCol] of Object.entries(columnMapping)) {
      if (targetCol && ALL_KNOWN_COLUMNS.has(targetCol) && srcCol in row) {
        mapped[targetCol] = row[srcCol];
      }
    }
    return mapped as T;
  });
}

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
export function resolveEffectiveThresholds(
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

export interface ValidationProcessingResult {
  records: ProductionRecord[];
  errors: ValidationError[];
  exceptions: PerformanceException[];
  aggregates: KPIAggregates;
}

/**
 * Validates raw rows, generates structured ProductionRecords, computes KPIs,
 * and detects data-quality and performance exceptions.
 */
export function processRawDataset(
  rawList: RawProductionRecord[],
  rules: ConfigurableRules
): ValidationProcessingResult {
  const records: ProductionRecord[] = [];
  const errors: ValidationError[] = [];
  const seenKeys = new Map<string, { idx: number; po: string }>();

  rawList.forEach((raw, index) => {
    const rowIdx = index; // 0-based authoritative row_index matching Python validation_service.py
    const rowErrors: ValidationError[] = [];

    const fmtOrig = (val: unknown): string => {
      if (val === undefined || val === null) return '(empty)';
      const s = String(val).trim();
      return s === '' ? '(empty)' : s;
    };

    const pushErr = (
      field: string,
      code: ValidationErrorCode,
      message: string,
      originalVal: unknown,
      expectedGuidance: string,
      severity: 'critical' | 'warning' = 'critical'
    ) => {
      rowErrors.push({
        row_index: rowIdx,
        row_number: rowIdx + 1,
        field,
        column_name: field,
        code,
        error_type: code,
        message,
        error_description: message,
        severity,
        original_value:
          typeof originalVal === 'string' && code === 'INCONSISTENT_WASTAGE'
            ? originalVal
            : fmtOrig(originalVal),
        corrected_value: null,
        correction_status: severity === 'warning' ? 'warning' : 'pending',
        expected_guidance: expectedGuidance
      });
    };

    // 1. Mandatory Fields Check
    const reqFields: (keyof RawProductionRecord)[] = [
      'production_order_id',
      'log_date',
      'stage_name',
      'machine_id',
      'shift_name',
      'output_qty_kg',
      'target_qty_kg',
      'input_qty_kg'
    ];

    for (const field of reqFields) {
      const val = raw[field];
      const strVal = val === undefined || val === null ? '' : String(val).trim();
      const isMissingToken =
        strVal === '' || ['null', 'none', 'nan', 'nat', 'undefined'].includes(strVal.toLowerCase());
      const isInvalidMach = field === 'machine_id' && isInvalidMachineId(strVal);

      if (isMissingToken || isInvalidMach) {
        pushErr(
          field,
          'MISSING_FIELD',
          isInvalidMach
            ? `Required field 'machine_id' contains invalid placeholder '${strVal || 'blank'}'`
            : `Required field '${field}' is missing or blank`,
          val,
          field === 'machine_id'
            ? 'Enter valid spinning machine ID (e.g., BR-01, CD-02, RF-01)'
            : `Provide non-empty value for ${field}`,
          'critical'
        );
      }
    }

    // 2. Date format check (Strict YYYY-MM-DD calendar date)
    const rawDate = raw.log_date === undefined || raw.log_date === null ? '' : String(raw.log_date).trim();
    if (rawDate && !['null', 'none', 'nan', 'nat', 'undefined'].includes(rawDate.toLowerCase())) {
      if (!isStrictCalendarIsoDate(rawDate)) {
        pushErr(
          'log_date',
          'INVALID_DATE',
          `Log Date '${rawDate}' must follow strict YYYY-MM-DD calendar format`,
          raw.log_date,
          'Use strict YYYY-MM-DD calendar date (e.g., 2026-10-26)',
          'critical'
        );
      }
    }

    // 3. Categorical Checks (Stage & Shift)
    const rawStage = raw.stage_name === undefined || raw.stage_name === null ? '' : String(raw.stage_name).trim();
    if (
      rawStage &&
      !['null', 'none', 'nan', 'nat', 'undefined'].includes(rawStage.toLowerCase()) &&
      !VALID_STAGE_SET.has(rawStage)
    ) {
      pushErr(
        'stage_name',
        'INVALID_CATEGORY',
        `Unknown spinning stage '${rawStage}'. Expected one of: ${SPINNING_STAGES.join(', ')}`,
        raw.stage_name,
        `Select one of: ${SPINNING_STAGES.join(', ')}`,
        'critical'
      );
    }

    const rawShift = raw.shift_name === undefined || raw.shift_name === null ? '' : String(raw.shift_name).trim();
    if (
      rawShift &&
      !['null', 'none', 'nan', 'nat', 'undefined'].includes(rawShift.toLowerCase()) &&
      !VALID_SHIFT_SET.has(rawShift)
    ) {
      pushErr(
        'shift_name',
        'INVALID_CATEGORY',
        `Unknown shift '${rawShift}'. Expected Shift A (Morning Shift), Shift B (Evening Shift), or Shift C (Night Shift)`,
        raw.shift_name,
        'Select Shift A (Morning Shift), Shift B (Evening Shift), or Shift C (Night Shift)',
        'critical'
      );
    }

    // 4. Numeric Parsing & Bounds
    const parseNum = (val: unknown): { value: number | null; status: 'ok' | 'missing' | 'invalid' } => {
      if (val === undefined || val === null) return { value: null, status: 'missing' };
      if (typeof val === 'boolean') return { value: null, status: 'invalid' };
      const s = String(val).trim();
      if (s === '' || ['null', 'none', 'nan', 'nat', 'undefined'].includes(s.toLowerCase())) {
        return { value: null, status: 'missing' };
      }
      const n = Number(s);
      if (!Number.isFinite(n)) return { value: null, status: 'invalid' };
      return { value: n, status: 'ok' };
    };

    const outParsed = parseNum(raw.output_qty_kg);
    const tgtParsed = parseNum(raw.target_qty_kg);
    const inpParsed = parseNum(raw.input_qty_kg);
    const dwnParsed = parseNum(raw.downtime_mins);

    const outVal = outParsed.value ?? -1;
    const tgtVal = tgtParsed.value ?? -1;
    const inpVal = inpParsed.value ?? -1;
    const dwnVal = dwnParsed.status === 'ok' ? Math.trunc(dwnParsed.value!) : 0;

    if (outParsed.status === 'invalid') {
      pushErr(
        'output_qty_kg',
        'INVALID_TYPE',
        'Actual output quantity must be a valid number',
        raw.output_qty_kg,
        'Enter numeric output weight in kg (>= 0)',
        'critical'
      );
    } else if (outParsed.status === 'ok' && outVal < 0) {
      pushErr(
        'output_qty_kg',
        'NEGATIVE_QTY',
        `Output quantity cannot be negative (${outVal} kg)`,
        raw.output_qty_kg,
        'Enter non-negative output weight (>= 0 kg)',
        'critical'
      );
    }

    if (tgtParsed.status === 'invalid') {
      pushErr(
        'target_qty_kg',
        'INVALID_TYPE',
        'Target quantity must be a valid number',
        raw.target_qty_kg,
        'Enter positive planned target (> 0 kg)',
        'critical'
      );
    } else if (tgtParsed.status === 'ok' && tgtVal <= 0) {
      pushErr(
        'target_qty_kg',
        'INVALID_TARGET',
        `Target quantity must be greater than zero (${tgtVal} kg)`,
        raw.target_qty_kg,
        'Enter positive planned target (> 0 kg)',
        'critical'
      );
    }

    if (inpParsed.status === 'invalid') {
      pushErr(
        'input_qty_kg',
        'INVALID_TYPE',
        'Input quantity must be a valid number',
        raw.input_qty_kg,
        'Enter numeric raw material input weight (>= 0 kg)',
        'critical'
      );
    } else if (inpParsed.status === 'ok' && inpVal < 0) {
      pushErr(
        'input_qty_kg',
        'NEGATIVE_QTY',
        `Input quantity cannot be negative (${inpVal} kg)`,
        raw.input_qty_kg,
        'Enter non-negative raw material input weight (>= 0 kg)',
        'critical'
      );
    }

    if (dwnParsed.status === 'invalid') {
      pushErr(
        'downtime_mins',
        'INVALID_TYPE',
        'Downtime minutes must be a valid integer',
        raw.downtime_mins,
        'Enter integer downtime between 0 and 480 minutes',
        'critical'
      );
    } else if (dwnParsed.status === 'ok') {
      if ((dwnParsed.value ?? 0) < 0) {
        pushErr(
          'downtime_mins',
          'NEGATIVE_QTY',
          `Downtime minutes cannot be negative (${dwnParsed.value} mins)`,
          raw.downtime_mins,
          'Enter non-negative downtime (0–480 mins)',
          'critical'
        );
      } else if ((dwnParsed.value ?? 0) > 480) {
        pushErr(
          'downtime_mins',
          'OUT_OF_RANGE',
          `Downtime (${dwnParsed.value} mins) exceeds 480 minutes per 8-hour shift`,
          raw.downtime_mins,
          'Shift downtime must be between 0 and 480 minutes',
          'critical'
        );
      }
    }

    // 5. Duplicate Check (Composite Key: log_date + machine_id + shift_name + stage_name)
    const rawMach = raw.machine_id === undefined || raw.machine_id === null ? '' : String(raw.machine_id).trim();
    const rawPo = raw.production_order_id === undefined || raw.production_order_id === null ? '' : String(raw.production_order_id).trim();
    const uniqueKey = `${rawDate}_${rawMach}_${rawShift}_${rawStage}`;
    if (rules.enforce_unique_shift_machine_stage && rawDate && rawMach && rawShift) {
      const conflict = seenKeys.get(uniqueKey);
      if (conflict) {
        pushErr(
          'machine_id',
          'DUPLICATE_RECORD',
          `Duplicate shift entry detected for Machine '${rawMach}', Shift '${formatShiftLabel(rawShift)}' on ${rawDate} — conflicts with Row #${conflict.idx + 1} (${conflict.po || 'Unknown PO'})`,
          raw.machine_id,
          'Verify machine/shift/date or soft-delete the duplicate row',
          'critical'
        );
      } else {
        seenKeys.set(uniqueKey, { idx: rowIdx, po: rawPo });
      }
    }

    // 6. Physical Mass-Balance Violation Check (Critical)
    if (
      rules.flag_negative_wastage &&
      outParsed.status === 'ok' &&
      inpParsed.status === 'ok' &&
      outVal > inpVal &&
      inpVal >= 0
    ) {
      pushErr(
        'output_qty_kg',
        'INCONSISTENT_WASTAGE',
        `Physical mass violation: Output (${outVal} kg) exceeds Input (${inpVal} kg). Yields impossible negative wastage.`,
        `Out: ${outVal} / In: ${inpVal}`,
        `Ensure output_qty_kg <= input_qty_kg (${inpVal} kg) or swap transposed columns`,
        'critical'
      );
    }

    // 7. Non-blocking Warnings (Must NEVER block KPI Calculation unless critical rules fail)
    const hasCriticalError = rowErrors.some(e => e.severity === 'critical');
    const isValid = !hasCriticalError;

    const rawYarn = raw.yarn_count === undefined || raw.yarn_count === null ? '' : String(raw.yarn_count).trim();
    if (
      rawYarn &&
      !['null', 'none', 'nan', 'nat', 'undefined'].includes(rawYarn.toLowerCase()) &&
      !/\d/.test(rawYarn)
    ) {
      pushErr(
        'yarn_count',
        'INVALID_CATEGORY',
        `Yarn count '${rawYarn}' lacks a numeric Ne specification (non-blocking warning)`,
        raw.yarn_count,
        'Include numeric Ne specification (e.g., 30s Ne Combed)',
        'warning'
      );
    }

    if (isValid && tgtVal > 0 && outVal > 0 && (outVal / tgtVal) * 100 > 150) {
      const pct = ((outVal / tgtVal) * 100).toFixed(1);
      pushErr(
        'output_qty_kg',
        'OUT_OF_RANGE',
        `Unusually high target achievement (${pct}% > 150%): verify shift target vs output weight`,
        `${outVal} / ${tgtVal}`,
        'Confirm high achievement against production shift sheet (non-blocking warning)',
        'warning'
      );
    }

    // Gate KPI computation on critical validity; non-blocking warnings still allow metrics.
    // KPI Calculations (Safely guarded)
    let targetAchievementPct: number | null = null;
    let wastageQtyKg: number | null = null;
    let wastagePct: number | null = null;
    let efficiencyPct: number | null = null;

    if (isValid && tgtVal > 0 && outVal >= 0) {
      targetAchievementPct = Number(((outVal / tgtVal) * 100).toFixed(2));
    }

    if (isValid && inpVal > 0 && outVal >= 0) {
      wastageQtyKg = Number((inpVal - outVal).toFixed(2));
      wastagePct = Number((((inpVal - outVal) / inpVal) * 100).toFixed(2));
      efficiencyPct = Number(((outVal / inpVal) * 100).toFixed(2));
    }

    const record: ProductionRecord = {
      id: `REC-${rowIdx + 1}-${Date.now().toString(36).slice(-4)}`,
      row_index: rowIdx,
      production_order_id: rawPo || 'UNKNOWN',
      log_date: rawDate || '1970-01-01',
      stage_name: rawStage || 'Unknown Stage',
      machine_id: rawMach || 'UNKNOWN',
      shift_name: rawShift || 'Unknown Shift',
      output_qty_kg: outParsed.status === 'ok' ? Math.max(0, outVal) : 0,
      target_qty_kg: tgtParsed.status === 'ok' ? Math.max(0, tgtVal) : 0,
      input_qty_kg: inpParsed.status === 'ok' ? Math.max(0, inpVal) : 0,
      downtime_mins: Math.max(0, dwnVal),
      batch_no: String(raw.batch_no || 'BATCH-STD').trim() || 'BATCH-STD',
      operator_name: String(raw.operator_name || 'Unassigned').trim() || 'Unassigned',
      yarn_count: rawYarn || '30s Ne Combed',
      target_achievement_pct: targetAchievementPct,
      wastage_qty_kg: wastageQtyKg,
      wastage_pct: wastagePct,
      efficiency_pct: efficiencyPct,
      is_valid: isValid,
      validation_errors: rowErrors,
      raw_record: { ...(raw as any) },
      manually_edited: Boolean(raw.manually_edited),
      edit_note: raw.edit_note || undefined
    };

    records.push(record);
    errors.push(...rowErrors);
  });

  // Detect Exceptions
  const exceptions = detectExceptions(records, errors, rules);
  const aggregates = computeAggregates(records, exceptions);

  return { records, errors, exceptions, aggregates };
}

/**
 * Rule-based Exception Detection Engine
 * Evaluates both Data-Quality and Performance deviations against configurable thresholds
 */
export function detectExceptions(
  records: ProductionRecord[],
  validationErrors: ValidationError[],
  rules: ConfigurableRules
): PerformanceException[] {
  const exceptions: PerformanceException[] = [];
  const nowStr = new Date().toISOString();

  // 1. Data-Quality Exceptions
  const criticalErrors = validationErrors.filter(e => e.severity === 'critical');
  if (criticalErrors.length > 0) {
    // Group critical errors by row or create top exceptions
    criticalErrors.slice(0, 15).forEach((err, idx) => {
      const rec = records[err.row_index];
      exceptions.push({
        id: `EX-DQ-${idx + 1}-${Date.now().toString(36)}`,
        record_id: rec ? rec.id : undefined,
        category: 'DATA_QUALITY',
        severity: 'critical',
        title: `Data Quality Alert: ${err.code.replace('_', ' ')}`,
        description: `Row #${err.row_index + 1}: ${err.message}`,
        log_date: rec?.log_date || '2026-10-26',
        stage_name: rec?.stage_name || 'N/A',
        machine_id: rec?.machine_id || 'N/A',
        shift_name: rec?.shift_name || 'N/A',
        production_order_id: rec?.production_order_id || 'N/A',
        triggering_rule: `Rule DQ-01: ${err.code} validation failure`,
        metric_name: err.field,
        threshold_value: 'Mandatory / Valid Format',
        actual_value: 'Invalid / Missing',
        status: 'New Alert',
        created_at: nowStr,
        updated_at: nowStr,
        review_notes: [
          {
            id: `note-${Math.random().toString(36).substring(2, 7)}`,
            author: 'Validation Engine',
            role: 'System Automated Rule',
            timestamp: nowStr,
            note: `System flagged invalid data before KPI calculation: ${err.message}`,
            status_transition: 'New Alert'
          }
        ]
      });
    });
  }

  // 2. Production Performance Exceptions (Calculated on valid records)
  records.forEach((rec, idx) => {
    if (!rec.is_valid) return;
    const eff = resolveEffectiveThresholds(rules, rec.stage_name, rec.shift_name, rec.machine_id);

    // A. Target Achievement Exceptions
    if (rec.target_achievement_pct !== null) {
      if (rec.target_achievement_pct < eff.min_target_achievement_critical) {
        exceptions.push({
          id: `EX-PRF-ACH-CRIT-${idx}-${Date.now().toString(36)}`,
          record_id: rec.id,
          category: 'PERFORMANCE_ACHIEVEMENT',
          severity: 'critical',
          title: `Critical Target Under-Achievement (${rec.target_achievement_pct}%)`,
          description: `Machine ${rec.machine_id} in ${rec.stage_name} produced ${rec.output_qty_kg} kg against target ${rec.target_qty_kg} kg (${rec.target_achievement_pct}%). Downtime: ${rec.downtime_mins} mins.`,
          log_date: rec.log_date,
          stage_name: rec.stage_name,
          machine_id: rec.machine_id,
          shift_name: rec.shift_name,
          production_order_id: rec.production_order_id,
          triggering_rule: `Rule PRF-01: Target Achievement < ${eff.min_target_achievement_critical}%`,
          metric_name: 'Target Achievement %',
          threshold_value: `${eff.min_target_achievement_critical}%`,
          actual_value: `${rec.target_achievement_pct}%`,
          status: 'New Alert',
          created_at: nowStr,
          updated_at: nowStr,
          review_notes: [
            {
              id: `note-${Math.random().toString(36).substring(2, 7)}`,
              author: 'Performance Rule Engine',
              role: 'Automated Exception Rule',
              timestamp: nowStr,
              note: `Achievement fell below the critical threshold of ${eff.min_target_achievement_critical}%.`,
              status_transition: 'New Alert'
            }
          ]
        });
      } else if (rec.target_achievement_pct < eff.min_target_achievement_warning) {
        exceptions.push({
          id: `EX-PRF-ACH-WARN-${idx}-${Date.now().toString(36)}`,
          record_id: rec.id,
          category: 'PERFORMANCE_ACHIEVEMENT',
          severity: 'warning',
          title: `Warning: Low Target Achievement (${rec.target_achievement_pct}%)`,
          description: `Machine ${rec.machine_id} (${rec.stage_name}) reached ${rec.target_achievement_pct}% of planned target during ${formatShiftLabel(rec.shift_name)}.`,
          log_date: rec.log_date,
          stage_name: rec.stage_name,
          machine_id: rec.machine_id,
          shift_name: rec.shift_name,
          production_order_id: rec.production_order_id,
          triggering_rule: `Rule PRF-02: Target Achievement < ${eff.min_target_achievement_warning}%`,
          metric_name: 'Target Achievement %',
          threshold_value: `${eff.min_target_achievement_warning}%`,
          actual_value: `${rec.target_achievement_pct}%`,
          status: 'New Alert',
          created_at: nowStr,
          updated_at: nowStr,
          review_notes: [
            {
              id: `note-${Math.random().toString(36).substring(2, 7)}`,
              author: 'Performance Rule Engine',
              role: 'Automated Exception Rule',
              timestamp: nowStr,
              note: `Target achievement approaching warning boundary (${eff.min_target_achievement_warning}%).`,
              status_transition: 'New Alert'
            }
          ]
        });
      }
    }

    // B. Stage-Wise Wastage Exceptions
    if (eff.has_wastage_rule && rec.wastage_pct !== null) {
      if (rec.wastage_pct > eff.wastage_critical_pct) {
        exceptions.push({
          id: `EX-WST-CRIT-${idx}-${Date.now().toString(36)}`,
          record_id: rec.id,
          category: 'EXCESSIVE_WASTAGE',
          severity: 'critical',
          title: `Excessive Stage Wastage in ${rec.stage_name} (${rec.wastage_pct}%)`,
          description: `Machine ${rec.machine_id} had input ${rec.input_qty_kg} kg and output ${rec.output_qty_kg} kg, producing ${rec.wastage_qty_kg} kg loss (${rec.wastage_pct}%). Exceeds critical ceiling of ${eff.wastage_critical_pct}%.`,
          log_date: rec.log_date,
          stage_name: rec.stage_name,
          machine_id: rec.machine_id,
          shift_name: rec.shift_name,
          production_order_id: rec.production_order_id,
          triggering_rule: `Rule WST-01: ${rec.stage_name} Wastage > ${eff.wastage_critical_pct}%`,
          metric_name: 'Wastage Rate %',
          threshold_value: `${eff.wastage_critical_pct}%`,
          actual_value: `${rec.wastage_pct}%`,
          status: 'New Alert',
          created_at: nowStr,
          updated_at: nowStr,
          review_notes: [
            {
              id: `note-${Math.random().toString(36).substring(2, 7)}`,
              author: 'Wastage Rule Engine',
              role: 'Automated Exception Rule',
              timestamp: nowStr,
              note: `Wastage exceeded company standard of ${eff.wastage_critical_pct}%. Possible cylinder wire blunting, high trash content or traveler breakdown.`,
              status_transition: 'New Alert'
            }
          ]
        });
      } else if (rec.wastage_pct > eff.wastage_warning_pct) {
        exceptions.push({
          id: `EX-WST-WARN-${idx}-${Date.now().toString(36)}`,
          record_id: rec.id,
          category: 'EXCESSIVE_WASTAGE',
          severity: 'warning',
          title: `Warning: Elevated Wastage in ${rec.stage_name} (${rec.wastage_pct}%)`,
          description: `Machine ${rec.machine_id} recorded ${rec.wastage_pct}% wastage, surpassing warning boundary of ${eff.wastage_warning_pct}%.`,
          log_date: rec.log_date,
          stage_name: rec.stage_name,
          machine_id: rec.machine_id,
          shift_name: rec.shift_name,
          production_order_id: rec.production_order_id,
          triggering_rule: `Rule WST-02: ${rec.stage_name} Wastage > ${eff.wastage_warning_pct}%`,
          metric_name: 'Wastage Rate %',
          threshold_value: `${eff.wastage_warning_pct}%`,
          actual_value: `${rec.wastage_pct}%`,
          status: 'New Alert',
          created_at: nowStr,
          updated_at: nowStr,
          review_notes: [
            {
              id: `note-${Math.random().toString(36).substring(2, 7)}`,
              author: 'Wastage Rule Engine',
              role: 'Automated Exception Rule',
              timestamp: nowStr,
              note: `Wastage elevated above ${eff.wastage_warning_pct}%. Monitor next shift.`,
              status_transition: 'New Alert'
            }
          ]
        });
      }
    }

    // C. Downtime Exceptions
    if (rec.downtime_mins > eff.max_downtime_critical_mins) {
      exceptions.push({
        id: `EX-DWN-CRIT-${idx}-${Date.now().toString(36)}`,
        record_id: rec.id,
        category: 'HIGH_DOWNTIME',
        severity: 'critical',
        title: `Critical Stoppage: Machine ${rec.machine_id} Downtime (${rec.downtime_mins}m)`,
        description: `Machine ${rec.machine_id} experienced ${rec.downtime_mins} minutes of stoppage in ${formatShiftLabel(rec.shift_name)} (Threshold: > ${eff.max_downtime_critical_mins}m).`,
        log_date: rec.log_date,
        stage_name: rec.stage_name,
        machine_id: rec.machine_id,
        shift_name: rec.shift_name,
        production_order_id: rec.production_order_id,
        triggering_rule: `Rule DWN-01: Downtime > ${eff.max_downtime_critical_mins} mins`,
        metric_name: 'Stoppage Time (mins)',
        threshold_value: `> ${eff.max_downtime_critical_mins} mins`,
        actual_value: `${rec.downtime_mins} mins`,
        status: 'New Alert',
        created_at: nowStr,
        updated_at: nowStr,
        review_notes: [
          {
            id: `note-${Math.random().toString(36).substring(2, 7)}`,
            author: 'Downtime Monitor',
            role: 'Automated Exception Rule',
            timestamp: nowStr,
            note: `Stoppage exceeded ${eff.max_downtime_critical_mins} minutes. Investigation recommended for mechanical or power failure.`,
            status_transition: 'New Alert'
          }
        ]
      });
    } else if (rec.downtime_mins > eff.max_downtime_warning_mins) {
      exceptions.push({
        id: `EX-DWN-WARN-${idx}-${Date.now().toString(36)}`,
        record_id: rec.id,
        category: 'HIGH_DOWNTIME',
        severity: 'warning',
        title: `Warning: High Downtime (${rec.downtime_mins}m)`,
        description: `Machine ${rec.machine_id} experienced ${rec.downtime_mins} mins stoppage in ${formatShiftLabel(rec.shift_name)}.`,
        log_date: rec.log_date,
        stage_name: rec.stage_name,
        machine_id: rec.machine_id,
        shift_name: rec.shift_name,
        production_order_id: rec.production_order_id,
        triggering_rule: `Rule DWN-02: Downtime > ${eff.max_downtime_warning_mins} mins`,
        metric_name: 'Stoppage Time (mins)',
        threshold_value: `> ${eff.max_downtime_warning_mins} mins`,
        actual_value: `${rec.downtime_mins} mins`,
        status: 'New Alert',
        created_at: nowStr,
        updated_at: nowStr,
        review_notes: [
          {
            id: `note-${Math.random().toString(36).substring(2, 7)}`,
            author: 'Downtime Monitor',
            role: 'Automated Exception Rule',
            timestamp: nowStr,
            note: `Downtime exceeded warning threshold of ${eff.max_downtime_warning_mins} mins.`,
            status_transition: 'New Alert'
          }
        ]
      });
    }
  });

  return exceptions;
}

/**
 * Computes global KPI summary aggregates
 */
export function computeAggregates(
  records: ProductionRecord[],
  exceptions: PerformanceException[]
): KPIAggregates {
  const validRecords = records.filter(isEligibleProductionRecord);

  let totalOut = 0;
  let totalTgt = 0;
  let totalInp = 0;
  let totalDwn = 0;

  validRecords.forEach(r => {
    totalOut += safeFiniteNumber(r.output_qty_kg);
    totalTgt += safeFiniteNumber(r.target_qty_kg);
    totalInp += safeFiniteNumber(r.input_qty_kg);
    totalDwn += safeFiniteNumber(r.downtime_mins);
  });

  // Aggregate physical totals first so percentage KPIs use true ratio-of-sums math.
  const totalWst = calculateNetWastageKg(totalInp, totalOut);
  const avgAch = calculateTargetAchievementPct(totalOut, totalTgt) ?? 0;
  const avgWst = calculateWastagePct(totalWst, totalInp) ?? 0;
  const spinYld = calculateSpinningYieldPct(totalOut, totalInp) ?? 0;
  const uniqueMachinesCount = new Set(
    validRecords.map(r => (r.machine_id || '').trim()).filter(id => !isInvalidMachineId(id))
  ).size;

  const totalExceptions = exceptions.length;
  const totalCritical = exceptions.filter(e => e.severity === 'critical').length;
  const totalWarning = exceptions.filter(e => e.severity === 'warning').length;
  const activeExceptions = exceptions.filter(e => e.status !== 'Resolved').length;
  const activeCritical = exceptions.filter(e => e.severity === 'critical' && e.status !== 'Resolved').length;
  const activeWarning = exceptions.filter(e => e.severity === 'warning' && e.status !== 'Resolved').length;
  const resolvedExceptions = exceptions.filter(e => e.status === 'Resolved').length;

  return {
    total_output_kg: Math.round(totalOut),
    total_target_kg: Math.round(totalTgt),
    average_achievement_pct: avgAch,
    total_input_kg: Math.round(totalInp),
    net_wastage_kg: Math.round(totalWst),
    average_wastage_pct: avgWst,
    spinning_yield_pct: spinYld,
    unique_machines_count: uniqueMachinesCount,
    total_downtime_mins: Math.round(totalDwn),
    total_records: records.length,
    valid_records_count: validRecords.length,
    invalid_records_count: records.length - validRecords.length,
    active_exceptions_count: activeExceptions,
    critical_exceptions_count: activeCritical,
    total_exceptions_count: totalExceptions,
    total_critical_count: totalCritical,
    total_warning_count: totalWarning,
    active_critical_count: activeCritical,
    active_warning_count: activeWarning,
    resolved_exceptions_count: resolvedExceptions
  };
}
