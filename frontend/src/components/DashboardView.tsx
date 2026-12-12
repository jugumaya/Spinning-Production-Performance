/**
 * Executive KPI overview combining plant-wide ratio-of-sums metrics, stage/shift
 * summaries, active exception triage, and unified production trend charts.
 */
// React hooks for derived KPI memoization and local trend chart granularity
import React, { useMemo, useState } from 'react';
// Lucide icons for KPI cards, navigation arrows, alerts, and refresh controls
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  Layers,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Target,
  Trash2
} from 'lucide-react';
// Report section key type used when deep-linking to ReportsView cards
import type { ReportCategory } from './ReportsView.tsx';
// Embedded dual-chart production trend & machine comparison panel
import {
  ProductionPerformanceTrends,
} from './ProductionPerformanceTrends.tsx';
// Time-series bucketing granularity type ('daily' | 'weekly' | 'monthly' | 'yearly')
import type { Granularity } from './ProductionPerformanceTrends.tsx';
// Shared cross-view date range filter state hook
import { useSharedDateRange } from './DateRangeFilter.tsx';
// Shared application domain models
import type {
  ConfigurableRules,
  ImportBatch,
  KPIAggregates,
  PerformanceException,
  ProductionRecord,
  ValidationError
} from '../types/index.ts';
// Default threshold rules and shift label display helper
import { DEFAULT_RULES, formatShiftLabel } from '../utils/spinningConstants.ts';
// Authoritative KPI ratio-of-sums formulas
import {
  calculateNetWastageKg,
  calculateSpinningYieldPct,
  calculateTargetAchievementPct,
  calculateWastagePct
} from '../utils/engine.ts';
// Validated record filter and canonical shift normalizer
import {
  getValidatedRecords,
  normalizeShiftName
} from '../utils/machineComparison.ts';
import { formatFactoryDateTime } from '../utils/dateRange.ts'; // Shared ISO/SQL timestamp formatter

// Props passed from App.tsx into the Executive Dashboard module
interface DashboardViewProps {
  aggregates: KPIAggregates; // Backend-computed KPI summary totals
  shiftsData: Record<string, any>; // Shift-grouped aggregates from API
  machinesData: any[]; // Machine summary rows from API
  exceptions: PerformanceException[]; // Detected exceptions for the active batch
  records?: ProductionRecord[]; // Active dataset validated production logs
  validationRecords?: ProductionRecord[]; // All active records including quarantined rows
  validationErrors?: ValidationError[]; // Active validation log entries
  importHistory?: ImportBatch[]; // Uploaded batch ledger for batch metadata display
  rules?: ConfigurableRules; // Active KPI & wastage threshold limits
  activeBatchId?: string | null; // Currently selected dataset scope ('ALL', ID, or null)
  isLoading?: boolean; // True while initial workspace data loads
  apiError?: string | null; // Error banner text if backend requests fail
  hasLoadedDashboardData?: boolean; // Whether initial dashboard payload succeeded at least once
  hasLoadedRecords?: boolean; // Whether production records query resolved
  lastUpdatedAt?: string | null; // Timestamp of last successful API refresh
  onRefreshData?: () => void; // Reloads dashboard telemetry from FastAPI
  onSelectException: (exception: PerformanceException) => void; // Opens ExceptionDetailModal
  onNavigateTab: (tab: string) => void; // Navigates to another module tab
  onOpenReportSection?: (reportTab: ReportCategory) => void; // Jumps straight to a report tab
}

/**
 * Executive Dashboard view summarizing plant-wide output, target achievement, fiber wastage,
 * downtime, multi-stage trend charts, shift comparisons, active exceptions, and validation health.
 */
export const DashboardView: React.FC<DashboardViewProps> = ({
  aggregates,
  shiftsData,
  machinesData,
  exceptions,
  records = [],
  validationRecords = [],
  validationErrors = [],
  importHistory = [],
  rules = DEFAULT_RULES,
  activeBatchId,
  isLoading = false,
  apiError = null,
  hasLoadedDashboardData = true,
  hasLoadedRecords = true,
  lastUpdatedAt = null,
  onRefreshData,
  onSelectException,
  onNavigateTab,
  onOpenReportSection
}) => {
  // Filter out invalid/deleted records once so all KPI cards share one clean source
  const validCompRecords = useMemo(() => getValidatedRecords(records), [records]);
  // Shared date range filter & active trend bucketing interval ('daily' by default)
  const [dateRange, setDateRange] = useSharedDateRange();
  const [granularity, setGranularity] = useState<Granularity>('daily');
  const fromDate = dateRange.fromDate;
  const toDate = dateRange.toDate;

  // -------------------------------------------------------------
  // 1. Core KPIs (calculated strictly from validated records)
  // Finally, this frontend component displays the dashboard information.So, this is the main code flow from file upload to dashboard analysis.

  const kpiSummary = useMemo(() => {
    const useRecords = validCompRecords.length > 0;
    if (useRecords) {
      const totalOutput = Number(
        validCompRecords.reduce((s, r) => s + Number(r.output_qty_kg || 0), 0).toFixed(2)
      );
      const totalTarget = Number(
        validCompRecords.reduce((s, r) => s + Number(r.target_qty_kg || 0), 0).toFixed(2)
      );
      const totalInput = Number(
        validCompRecords.reduce((s, r) => s + Number(r.input_qty_kg || 0), 0).toFixed(2)
      );
      const totalDowntime = Math.round(
        validCompRecords.reduce((s, r) => s + Math.max(0, Number(r.downtime_mins || 0)), 0)
      );
      const netWastage = calculateNetWastageKg(totalInput, totalOutput);
      const achievementPct = calculateTargetAchievementPct(totalOutput, totalTarget);
      const wastagePct = calculateWastagePct(netWastage, totalInput);
      const yieldPct = calculateSpinningYieldPct(totalOutput, totalInput);
      const activeMachines = new Set(
        validCompRecords.map(r => (r.machine_id || '').trim()).filter(Boolean)
      ).size;

      return {
        hasData: true,
        validLogsCount: validCompRecords.length,
        totalOutput,
        totalTarget,
        totalInput,
        netWastage,
        achievementPct,
        wastagePct,
        yieldPct,
        totalDowntime,
        activeMachines
      };
    }

    if (records.length === 0 && aggregates.valid_records_count > 0) {
      const totalInput = aggregates.total_input_kg ?? 0;
      const netWastage =
        aggregates.net_wastage_kg ?? calculateNetWastageKg(totalInput, aggregates.total_output_kg);
      const achievementPct =
        aggregates.total_target_kg > 0
          ? calculateTargetAchievementPct(aggregates.total_output_kg, aggregates.total_target_kg) ??
            aggregates.average_achievement_pct
          : null;
      const wastagePct =
        totalInput > 0
          ? calculateWastagePct(netWastage, totalInput) ?? aggregates.average_wastage_pct
          : null;
      const yieldPct =
        aggregates.spinning_yield_pct ??
        (totalInput > 0 ? calculateSpinningYieldPct(aggregates.total_output_kg, totalInput) : null);
      const activeMachines = aggregates.unique_machines_count ?? machinesData.length;

      return {
        hasData: true,
        validLogsCount: aggregates.valid_records_count,
        totalOutput: aggregates.total_output_kg,
        totalTarget: aggregates.total_target_kg,
        totalInput,
        netWastage,
        achievementPct,
        wastagePct,
        yieldPct,
        totalDowntime: aggregates.total_downtime_mins,
        activeMachines
      };
    }

    return {
      hasData: false,
      validLogsCount: 0,
      totalOutput: 0,
      totalTarget: 0,
      totalInput: 0,
      netWastage: 0,
      achievementPct: null as number | null,
      wastagePct: null as number | null,
      yieldPct: null as number | null,
      totalDowntime: 0,
      activeMachines: 0
    };
  }, [validCompRecords, records.length, aggregates, machinesData.length]);

  // Active Exceptions for Section 4
  const activeExceptionsList = useMemo(
    () => exceptions.filter(e => e.status !== 'Resolved'),
    [exceptions]
  );
  // Prioritize open critical/warning alerts first, then fill up to 5 slots with recent resolved items
  const recentDisplayExceptions = useMemo(() => {
    const severityRank = (s: string) => (s === 'critical' ? 0 : s === 'warning' ? 1 : 2);
    const active = [...activeExceptionsList].sort((a, b) => {
      const rankDiff = severityRank(a.severity) - severityRank(b.severity);
      if (rankDiff !== 0) return rankDiff;
      return String(b.created_at || b.log_date || '').localeCompare(String(a.created_at || a.log_date || ''));
    });
    if (active.length >= 5) return active.slice(0, 5);
    const resolved = exceptions
      .filter(e => e.status === 'Resolved')
      .sort((a, b) =>
        String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || ''))
      );
    return [...active, ...resolved].slice(0, 5);
  }, [activeExceptionsList, exceptions]);

  // Shift Breakdown for Section 3
  const shiftBreakdown = useMemo(() => {
    const labels = ['Shift A', 'Shift B', 'Shift C'] as const;
    return labels.map(shift => {
      if (validCompRecords.length > 0) {
        const rows = validCompRecords.filter(r => normalizeShiftName(r.shift_name) === shift);
        if (rows.length === 0) return { shift, achPct: null, outputKg: 0, targetKg: 0, wastagePct: 0, downtimeMins: 0, activeMachines: 0, count: 0 };
        const out = rows.reduce((s, r) => s + r.output_qty_kg, 0);
        const tgt = rows.reduce((s, r) => s + r.target_qty_kg, 0);
        const inp = rows.reduce((s, r) => s + r.input_qty_kg, 0);
        const dwn = rows.reduce((s, r) => s + Math.max(0, Number(r.downtime_mins || 0)), 0);
        const activeMachines = new Set(rows.map(r => (r.machine_id || '').trim()).filter(Boolean)).size;
        const netW = calculateNetWastageKg(inp, out);
        return {
          shift,
          achPct: calculateTargetAchievementPct(out, tgt),
          outputKg: Math.round(out),
          targetKg: Math.round(tgt),
          wastagePct: calculateWastagePct(netW, inp),
          downtimeMins: Math.round(dwn),
          activeMachines,
          count: rows.length
        };
      }
      if (records.length === 0 && shiftsData?.[shift]) {
        const entry = shiftsData[shift];
        const out = Number(entry.output_kg ?? entry.output ?? 0);
        const tgt = Number(entry.target_kg ?? entry.target ?? 0);
        const inp = Number(entry.input_kg ?? entry.input ?? 0);
        const dwn = Number(entry.downtime_mins ?? entry.downtime ?? 0);
        const netW = calculateNetWastageKg(inp, out);
        return {
          shift,
          achPct: calculateTargetAchievementPct(out, tgt),
          outputKg: Math.round(out),
          targetKg: Math.round(tgt),
          wastagePct: calculateWastagePct(netW, inp),
          downtimeMins: Math.round(dwn),
          activeMachines: Number(entry.active_machines ?? entry.machines_count ?? 0),
          count: Number(entry.count ?? 0)
        };
      }
      return { shift, achPct: null, outputKg: 0, targetKg: 0, wastagePct: null, downtimeMins: 0, activeMachines: 0, count: 0 };
    });
  }, [validCompRecords, records.length, shiftsData]);

  // Normalization ceiling used to scale each shift's horizontal Output Share bar
  const maxShiftOutput = useMemo(
    () => Math.max(1, ...shiftBreakdown.map(s => s.outputKg)),
    [shiftBreakdown]
  );

  // Validation Summary Stats (Section 6) - uses full unvalidated + validated active dataset
  const effectiveValidationRecords = useMemo(() => {
    const source = validationRecords && validationRecords.length > 0 ? validationRecords : records;
    return source.filter(r => !r.is_deleted);
  }, [validationRecords, records]);

  // Count unresolved non-blocking warning alerts across validation logs or embedded row flags
  const warningIssuesCount = useMemo(() => {
    if (validationErrors && validationErrors.length > 0) {
      return validationErrors.filter(e => !e.is_resolved && !e.resolved && e.severity === 'warning').length;
    }
    let count = 0;
    effectiveValidationRecords.forEach(rec => {
      (rec.validation_errors || []).forEach(err => {
        if (!err.is_resolved && !err.resolved && err.severity === 'warning') count += 1;
      });
    });
    return count;
  }, [validationErrors, effectiveValidationRecords]);

  // Consolidated validation quality metrics shown in Section 6
  const validationStats = useMemo(() => {
    const total = effectiveValidationRecords.length > 0 ? effectiveValidationRecords.length : aggregates.total_records;
    const valid =
      effectiveValidationRecords.length > 0
        ? effectiveValidationRecords.filter(r => r.is_valid).length
        : aggregates.valid_records_count;
    const invalid =
      effectiveValidationRecords.length > 0
        ? effectiveValidationRecords.filter(r => !r.is_valid).length
        : aggregates.invalid_records_count;
    const warnings = warningIssuesCount;
    const quarantined = effectiveValidationRecords.filter(
      r => !r.is_valid && r.validation_errors?.some(e => e.severity === 'critical')
    ).length;
    const passRatePct = total > 0 ? Math.round((valid / total) * 100) : null;
    return { total, valid, invalid, warnings, quarantined, passRatePct };
  }, [effectiveValidationRecords, aggregates, warningIssuesCount]);

  // Resolve metadata for whichever uploaded batch currently drives dashboard metrics
  const activeImportBatch = useMemo(() => {
    if (activeBatchId === null || activeBatchId === 'ALL') return null;
    if (!importHistory || importHistory.length === 0) return null;
    if (activeBatchId) {
      return importHistory.find(b => b.id === activeBatchId) || null;
    }
    const productionBatches = importHistory.filter(
      b =>
        b.status !== 'failed' &&
        b.status !== 'superseded'
    );
    return (
      productionBatches.find(b => Boolean(b.is_active_scope)) ||
      null
    );
  }, [importHistory, activeBatchId]);

  // Display pulsing placeholder skeleton while initial API fetch is in flight
  if (isLoading && records.length === 0 && !apiError) {
    return (
      <div className="space-y-5 animate-pulse" aria-busy="true" aria-label="Loading production dashboard">
        <div className="h-14 bg-white rounded-2xl border border-slate-200/80" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(n => (
            <div key={n} className="h-28 bg-white rounded-2xl border border-slate-200/80 p-5" />
          ))}
        </div>
        <div className="h-72 bg-white rounded-2xl border border-slate-200/80" />
      </div>
    );
  }

  // Render an explicit error panel rather than misleading zero metrics if the initial load failed
  if (!isLoading && apiError && !hasLoadedDashboardData) {
    return (
      <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-3" role="alert">
        <ShieldAlert className="w-9 h-9 text-rose-600 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Dashboard data is unavailable</h1>
        <p className="text-sm text-slate-600">The backend request failed, so default zero values are not being presented as production results.</p>
        <p className="text-xs text-rose-700 font-mono break-words">{apiError}</p>
        {onRefreshData && <button type="button" onClick={onRefreshData} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer">Retry</button>}
      </div>
    );
  }

  return (
    <div className="space-y-6 text-left">
      {/* DASHBOARD HEADER BAR */}
      <div className="bg-white rounded-2xl border border-slate-200/80 px-5 py-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight leading-tight">
            Production Dashboard
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Spinning Production Performance Monitoring, Validated KPIs &amp; Exception Detection
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums max-w-[320px] truncate" title={activeImportBatch ? `Active Excel/CSV: ${activeImportBatch.original_filename || activeImportBatch.filename} (${formatFactoryDateTime(activeImportBatch.upload_date, { hour12: true, emptyLabel: 'Not available' })})` : 'No active Excel dataset loaded'}>
            <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span className="truncate">
              {activeBatchId === 'ALL'
                ? 'Active Scope: All Validated Datasets'
                : activeImportBatch
                ? `Active File: ${activeImportBatch.original_filename || activeImportBatch.filename}`
                : 'No active Excel file'}
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {activeImportBatch
                ? `Uploaded: ${formatFactoryDateTime(activeImportBatch.upload_date, { hour12: true, emptyLabel: 'Not available' })}`
                : `Updated: ${formatFactoryDateTime(lastUpdatedAt, { hour12: true, emptyLabel: 'Not available' })}`}
            </span>
          </div>

          {onRefreshData && (
            <button
              type="button"
              onClick={onRefreshData}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 shadow-2xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Data</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty Active Dataset Callout */}
      {activeBatchId === null && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900">No Active Dataset Selected</h2>
            <p className="text-xs text-slate-600">
              All dashboard KPIs, shift breakdowns, and exception counters are empty until you select a stored dataset above or upload a new CSV/XLSX file.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('import')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap"
          >
            <span>Upload or Select Dataset</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Backend Error Banner */}
      {apiError && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-bold text-rose-950">
                Unable to load production analytics data from backend
              </div>
              <div className="text-xs text-rose-700 mt-0.5 font-mono">{apiError}</div>
            </div>
          </div>
          {onRefreshData && (
            <button
              type="button"
              onClick={onRefreshData}
              className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0"
            >
              Retry Connection
            </button>
          )}
        </div>
      )}

      {/* Database Summary Fallback Notice */}
      {hasLoadedRecords && records.length === 0 && (
        <div role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          No active production records were returned. KPI values reflect the successfully loaded database summary.
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. PRODUCTION OVERVIEW – KPI CARDS                                        */}
      {/* ========================================================================= */}
      <section aria-labelledby="production-overview-heading" className="space-y-3">
        <h2 id="production-overview-heading" className="sr-only">Production Overview KPI Cards</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* KPI 1: Total Output (kg) */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs flex flex-col justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-full bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-500 truncate">Total Output (kg)</div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 tabular-nums mt-0.5 truncate">
                  {kpiSummary.hasData ? `${kpiSummary.totalOutput.toLocaleString()} kg` : 'No Data'}
                </div>
                <div className="text-[11px] font-medium text-slate-500 font-mono tabular-nums mt-0.5 truncate">
                  {kpiSummary.hasData
                    ? `Target: ${kpiSummary.totalTarget.toLocaleString()} kg`
                    : 'No validated records'}
                </div>
              </div>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 rounded-full transition-all"
                style={{
                  width: `${
                    kpiSummary.hasData && kpiSummary.achievementPct !== null
                      ? Math.min(100, Math.max(4, kpiSummary.achievementPct))
                      : 0
                  }%`
                }}
              />
            </div>
          </div>

          {/* KPI 2: Target Achievement (%) */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs flex flex-col justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                <Target className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-500 truncate">Target Achievement (%)</div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 tabular-nums mt-0.5 truncate">
                  {kpiSummary.hasData && kpiSummary.achievementPct !== null
                    ? `${kpiSummary.achievementPct}%`
                    : 'No Data'}
                </div>
                <div className="text-[11px] font-medium text-slate-500 font-mono tabular-nums mt-0.5 truncate">
                  {kpiSummary.hasData
                    ? kpiSummary.totalOutput >= kpiSummary.totalTarget
                      ? `${(kpiSummary.totalOutput - kpiSummary.totalTarget).toLocaleString()} kg above target`
                      : `${(kpiSummary.totalTarget - kpiSummary.totalOutput).toLocaleString()} kg below target`
                    : 'Target denominator missing'}
                </div>
              </div>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  kpiSummary.achievementPct !== null &&
                  kpiSummary.achievementPct < rules.min_target_achievement_critical
                    ? 'bg-rose-600'
                    : kpiSummary.achievementPct !== null &&
                        kpiSummary.achievementPct < rules.min_target_achievement_warning
                      ? 'bg-amber-500'
                      : 'bg-emerald-600'
                }`}
                style={{
                  width: `${
                    kpiSummary.hasData && kpiSummary.achievementPct !== null
                      ? Math.min(100, Math.max(4, kpiSummary.achievementPct))
                      : 0
                  }%`
                }}
              />
            </div>
          </div>

          {/* KPI 3: Fiber Wastage (%) */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs flex flex-col justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-full bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-500 truncate">Fiber Wastage (%)</div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 tabular-nums mt-0.5 truncate">
                  {kpiSummary.hasData && kpiSummary.wastagePct !== null
                    ? `${kpiSummary.wastagePct}%`
                    : 'No Data'}
                </div>
                <div className="text-[11px] font-medium text-slate-500 font-mono tabular-nums mt-0.5 truncate">
                  {kpiSummary.hasData
                    ? `Net Loss: ${kpiSummary.netWastage.toLocaleString()} kg`
                    : 'Input mass missing'}
                </div>
              </div>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-orange-600 rounded-full transition-all"
                style={{
                  width: `${
                    kpiSummary.hasData && kpiSummary.wastagePct !== null
                      ? Math.min(100, Math.max(6, kpiSummary.wastagePct * 10))
                      : 0
                  }%`
                }}
              />
            </div>
          </div>

          {/* KPI 4: Total Downtime (Minutes) */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs flex flex-col justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-full bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-500 truncate">Total Downtime (Minutes)</div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 tabular-nums mt-0.5 truncate">
                  {kpiSummary.hasData
                    ? `${kpiSummary.totalDowntime.toLocaleString()} minutes`
                    : 'No Data'}
                </div>
                <div className="text-[11px] font-medium text-slate-500 font-mono tabular-nums mt-0.5 truncate">
                  {kpiSummary.hasData
                    ? `Recorded downtime (${kpiSummary.activeMachines} active machines)`
                    : 'No stoppage logs'}
                </div>
              </div>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-amber-500 rounded-full transition-all"
                style={{
                  width: `${
                    kpiSummary.hasData && kpiSummary.totalDowntime > 0
                      ? Math.min(100, Math.max(10, Math.round((kpiSummary.totalDowntime / 600) * 100)))
                      : 0
                  }%`
                }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 2. PRODUCTION PERFORMANCE TRENDS                                          */}
      {/* ========================================================================= */}
      <ProductionPerformanceTrends
        records={records}
        exceptions={exceptions}
        dateRange={dateRange}
        fromDate={fromDate}
        toDate={toDate}
        granularity={granularity}
        onDateRangeChange={setDateRange}
        onGranularityChange={setGranularity}
        onRefreshData={onRefreshData}
        isRefreshing={isLoading}
      />

      {/* ========================================================================= */}
      {/* 3. EXISTING SHIFT-WISE PERFORMANCE COMPARISON                             */}
      {/* ========================================================================= */}
      <section
        aria-labelledby="shift-performance-heading"
        className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
      >
        <div className="px-5 py-4 bg-[#0f294a] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Clock className="w-5 h-5 text-sky-300" />
            <h2 id="shift-performance-heading" className="text-base font-bold">
              Shift-wise Performance Comparison
            </h2>
          </div>
          <span className="text-xs font-mono text-sky-200">
            Shift A (Morning Shift) vs Shift B (Evening Shift) vs Shift C (Night Shift) Output &amp; Efficiency
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100/90 border-b border-slate-200 text-xs font-bold text-slate-700">
                <th className="py-3 px-4 whitespace-nowrap">Shift Name</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Valid Logs</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Active Machines</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Output (kg)</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Target (kg)</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Achievement</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Wastage Rate</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Downtime</th>
                <th className="py-3 px-4 w-40 whitespace-nowrap">Output Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 text-xs font-mono tabular-nums">
              {shiftBreakdown.map(s => {
                const sharePct = Math.round((s.outputKg / maxShiftOutput) * 100);
                return (
                  <tr key={s.shift} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 font-sans font-bold text-slate-900">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            s.shift === 'Shift A'
                              ? 'bg-blue-600'
                              : s.shift === 'Shift B'
                                ? 'bg-amber-500'
                                : 'bg-teal-600'
                          }`}
                        />
                        <span>{formatShiftLabel(s.shift)}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right text-slate-600">{s.count}</td>
                    <td className="py-3 px-3 text-right text-slate-600">
                      {s.activeMachines}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-slate-900">
                      {s.outputKg.toLocaleString()} kg
                    </td>
                    <td className="py-3 px-3 text-right text-slate-600">{s.targetKg.toLocaleString()} kg</td>
                    <td
                      className={`py-3 px-3 text-right font-bold ${
                        s.achPct !== null && s.achPct < rules.min_target_achievement_critical
                          ? 'text-rose-700'
                          : s.achPct !== null && s.achPct < rules.min_target_achievement_warning
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {s.achPct !== null ? `${s.achPct}%` : 'N/A'}
                    </td>
                    <td className="py-3 px-3 text-right text-orange-700 font-semibold">
                      {s.wastagePct !== null ? `${s.wastagePct}%` : 'N/A'}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-700">{s.downtimeMins} mins</td>
                    <td className="py-3 px-4 font-sans">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              s.shift === 'Shift A'
                                ? 'bg-blue-600'
                                : s.shift === 'Shift B'
                                  ? 'bg-amber-500'
                                  : 'bg-teal-600'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(5, sharePct))}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono text-slate-600">{sharePct}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {/* ========================================================================= */}
      {/* 4. RECENT EXCEPTIONS & ALERTS                                             */}
      {/* ========================================================================= */}
      <section
        aria-labelledby="recent-exceptions-heading"
        className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
      >
        <div className="px-5 py-4 bg-[#0f294a] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-rose-300" />
            <h2 id="recent-exceptions-heading" className="text-base font-bold">
              Recent Exceptions &amp; Alerts
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('exceptions')}
            className="text-xs font-semibold text-sky-200 hover:text-white cursor-pointer inline-flex items-center gap-1"
          >
            <span>View All ({exceptions.length})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 sm:p-5">
          {recentDisplayExceptions.length > 0 ? (
            <div className="space-y-3">
              {recentDisplayExceptions.map(ex => {
                const isCrit = ex.severity === 'critical';
                const isResolved = ex.status === 'Resolved';
                return (
                  <div
                    key={ex.id}
                    onClick={() => onSelectException(ex)}
                    className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/60 hover:bg-blue-50/40 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isResolved
                            ? 'bg-emerald-100 text-emerald-700'
                            : isCrit
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {isResolved ? <ShieldCheck className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-900">{ex.title}</span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${
                              isResolved
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : isCrit
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {isResolved ? 'Resolved' : ex.severity}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1 line-clamp-1">{ex.description}</p>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 mt-1.5">
                          <span>Machine: <strong className="text-slate-800">{ex.machine_id}</strong></span>
                          <span>·</span>
                          <span>Stage: <strong className="text-slate-800">{ex.stage_name}</strong></span>
                          <span>·</span>
                          <span>Shift: <strong className="text-slate-800">{formatShiftLabel(ex.shift_name)}</strong></span>
                          <span>·</span>
                          <span>Date: <strong className="text-slate-800">{ex.log_date}</strong></span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                          isResolved
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}
                      >
                        {ex.status || 'Open'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-slate-500 text-xs">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
              <p className="font-bold text-slate-800">No active performance exceptions detected.</p>
              <p className="text-slate-500 mt-0.5">All production logs are operating within compliant threshold rules.</p>
            </div>
          )}
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 6. VALIDATION SUMMARY                                                     */}
      {/* ========================================================================= */}
      <section
        aria-labelledby="validation-summary-heading"
        className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
      >
        <div className="px-5 py-4 bg-[#0f294a] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-300" />
            <h2 id="validation-summary-heading" className="text-base font-bold">
              Validation Summary
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('validation')}
            className="text-xs font-semibold text-sky-200 hover:text-white cursor-pointer inline-flex items-center gap-1"
          >
            <span>Open Validation Lab</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-5 gap-4 items-center">
          <div className="md:col-span-2 bg-slate-50 rounded-xl p-4 border border-slate-200/80 flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-slate-500">Validation Pass Rate</div>
              <div
                className={`text-3xl font-extrabold font-mono mt-1 ${
                  validationStats.invalid > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {validationStats.passRatePct !== null ? `${validationStats.passRatePct}%` : 'N/A'}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {validationStats.valid.toLocaleString()} of {validationStats.total.toLocaleString()} records passed checks
              </div>
            </div>
            <div
              className={`w-14 h-14 rounded-full flex items-center justify-center font-bold font-mono text-lg shrink-0 ${
                validationStats.invalid > 0
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {validationStats.passRatePct !== null ? `${validationStats.passRatePct}%` : '—'}
            </div>
          </div>

          <div className="md:col-span-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/80">
              <div className="text-[11px] font-semibold text-slate-500">Valid Records</div>
              <div className="text-xl font-extrabold font-mono text-emerald-700 mt-0.5">
                {validationStats.valid.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Passed checks</div>
            </div>

            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/80">
              <div className="text-[11px] font-semibold text-slate-500">Invalid Records</div>
              <div className="text-xl font-extrabold font-mono text-rose-700 mt-0.5">
                {validationStats.invalid.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Flagged errors</div>
            </div>

            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/80">
              <div className="text-[11px] font-semibold text-slate-500">Warnings</div>
              <div className="text-xl font-extrabold font-mono text-amber-600 mt-0.5">
                {validationStats.warnings.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Non-blocking</div>
            </div>

            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/80">
              <div className="text-[11px] font-semibold text-slate-500">Quarantined</div>
              <div className="text-xl font-extrabold font-mono text-slate-700 mt-0.5">
                {validationStats.quarantined.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Excluded from KPIs</div>
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 8. REPORTS & EXPORT OVERVIEW                                              */}
      {/* ========================================================================= */}
      <section
        aria-labelledby="reports-overview-heading"
        className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
      >
        <div className="px-5 py-4 bg-[#0f294a] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-emerald-300" />
            <h2 id="reports-overview-heading" className="text-base font-bold">
              Reports &amp; Export Overview
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('reports')}
            className="text-xs font-semibold text-sky-200 hover:text-white cursor-pointer inline-flex items-center gap-1"
          >
            <span>Open Advanced Reports Hub</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div
            onClick={() => {
              if (onOpenReportSection) onOpenReportSection('production');
              onNavigateTab('reports');
            }}
            className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/60 hover:bg-blue-50/40 transition-colors cursor-pointer flex flex-col justify-between gap-3"
          >
            <div>
              <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center mb-2.5">
                <BarChart3 className="w-5 h-5" />
              </div>
              <h3 className="text-xs font-bold text-slate-900">Production Summary Report</h3>
              <p className="text-[11px] text-slate-600 mt-1">
                Detailed production output volume, target achievement, and stage trend analytics.
              </p>
            </div>
            <span className="text-xs font-semibold text-blue-600 inline-flex items-center gap-1">
              <span>Generate Report</span>
              <ArrowRight className="w-3 h-3" />
            </span>
          </div>

          <div
            onClick={() => {
              if (onOpenReportSection) onOpenReportSection('kpi');
              onNavigateTab('reports');
            }}
            className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/60 hover:bg-blue-50/40 transition-colors cursor-pointer flex flex-col justify-between gap-3"
          >
            <div>
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center mb-2.5">
                <Target className="w-5 h-5" />
              </div>
              <h3 className="text-xs font-bold text-slate-900">KPI Performance Analysis</h3>
              <p className="text-[11px] text-slate-600 mt-1">
                Core production KPIs, fiber wastage percentage, spinning yield, and downtime summaries.
              </p>
            </div>
            <span className="text-xs font-semibold text-blue-600 inline-flex items-center gap-1">
              <span>Generate Report</span>
              <ArrowRight className="w-3 h-3" />
            </span>
          </div>

          <div
            onClick={() => {
              if (onOpenReportSection) onOpenReportSection('machine');
              onNavigateTab('reports');
            }}
            className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/60 hover:bg-blue-50/40 transition-colors cursor-pointer flex flex-col justify-between gap-3"
          >
            <div>
              <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center mb-2.5">
                <Layers className="w-5 h-5" />
              </div>
              <h3 className="text-xs font-bold text-slate-900">Machine Performance Report</h3>
              <p className="text-[11px] text-slate-600 mt-1">
                Machine-wise output comparison, operational uptime, and stage breakdown.
              </p>
            </div>
            <span className="text-xs font-semibold text-blue-600 inline-flex items-center gap-1">
              <span>Generate Report</span>
              <ArrowRight className="w-3 h-3" />
            </span>
          </div>

          <div
            onClick={() => {
              if (onOpenReportSection) onOpenReportSection('exceptions');
              onNavigateTab('reports');
            }}
            className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/60 hover:bg-blue-50/40 transition-colors cursor-pointer flex flex-col justify-between gap-3"
          >
            <div>
              <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center mb-2.5">
                <FileText className="w-5 h-5" />
              </div>
              <h3 className="text-xs font-bold text-slate-900">Exception Summary Report</h3>
              <p className="text-[11px] text-slate-600 mt-1">
                Detected performance exceptions, breakdown records, and resolution tracking.
              </p>
            </div>
            <span className="text-xs font-semibold text-blue-600 inline-flex items-center gap-1">
              <span>Generate Report</span>
              <ArrowRight className="w-3 h-3" />
            </span>
          </div>
        </div>
      </section>
    </div>
  );
};


