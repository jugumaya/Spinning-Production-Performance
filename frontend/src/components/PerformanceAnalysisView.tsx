/**
 * Multi-stage KPI Calculation & Analysis workspace computing safe ratio-of-sums metrics,
 * stage wastage breakdowns, shift comparisons, and machine-level yield diagnostics.
 */
// React hooks for multi-filter state, async sync effects, refs, and memoized KPIs
import React, { useState, useMemo, useEffect, useRef } from 'react';
// Chart.js primitives for daily achievement/wastage trend lines and stage bar charts
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  ChartOptions
} from 'chart.js';
// React Chart.js wrapper components
import { Line, Bar } from 'react-chartjs-2';
// Shared rule thresholds, import batches, exception alerts, and production log types
import {
  ConfigurableRules,
  ImportBatch,
  PerformanceException,
  ProductionRecord
} from '../types/index.ts';
// Canonical spinning stage order, default thresholds, plant machine rosters, and shift labels
import { SPINNING_STAGES, DEFAULT_RULES, DEFAULT_STAGE_MACHINES, formatShiftLabel } from '../utils/spinningConstants.ts';
// Pure KPI calculation, status evaluation, and record/machine validation helpers
import {
  calculateNetWastageKg,
  calculateSpinningYieldPct,
  calculateTargetAchievementPct,
  calculateWastagePct,
  evaluateMachinePerformanceStatus,
  isEligibleProductionRecord,
  isInvalidMachineId,
  safeFiniteNumber
} from '../utils/engine.ts';
import { normalizeShiftName } from '../utils/machineComparison.ts'; // Shared canonical shift normalizer
// Lucide icons for KPI cards, filter sidebar toggles, status badges, and table sorting
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  BarChart3,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Database,
  FileSpreadsheet,
  Filter,
  Flame,
  Info,
  Layers,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  TrendingUp,
  X
} from 'lucide-react';
// Shared cross-view date range filter component, inclusion predicate, and hook
import { DateRangeFilter, isInDateRange, useSharedDateRange } from './DateRangeFilter.tsx';

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

// Props passed from App.tsx into the KPI Calculation & Performance Analysis workspace
interface PerformanceAnalysisViewProps {
  records: ProductionRecord[]; // Active dataset records (validated rows used after eligibility filter)
  rules?: ConfigurableRules; // Active KPI & wastage evaluation limits
  exceptions?: PerformanceException[]; // Detected exceptions for machine status correlation
  selectedBatchId?: string | null; // Controlled batch scope filter
  activeBatchId?: string | null; // Workspace active batch identifier
  importHistory?: ImportBatch[]; // Uploaded batch metadata for status badges and switcher
  onClearBatchFilter?: () => void; // Resets batch scope filter
  onSelectBatchId?: (batchId: string | null) => void; // Switches analyzed batch
  onRefreshData?: () => Promise<void> | void; // Triggers backend workspace refresh
  onNavigateTab?: (tab: 'rules' | 'exceptions' | 'comparison' | string) => void; // Deep-links to related modules
}

// Shift schedule metadata pairing canonical shift IDs with mill operating hours
interface ShiftDescriptor {
  id: 'Shift A' | 'Shift B' | 'Shift C';
  windowLabel: string;
  shortLabel: string;
}

// Standard 3-shift textile spinning schedule (06:00 -> 14:00 -> 22:00 -> 06:00)
const SHIFT_DESCRIPTORS: ShiftDescriptor[] = [
  { id: 'Shift A', windowLabel: '06:00–14:00', shortLabel: '06–14h' },
  { id: 'Shift B', windowLabel: '14:00–22:00', shortLabel: '14–22h' },
  { id: 'Shift C', windowLabel: '22:00–06:00', shortLabel: '22–06h' }
];
// Canonical shift identifiers used for sidebar toggles
const SHIFT_OPTIONS = SHIFT_DESCRIPTORS.map(s => s.id);

/** Maps varied shift labels (A/Morning/Shift A) into canonical `Shift A/B/C` buckets via shared normalizer. */
function normalizeShiftLabel(raw?: string | null): string {
  return normalizeShiftName(raw || undefined) || String(raw || '').trim(); // Preserve non-standard shift strings when unrecognized
}

/** Verifies a strict YYYY-MM-DD calendar date before plotting trend points. */
function isValidIsoDate(dateStr?: string | null): boolean {
  if (!dateStr) return false;
  const trimmed = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const ms = Date.parse(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(ms)) return false;
  const parsed = new Date(ms);
  return parsed.toISOString().slice(0, 10) === trimmed;
}

/** Derives the batch completeness badge shown in the KPI Analysis batch header card. */
function formatBatchStatusBadge(status?: string, invalidCount = 0, eligibleCount = 0): {
  label: string;
  tone: 'emerald' | 'amber' | 'rose' | 'blue';
} {
  if (status === 'failed') {
    return { label: 'Ingestion Failed', tone: 'rose' };
  }
  if (invalidCount === 0 && eligibleCount > 0) {
    return { label: 'Fully Validated', tone: 'emerald' };
  }
  if (invalidCount > 0 && eligibleCount > 0) {
    return { label: 'Partially Validated', tone: 'amber' };
  }
  if (invalidCount > 0 && eligibleCount === 0) {
    return { label: 'Validation Required', tone: 'rose' };
  }
  return { label: 'No Active Records', tone: 'blue' };
}

/**
 * Interactive KPI Analysis workspace providing multi-dimensional filtering (stage, shift,
 * machine, date), ratio-of-sums KPI cards, trend lines, stage/shift breakdowns, and machine rankings.
 */
export const PerformanceAnalysisView: React.FC<PerformanceAnalysisViewProps> = ({
  records,
  rules = DEFAULT_RULES,
  exceptions = [],
  selectedBatchId = null,
  activeBatchId,
  importHistory = [],
  onClearBatchFilter,
  onSelectBatchId,
  onRefreshData,
  onNavigateTab
}) => {
  // Controlled or local fallback batch selection
  const [localBatchId, setLocalBatchId] = useState<string | null>(selectedBatchId);
  useEffect(() => {
    setLocalBatchId(selectedBatchId ?? null);
  }, [selectedBatchId]);

  const effectiveBatchId = onSelectBatchId ? selectedBatchId : localBatchId;
  const handleBatchSelectionChange = (nextBatchId: string | null) => {
    if (onSelectBatchId) {
      onSelectBatchId(nextBatchId);
    } else {
      setLocalBatchId(nextBatchId);
    }
    if (!nextBatchId && onClearBatchFilter && selectedBatchId) {
      onClearBatchFilter();
    }
  };

  // Discover all available batches from importHistory and records
  const availableBatches = useMemo(() => {
    const map = new Map<string, { id: string; filename: string; total_rows: number; valid_rows: number; invalid_rows: number; status: string }>();
    importHistory.forEach(b => {
      if (b?.id) {
        map.set(b.id, {
          id: b.id,
          filename: b.filename || b.original_filename || b.id,
          total_rows: b.total_rows,
          valid_rows: b.valid_rows,
          invalid_rows: b.invalid_rows,
          status: b.status
        });
      }
    });
    records.forEach(r => {
      if (r?.import_batch_id && !r.is_deleted && !map.has(r.import_batch_id)) {
        const batchRows = records.filter(row => row.import_batch_id === r.import_batch_id && !row.is_deleted);
        const validCnt = batchRows.filter(isEligibleProductionRecord).length;
        map.set(r.import_batch_id, {
          id: r.import_batch_id,
          filename: `${r.import_batch_id}.csv`,
          total_rows: batchRows.length,
          valid_rows: validCnt,
          invalid_rows: batchRows.length - validCnt,
          status: validCnt === batchRows.length ? 'validated' : 'partially_validated'
        });
      }
    });
    return Array.from(map.values());
  }, [importHistory, records]);

  // Scope non-deleted records to the active batch (or all active batches)
  const batchScopedActiveRecords = useMemo(() => {
    const nonDeleted = records.filter(r => r && r.is_deleted !== true);
    if (!effectiveBatchId) return nonDeleted;
    return nonDeleted.filter(r => r.import_batch_id === effectiveBatchId);
  }, [records, effectiveBatchId]);

  // If no batch is explicitly selected, check if all active records belong to a single batch
  const inferredSingleBatchId = useMemo(() => {
    if (activeBatchId === null) return null;
    if (effectiveBatchId) return effectiveBatchId;
    const distinctIds = Array.from(
      new Set(batchScopedActiveRecords.map(r => r.import_batch_id).filter(Boolean) as string[])
    );
    if (distinctIds.length === 1) return distinctIds[0];
    if (distinctIds.length === 0 && availableBatches.length === 1 && activeBatchId !== 'ALL') return availableBatches[0].id;
    return null;
  }, [activeBatchId, effectiveBatchId, batchScopedActiveRecords, availableBatches]);

  const activeBatchMeta = useMemo(() => {
    if (activeBatchId === null) return null;
    const targetId = effectiveBatchId || inferredSingleBatchId;
    if (!targetId) return null;
    return importHistory.find(b => b.id === targetId) || null;
  }, [activeBatchId, effectiveBatchId, inferredSingleBatchId, importHistory]);

  // Canonical Eligible Dataset: ONLY validated, non-deleted records with valid finite numerics
  const eligibleRecords = useMemo(
    () => batchScopedActiveRecords.filter(isEligibleProductionRecord),
    [batchScopedActiveRecords]
  );

  // Batch Scope Counts (Guaranteed exact consistency — never inflate validated count with error rows)
  const batchScopeStats = useMemo(() => {
    const eligibleCount = eligibleRecords.length;
    const excludedFromRows = batchScopedActiveRecords.length - eligibleCount;
    const totalFromRows = batchScopedActiveRecords.length;

    const totalRecords =
      totalFromRows > 0
        ? Math.max(totalFromRows, activeBatchMeta?.total_rows ?? totalFromRows)
        : (activeBatchMeta?.total_rows ?? 0);
    const errorRecords =
      totalFromRows > 0
        ? excludedFromRows
        : (activeBatchMeta?.invalid_rows ?? 0);
    const validatedRecords =
      totalFromRows > 0
        ? eligibleCount
        : (activeBatchMeta?.valid_rows ?? 0);

    const statusBadge = formatBatchStatusBadge(activeBatchMeta?.status, errorRecords, validatedRecords);

    return {
      batchId: effectiveBatchId || activeBatchMeta?.id || (availableBatches.length > 1 ? 'All Active Batches' : 'Active Dataset'),
      filename:
        activeBatchMeta?.filename ||
        activeBatchMeta?.original_filename ||
        (availableBatches.length > 1 && !effectiveBatchId
          ? `${availableBatches.length} Active ERP Batches`
          : 'Spinning Production Dataset'),
      totalRecords,
      validatedRecords,
      errorRecords,
      statusBadge
    };
  }, [eligibleRecords.length, batchScopedActiveRecords.length, activeBatchMeta, effectiveBatchId, availableBatches.length]);

  // Extract valid machine metadata & valid ISO dates STRICTLY from eligibleRecords
  // Excludes UNKNOWN, M-UNKNOWN, NULL, and missing machine IDs.
  // When an active dataset is loaded, also merges canonical plant machines so all expected units remain selectable.
  const machineMetadata = useMemo(() => {
    const map = new Map<string, { machine_id: string; stage_name: string; log_count: number }>();
    eligibleRecords.forEach(r => {
      const id = (r.machine_id || '').trim();
      if (isInvalidMachineId(id)) return;
      const existing = map.get(id);
      if (existing) {
        existing.log_count += 1;
      } else {
        map.set(id, {
          machine_id: id,
          stage_name: (r.stage_name || '').trim() || 'Unassigned Stage',
          log_count: 1
        });
      }
    });

    if (batchScopedActiveRecords.length > 0 || (activeBatchId !== null && activeBatchId !== undefined)) {
      Object.entries(DEFAULT_STAGE_MACHINES).forEach(([stageName, machineIds]) => {
        machineIds.forEach(id => {
          if (!map.has(id)) {
            map.set(id, {
              machine_id: id,
              stage_name: stageName,
              log_count: 0
            });
          }
        });
      });
    }

    return Array.from(map.values()).sort((a, b) => a.machine_id.localeCompare(b.machine_id));
  }, [eligibleRecords, batchScopedActiveRecords.length, activeBatchId]);

  // Flat sorted list of valid selectable machine IDs
  const allMachineIds = useMemo(() => machineMetadata.map(m => m.machine_id), [machineMetadata]);

  // Chronologically sorted distinct ISO dates available for the sidebar Date dropdown
  const uniqueDates = useMemo(() => {
    const set = new Set<string>();
    eligibleRecords.forEach(r => {
      const d = (r.log_date || '').trim();
      if (isValidIsoDate(d)) set.add(d);
    });
    return Array.from(set).sort();
  }, [eligibleRecords]);

  // Sidebar & Filter States
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [selectedStages, setSelectedStages] = useState<Set<string>>(
    new Set(SPINNING_STAGES)
  );
  const [selectedShifts, setSelectedShifts] = useState<Set<string>>(new Set(SHIFT_OPTIONS));
  const [selectedMachines, setSelectedMachines] = useState<Set<string>>(new Set(allMachineIds));
  const [selectedDate, setSelectedDate] = useState<string>('all');
  const [machineSearchQuery, setMachineSearchQuery] = useState<string>('');
  const hasManualMachineSelection = useRef(false);

  // Chart, Table & Accordion States
  const [timeRangeDays, setTimeRangeDays] = useState<7 | 14 | 30>(30);
  const [activeChartTab, setActiveChartTab] = useState<'both' | 'achievement' | 'wastage'>('both');
  const [showThresholdGuides, setShowThresholdGuides] = useState<boolean>(true);
  const [sortBy, setSortBy] = useState<'output' | 'achievement' | 'yield' | 'downtime' | 'wastage'>('output');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Critical' | 'Warning' | 'Nominal'>('All');
  const [moduleDateRange, setModuleDateRange] = useSharedDateRange();
  const [isFormulaDetailsOpen, setIsFormulaDetailsOpen] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Reset date & machine selections smoothly when switching batches
  useEffect(() => {
    hasManualMachineSelection.current = false;
    setSelectedDate('all');
    setMachineSearchQuery('');
    setStatusFilter('All');
    setSelectedMachines(new Set(allMachineIds));
    setSelectedStages(new Set(SPINNING_STAGES));
    setSelectedShifts(new Set(SHIFT_OPTIONS));
  }, [effectiveBatchId]);

  // Keep selectedMachines aligned when allMachineIds loads asynchronously
  useEffect(() => {
    if (!hasManualMachineSelection.current) {
      setSelectedMachines(new Set(allMachineIds));
    } else {
      const validSet = new Set(allMachineIds);
      setSelectedMachines(prev => new Set(Array.from(prev).filter(id => validSet.has(id))));
    }
  }, [allMachineIds]);

  // Multi-select toggle helpers for the left filter sidebar
  const toggleStage = (stage: string) => {
    setSelectedStages(prev => {
      const next = new Set(prev);
      if (next.has(stage)) next.delete(stage);
      else next.add(stage);
      return next;
    });
  };

  /** Selects all 6 spinning stages or clears them when all are already active. */
  const toggleAllStages = () => {
    if (selectedStages.size === SPINNING_STAGES.length) {
      setSelectedStages(new Set());
    } else {
      setSelectedStages(new Set(SPINNING_STAGES));
    }
  };

  /** Toggles an individual shift rotation (`Shift A`, `Shift B`, or `Shift C`). */
  const toggleShift = (shift: string) => {
    setSelectedShifts(prev => {
      const next = new Set(prev);
      if (next.has(shift)) next.delete(shift);
      else next.add(shift);
      return next;
    });
  };

  /** Selects or clears all three shift rotations. */
  const toggleAllShifts = () => {
    if (selectedShifts.size === SHIFT_OPTIONS.length) {
      setSelectedShifts(new Set());
    } else {
      setSelectedShifts(new Set(SHIFT_OPTIONS));
    }
  };

  /** Toggles a specific machine ID and marks selection as manually customized. */
  const toggleMachine = (id: string) => {
    hasManualMachineSelection.current = true;
    setSelectedMachines(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /** Selects or clears every valid machine ID in the current batch scope. */
  const toggleAllMachines = () => {
    if (selectedMachines.size === allMachineIds.length) {
      hasManualMachineSelection.current = true;
      setSelectedMachines(new Set());
    } else {
      hasManualMachineSelection.current = false;
      setSelectedMachines(new Set(allMachineIds));
    }
  };

  /** Resets all sidebar stage, shift, machine, date, and status filters cleanly. */
  const resetAllFilters = () => {
    setSelectedDate('all');
    setMachineSearchQuery('');
    setStatusFilter('All');
    hasManualMachineSelection.current = false;
    setSelectedStages(new Set(SPINNING_STAGES));
    setSelectedShifts(new Set(SHIFT_OPTIONS));
    setSelectedMachines(new Set(allMachineIds));
  };

  // Filtered Machines in sidebar live search & selected stages
  const visibleSidebarMachines = useMemo(() => {
    const q = machineSearchQuery.trim().toLowerCase();
    return machineMetadata.filter(m => {
      if (!selectedStages.has(m.stage_name)) return false;
      if (!q) return true;
      return m.machine_id.toLowerCase().includes(q) || m.stage_name.toLowerCase().includes(q);
    });
  }, [machineMetadata, machineSearchQuery, selectedStages]);

  // Count how many filter dimensions are actively narrowed
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (selectedStages.size < SPINNING_STAGES.length) count += 1;
    if (selectedShifts.size < SHIFT_OPTIONS.length) count += 1;
    if (allMachineIds.length > 0 && selectedMachines.size < allMachineIds.length) count += 1;
    if (selectedDate !== 'all') count += 1;
    return count;
  }, [selectedStages.size, selectedShifts.size, selectedMachines.size, allMachineIds.length, selectedDate]);

  const isFiltered = activeFilterCount > 0;

  // -------------------------------------------------------------
  // Single Source of Truth: Filtered Eligible Records
  // -------------------------------------------------------------
  const filtered = useMemo(() => {
    const isAllMachinesSelected =
      !hasManualMachineSelection.current && selectedMachines.size === allMachineIds.length;

    return eligibleRecords.filter(r => {
      if (!isInDateRange(r.log_date, moduleDateRange)) return false;
      if (!selectedStages.has(r.stage_name)) return false;
      const canonicalShift = normalizeShiftLabel(r.shift_name);
      if (!selectedShifts.has(canonicalShift)) return false;

      const machId = (r.machine_id || '').trim();
      if (!isAllMachinesSelected) {
        if (isInvalidMachineId(machId) || !selectedMachines.has(machId)) return false;
      }

      if (selectedDate !== 'all' && r.log_date !== selectedDate) return false;
      return true;
    });
  }, [eligibleRecords, selectedStages, selectedShifts, selectedMachines, allMachineIds.length, selectedDate, moduleDateRange]);

  // -------------------------------------------------------------
  // 1. Aggregated Summary KPIs (Ratio-of-Sums + Zero/NaN Guarded)
  // -------------------------------------------------------------
  const filteredSummary = useMemo(() => {
    const matchedLogsCount = filtered.length;
    const validMachineSet = new Set(
      filtered.map(r => (r.machine_id || '').trim()).filter(id => !isInvalidMachineId(id))
    );
    const uniqueMachinesCount = validMachineSet.size;

    const totalOutput = Number(
      filtered.reduce((acc, r) => acc + safeFiniteNumber(r.output_qty_kg), 0).toFixed(2)
    );
    const totalTarget = Number(
      filtered.reduce((acc, r) => acc + safeFiniteNumber(r.target_qty_kg), 0).toFixed(2)
    );
    const totalInput = Number(
      filtered.reduce((acc, r) => acc + safeFiniteNumber(r.input_qty_kg), 0).toFixed(2)
    );
    const totalDowntime = Math.round(
      filtered.reduce((acc, r) => acc + Math.max(0, safeFiniteNumber(r.downtime_mins)), 0)
    );
    const netWastageKg = calculateNetWastageKg(totalInput, totalOutput);

    const achievementPct = matchedLogsCount > 0 ? calculateTargetAchievementPct(totalOutput, totalTarget) : null;
    const wastagePct = matchedLogsCount > 0 ? calculateWastagePct(netWastageKg, totalInput) : null;
    const spinningYieldPct = matchedLogsCount > 0 ? calculateSpinningYieldPct(totalOutput, totalInput) : null;

    return {
      matchedLogsCount,
      uniqueMachinesCount,
      totalOutput,
      totalTarget,
      totalInput,
      netWastageKg,
      totalDowntime,
      achievementPct,
      wastagePct,
      spinningYieldPct
    };
  }, [filtered]);

  // -------------------------------------------------------------
  // 2. Daily Performance Trends (7D / 14D / 30D, No Artificial Zeros)
  // -------------------------------------------------------------
  const singleSelectedStage = selectedStages.size === 1 ? Array.from(selectedStages)[0] : null;
  const stageThreshold = useMemo(() => {
    if (singleSelectedStage && rules.stage_wastage_thresholds[singleSelectedStage]) {
      return rules.stage_wastage_thresholds[singleSelectedStage];
    }
    return null;
  }, [singleSelectedStage, rules]);

  // Weighted wastage reference when multiple stages are active so Trend Chart 2 always has clear threshold guides
  const multiStageWastageGuide = useMemo(() => {
    if (stageThreshold) return null;
    let totalInp = 0;
    let weightedWarn = 0;
    let weightedCrit = 0;
    filtered.forEach(r => {
      const inp = safeFiniteNumber(r.input_qty_kg);
      const st = rules.stage_wastage_thresholds[r.stage_name];
      if (st && inp > 0) {
        totalInp += inp;
        weightedWarn += st.warning_pct * inp;
        weightedCrit += st.critical_pct * inp;
      }
    });
    if (totalInp <= 0) return { warning_pct: 3.5, critical_pct: 5.5, isWeighted: true };
    return {
      warning_pct: Number((weightedWarn / totalInp).toFixed(2)),
      critical_pct: Number((weightedCrit / totalInp).toFixed(2)),
      isWeighted: true
    };
  }, [stageThreshold, filtered, rules.stage_wastage_thresholds]);

  const activeWastageGuide = stageThreshold || multiStageWastageGuide;

  // Group eligible logs by ISO date, apply the 7D/14D/30D window cutoff, and omit empty calendar gaps
  const trendData = useMemo(() => {
    if (filtered.length === 0) return [];

    const byDate: Record<string, {
      actual: number;
      target: number;
      input: number;
      downtime: number;
      records: ProductionRecord[];
    }> = {};

    filtered.forEach(r => {
      const dStr = (r.log_date || '').trim();
      if (!isValidIsoDate(dStr)) return;
      if (!byDate[dStr]) {
        byDate[dStr] = { actual: 0, target: 0, input: 0, downtime: 0, records: [] };
      }
      byDate[dStr].actual += safeFiniteNumber(r.output_qty_kg);
      byDate[dStr].target += safeFiniteNumber(r.target_qty_kg);
      byDate[dStr].input += safeFiniteNumber(r.input_qty_kg);
      byDate[dStr].downtime += Math.max(0, safeFiniteNumber(r.downtime_mins));
      byDate[dStr].records.push(r);
    });

    const sortedDates = Object.keys(byDate).sort();
    if (sortedDates.length === 0) return [];

    // Anchor the sliding time window to the latest valid production date present in the dataset
    const latestDateMs = Date.parse(`${sortedDates[sortedDates.length - 1]}T00:00:00Z`);
    const cutoffMs = !Number.isNaN(latestDateMs)
      ? latestDateMs - (timeRangeDays - 1) * 24 * 60 * 60 * 1000
      : 0;

    return sortedDates
      .filter(dStr => {
        if (selectedDate !== 'all') return true;
        const dMs = Date.parse(`${dStr}T00:00:00Z`);
        return Number.isNaN(dMs) || dMs >= cutoffMs;
      })
      .map(dStr => {
        const entry = byDate[dStr];
        const wastageKg = calculateNetWastageKg(entry.input, entry.actual);
        const achievementPct = calculateTargetAchievementPct(entry.actual, entry.target);
        const wastagePct = calculateWastagePct(wastageKg, entry.input);
        const spinningYieldPct = calculateSpinningYieldPct(entry.actual, entry.input);

        const parsedDate = new Date(`${dStr}T00:00:00Z`);
        const label = Number.isNaN(parsedDate.getTime())
          ? dStr
          : parsedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

        let hasWastageWarning = false;
        let hasWastageCritical = false;
        if (stageThreshold && wastagePct !== null) {
          hasWastageCritical = wastagePct > stageThreshold.critical_pct;
          hasWastageWarning = wastagePct > stageThreshold.warning_pct;
        } else {
          entry.records.forEach(r => {
            const st = rules.stage_wastage_thresholds[r.stage_name];
            const rowWst =
              r.wastage_pct !== null && Number.isFinite(r.wastage_pct)
                ? r.wastage_pct
                : calculateWastagePct(
                    calculateNetWastageKg(safeFiniteNumber(r.input_qty_kg), safeFiniteNumber(r.output_qty_kg)),
                    safeFiniteNumber(r.input_qty_kg)
                  );
            if (st && rowWst !== null) {
              if (rowWst > st.critical_pct) hasWastageCritical = true;
              if (rowWst > st.warning_pct) hasWastageWarning = true;
            }
          });
        }

        return {
          dateStr: dStr,
          label,
          achievementPct,
          wastagePct,
          spinningYieldPct,
          actualKg: Number(entry.actual.toFixed(2)),
          targetKg: Number(entry.target.toFixed(2)),
          inputKg: Number(entry.input.toFixed(2)),
          wastageKg,
          downtimeMins: Math.round(entry.downtime),
          logsCount: entry.records.length,
          hasWastageWarning,
          hasWastageCritical
        };
      });
  }, [filtered, timeRangeDays, selectedDate, stageThreshold, rules]);

  // Ratio-of-sums achievement summary (peak day, lowest day, and % of days meeting warning floor)
  const achStats = useMemo(() => {
    const validDays = trendData.filter(d => d.achievementPct !== null);
    if (validDays.length === 0) {
      return {
        hasData: false,
        mean: null as number | null,
        max: null as number | null,
        min: null as number | null,
        compliancePct: null as number | null
      };
    }
    const sumActual = trendData.reduce((acc, d) => acc + d.actualKg, 0);
    const sumTarget = trendData.reduce((acc, d) => acc + d.targetKg, 0);
    const mean = calculateTargetAchievementPct(sumActual, sumTarget);

    const values = validDays.map(d => d.achievementPct as number);
    const maxVal = Math.max(...values);
    const minVal = Math.min(...values);
    const compliantDays = values.filter(v => v >= rules.min_target_achievement_warning).length;
    const compliancePct = Math.round((compliantDays / values.length) * 100);

    return { hasData: true, mean, max: maxVal, min: minVal, compliancePct };
  }, [trendData, rules.min_target_achievement_warning]);

  // Ratio-of-sums wastage summary (net loss kg, peak wastage %, and count of threshold-breach days)
  const wstStats = useMemo(() => {
    const validDays = trendData.filter(d => d.wastagePct !== null);
    if (validDays.length === 0) {
      return {
        hasData: false,
        mean: null as number | null,
        max: null as number | null,
        totalWstKg: 0,
        spikeCount: 0
      };
    }
    const sumActual = trendData.reduce((acc, d) => acc + d.actualKg, 0);
    const sumInput = trendData.reduce((acc, d) => acc + d.inputKg, 0);
    const totalWstKg = calculateNetWastageKg(sumInput, sumActual);
    const mean = calculateWastagePct(totalWstKg, sumInput);

    const values = validDays.map(d => d.wastagePct as number);
    const maxVal = Math.max(...values);
    const spikeCount = trendData.filter(d => d.hasWastageWarning).length;

    return { hasData: true, mean, max: maxVal, totalWstKg, spikeCount };
  }, [trendData]);

  // Chart 1: Target Achievement Trend (auto-pad Y-axis bounds around threshold lines)
  // Padded minimum/maximum bounds keeping threshold guide lines legible inside Chart 1
  const achMinY = useMemo(() => {
    const critFloor = Math.max(0, Math.floor((rules.min_target_achievement_critical - 10) / 5) * 5);
    if (achStats.min === null) return critFloor;
    return Math.max(0, Math.min(critFloor, Math.floor((achStats.min - 5) / 5) * 5));
  }, [achStats.min, rules.min_target_achievement_critical]);

  const achMaxY = useMemo(() => {
    if (achStats.max === null) return 105;
    return Math.max(105, Math.ceil((achStats.max + 5) / 5) * 5);
  }, [achStats.max]);

  // Chart.js dataset object for Daily Target Achievement (%) + optional 100%/Warning/Critical reference lines
  const achChartData = {
    labels: trendData.map(d => d.label),
    datasets: [
      {
        label: 'Target Achievement (%)',
        data: trendData.map(d => d.achievementPct),
        borderColor: '#2563eb',
        backgroundColor: 'rgba(37, 99, 235, 0.08)',
        borderWidth: 2.2,
        pointBackgroundColor: trendData.map(d =>
          d.achievementPct !== null && d.achievementPct < rules.min_target_achievement_critical
            ? '#e11d48'
            : d.achievementPct !== null && d.achievementPct < rules.min_target_achievement_warning
              ? '#d97706'
              : '#2563eb'
        ),
        pointBorderColor: '#ffffff',
        pointBorderWidth: 1.5,
        pointRadius: 4,
        pointHoverRadius: 6,
        tension: 0.28,
        fill: true
      },
      ...(showThresholdGuides && trendData.length > 0
        ? [
            {
              label: '100% Target Plan',
              data: trendData.map(() => 100),
              borderColor: '#94a3b8',
              borderWidth: 1.5,
              borderDash: [4, 4],
              pointRadius: 0,
              fill: false
            },
            {
              label: `Warning (${rules.min_target_achievement_warning}%)`,
              data: trendData.map(() => rules.min_target_achievement_warning),
              borderColor: '#d97706',
              borderWidth: 1.5,
              borderDash: [3, 3],
              pointRadius: 0,
              fill: false
            },
            {
              label: `Critical (${rules.min_target_achievement_critical}%)`,
              data: trendData.map(() => rules.min_target_achievement_critical),
              borderColor: '#e11d48',
              borderWidth: 1.5,
              borderDash: [2, 2],
              pointRadius: 0,
              fill: false
            }
          ]
        : [])
    ]
  };

  // Chart.js tooltip and Y/X axis styling for Target Achievement Trend
  const achChartOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: {
          boxWidth: 10,
          boxHeight: 10,
          usePointStyle: true,
          font: { size: 10, family: "'Plus Jakarta Sans', sans-serif" },
          color: '#475569'
        }
      },
      tooltip: {
        backgroundColor: '#0f172a',
        titleFont: { size: 11, family: "'Plus Jakarta Sans', sans-serif", weight: 'bold' },
        bodyFont: { size: 11, family: "'JetBrains Mono', monospace" },
        padding: 9,
        cornerRadius: 6,
        callbacks: {
          label: function (context) {
            const idx = context.dataIndex;
            const item = trendData[idx];
            if (context.datasetIndex === 0 && item) {
              return item.achievementPct !== null
                ? ` Achievement: ${item.achievementPct}% (${item.actualKg.toLocaleString()} / ${item.targetKg.toLocaleString()} kg · ${item.logsCount} logs)`
                : ' Achievement: No Data Available';
            }
            return ` ${context.dataset.label}: ${context.parsed.y}%`;
          }
        }
      }
    },
    scales: {
      y: {
        min: achMinY,
        max: achMaxY,
        ticks: {
          stepSize: 5,
          callback: value => `${value}%`,
          font: { size: 10, family: "'JetBrains Mono', monospace" },
          color: '#64748b'
        },
        grid: { color: '#e2e8f0' }
      },
      x: {
        ticks: {
          maxRotation: 0,
          autoSkip: true,
          maxTicksLimit: 10,
          font: { size: 10, family: "'JetBrains Mono', monospace" },
          color: '#64748b'
        },
        grid: { display: false }
      }
    }
  };

  // Chart 2: Fiber Wastage Trend
  const wstMaxY = useMemo(() => {
    const guideCrit = activeWastageGuide?.critical_pct ?? 6;
    const dataMax = wstStats.max ?? 4;
    return Math.max(8, Math.ceil(Math.max(dataMax, guideCrit) + 1.5));
  }, [wstStats.max, activeWastageGuide]);

  const wstChartData = {
    labels: trendData.map(d => d.label),
    datasets: [
      {
        label: 'Fiber Wastage Rate (%)',
        data: trendData.map(d => d.wastagePct),
        borderColor: '#ea580c',
        backgroundColor: 'rgba(234, 88, 12, 0.08)',
        borderWidth: 2.2,
        pointBackgroundColor: trendData.map(d =>
          d.hasWastageCritical ? '#e11d48' : d.hasWastageWarning ? '#d97706' : '#ea580c'
        ),
        pointBorderColor: '#ffffff',
        pointBorderWidth: 1.5,
        pointRadius: 4,
        pointHoverRadius: 6,
        tension: 0.3,
        fill: true
      },
      ...(showThresholdGuides && activeWastageGuide && trendData.length > 0
        ? [
            {
              label: stageThreshold
                ? `${singleSelectedStage} Warning (${stageThreshold.warning_pct}%)`
                : `Weighted Stage Warning (${activeWastageGuide.warning_pct}%)`,
              data: trendData.map(() => activeWastageGuide.warning_pct),
              borderColor: '#d97706',
              borderWidth: 1.5,
              borderDash: [3, 3],
              pointRadius: 0,
              fill: false
            },
            {
              label: stageThreshold
                ? `${singleSelectedStage} Critical (${stageThreshold.critical_pct}%)`
                : `Weighted Stage Critical (${activeWastageGuide.critical_pct}%)`,
              data: trendData.map(() => activeWastageGuide.critical_pct),
              borderColor: '#e11d48',
              borderWidth: 1.5,
              borderDash: [2, 2],
              pointRadius: 0,
              fill: false
            }
          ]
        : [])
    ]
  };

  const wstChartOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: {
          boxWidth: 10,
          boxHeight: 10,
          usePointStyle: true,
          font: { size: 10, family: "'Plus Jakarta Sans', sans-serif" },
          color: '#475569'
        }
      },
      tooltip: {
        backgroundColor: '#0f172a',
        titleFont: { size: 11, family: "'Plus Jakarta Sans', sans-serif", weight: 'bold' },
        bodyFont: { size: 11, family: "'JetBrains Mono', monospace" },
        padding: 9,
        cornerRadius: 6,
        callbacks: {
          label: function (context) {
            const idx = context.dataIndex;
            const item = trendData[idx];
            if (context.datasetIndex === 0 && item) {
              return item.wastagePct !== null
                ? ` Wastage: ${item.wastagePct}% (${item.wastageKg.toLocaleString()} kg from ${item.inputKg.toLocaleString()} kg input)`
                : ' Wastage: No Data Available';
            }
            return ` ${context.dataset.label}: ${context.parsed.y}%`;
          }
        }
      }
    },
    scales: {
      y: {
        min: 0,
        max: wstMaxY,
        ticks: {
          stepSize: 1,
          callback: value => `${value}%`,
          font: { size: 10, family: "'JetBrains Mono', monospace" },
          color: '#64748b'
        },
        grid: { color: '#e2e8f0' }
      },
      x: {
        ticks: {
          maxRotation: 0,
          autoSkip: true,
          maxTicksLimit: 10,
          font: { size: 10, family: "'JetBrains Mono', monospace" },
          color: '#64748b'
        },
        grid: { display: false }
      }
    }
  };

  // -------------------------------------------------------------
  // 3. Stage-Wise KPI Analysis (All 6 Canonical Stages)
  // -------------------------------------------------------------
  const stageAnalysis = useMemo(() => {
    return SPINNING_STAGES.map(stage => {
      const stageRows = filtered.filter(r => r.stage_name === stage);
      const output = Number(
        stageRows.reduce((acc, r) => acc + safeFiniteNumber(r.output_qty_kg), 0).toFixed(2)
      );
      const target = Number(
        stageRows.reduce((acc, r) => acc + safeFiniteNumber(r.target_qty_kg), 0).toFixed(2)
      );
      const input = Number(
        stageRows.reduce((acc, r) => acc + safeFiniteNumber(r.input_qty_kg), 0).toFixed(2)
      );
      const downtime = Math.round(
        stageRows.reduce((acc, r) => acc + Math.max(0, safeFiniteNumber(r.downtime_mins)), 0)
      );
      const wastageKg = calculateNetWastageKg(input, output);
      const achievementPct = stageRows.length > 0 ? calculateTargetAchievementPct(output, target) : null;
      const wastagePct = stageRows.length > 0 ? calculateWastagePct(wastageKg, input) : null;
      const yieldPct = stageRows.length > 0 ? calculateSpinningYieldPct(output, input) : null;
      const threshold = rules.stage_wastage_thresholds[stage];

      let status: 'Critical' | 'Warning' | 'Nominal' | 'No Data' = stageRows.length > 0 ? 'Nominal' : 'No Data';
      if (stageRows.length > 0) {
        if (
          (achievementPct !== null && achievementPct < rules.min_target_achievement_critical) ||
          (threshold && wastagePct !== null && wastagePct > threshold.critical_pct)
        ) {
          status = 'Critical';
        } else if (
          (achievementPct !== null && achievementPct < rules.min_target_achievement_warning) ||
          (threshold && wastagePct !== null && wastagePct > threshold.warning_pct)
        ) {
          status = 'Warning';
        }
      }

      return {
        stage,
        logsCount: stageRows.length,
        machineCount: new Set(stageRows.map(r => (r.machine_id || '').trim()).filter(id => !isInvalidMachineId(id))).size,
        output,
        target,
        input,
        wastageKg,
        downtime,
        achievementPct,
        wastagePct,
        yieldPct,
        threshold,
        status
      };
    });
  }, [filtered, rules]);

  // Stage comparison grouped bar dataset pairing Target Achievement % with Spinning Yield %
  const stageBarChartData = useMemo(() => {
    const activeStages = stageAnalysis.filter(s => s.logsCount > 0);
    return {
      hasData: activeStages.length > 0,
      data: {
        labels: stageAnalysis.map(s => s.stage),
        datasets: [
          {
            label: 'Target Achievement (%)',
            data: stageAnalysis.map(s => s.achievementPct ?? 0),
            backgroundColor: stageAnalysis.map(s =>
              s.logsCount === 0
                ? 'rgba(203, 213, 225, 0.35)'
                : s.achievementPct !== null && s.achievementPct < rules.min_target_achievement_critical
                  ? 'rgba(225, 29, 72, 0.85)'
                  : s.achievementPct !== null && s.achievementPct < rules.min_target_achievement_warning
                    ? 'rgba(217, 119, 6, 0.85)'
                    : 'rgba(37, 99, 235, 0.85)'
            ),
            borderRadius: 4,
            barPercentage: 0.72,
            categoryPercentage: 0.7
          },
          {
            label: 'Spinning Yield (%)',
            data: stageAnalysis.map(s => s.yieldPct ?? 0),
            backgroundColor: stageAnalysis.map(s =>
              s.logsCount === 0 ? 'rgba(203, 213, 225, 0.25)' : 'rgba(14, 165, 233, 0.75)'
            ),
            borderRadius: 4,
            barPercentage: 0.72,
            categoryPercentage: 0.7
          }
        ]
      }
    };
  }, [stageAnalysis, rules]);

  // Axis & tooltip styling for the 6-stage grouped bar chart
  const stageBarChartOptions: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: {
          boxWidth: 10,
          boxHeight: 10,
          usePointStyle: true,
          font: { size: 10, family: "'Plus Jakarta Sans', sans-serif" },
          color: '#475569'
        }
      },
      tooltip: {
        backgroundColor: '#0f172a',
        titleFont: { size: 11, family: "'Plus Jakarta Sans', sans-serif", weight: 'bold' },
        bodyFont: { size: 11, family: "'JetBrains Mono', monospace" },
        padding: 9,
        cornerRadius: 6,
        callbacks: {
          label: function (context) {
            const st = stageAnalysis[context.dataIndex];
            if (!st || st.logsCount === 0) return ` ${context.dataset.label}: No Data`;
            if (context.datasetIndex === 0) {
              return ` Achievement: ${st.achievementPct ?? 0}% (${st.output.toLocaleString()} / ${st.target.toLocaleString()} kg)`;
            }
            return ` Spinning Yield: ${st.yieldPct ?? 0}% (Wastage: ${st.wastagePct ?? 0}%)`;
          }
        }
      }
    },
    scales: {
      y: {
        min: 0,
        max: 110,
        ticks: {
          stepSize: 20,
          callback: v => `${v}%`,
          font: { size: 10, family: "'JetBrains Mono', monospace" },
          color: '#64748b'
        },
        grid: { color: '#e2e8f0' }
      },
      x: {
        ticks: {
          font: { size: 10, family: "'Plus Jakarta Sans', sans-serif" },
          color: '#475569'
        },
        grid: { display: false }
      }
    }
  };

  // -------------------------------------------------------------
  // 4. Shift-Wise Performance Analysis (Shift A / B / C)
  // -------------------------------------------------------------
  const shiftAnalysis = useMemo(() => {
    return SHIFT_DESCRIPTORS.map(desc => {
      const shiftRows = filtered.filter(r => normalizeShiftLabel(r.shift_name) === desc.id);
      const output = Number(
        shiftRows.reduce((acc, r) => acc + safeFiniteNumber(r.output_qty_kg), 0).toFixed(2)
      );
      const target = Number(
        shiftRows.reduce((acc, r) => acc + safeFiniteNumber(r.target_qty_kg), 0).toFixed(2)
      );
      const input = Number(
        shiftRows.reduce((acc, r) => acc + safeFiniteNumber(r.input_qty_kg), 0).toFixed(2)
      );
      const downtime = Math.round(
        shiftRows.reduce((acc, r) => acc + Math.max(0, safeFiniteNumber(r.downtime_mins)), 0)
      );
      const wastageKg = calculateNetWastageKg(input, output);
      const achievementPct = shiftRows.length > 0 ? calculateTargetAchievementPct(output, target) : null;
      const wastagePct = shiftRows.length > 0 ? calculateWastagePct(wastageKg, input) : null;
      const yieldPct = shiftRows.length > 0 ? calculateSpinningYieldPct(output, input) : null;
      const machineCount = new Set(
        shiftRows.map(r => (r.machine_id || '').trim()).filter(id => !isInvalidMachineId(id))
      ).size;

      return {
        ...desc,
        logsCount: shiftRows.length,
        machineCount,
        output,
        target,
        input,
        wastageKg,
        downtime,
        achievementPct,
        wastagePct,
        yieldPct
      };
    });
  }, [filtered]);

  const shiftHighlights = useMemo(() => {
    const active = shiftAnalysis.filter(s => s.logsCount > 0 && s.achievementPct !== null);
    if (active.length < 2) return null;
    const bestAch = [...active].sort((a, b) => (b.achievementPct ?? 0) - (a.achievementPct ?? 0))[0];
    const highestDowntime = [...active].sort((a, b) => b.downtime - a.downtime)[0];
    return { bestAch, highestDowntime };
  }, [shiftAnalysis]);

  // -------------------------------------------------------------
  // 5. Machine-Wise KPI Ranking & Performance Status (Excludes UNKNOWN/NULL)
  // -------------------------------------------------------------
  const machineList = useMemo(() => {
    const machineAggs: Record<string, {
      machine_id: string;
      stage_name: string;
      total_output: number;
      total_target: number;
      total_input: number;
      total_downtime: number;
      run_count: number;
      records: ProductionRecord[];
    }> = {};

    filtered.forEach(r => {
      const id = (r.machine_id || '').trim();
      if (isInvalidMachineId(id)) return;

      if (!machineAggs[id]) {
        machineAggs[id] = {
          machine_id: id,
          stage_name: r.stage_name,
          total_output: 0,
          total_target: 0,
          total_input: 0,
          total_downtime: 0,
          run_count: 0,
          records: []
        };
      }
      machineAggs[id].total_output += safeFiniteNumber(r.output_qty_kg);
      machineAggs[id].total_target += safeFiniteNumber(r.target_qty_kg);
      machineAggs[id].total_input += safeFiniteNumber(r.input_qty_kg);
      machineAggs[id].total_downtime += Math.max(0, safeFiniteNumber(r.downtime_mins));
      machineAggs[id].run_count += 1;
      machineAggs[id].records.push(r);
    });

    const list = Object.values(machineAggs).map(m => {
      const totalOutput = Number(m.total_output.toFixed(2));
      const totalTarget = Number(m.total_target.toFixed(2));
      const totalInput = Number(m.total_input.toFixed(2));
      const totalDowntime = Math.round(m.total_downtime);
      const achPct = calculateTargetAchievementPct(totalOutput, totalTarget);
      const wastageKg = calculateNetWastageKg(totalInput, totalOutput);
      const wstPct = calculateWastagePct(wastageKg, totalInput);
      const yieldPct = calculateSpinningYieldPct(totalOutput, totalInput);

      const evaluation = evaluateMachinePerformanceStatus({
        machineId: m.machine_id,
        stageName: m.stage_name,
        records: m.records,
        aggregatedAchievementPct: achPct,
        aggregatedWastagePct: wstPct,
        rules,
        exceptions
      });

      return {
        ...m,
        total_output: totalOutput,
        total_target: totalTarget,
        total_input: totalInput,
        total_downtime: totalDowntime,
        wastage_kg: wastageKg,
        achievement_pct: achPct,
        wastage_pct: wstPct,
        spinning_yield_pct: yieldPct,
        evaluation
      };
    });

    list.sort((a, b) => {
      let diff = 0;
      if (sortBy === 'output') diff = a.total_output - b.total_output;
      else if (sortBy === 'achievement') {
        if (a.achievement_pct === null && b.achievement_pct === null) diff = 0;
        else if (a.achievement_pct === null) return 1;
        else if (b.achievement_pct === null) return -1;
        else diff = a.achievement_pct - b.achievement_pct;
      } else if (sortBy === 'yield') {
        if (a.spinning_yield_pct === null && b.spinning_yield_pct === null) diff = 0;
        else if (a.spinning_yield_pct === null) return 1;
        else if (b.spinning_yield_pct === null) return -1;
        else diff = a.spinning_yield_pct - b.spinning_yield_pct;
      } else if (sortBy === 'downtime') diff = a.total_downtime - b.total_downtime;
      else if (sortBy === 'wastage') {
        if (a.wastage_pct === null && b.wastage_pct === null) diff = 0;
        else if (a.wastage_pct === null) return 1;
        else if (b.wastage_pct === null) return -1;
        else diff = a.wastage_pct - b.wastage_pct;
      }

      return sortOrder === 'desc' ? -diff : diff;
    });

    return list;
  }, [filtered, rules, exceptions, sortBy, sortOrder]);

  // Counts machines in Critical, Warning, and Nominal health buckets for filter pills
  const statusCounts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let nominal = 0;
    machineList.forEach(m => {
      if (m.evaluation.status === 'Critical') critical += 1;
      else if (m.evaluation.status === 'Warning') warning += 1;
      else nominal += 1;
    });
    return { critical, warning, nominal, total: machineList.length };
  }, [machineList]);

  // Machine rows filtered by the selected health pill ('All' | 'Critical' | 'Warning' | 'Nominal')
  const displayedMachines = useMemo(() => {
    if (statusFilter === 'All') return machineList;
    return machineList.filter(m => m.evaluation.status === statusFilter);
  }, [machineList, statusFilter]);

  /** Toggles ascending/descending sort order on the selected machine ranking column. */
  const toggleSort = (field: 'output' | 'achievement' | 'yield' | 'downtime' | 'wastage') => {
    if (sortBy === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder('desc');
    }
  };

  /** Triggers a manual parent workspace reload with local button spinner state. */
  const handleRefresh = async () => {
    if (!onRefreshData) return;
    setIsRefreshing(true);
    try {
      await onRefreshData();
    } finally {
      setIsRefreshing(false);
    }
  };

  const hasRecordsInScope = filteredSummary.matchedLogsCount > 0;

  return (
    <div className="space-y-6">
      {activeBatchId === null && (
        <div className="eb-section-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            <strong className="text-slate-900">No Active Dataset Selected.</strong> Select an uploaded dataset from the Active Dataset bar above or upload a new file to compute KPIs.
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('import')}
              className="eb-btn-primary shrink-0"
            >
              Go to Data Import
            </button>
          )}
        </div>
      )}
      <div className="eb-toolbar-card"><DateRangeFilter value={moduleDateRange} onChange={setModuleDateRange} /></div>
      {/* ========================================================= */}
      {/* Page Title & Action Controls */}
      {/* ========================================================= */}
      <div className="eb-page-header md:flex-row md:items-center">
        <div>
          <h1 className="eb-page-title">
            KPI Calculation &amp; Production Performance Analysis
          </h1>
          <p className="eb-page-subtitle">
            Validated spinning production KPIs calculated via ratio-of-sums across eligible logs, stages, shifts, and machines.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onRefreshData && (
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="eb-btn-secondary py-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-blue-600 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isRefreshing ? 'Syncing...' : 'Refresh KPIs'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsSidebarOpen(prev => !prev)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer border whitespace-nowrap shrink-0 ${
              isSidebarOpen
                ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>{isSidebarOpen ? 'Hide Filters' : 'Show Filters'}</span>
            {activeFilterCount > 0 && (
              <span className={`px-1.5 py-0.25 text-[10px] font-mono rounded ${isSidebarOpen ? 'bg-white/20 text-white' : 'bg-blue-600 text-white'}`}>
                {activeFilterCount}
              </span>
            )}
          </button>

          {isFiltered && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="eb-btn-secondary py-1.5 whitespace-nowrap shrink-0"
              title="Clear all active stage, shift, machine, and date filters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear All</span>
            </button>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* Batch Scope Header Card */}
      {/* ========================================================= */}
      <section className="eb-section-card p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0 text-blue-700">
              <Database className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Batch Scope
                </span>
                <code className="text-xs font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                  {batchScopeStats.batchId}
                </code>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${
                    batchScopeStats.statusBadge.tone === 'emerald'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : batchScopeStats.statusBadge.tone === 'amber'
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : batchScopeStats.statusBadge.tone === 'rose'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-blue-50 text-blue-700 border-blue-200'
                  }`}
                >
                  {batchScopeStats.statusBadge.tone === 'emerald' ? (
                    <CheckCircle className="w-3 h-3" />
                  ) : (
                    <AlertTriangle className="w-3 h-3" />
                  )}
                  <span>{batchScopeStats.statusBadge.label}</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-slate-600 truncate">
                <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate font-medium">{batchScopeStats.filename}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {/* Batch Metric Counters */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] text-slate-500 block">Total Records</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums text-sm">
                  {batchScopeStats.totalRecords}
                </span>
              </div>
              <div className="px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200">
                <span className="text-[10px] text-blue-700 font-semibold block">Validated &amp; Eligible</span>
                <span className="font-mono font-bold text-blue-900 tabular-nums text-sm">
                  {batchScopeStats.validatedRecords}
                </span>
              </div>
              <div
                className={`px-3 py-1.5 rounded-lg border ${
                  batchScopeStats.errorRecords > 0
                    ? 'bg-rose-50 border-rose-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <span
                  className={`text-[10px] block ${
                    batchScopeStats.errorRecords > 0 ? 'text-rose-700 font-semibold' : 'text-slate-500'
                  }`}
                >
                  Excluded Errors
                </span>
                <span
                  className={`font-mono font-bold tabular-nums text-sm ${
                    batchScopeStats.errorRecords > 0 ? 'text-rose-800' : 'text-slate-700'
                  }`}
                >
                  {batchScopeStats.errorRecords}
                </span>
              </div>
            </div>

            {/* Batch Switcher */}
            {availableBatches.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  aria-label="Select import batch scope"
                  value={effectiveBatchId || ''}
                  onChange={e => handleBatchSelectionChange(e.target.value || null)}
                  className="eb-input py-2 max-w-[220px]"
                >
                  <option value="">All Active Batches ({availableBatches.length})</option>
                  {availableBatches.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.id} · {b.filename}
                    </option>
                  ))}
                </select>

                {effectiveBatchId && onClearBatchFilter && (
                  <button
                    type="button"
                    onClick={() => handleBatchSelectionChange(null)}
                    className="eb-btn-secondary py-2 whitespace-nowrap shrink-0"
                  >
                    All Batches
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {batchScopeStats.errorRecords > 0 && (
          <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>
                Strict KPI Integrity Active: Only the{' '}
                <strong className="text-slate-900">{batchScopeStats.validatedRecords} validated eligible records</strong>{' '}
                contribute to KPIs, trends, stages, shifts, and rankings.{' '}
                <strong className="text-rose-700">{batchScopeStats.errorRecords} error/quarantined record(s)</strong>{' '}
                are excluded until resolved in Data Validation.
              </span>
            </div>
            <span className="font-mono text-slate-500">
              Matched Logs: {filteredSummary.matchedLogsCount} / {batchScopeStats.validatedRecords} eligible
            </span>
          </div>
        )}
      </section>

      {/* ========================================================= */}
      {/* Main Workspace: Filter Sidebar + Analytics Content */}
      {/* ========================================================= */}
      <div className="flex flex-col lg:flex-row items-start gap-6">
        {/* Advanced Filter Sidebar */}
        {isSidebarOpen && (
          <aside className="w-full lg:w-72 xl:w-80 shrink-0 bg-white border border-slate-200/80 rounded-2xl p-4 space-y-5 text-xs shadow-2xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <SlidersHorizontal className="w-4 h-4 text-blue-600" />
                <span>Advanced Filters</span>
                {activeFilterCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-mono">
                    {activeFilterCount} active
                  </span>
                )}
              </div>
              {isFiltered && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-[11px] text-blue-700 hover:text-blue-900 font-semibold cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>

            {/* Production Stages */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider">
                  Production Stages ({selectedStages.size}/{SPINNING_STAGES.length})
                </span>
                <button
                  type="button"
                  onClick={toggleAllStages}
                  className="text-[11px] text-blue-700 hover:text-blue-900 font-semibold cursor-pointer"
                >
                  {selectedStages.size === SPINNING_STAGES.length ? 'Deselect All' : 'Select All'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {SPINNING_STAGES.map(stage => {
                  const isSelected = selectedStages.has(stage);
                  const stageRecCount = eligibleRecords.filter(r => r.stage_name === stage).length;
                  return (
                    <button
                      key={stage}
                      type="button"
                      onClick={() => toggleStage(stage)}
                      className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50 border-blue-300 text-blue-950 font-semibold'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate text-[11px]">{stage}</span>
                      <span
                        className={`text-[10px] font-mono tabular-nums shrink-0 ${
                          isSelected ? 'text-blue-700' : 'text-slate-400'
                        }`}
                      >
                        {stageRecCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Shift Rotations */}
            <div className="space-y-2 pt-3 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider">
                  Shift Rotations ({selectedShifts.size}/{SHIFT_OPTIONS.length})
                </span>
                <button
                  type="button"
                  onClick={toggleAllShifts}
                  className="text-[11px] text-blue-700 hover:text-blue-900 font-semibold cursor-pointer"
                >
                  {selectedShifts.size === SHIFT_OPTIONS.length ? 'Deselect All' : 'Select All'}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                {SHIFT_DESCRIPTORS.map(desc => {
                  const isSelected = selectedShifts.has(desc.id);
                  const shiftCount = eligibleRecords.filter(
                    r => normalizeShiftLabel(r.shift_name) === desc.id
                  ).length;
                  return (
                    <button
                      key={desc.id}
                      type="button"
                      onClick={() => toggleShift(desc.id)}
                      className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50 border-blue-300 text-blue-950 font-semibold'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] truncate">{formatShiftLabel(desc.id)}</span>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">{desc.shortLabel} · {shiftCount}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Specific Machines with Improved Live Search */}
            <div className="space-y-2 pt-3 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider">
                  Machines ({selectedMachines.size}/{allMachineIds.length})
                </span>
                <button
                  type="button"
                  onClick={toggleAllMachines}
                  className="text-[11px] text-blue-700 hover:text-blue-900 font-semibold cursor-pointer"
                >
                  {selectedMachines.size === allMachineIds.length ? 'Deselect All' : 'Select All'}
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  aria-label="Search machines by ID or stage"
                  placeholder="Search machine ID or stage..."
                  value={machineSearchQuery}
                  onChange={e => setMachineSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-7 py-1.5 text-[11px] border border-slate-200 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-blue-600"
                />
                {machineSearchQuery && (
                  <button
                    type="button"
                    aria-label="Clear machine search"
                    onClick={() => setMachineSearchQuery('')}
                    className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {machineSearchQuery && (
                <div className="text-[10px] text-slate-500 font-mono">
                  Showing {visibleSidebarMachines.length} of {machineMetadata.length} active machines
                </div>
              )}

              <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                {visibleSidebarMachines.length === 0 ? (
                  <div className="py-4 text-center text-[11px] text-slate-400 border border-dashed border-slate-200 rounded-lg">
                    No matching valid machines
                  </div>
                ) : (
                  visibleSidebarMachines.map(m => {
                    const isChecked = selectedMachines.has(m.machine_id);
                    return (
                      <button
                        key={m.machine_id}
                        type="button"
                        onClick={() => toggleMachine(m.machine_id)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer text-[11px] text-left ${
                          isChecked
                            ? 'bg-blue-50/70 border-blue-200 text-slate-900 font-medium'
                            : 'bg-white border-slate-100 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span
                            className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                              isChecked
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-white border-slate-300'
                            }`}
                          >
                            {isChecked && <span className="w-1.5 h-1.5 rounded-xs bg-white" />}
                          </span>
                          <span className="font-mono font-semibold">{m.machine_id}</span>
                        </div>
                        <span className="text-[10px] text-slate-500 truncate max-w-[110px]">
                          {m.stage_name}{m.log_count === 0 ? ' · 0 logs' : ''}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Production Date */}
            <div className="space-y-1.5 pt-3 border-t border-slate-100">
              <label className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider block">
                Production Date
              </label>
              <select
                aria-label="Filter by production date"
                value={selectedDate}
                onChange={e => setSelectedDate(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-800 font-mono text-[11px] focus:outline-hidden focus:ring-1 focus:ring-blue-600"
              >
                <option value="all">All Valid Dates ({uniqueDates.length})</option>
                {uniqueDates.map(d => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </aside>
        )}

        {/* ========================================================= */}
        {/* Main Analytics Viewport */}
        {/* ========================================================= */}
        <div className="flex-1 w-full space-y-6 min-w-0">
          {/* Active Filter Criteria Strip */}
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-700 mr-1">Filter Scope:</span>
              <span className="px-2 py-0.5 bg-white border border-slate-200 rounded-md text-slate-700 font-medium">
                {selectedStages.size === SPINNING_STAGES.length
                  ? 'All 6 Stages'
                  : `${selectedStages.size} Stage${selectedStages.size === 1 ? '' : 's'}`}
              </span>
              <span className="px-2 py-0.5 bg-white border border-slate-200 rounded-md text-slate-700 font-medium">
                {selectedShifts.size === SHIFT_OPTIONS.length
                  ? 'All 3 Shifts'
                  : `${selectedShifts.size} Shift${selectedShifts.size === 1 ? '' : 's'}`}
              </span>
              <span className="px-2 py-0.5 bg-white border border-slate-200 rounded-md text-slate-700 font-medium">
                {selectedMachines.size === allMachineIds.length
                  ? `All ${allMachineIds.length} Machines`
                  : `${selectedMachines.size}/${allMachineIds.length} Machines`}
              </span>
              {selectedDate !== 'all' && (
                <span className="px-2 py-0.5 bg-blue-50 border border-blue-200 rounded-md text-blue-800 font-mono font-medium">
                  {selectedDate}
                </span>
              )}
            </div>

            <div className="text-[11px] text-slate-600 font-mono flex flex-wrap items-center gap-3">
              <span>
                Matched Logs:{' '}
                <strong className="text-slate-900">{filteredSummary.matchedLogsCount}</strong>
                <span className="text-slate-400"> / {eligibleRecords.length} eligible</span>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                Active Machines:{' '}
                <strong className="text-blue-700">{filteredSummary.uniqueMachinesCount}</strong>
              </span>
            </div>
          </div>

          {/* ========================================================= */}
          {/* 1. 6-Card KPI Summary Grid */}
          {/* ========================================================= */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 text-xs">
            {/* Card 1: Total Output (kg) */}
            <div className="eb-kpi-card flex flex-col justify-between min-h-[120px]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-600 font-semibold">
                  <PackageCheck className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Total Output (kg)</span>
                </div>
                <span
                  title="Sum of output_qty_kg across all matched validated records."
                  className="text-slate-400 hover:text-slate-600 cursor-help"
                >
                  <Info className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="my-2">
                {hasRecordsInScope ? (
                  <div className="font-mono font-extrabold text-slate-900 text-2xl tabular-nums">
                    {filteredSummary.totalOutput.toLocaleString()}{' '}
                    <span className="text-xs font-normal text-slate-500 font-sans">kg</span>
                  </div>
                ) : (
                  <div className="font-semibold text-slate-400 text-sm">No Data Available</div>
                )}
              </div>

              <div className="text-[11px] text-slate-500 font-mono">
                {hasRecordsInScope
                  ? `Target: ${filteredSummary.totalTarget.toLocaleString()} kg · Input: ${filteredSummary.totalInput.toLocaleString()} kg`
                  : 'Sum(Actual Output kg)'}
              </div>
            </div>

            {/* Card 2: Target Achievement (%) */}
            <div className="eb-kpi-card flex flex-col justify-between min-h-[120px]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-600 font-semibold">
                  <Target className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Target Achievement (%)</span>
                </div>
                <span
                  title={`Ratio of aggregated actual output to planned target: (Total Output / Total Target) × 100. Nominal >= ${rules.min_target_achievement_warning}%, Warning < ${rules.min_target_achievement_warning}%, Critical < ${rules.min_target_achievement_critical}%.`}
                  className="text-slate-400 hover:text-slate-600 cursor-help"
                >
                  <Info className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="my-2">
                {filteredSummary.achievementPct !== null ? (
                  <div
                    className={`font-mono font-extrabold text-2xl tabular-nums ${
                      filteredSummary.achievementPct < rules.min_target_achievement_critical
                        ? 'text-rose-700'
                        : filteredSummary.achievementPct < rules.min_target_achievement_warning
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {filteredSummary.achievementPct}%
                  </div>
                ) : (
                  <div className="font-semibold text-slate-400 text-sm">No Data Available</div>
                )}
              </div>

              <div className="text-[11px] text-slate-500 font-mono">
                (Total Output / Total Target) × 100
              </div>
            </div>

            {/* Card 3: Fiber Wastage (% & kg) */}
            <div className="eb-kpi-card flex flex-col justify-between min-h-[120px]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-600 font-semibold">
                  <Flame className="w-4 h-4 text-orange-600 shrink-0" />
                  <span>Fiber Wastage (% &amp; kg)</span>
                </div>
                <span
                  title="Net Fiber Wastage = Total Input − Total Output. Fiber Wastage (%) = (Net Wastage / Total Input) × 100."
                  className="text-slate-400 hover:text-slate-600 cursor-help"
                >
                  <Info className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="my-2">
                {filteredSummary.wastagePct !== null ? (
                  <div className="font-mono font-extrabold text-slate-900 text-2xl tabular-nums flex items-baseline gap-2 flex-wrap">
                    <span
                      className={
                        stageThreshold && filteredSummary.wastagePct > stageThreshold.critical_pct
                          ? 'text-rose-700'
                          : stageThreshold && filteredSummary.wastagePct > stageThreshold.warning_pct
                            ? 'text-amber-700'
                            : 'text-slate-900'
                      }
                    >
                      {filteredSummary.wastagePct}%
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                      ({filteredSummary.netWastageKg.toLocaleString()} kg)
                    </span>
                  </div>
                ) : (
                  <div className="font-semibold text-slate-400 text-sm">No Data Available</div>
                )}
              </div>

              <div className="text-[11px] text-slate-500 font-mono">
                (Total Input − Total Output) / Total Input × 100
              </div>
            </div>

            {/* Card 4: Spinning Yield (%) */}
            <div className="eb-kpi-card flex flex-col justify-between min-h-[120px]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-600 font-semibold">
                  <Activity className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Spinning Yield (%)</span>
                </div>
                <span
                  title="Material conversion efficiency computed as (Total Actual Output / Total Input) × 100 across eligible logs."
                  className="text-slate-400 hover:text-slate-600 cursor-help"
                >
                  <Info className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="my-2">
                {filteredSummary.spinningYieldPct !== null ? (
                  <div className="font-mono font-extrabold text-blue-700 text-2xl tabular-nums">
                    {filteredSummary.spinningYieldPct}%
                  </div>
                ) : (
                  <div className="font-semibold text-slate-400 text-sm">No Data Available</div>
                )}
              </div>

              <div className="text-[11px] text-slate-500 font-mono">
                (Total Output / Total Input) × 100
              </div>
            </div>

            {/* Card 5: Total Downtime (minutes) */}
            <div className="eb-kpi-card flex flex-col justify-between min-h-[120px]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-600 font-semibold">
                  <Clock className="w-4 h-4 text-slate-600 shrink-0" />
                  <span>Total Downtime (minutes)</span>
                </div>
                <span
                  title={`Sum of eligible downtime minutes. Individual shift logs exceeding ${rules.max_downtime_warning_mins}m trigger Warning; exceeding ${rules.max_downtime_critical_mins}m trigger Critical.`}
                  className="text-slate-400 hover:text-slate-600 cursor-help"
                >
                  <Info className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="my-2">
                {hasRecordsInScope ? (
                  <div className="font-mono font-extrabold text-slate-900 text-2xl tabular-nums">
                    {filteredSummary.totalDowntime.toLocaleString()}{' '}
                    <span className="text-xs font-normal text-slate-500 font-sans">mins</span>
                  </div>
                ) : (
                  <div className="font-semibold text-slate-400 text-sm">No Data Available</div>
                )}
              </div>

              <div className="text-[11px] text-slate-500 font-mono">
                Shift Limits: &gt;{rules.max_downtime_warning_mins}m Warn · &gt;{rules.max_downtime_critical_mins}m Crit
              </div>
            </div>

            {/* Card 6: Active Machines & Coverage */}
            <div className="eb-kpi-card flex flex-col justify-between min-h-[120px]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-600 font-semibold">
                  <Cpu className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Active Machines</span>
                </div>
                <span
                  title="Distinct valid spinning machine IDs across matched logs (strictly excludes UNKNOWN, NULL, missing, and quarantined IDs)."
                  className="text-slate-400 hover:text-slate-600 cursor-help"
                >
                  <Info className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="my-2 flex items-baseline justify-between gap-2">
                <div className="font-mono font-extrabold text-blue-700 text-2xl tabular-nums">
                  {filteredSummary.uniqueMachinesCount}{' '}
                  <span className="text-xs font-normal text-slate-500 font-sans">machines</span>
                </div>
                <div className="text-right font-mono text-xs text-slate-700 tabular-nums">
                  <strong className="text-slate-900">{filteredSummary.matchedLogsCount}</strong>{' '}
                  <span className="text-slate-500">matched logs</span>
                </div>
              </div>

              <div className="text-[11px] text-slate-500">
                Distinct valid IDs · Excludes UNKNOWN / NULL
              </div>
            </div>
          </div>

          {/* ========================================================= */}
          {/* 2. Production Performance Trends (7D / 14D / 30D) */}
          {/* ========================================================= */}
          <section className="eb-section-card p-5 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-blue-600" />
                  <h3 className="text-base font-bold text-slate-900">
                    Production Performance Trends ({timeRangeDays}D Window)
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Daily aggregated KPI ratios computed strictly from eligible production dates (missing dates omitted without zero-fill).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <div className="flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                  {[
                    { key: 'both', label: 'Dual Charts' },
                    { key: 'achievement', label: 'Target Ach. %' },
                    { key: 'wastage', label: 'Wastage %' }
                  ].map(tab => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveChartTab(tab.key as 'both' | 'achievement' | 'wastage')}
                      className={`px-3 py-1 font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        activeChartTab === tab.key
                          ? 'bg-white text-slate-900 shadow-xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 cursor-pointer text-xs whitespace-nowrap shrink-0">
                  <input
                    type="checkbox"
                    checked={showThresholdGuides}
                    onChange={e => setShowThresholdGuides(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Threshold Guides</span>
                </label>

                <div className="flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                  {([7, 14, 30] as const).map(days => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setTimeRangeDays(days)}
                      className={`px-2.5 py-1 font-mono font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        timeRangeDays === days
                          ? 'bg-white text-blue-700 shadow-xs font-bold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {days}D
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className={`grid gap-6 ${activeChartTab === 'both' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}>
              {/* Chart 1: Target Achievement Trend (%) */}
              {(activeChartTab === 'both' || activeChartTab === 'achievement') && (
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/40 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">Target Achievement Trend (%)</h4>
                      <span className="text-[11px] text-slate-500">
                        Daily Aggregated (Actual Output / Planned Target) × 100
                      </span>
                    </div>
                    <span className="text-xs font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 whitespace-nowrap shrink-0">
                      {achStats.mean !== null ? `Overall: ${achStats.mean}%` : 'No Data'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block">Peak Day</span>
                      <span className="font-mono font-bold text-emerald-700 tabular-nums">
                        {achStats.max !== null ? `${achStats.max}%` : '—'}
                      </span>
                    </div>
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block">Lowest Day</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          achStats.min !== null && achStats.min < rules.min_target_achievement_critical
                            ? 'text-rose-700'
                            : achStats.min !== null && achStats.min < rules.min_target_achievement_warning
                              ? 'text-amber-700'
                              : 'text-slate-900'
                        }`}
                      >
                        {achStats.min !== null ? `${achStats.min}%` : '—'}
                      </span>
                    </div>
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block">Days &ge; {rules.min_target_achievement_warning}%</span>
                      <span className="font-mono font-bold text-blue-700 tabular-nums">
                        {achStats.compliancePct !== null ? `${achStats.compliancePct}%` : '—'}
                      </span>
                    </div>
                  </div>

                  <div className="h-64 w-full pt-1">
                    {trendData.length > 0 ? (
                      <Line data={achChartData} options={achChartOptions} />
                    ) : (
                      <div className="h-full w-full rounded-lg border border-dashed border-slate-200 bg-white flex flex-col items-center justify-center text-xs text-slate-500 gap-2">
                        <span>No validated dates available for active filters</span>
                        {isFiltered && (
                          <button
                            type="button"
                            onClick={resetAllFilters}
                            className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 rounded border border-blue-200 hover:bg-blue-100 cursor-pointer"
                          >
                            Reset Filters
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-500 pt-1">
                    <span>Active Dates: {trendData.length}</span>
                    <span>
                      Warn &lt; {rules.min_target_achievement_warning}% · Crit &lt; {rules.min_target_achievement_critical}%
                    </span>
                  </div>
                </div>
              )}

              {/* Chart 2: Fiber Wastage Trend (%) */}
              {(activeChartTab === 'both' || activeChartTab === 'wastage') && (
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/40 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">Fiber Wastage Trend (%)</h4>
                      <span className="text-[11px] text-slate-500">
                        Daily Aggregated (Net Wastage / Total Input) × 100
                      </span>
                    </div>
                    <span className="text-xs font-mono font-bold text-orange-700 bg-orange-50 px-2 py-0.5 rounded border border-orange-200 whitespace-nowrap shrink-0">
                      {wstStats.mean !== null ? `Overall: ${wstStats.mean}%` : 'No Data'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block">Cumulative Loss</span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {wstStats.hasData ? `${wstStats.totalWstKg.toLocaleString()} kg` : '—'}
                      </span>
                    </div>
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block">Peak Wastage</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          wstStats.max !== null && activeWastageGuide && wstStats.max > activeWastageGuide.warning_pct
                            ? 'text-rose-700'
                            : 'text-orange-700'
                        }`}
                      >
                        {wstStats.max !== null ? `${wstStats.max}%` : '—'}
                      </span>
                    </div>
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block">Breach Days</span>
                      <span className={`font-mono font-bold tabular-nums ${wstStats.spikeCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {wstStats.hasData ? `${wstStats.spikeCount} day${wstStats.spikeCount === 1 ? '' : 's'}` : '—'}
                      </span>
                    </div>
                  </div>

                  <div className="h-64 w-full pt-1">
                    {trendData.length > 0 ? (
                      <Line data={wstChartData} options={wstChartOptions} />
                    ) : (
                      <div className="h-full w-full rounded-lg border border-dashed border-slate-200 bg-white flex flex-col items-center justify-center text-xs text-slate-500 gap-2">
                        <span>No validated dates available for active filters</span>
                        {isFiltered && (
                          <button
                            type="button"
                            onClick={resetAllFilters}
                            className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 rounded border border-blue-200 hover:bg-blue-100 cursor-pointer"
                          >
                            Reset Filters
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-500 pt-1">
                    <span>Active Dates: {trendData.length}</span>
                    <span>
                      {stageThreshold
                        ? `${singleSelectedStage}: Warn > ${stageThreshold.warning_pct}% · Crit > ${stageThreshold.critical_pct}%`
                        : activeWastageGuide
                          ? `Weighted Guide: Warn > ${activeWastageGuide.warning_pct}% · Crit > ${activeWastageGuide.critical_pct}%`
                          : 'Stage-specific limits applied'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* ========================================================= */}
          {/* 3. Stage-Wise KPI Analysis (All 6 Spinning Stages) */}
          {/* ========================================================= */}
          <section className="eb-section-card p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-blue-600" />
                  <h3 className="text-base font-bold text-slate-900">
                    Stage-Wise KPI Analysis (6-Stage Spinning Pipeline)
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Aggregated output, target achievement, fiber wastage against stage tolerances, and spinning yield across all production stages.
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Active Stages: {stageAnalysis.filter(s => s.logsCount > 0).length} / {SPINNING_STAGES.length}
              </span>
            </div>

            {stageBarChartData.hasData && (
              <div className="h-56 w-full p-3 rounded-xl border border-slate-200 bg-slate-50/40">
                <Bar data={stageBarChartData.data} options={stageBarChartOptions} />
              </div>
            )}

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="eb-table-head">
                  <tr>
                    <th className="py-2.5 px-4">Production Stage</th>
                    <th className="py-2.5 px-3 text-right">Logs</th>
                    <th className="py-2.5 px-3 text-right">Output (kg)</th>
                    <th className="py-2.5 px-3 text-right">Target (kg)</th>
                    <th className="py-2.5 px-3 text-right">Achievement</th>
                    <th className="py-2.5 px-3 text-right">Wastage (% / kg)</th>
                    <th className="py-2.5 px-3 text-right">Yield %</th>
                    <th className="py-2.5 px-3 text-right">Downtime</th>
                    <th className="py-2.5 px-4 text-center">Stage Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stageAnalysis.map(st => (
                    <tr key={st.stage} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-4 font-semibold text-slate-900">
                        <div>{st.stage}</div>
                        {st.threshold && (
                          <div className="text-[10px] font-mono text-slate-400 font-normal">
                            Wastage limit: {st.threshold.warning_pct}% / {st.threshold.critical_pct}%
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-600 tabular-nums">
                        {st.logsCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-medium text-slate-900 tabular-nums">
                        {st.logsCount > 0 ? st.output.toLocaleString() : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-500 tabular-nums">
                        {st.logsCount > 0 ? st.target.toLocaleString() : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                        {st.achievementPct !== null ? (
                          <span
                            className={
                              st.achievementPct < rules.min_target_achievement_critical
                                ? 'text-rose-700'
                                : st.achievementPct < rules.min_target_achievement_warning
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }
                          >
                            {st.achievementPct}%
                          </span>
                        ) : (
                          <span className="text-slate-400 font-normal">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {st.wastagePct !== null ? (
                          <div>
                            <span
                              className={
                                st.threshold && st.wastagePct > st.threshold.critical_pct
                                  ? 'text-rose-700 font-semibold'
                                  : st.threshold && st.wastagePct > st.threshold.warning_pct
                                    ? 'text-amber-700 font-semibold'
                                    : 'text-slate-800 font-medium'
                              }
                            >
                              {st.wastagePct}%
                            </span>
                            <span className="text-[10px] text-slate-400 ml-1">
                              ({st.wastageKg.toLocaleString()} kg)
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-medium text-blue-700 tabular-nums">
                        {st.yieldPct !== null ? `${st.yieldPct}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-600 tabular-nums">
                        {st.logsCount > 0 ? `${st.downtime} m` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        {st.status === 'Critical' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold text-[11px]">
                            <AlertTriangle className="w-3 h-3" />
                            Critical
                          </span>
                        ) : st.status === 'Warning' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-semibold text-[11px]">
                            <AlertTriangle className="w-3 h-3" />
                            Warning
                          </span>
                        ) : st.status === 'Nominal' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium text-[11px]">
                            <CheckCircle className="w-3 h-3" />
                            Nominal
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">No Data</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 4. Shift-Wise Performance Analysis (Shift A / B / C) */}
          {/* ========================================================= */}
          <section className="eb-section-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-blue-600" />
                  <h3 className="text-base font-bold text-slate-900">Shift-Wise Performance Analysis</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Comparison across Shift A (Morning Shift), Shift B (Evening Shift), and Shift C (Night Shift) on output, target achievement, fiber wastage, yield, and downtime.
                </p>
              </div>
              {shiftHighlights && (
                <div className="text-[11px] font-mono text-slate-600 flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
                    Top Achievement: {formatShiftLabel(shiftHighlights.bestAch.id)} ({shiftHighlights.bestAch.achievementPct}%)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                    Highest Downtime: {formatShiftLabel(shiftHighlights.highestDowntime.id)} ({shiftHighlights.highestDowntime.downtime}m)
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              {shiftAnalysis.map(sh => {
                const achBarWidth =
                  sh.achievementPct !== null ? Math.min(100, Math.max(0, sh.achievementPct)) : 0;
                const achTone =
                  sh.achievementPct === null
                    ? 'text-slate-400'
                    : sh.achievementPct < rules.min_target_achievement_critical
                      ? 'text-rose-700'
                      : sh.achievementPct < rules.min_target_achievement_warning
                        ? 'text-amber-700'
                        : 'text-emerald-700';
                const barTone =
                  sh.achievementPct === null
                    ? 'bg-slate-200'
                    : sh.achievementPct < rules.min_target_achievement_critical
                      ? 'bg-rose-600'
                      : sh.achievementPct < rules.min_target_achievement_warning
                        ? 'bg-amber-500'
                        : 'bg-blue-600';

                return (
                  <div
                    key={sh.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/40 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-bold text-slate-900 text-sm">{formatShiftLabel(sh.id)}</span>
                        <span className="text-[11px] font-mono text-slate-500 ml-1.5">
                          ({sh.windowLabel})
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200">
                        {sh.logsCount} log{sh.logsCount === 1 ? '' : 's'}
                      </span>
                    </div>

                    {sh.logsCount > 0 ? (
                      <>
                        <div className="space-y-1">
                          <div className="flex items-baseline justify-between">
                            <span className="text-slate-500">Target Achievement</span>
                            <span className={`font-mono font-bold text-base tabular-nums ${achTone}`}>
                              {sh.achievementPct !== null ? `${sh.achievementPct}%` : 'N/A'}
                            </span>
                          </div>
                          <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${barTone}`}
                              style={{ width: `${achBarWidth}%` }}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                          <div className="p-2 bg-white rounded-lg border border-slate-200">
                            <span className="text-slate-500 block">Output / Target</span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {sh.output.toLocaleString()} / {sh.target.toLocaleString()} kg
                            </span>
                          </div>
                          <div className="p-2 bg-white rounded-lg border border-slate-200">
                            <span className="text-slate-500 block">Wastage (% / kg)</span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {sh.wastagePct !== null ? `${sh.wastagePct}%` : 'N/A'}{' '}
                              <span className="text-slate-400 font-normal">({sh.wastageKg.toLocaleString()}kg)</span>
                            </span>
                          </div>
                          <div className="p-2 bg-white rounded-lg border border-slate-200">
                            <span className="text-slate-500 block">Spinning Yield</span>
                            <span className="font-mono font-semibold text-blue-700 tabular-nums">
                              {sh.yieldPct !== null ? `${sh.yieldPct}%` : 'N/A'}
                            </span>
                          </div>
                          <div className="p-2 bg-white rounded-lg border border-slate-200">
                            <span className="text-slate-500 block">Downtime / Machines</span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {sh.downtime}m · {sh.machineCount} mc
                            </span>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="py-6 text-center text-slate-400 border border-dashed border-slate-200 rounded-lg bg-white">
                        No eligible logs in scope
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* ========================================================= */}
          {/* 5. Machine-Wise KPI Ranking & Performance Status Table */}
          {/* ========================================================= */}
          <section className="eb-section-card">
            <div className="eb-section-header flex-col xl:flex-row xl:items-center text-xs">
              <div>
                <h3 className="eb-section-title">
                  Machine-Wise KPI Ranking &amp; Performance Status
                </h3>
                <p className="text-slate-300 mt-0.5">
                  Sorted by {sortBy} ({sortOrder.toUpperCase()}) · Excludes UNKNOWN/NULL IDs · Evaluates achievement, stage wastage, and downtime independently.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Status Breakdown Filter Pills */}
                <div className="flex items-center p-0.5 bg-white/10 rounded-lg border border-white/15">
                  {(['All', 'Critical', 'Warning', 'Nominal'] as const).map(st => {
                    const cnt =
                      st === 'All'
                        ? statusCounts.total
                        : st === 'Critical'
                          ? statusCounts.critical
                          : st === 'Warning'
                            ? statusCounts.warning
                            : statusCounts.nominal;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(st)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                          statusFilter === st
                            ? 'bg-white text-slate-900 shadow-xs font-semibold'
                            : 'text-slate-200 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {st} ({cnt})
                      </button>
                    );
                  })}
                </div>

                {/* Quick Sort Controls */}
                <div className="flex flex-wrap items-center gap-1 text-[11px] font-medium">
                  {[
                    { key: 'output', label: 'Output' },
                    { key: 'achievement', label: 'Ach. %' },
                    { key: 'yield', label: 'Yield %' },
                    { key: 'wastage', label: 'Wastage %' },
                    { key: 'downtime', label: 'Downtime' }
                  ].map(col => (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => toggleSort(col.key as 'output' | 'achievement' | 'yield' | 'downtime' | 'wastage')}
                      className={`px-2 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                        sortBy === col.key
                          ? 'bg-blue-600 text-white font-semibold'
                          : 'bg-white/10 border border-white/15 hover:bg-white/20 text-slate-200'
                      }`}
                    >
                      {col.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="eb-table-head">
                  <tr>
                    <th className="py-2.5 px-4">Machine ID</th>
                    <th className="py-2.5 px-4">Production Stage</th>
                    <th className="py-2.5 px-3 text-right">Logs</th>
                    <th
                      onClick={() => toggleSort('output')}
                      className="py-2.5 px-4 cursor-pointer hover:text-slate-900 text-right"
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>Output (kg)</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th className="py-2.5 px-4 text-right">Target (kg)</th>
                    <th
                      onClick={() => toggleSort('achievement')}
                      className="py-2.5 px-4 cursor-pointer hover:text-slate-900 text-right"
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>Achievement (%)</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th
                      onClick={() => toggleSort('yield')}
                      className="py-2.5 px-4 cursor-pointer hover:text-slate-900 text-right"
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>Yield (%)</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th
                      onClick={() => toggleSort('wastage')}
                      className="py-2.5 px-4 cursor-pointer hover:text-slate-900 text-right"
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>Wastage (%)</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th
                      onClick={() => toggleSort('downtime')}
                      className="py-2.5 px-4 cursor-pointer hover:text-slate-900 text-right"
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>Downtime</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th className="py-2.5 px-4">Performance Status &amp; Triggered Reasons</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-sans">
                  {displayedMachines.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-500">
                        <div className="space-y-2">
                          <div className="font-medium text-slate-700">
                            No eligible machines match the active criteria.
                          </div>
                          {(isFiltered || statusFilter !== 'All') && (
                            <button
                              type="button"
                              onClick={resetAllFilters}
                              className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 rounded-lg border border-blue-200 hover:bg-blue-100 cursor-pointer"
                            >
                              Reset All Filters
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    displayedMachines.map(m => {
                      const status = m.evaluation.status;
                      const stThreshold = rules.stage_wastage_thresholds[m.stage_name];
                      const isCriticalWastage =
                        stThreshold && m.wastage_pct !== null && m.wastage_pct > stThreshold.critical_pct;
                      const isWarningWastage =
                        stThreshold && m.wastage_pct !== null && m.wastage_pct > stThreshold.warning_pct;

                      return (
                        <tr
                          key={m.machine_id}
                          className={`transition-colors ${
                            status === 'Critical'
                              ? 'bg-rose-50/30 hover:bg-rose-50/50'
                              : status === 'Warning'
                                ? 'bg-amber-50/20 hover:bg-amber-50/40'
                                : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="py-3 px-4 font-mono font-bold text-slate-900 align-top">
                            {m.machine_id}
                          </td>
                          <td className="py-3 px-4 text-slate-700 align-top">{m.stage_name}</td>
                          <td className="py-3 px-3 font-mono text-slate-600 text-right tabular-nums align-top">
                            {m.run_count}
                          </td>
                          <td className="py-3 px-4 font-mono font-medium text-slate-900 text-right tabular-nums align-top">
                            {m.total_output.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-500 text-right tabular-nums align-top">
                            {m.total_target.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 font-mono font-semibold text-right tabular-nums align-top">
                            {m.achievement_pct !== null ? (
                              <span
                                className={
                                  m.achievement_pct < rules.min_target_achievement_critical
                                    ? 'text-rose-700'
                                    : m.achievement_pct < rules.min_target_achievement_warning
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                }
                              >
                                {m.achievement_pct}%
                              </span>
                            ) : (
                              <span className="text-slate-400 font-normal">N/A</span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-blue-700 font-medium text-right tabular-nums align-top">
                            {m.spinning_yield_pct !== null ? `${m.spinning_yield_pct}%` : 'N/A'}
                          </td>
                          <td className="py-3 px-4 font-mono text-right tabular-nums align-top">
                            {m.wastage_pct !== null ? (
                              <span
                                className={
                                  isCriticalWastage
                                    ? 'text-rose-700 font-semibold'
                                    : isWarningWastage
                                      ? 'text-amber-700 font-medium'
                                      : 'text-slate-700'
                                }
                                title={`Net Wastage: ${m.wastage_kg.toLocaleString()} kg`}
                              >
                                {m.wastage_pct}%
                              </span>
                            ) : (
                              <span className="text-slate-400">N/A</span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-right tabular-nums align-top">
                            <span
                              className={
                                m.records.some(r => safeFiniteNumber(r.downtime_mins) > rules.max_downtime_critical_mins)
                                  ? 'text-rose-700 font-semibold'
                                  : m.records.some(r => safeFiniteNumber(r.downtime_mins) > rules.max_downtime_warning_mins)
                                    ? 'text-amber-700 font-medium'
                                    : 'text-slate-600'
                              }
                            >
                              {m.total_downtime} m
                            </span>
                          </td>
                          <td className="py-3 px-4 align-top min-w-[230px]">
                            <div className="space-y-1">
                              {status === 'Critical' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold text-[11px]">
                                  <AlertTriangle className="w-3 h-3" />
                                  <span>Critical</span>
                                </span>
                              ) : status === 'Warning' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-semibold text-[11px]">
                                  <AlertTriangle className="w-3 h-3" />
                                  <span>Warning</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium text-[11px]">
                                  <CheckCircle className="w-3 h-3" />
                                  <span>Nominal</span>
                                </span>
                              )}

                              {m.evaluation.reasons.length > 0 ? (
                                <ul className="space-y-0.5 text-[11px] text-slate-600 leading-snug">
                                  {m.evaluation.reasons.slice(0, 2).map((reason, idx) => (
                                    <li key={idx} className="truncate max-w-[300px]" title={reason}>
                                      • {reason}
                                    </li>
                                  ))}
                                  {m.evaluation.reasons.length > 2 && (
                                    <li
                                      className="text-[10px] font-mono text-slate-500"
                                      title={m.evaluation.reasons.slice(2).join(' | ')}
                                    >
                                      +{m.evaluation.reasons.length - 2} additional rule trigger(s)
                                    </li>
                                  )}
                                </ul>
                              ) : (
                                <div className="text-[11px] text-slate-500">
                                  All stage, achievement &amp; downtime thresholds met
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 5B. Explore Further Analysis Navigation Section           */}
          {/* ========================================================= */}
          <section
            aria-labelledby="explore-further-analysis-heading"
            className="eb-section-card p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3
                  id="explore-further-analysis-heading"
                  className="text-base font-bold text-slate-900"
                >
                  Explore Further Analysis
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Continue from KPI results to configure performance thresholds or review detected production exceptions.
                </p>
              </div>
              <div className="text-[11px] font-mono text-slate-500 flex items-center gap-1.5 shrink-0">
                <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold border border-blue-100">
                  1. KPI Analysis
                </span>
                <ArrowRight className="w-3 h-3 text-slate-400" />
                <span>2. Thresholds</span>
                <ArrowRight className="w-3 h-3 text-slate-400" />
                <span>3. Exceptions</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                {
                  tab: 'rules' as const,
                  title: 'Explore Threshold Configuration',
                  description: 'Configure performance limits and operational thresholds.',
                  cta: 'Go to Threshold Configuration',
                  Icon: SlidersHorizontal
                },
                {
                  tab: 'exceptions' as const,
                  title: 'Explore Exception Detection',
                  description: 'Review production exceptions identified against configured thresholds.',
                  cta: 'Go to Exception Detection',
                  Icon: AlertTriangle
                }
              ].map(({ tab, title, description, cta, Icon }) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => onNavigateTab?.(tab)}
                  className="bg-white rounded-xl p-5 border border-slate-200 shadow-2xs hover:border-blue-300 hover:bg-blue-50/30 hover:shadow-sm transition-all text-left cursor-pointer group flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                        {title}
                      </h4>
                      <p className="text-xs text-slate-600 leading-relaxed mt-1">
                        {description}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-blue-600 group-hover:text-blue-700">
                    <span>{cta}</span>
                    <ArrowRight className="w-4 h-4 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* ========================================================= */}
          {/* 6. Collapsible KPI Calculation Details */}
          {/* ========================================================= */}
          <section className="eb-section-card">
            <button
              type="button"
              onClick={() => setIsFormulaDetailsOpen(prev => !prev)}
              className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Info className="w-4 h-4 text-blue-600" />
                <span>KPI Calculation Details, Formulas &amp; Active Scope</span>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                <span>
                  {filteredSummary.matchedLogsCount} matched / {batchScopeStats.validatedRecords} eligible
                </span>
                {isFormulaDetailsOpen ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </div>
            </button>

            {isFormulaDetailsOpen && (
              <div className="px-5 pb-5 pt-2 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="space-y-2">
                  <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px]">
                    Aggregated Ratio-of-Sums Formulas
                  </h4>
                  <ul className="space-y-1.5 font-mono text-[11px] text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <li>Target Achievement (%) = (Sum Output / Sum Target) × 100</li>
                    <li>Net Fiber Wastage (kg) = Sum Input − Sum Output</li>
                    <li>Fiber Wastage (%) = (Net Fiber Wastage / Sum Input) × 100</li>
                    <li>Spinning Yield (%) = (Sum Output / Sum Input) × 100</li>
                    <li>Total Downtime (mins) = Sum of eligible downtime_mins</li>
                  </ul>
                  <p className="text-[11px] text-slate-500">
                    All KPIs compute ratios from aggregated sums (never simple averages of row percentages) and guard against zero denominators, NaN, and Infinity.
                  </p>
                </div>

                <div className="space-y-2">
                  <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px]">
                    Scope, Eligibility &amp; Status Thresholds
                  </h4>
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1.5 text-[11px] text-slate-600">
                    <div>
                      <strong className="text-slate-800">Selected Batch Scope:</strong>{' '}
                      <span className="font-mono">{batchScopeStats.batchId}</span> ({batchScopeStats.validatedRecords} eligible, {batchScopeStats.errorRecords} quarantined excluded)
                    </div>
                    <div>
                      <strong className="text-slate-800">Active Filter Criteria:</strong>{' '}
                      {selectedStages.size} stages · {selectedShifts.size} shifts · {selectedMachines.size} valid machines · Date: {selectedDate}
                    </div>
                    <div>
                      <strong className="text-slate-800">Achievement Thresholds:</strong>{' '}
                      Nominal &ge; {rules.min_target_achievement_warning}%, Warning &lt; {rules.min_target_achievement_warning}%, Critical &lt; {rules.min_target_achievement_critical}%
                    </div>
                    <div>
                      <strong className="text-slate-800">Downtime Thresholds:</strong>{' '}
                      Warning &gt; {rules.max_downtime_warning_mins}m/shift, Critical &gt; {rules.max_downtime_critical_mins}m/shift (evaluated independently alongside stage wastage limits)
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
