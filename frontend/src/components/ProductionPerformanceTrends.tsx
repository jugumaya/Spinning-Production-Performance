/**
 * Unified Chart.js visualization panel plotting daily/weekly/monthly production output vs.
 * target trends alongside machine benchmarking and client-side XLSX/PDF/CSV exports.
 */
// React hooks for memoized datasets, DOM section refs, and dropdown/filter state
import React, { useEffect, useMemo, useRef, useState } from 'react';
// Client-side PDF document and table generators
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
// Client-side Excel workbook builder
import * as XLSX from 'xlsx';
// Chart.js controllers, scales, elements, and TypeScript types
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Title,
  Tooltip,
  type ChartData,
  type ChartOptions,
  type Plugin
} from 'chart.js';
// React Chart.js wrapper components
import { Bar, Chart } from 'react-chartjs-2';
// Lucide icons for chart toolbars, export menu, and metric checkboxes
import {
  BarChart3,
  Calendar,
  Check,
  ChevronDown,
  Cog,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  TrendingUp
} from 'lucide-react';
// Shared exception and production log TypeScript models
import type {
  PerformanceException,
  ProductionRecord
} from '../types/index.ts';
// Canonical stage list, default machine roster, and shift label formatter
import { DEFAULT_STAGE_MACHINES, SPINNING_STAGES, formatShiftLabel } from '../utils/spinningConstants.ts';
// Shared date range filter control and preset defaults
import { DateRangeFilter, DATE_RANGE_DEFAULT, type DateRangeValue } from './DateRangeFilter.tsx';
// Reusable multi-select spinning stage dropdown
import { MultiSelectStageFilter } from './MultiSelectStageFilter.tsx';
// KPI formulas and validated-record/machine eligibility predicates
import {
  calculateNetWastageKg,
  calculateTargetAchievementPct,
  calculateWastagePct,
  isEligibleProductionRecord,
  isInvalidMachineId
} from '../utils/engine.ts';
// ISO date/shift canonicalization helpers for consistent grouping
import {
  normalizeDateISO,
  normalizeShiftName,
  type CanonicalShiftName
} from '../utils/machineComparison.ts';
import { downloadTextFile, escapeCsvCell, sanitizeSpreadsheetValue } from '../utils/download.ts'; // Shared Blob download & CSV/XLSX cell sanitizer

// Register all Chart.js line and bar primitives needed by both charts
ChartJS.register(
  LineController,
  BarController,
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

// Props accepted by the unified ProductionPerformanceTrends dual-chart panel
export interface ProductionPerformanceTrendsProps {
  records?: ProductionRecord[]; // Active dataset production records
  exceptions?: PerformanceException[]; // Optional exceptions context
  dateRange: DateRangeValue; // Shared date range filter object
  fromDate: string; // Resolved inclusive YYYY-MM-DD start bound
  toDate: string; // Resolved inclusive YYYY-MM-DD end bound
  granularity: Granularity; // Active time-bucketing interval
  selectedStages?: Set<string>; // Controlled multi-select stage set
  onSelectedStagesChange?: (next: Set<string>) => void; // Controlled stage setter
  onDateRangeChange: (range: DateRangeValue) => void; // Updates shared date filter
  onGranularityChange: (granularity: Granularity) => void; // Updates time bucket resolution
  onRefreshData?: () => void; // Optional manual reload callback
  isRefreshing?: boolean; // Spinner indicator while reloading
}

// Time-series bucket granularity
export type Granularity = 'daily' | 'weekly' | 'monthly' | 'yearly';
// Shift filter options ('ALL' or canonical Shift A / B / C)
type ShiftFilter = 'ALL' | CanonicalShiftName;

// Visibility flags toggling individual metric lines on the trend chart
interface SeriesVisibility {
  actual: boolean;
  target: boolean;
  efficiency: boolean;
  wastageRate: boolean;
}

// Default visibility with all four trend series enabled
const DEFAULT_VISIBILITY: SeriesVisibility = {
  actual: true,
  target: true,
  efficiency: true,
  wastageRate: true
};

// Short month names used for compact axis tick and ISO week labels
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Formats YYYY-MM-DD as a compact `Mon DD` chart axis tick label. */
const formatDateShort = (iso: string): string => {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return iso;
  const [, m, d] = parts;
  return `${MONTH_SHORT[m - 1] || ''} ${String(d).padStart(2, '0')}`;
};

/** Computes the ISO week key and Monday–Sunday date span label for weekly chart grouping. */
const getISOWeekKeyAndLabel = (iso: string): { key: string; label: string } => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const isoYear = dt.getUTCFullYear();

  const src = new Date(Date.UTC(y, m - 1, d));
  const srcDay = src.getUTCDay() || 7;
  const mon = new Date(src);
  mon.setUTCDate(src.getUTCDate() - (srcDay - 1));
  const sun = new Date(mon);
  sun.setUTCDate(mon.getUTCDate() + 6);
  const monStr = `${String(mon.getUTCDate()).padStart(2, '0')} ${MONTH_SHORT[mon.getUTCMonth()]}`;
  const sunStr = `${String(sun.getUTCDate()).padStart(2, '0')} ${MONTH_SHORT[sun.getUTCMonth()]}`;

  const key = `${isoYear}-W${String(weekNo).padStart(2, '0')}`;
  return { key, label: `W${String(weekNo).padStart(2, '0')} (${monStr}–${sunStr})` };
};

/** Maps a YYYY-MM-DD log date into its daily, weekly, monthly, or yearly aggregation bucket. */
const getBucketKeyAndLabel = (iso: string, granularity: Granularity): { key: string; label: string } => {
  if (granularity === 'daily') {
    return { key: iso, label: formatDateShort(iso) };
  }
  if (granularity === 'weekly') {
    return getISOWeekKeyAndLabel(iso);
  }
  if (granularity === 'monthly') {
    const [y, m] = iso.split('-').map(Number);
    return {
      key: `${y}-${String(m).padStart(2, '0')}`,
      label: `${MONTH_SHORT[(m || 1) - 1] || ''} ${y}`
    };
  }
  const y = iso.slice(0, 4);
  return { key: y, label: y };
};

const PRESET_BADGE_LABELS: Record<DateRangeValue['preset'], string> = {
  all: 'All Dates',
  daily: 'Daily (Today)',
  weekly: 'This Week',
  monthly: 'This Month',
  last7: 'Last 7 Days',
  last14: 'Last 14 Days',
  last30: 'Last 30 Days',
  custom: 'Custom Range'
};

/** Local inline Chart.js plugin to render value labels at the right tip of horizontal grouped bars. */
const horizontalBarValueLabelsPlugin: Plugin<'bar'> = {
  id: 'horizontalBarValueLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    ctx.save();
    ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    chart.data.datasets.forEach((dataset, datasetIndex) => {
      const meta = chart.getDatasetMeta(datasetIndex);
      if (meta.hidden) return;
      ctx.fillStyle = datasetIndex === 0 ? '#1e293b' : '#475569';
      meta.data.forEach((element: any, index: number) => {
        const rawVal = dataset.data[index];
        if (rawVal === null || rawVal === undefined || Number.isNaN(Number(rawVal))) return;
        const labelText = Math.round(Number(rawVal)).toLocaleString();
        const xPos = element.x + 6;
        const yPos = element.y;
        ctx.fillText(labelText, xPos, yPos);
      });
    });

    ctx.restore();
  }
};

/**
 * Dual-chart container rendering a time-series production/efficiency trend line chart
 * paired with a horizontal Actual-vs-Target machine comparison bar chart under shared filters.
 */
export const ProductionPerformanceTrends: React.FC<ProductionPerformanceTrendsProps> = ({
  records = [],
  dateRange,
  fromDate,
  toDate,
  granularity,
  selectedStages: controlledSelectedStages,
  onSelectedStagesChange,
  onDateRangeChange,
  onGranularityChange,
  onRefreshData,
  isRefreshing = false
}) => {
  // Restrict dataset to validated/clean logs associated with valid machine IDs
  const eligibleRecords = useMemo(() => {
    return records.filter(r => isEligibleProductionRecord(r) && !isInvalidMachineId(r.machine_id));
  }, [records]);

  // Canonical spinning stages extended with any additional stages present in uploaded logs
  const allStageNames = useMemo(() => {
    const ordered: string[] = [...SPINNING_STAGES];
    eligibleRecords.forEach(r => {
      const s = (r.stage_name || '').trim();
      if (s && !ordered.includes(s)) ordered.push(s);
    });
    return ordered;
  }, [eligibleRecords]);

  // Internal fallback stage selection when component is used uncontrolled
  const [localSelectedStages, setLocalSelectedStages] = useState<Set<string>>(() => new Set(SPINNING_STAGES));
  const effectiveSelectedStages = controlledSelectedStages ?? localSelectedStages;
  // Delegates stage selection changes to parent callback if controlled, else updates local state
  const handleStageFilterChange = (next: Set<string>) => {
    if (onSelectedStagesChange) {
      onSelectedStagesChange(next);
    } else {
      setLocalSelectedStages(next);
    }
  };

  // Shift filter and trend metric line-visibility checkboxes
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>('ALL');
  const [visibility, setVisibility] = useState<SeriesVisibility>(DEFAULT_VISIBILITY);

  // Machine View & Machine Series Visibility state
  const [machineViewMode, setMachineViewMode] = useState<string>('ALL');
  const [hiddenMachines, setHiddenMachines] = useState<Record<string, boolean>>({});
  const [showMachineFilterChips, setShowMachineFilterChips] = useState(false);

  // Export popover state and DOM section refs for smooth jump-scrolling
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const trendSectionRef = useRef<HTMLDivElement>(null);
  const machineSectionRef = useRef<HTMLDivElement>(null);

  // Close the Export format menu when clicking anywhere outside its trigger/popover
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  /** Restores all shared date, granularity, stage, shift, series, and machine filters to defaults. */
  const handleResetSelection = () => {
    onDateRangeChange(DATE_RANGE_DEFAULT);
    onGranularityChange('daily');
    handleStageFilterChange(new Set(allStageNames));
    setShiftFilter('ALL');
    setVisibility(DEFAULT_VISIBILITY);
    setMachineViewMode('ALL');
    setHiddenMachines({});
  };

  // Filter records by shared date range first, then selected stages, then shift
  const dateScopedRecords = useMemo(() => {
    return eligibleRecords.filter(r => {
      const iso = normalizeDateISO(r.log_date);
      if (!iso) return false;
      if (fromDate && iso < fromDate) return false;
      if (toDate && iso > toDate) return false;
      return true;
    });
  }, [eligibleRecords, fromDate, toDate]);

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    allStageNames.forEach(s => {
      counts[s] = 0;
    });
    dateScopedRecords.forEach(r => {
      const s = (r.stage_name || '').trim();
      if (s) counts[s] = (counts[s] || 0) + 1;
    });
    return counts;
  }, [dateScopedRecords, allStageNames]);

  const stageScopedRecords = useMemo(() => {
    return dateScopedRecords.filter(r => effectiveSelectedStages.has((r.stage_name || '').trim()));
  }, [dateScopedRecords, effectiveSelectedStages]);

  const shiftScopedRecords = useMemo(() => {
    if (shiftFilter === 'ALL') return stageScopedRecords;
    return stageScopedRecords.filter(r => normalizeShiftName(r.shift_name) === shiftFilter);
  }, [stageScopedRecords, shiftFilter]);

  // Unique available machines list from date/stage/shift filtered records + canonical stage machines when dataset exists
  const availableMachinesList = useMemo(() => {
    const set = new Set<string>();
    shiftScopedRecords.forEach(r => {
      const mId = (r.machine_id || '').trim();
      if (mId && !isInvalidMachineId(mId)) set.add(mId);
    });
    if (records.length > 0) {
      effectiveSelectedStages.forEach(stageName => {
        const canonical = DEFAULT_STAGE_MACHINES[stageName as keyof typeof DEFAULT_STAGE_MACHINES];
        if (Array.isArray(canonical)) {
          canonical.forEach(mId => set.add(mId));
        }
      });
    }
    return Array.from(set).sort();
  }, [shiftScopedRecords, records.length, effectiveSelectedStages]);

  // Active machines after Machine View dropdown & Select All / Hide All toggles
  const activeMachinesList = useMemo(() => {
    const scoped =
      machineViewMode === 'ALL'
        ? availableMachinesList
        : availableMachinesList.filter(m => m === machineViewMode);
    return scoped.filter(m => !hiddenMachines[m]);
  }, [availableMachinesList, machineViewMode, hiddenMachines]);

  const activeMachinesSet = useMemo(() => new Set(activeMachinesList), [activeMachinesList]);

  const filteredRecords = useMemo(() => {
    return shiftScopedRecords.filter(r => activeMachinesSet.has((r.machine_id || '').trim()));
  }, [shiftScopedRecords, activeMachinesSet]);

  // Timeline buckets for Top Section (Production Performance Trend)
  const timelineBuckets = useMemo(() => {
    const bucketMap = new Map<
      string,
      {
        key: string;
        label: string;
        output: number;
        target: number;
        input: number;
        logs: number;
        machineOutputs: Record<string, number>;
      }
    >();

    filteredRecords.forEach(r => {
      const iso = normalizeDateISO(r.log_date);
      if (!iso) return;
      const { key, label } = getBucketKeyAndLabel(iso, granularity);
      let b = bucketMap.get(key);
      if (!b) {
        b = { key, label, output: 0, target: 0, input: 0, logs: 0, machineOutputs: {} };
        bucketMap.set(key, b);
      }
      const out = Number(r.output_qty_kg || 0);
      const tgt = Number(r.target_qty_kg || 0);
      const inp = Number(r.input_qty_kg || 0);
      const mId = (r.machine_id || 'UNKNOWN').trim();

      b.output += out;
      b.target += tgt;
      b.input += inp;
      b.logs += 1;

      if (mId && !isInvalidMachineId(mId)) {
        b.machineOutputs[mId] = (b.machineOutputs[mId] || 0) + out;
      }
    });

    return Array.from(bucketMap.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .map(b => {
        const outputKg = Math.round(b.output);
        const targetKg = Math.round(b.target);
        const inputKg = Math.round(b.input);
        const netWastage = calculateNetWastageKg(b.input, b.output);

        const roundedMachineOutputs: Record<string, number> = {};
        Object.entries(b.machineOutputs).forEach(([mId, val]) => {
          roundedMachineOutputs[mId] = Math.round(val);
        });

        return {
          key: b.key,
          label: b.label,
          outputKg,
          targetKg,
          inputKg,
          wastageKg: Math.round(netWastage),
          logs: b.logs,
          efficiencyPct: calculateTargetAchievementPct(b.output, b.target),
          wastageRatePct: calculateWastagePct(netWastage, b.input),
          machineOutputs: roundedMachineOutputs
        };
      });
  }, [filteredRecords, granularity]);

  // Machine-Wise Comparison Aggregation for Bottom Section (Actual vs Target horizontal grouped bars)
  const machineComparisonRows = useMemo(() => {
    const map = new Map<
      string,
      {
        machineId: string;
        stageName: string;
        outputSum: number;
        targetSum: number;
        inputSum: number;
        logs: number;
      }
    >();

    filteredRecords.forEach(r => {
      const mId = (r.machine_id || '').trim();
      if (!mId || isInvalidMachineId(mId)) return;
      let entry = map.get(mId);
      if (!entry) {
        entry = {
          machineId: mId,
          stageName: (r.stage_name || '').trim() || 'Unknown Stage',
          outputSum: 0,
          targetSum: 0,
          inputSum: 0,
          logs: 0
        };
        map.set(mId, entry);
      }
      entry.outputSum += Number(r.output_qty_kg || 0);
      entry.targetSum += Number(r.target_qty_kg || 0);
      entry.inputSum += Number(r.input_qty_kg || 0);
      entry.logs += 1;
    });

    return Array.from(map.values())
      .sort((a, b) => a.machineId.localeCompare(b.machineId))
      .map(item => {
        const actual = Number(item.outputSum.toFixed(2));
        const target = Number(item.targetSum.toFixed(2));
        return {
          machineId: item.machineId,
          stageName: item.stageName,
          actual,
          target,
          difference: Number((actual - target).toFixed(2)),
          achievementPct: calculateTargetAchievementPct(actual, target),
          logs: item.logs
        };
      });
  }, [filteredRecords]);

  // Shared KPI totals across the current filter scope
  const scopeTotals = useMemo(() => {
    const out = filteredRecords.reduce((s, r) => s + Number(r.output_qty_kg || 0), 0);
    const tgt = filteredRecords.reduce((s, r) => s + Number(r.target_qty_kg || 0), 0);
    const inp = filteredRecords.reduce((s, r) => s + Number(r.input_qty_kg || 0), 0);
    const wst = calculateNetWastageKg(inp, out);
    return {
      logs: filteredRecords.length,
      outputKg: Math.round(out),
      targetKg: Math.round(tgt),
      inputKg: Math.round(inp),
      wastageKg: Math.round(wst),
      efficiencyPct: calculateTargetAchievementPct(out, tgt),
      wastageRatePct: calculateWastagePct(wst, inp)
    };
  }, [filteredRecords]);

  // TOP SECTION: Production Performance Trend Line Chart Data
  const trendChartData = useMemo<ChartData<'line'>>(() => {
    const labels = timelineBuckets.map(b => b.label);
    const datasets: any[] = [];

    if (visibility.actual) {
      datasets.push({
        type: 'line' as const,
        label: 'Actual Production (kg)',
        data: timelineBuckets.map(b => b.outputKg),
        borderColor: '#2563eb',
        backgroundColor: 'rgba(37, 99, 235, 0.08)',
        borderWidth: 2.5,
        fill: true,
        pointStyle: 'circle',
        pointRadius: 4,
        pointHoverRadius: 6,
        pointBackgroundColor: '#2563eb',
        pointBorderColor: '#ffffff',
        pointBorderWidth: 1.5,
        tension: 0.2,
        yAxisID: 'y',
        order: 1
      });
    }

    if (visibility.target) {
      datasets.push({
        type: 'line' as const,
        label: 'Target Production (kg)',
        data: timelineBuckets.map(b => b.targetKg),
        borderColor: '#94a3b8',
        backgroundColor: 'transparent',
        borderWidth: 2,
        borderDash: [4, 4],
        pointStyle: 'circle',
        pointRadius: 3.5,
        pointHoverRadius: 5,
        pointBackgroundColor: '#ffffff',
        pointBorderColor: '#94a3b8',
        pointBorderWidth: 2,
        tension: 0.2,
        yAxisID: 'y',
        order: 2
      });
    }

    if (visibility.efficiency) {
      datasets.push({
        type: 'line' as const,
        label: 'Production Efficiency (%)',
        data: timelineBuckets.map(b => b.efficiencyPct),
        borderColor: '#16a34a',
        backgroundColor: 'transparent',
        borderWidth: 2.5,
        pointStyle: 'triangle',
        pointRadius: 4.5,
        pointHoverRadius: 6,
        pointBackgroundColor: '#16a34a',
        pointBorderColor: '#16a34a',
        tension: 0.2,
        yAxisID: 'y1',
        order: 3
      });
    }

    if (visibility.wastageRate) {
      datasets.push({
        type: 'line' as const,
        label: 'Waste Rate (%)',
        data: timelineBuckets.map(b => b.wastageRatePct),
        borderColor: '#f97316',
        backgroundColor: 'transparent',
        borderWidth: 2,
        pointStyle: 'rectRot',
        pointRadius: 4,
        pointHoverRadius: 6,
        pointBackgroundColor: '#f97316',
        pointBorderColor: '#f97316',
        tension: 0.2,
        yAxisID: 'y1',
        order: 4
      });
    }

    return { labels, datasets };
  }, [timelineBuckets, visibility]);

  const trendChartOptions = useMemo<ChartOptions<'line'>>(() => {
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.96)',
          titleColor: '#f8fafc',
          bodyColor: '#e2e8f0',
          padding: 12,
          cornerRadius: 8,
          usePointStyle: true,
          titleFont: { family: 'Plus Jakarta Sans', size: 12, weight: 700 },
          bodyFont: { family: 'JetBrains Mono', size: 11 },
          callbacks: {
            title: (items) => {
              if (!items.length) return '';
              const b = timelineBuckets[items[0].dataIndex];
              return b ? `${b.label} (${b.logs} logs)` : items[0].label;
            },
            label: (ctx) => {
              const val = ctx.parsed.y;
              if (val === null || val === undefined) return '';
              const isPct = ctx.dataset.yAxisID === 'y1';
              return isPct
                ? ` ${ctx.dataset.label}: ${Number(val).toFixed(2)}%`
                : ` ${ctx.dataset.label}: ${Math.round(Number(val)).toLocaleString()} kg`;
            }
          }
        }
      },
      scales: {
        y: {
          type: 'linear',
          display: true,
          position: 'left',
          beginAtZero: true,
          title: {
            display: true,
            text: 'Production (kg)',
            color: '#334155',
            font: { size: 11, weight: 'bold' }
          },
          ticks: {
            color: '#475569',
            font: { family: 'JetBrains Mono', size: 10 },
            callback: (val: any) => Number(val).toLocaleString()
          },
          grid: { color: '#e2e8f0' }
        },
        y1: {
          type: 'linear',
          display: true,
          position: 'right',
          min: 0,
          suggestedMax: 100,
          title: {
            display: true,
            text: 'Percentage (%)',
            color: '#334155',
            font: { size: 11, weight: 'bold' }
          },
          ticks: {
            color: '#475569',
            font: { family: 'JetBrains Mono', size: 10 },
            callback: (val: any) => `${val}%`
          },
          grid: { drawOnChartArea: false }
        },
        x: {
          ticks: {
            color: '#334155',
            font: { family: 'JetBrains Mono', size: 10, weight: 600 }
          },
          grid: { color: '#f1f5f9' }
        }
      }
    };
  }, [timelineBuckets]);

  // BOTTOM SECTION: Machine-Wise Comparison Horizontal Grouped Bar Chart (preserving existing MachineComparisonSection style)
  const machineComparisonData = useMemo<ChartData<'bar'>>(() => {
    return {
      labels: machineComparisonRows.map(m => `Machine ${m.machineId}`),
      datasets: [
        {
          label: 'Actual Production (kg)',
          data: machineComparisonRows.map(m => m.actual),
          backgroundColor: '#2563eb',
          borderRadius: 4,
          barPercentage: 0.82,
          categoryPercentage: 0.72
        },
        {
          label: 'Target Production (kg)',
          data: machineComparisonRows.map(m => m.target),
          backgroundColor: '#94a3b8',
          borderRadius: 4,
          barPercentage: 0.82,
          categoryPercentage: 0.72
        }
      ]
    };
  }, [machineComparisonRows]);

  const machineComparisonOptions = useMemo<ChartOptions<'bar'>>(() => {
    return {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      layout: {
        padding: { right: 64, left: 4, top: 2, bottom: 2 }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.96)',
          titleColor: '#f8fafc',
          bodyColor: '#e2e8f0',
          padding: 10,
          cornerRadius: 8,
          titleFont: { family: 'Plus Jakarta Sans', size: 12, weight: 700 },
          bodyFont: { family: 'JetBrains Mono', size: 11 },
          callbacks: {
            title: (items) => {
              if (!items.length) return '';
              const row = machineComparisonRows[items[0].dataIndex];
              return row ? `Machine ${row.machineId} · ${row.stageName}` : items[0].label;
            },
            label: (ctx) => {
              const val = ctx.raw;
              return val === null || val === undefined
                ? ` ${ctx.dataset.label}: No Data Available`
                : ` ${ctx.dataset.label}: ${Number(val).toLocaleString()} kg`;
            },
            afterBody: (items) => {
              if (!items.length) return [];
              const row = machineComparisonRows[items[0].dataIndex];
              if (!row) return [];
              const diffPrefix = row.difference >= 0 ? '+' : '';
              return [
                ` Variance: ${diffPrefix}${row.difference.toLocaleString()} kg`,
                ` Target Achievement: ${row.achievementPct !== null ? `${row.achievementPct}%` : 'N/A'}`
              ];
            }
          }
        }
      },
      scales: {
        x: {
          beginAtZero: true,
          title: {
            display: true,
            text: 'Production (kg)',
            color: '#334155',
            font: { size: 11, weight: 'bold' }
          },
          grid: { color: '#f1f5f9' },
          ticks: {
            color: '#64748b',
            font: { family: 'JetBrains Mono', size: 10 },
            callback: (val: any) => Number(val).toLocaleString()
          }
        },
        y: {
          grid: { display: false },
          ticks: {
            color: '#1e293b',
            font: { family: 'Plus Jakarta Sans', size: 11, weight: 600 }
          }
        }
      }
    };
  }, [machineComparisonRows]);

  // Dynamic pixel height so horizontal bars remain spaced cleanly for any number of machines
  const machineChartHeight = useMemo(
    () => Math.max(210, machineComparisonRows.length * 34 + 56),
    [machineComparisonRows.length]
  );

  // Concise label summarizing how many spinning stages are selected
  const stageSummaryText = useMemo(() => {
    const ordered = allStageNames.filter(s => effectiveSelectedStages.has(s));
    if (ordered.length === 0) return 'No Stage Selected';
    if (ordered.length === allStageNames.length) return `All Stages (${allStageNames.length})`;
    if (ordered.length <= 2) return ordered.join(' + ');
    return `${ordered.length} Stages`;
  }, [allStageNames, effectiveSelectedStages]);

  // Combined badge label showing active stage scope, date bounds, and granularity above the chart
  const activeScopeBadgeText = useMemo(() => {
    const rangeLabel =
      fromDate && toDate
        ? `${fromDate} → ${toDate}`
        : fromDate
          ? `From ${fromDate}`
          : toDate
            ? `Up to ${toDate}`
            : PRESET_BADGE_LABELS[dateRange.preset];
    const granLabel = granularity.charAt(0).toUpperCase() + granularity.slice(1);
    return `${stageSummaryText} · ${rangeLabel} · ${granLabel}`;
  }, [stageSummaryText, fromDate, toDate, dateRange.preset, granularity]);

  // Export handlers supporting Excel (.xlsx), PDF (.pdf), and CSV (.csv) with trend & machine comparison data
  /** Builds a multi-sheet Excel (.xlsx) workbook with Summary, Trend, and Machine sheets. */
  const handleExportExcel = () => {
    try {
      const wb = XLSX.utils.book_new();
      const shiftDisplay = shiftFilter === 'ALL' ? 'All Shifts' : formatShiftLabel(shiftFilter);
      const stagesDisplay = allStageNames.filter(s => effectiveSelectedStages.has(s)).join(', ') || 'None';
      const summaryRows = [
        { Parameter: 'Production Stages', Value: sanitizeSpreadsheetValue(stagesDisplay) },
        { Parameter: 'Date Range', Value: sanitizeSpreadsheetValue(`${fromDate || 'All'} to ${toDate || 'All'}`) },
        { Parameter: 'Shift Filter', Value: sanitizeSpreadsheetValue(shiftDisplay) },
        { Parameter: 'Granularity', Value: granularity },
        { Parameter: 'Total Logs', Value: scopeTotals.logs },
        { Parameter: 'Total Actual Production (kg)', Value: scopeTotals.outputKg },
        { Parameter: 'Total Target Production (kg)', Value: scopeTotals.targetKg },
        { Parameter: 'Production Efficiency (%)', Value: scopeTotals.efficiencyPct !== null ? `${scopeTotals.efficiencyPct}%` : 'N/A' },
        { Parameter: 'Net Wastage (kg)', Value: scopeTotals.wastageKg },
        { Parameter: 'Average Wastage Rate (%)', Value: scopeTotals.wastageRatePct !== null ? `${scopeTotals.wastageRatePct}%` : 'N/A' }
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Performance_Summary');

      const timelineRows = timelineBuckets.map(b => ({
        'Period': sanitizeSpreadsheetValue(b.label),
        'Actual Production (kg)': b.outputKg,
        'Target Production (kg)': b.targetKg,
        'Efficiency (%)': b.efficiencyPct ?? 'N/A',
        'Waste Rate (%)': b.wastageRatePct ?? 'N/A',
        'Net Wastage (kg)': b.wastageKg,
        'Logs': b.logs
      }));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(timelineRows.length > 0 ? timelineRows : [{ Notice: 'No Data Available' }]),
        'Performance_Trend'
      );

      const machineRows = machineComparisonRows.map(m => ({
        'Machine ID': sanitizeSpreadsheetValue(m.machineId),
        'Production Stage': sanitizeSpreadsheetValue(m.stageName),
        'Actual Production (kg)': m.actual,
        'Target Production (kg)': m.target,
        'Difference (kg)': m.difference,
        'Target Achievement (%)': m.achievementPct ?? 'N/A',
        'Logs': m.logs
      }));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(machineRows.length > 0 ? machineRows : [{ Notice: 'No Data Available' }]),
        'Machine_Comparison'
      );

      XLSX.writeFile(wb, `EuroBangla_Production_Unified_Graph_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (err: any) {
      console.error('Excel export error:', err);
    } finally {
      setExportMenuOpen(false);
    }
  };

  /** Generates a printable A4 PDF summary and machine benchmark table via jsPDF + AutoTable. */
  const handleExportPDF = () => {
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(37, 99, 235);
      doc.text('EUROBANGLA IT · SPINNING PRODUCTION PERFORMANCE MONITORING', 40, 42);

      doc.setFontSize(15);
      doc.setTextColor(30, 58, 138);
      doc.text('Production Performance Trend & Machine Comparison Report', 40, 64);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      const shiftDisplay = shiftFilter === 'ALL' ? 'All Shifts' : formatShiftLabel(shiftFilter);
      doc.text(`Stages: ${stageSummaryText} | Range: ${fromDate || 'All'} to ${toDate || 'All'} | Shift: ${shiftDisplay} | Granularity: ${granularity}`, 40, 78);

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(1);
      doc.line(40, 88, 555, 88);

      autoTable(doc, {
        startY: 96,
        head: [['Performance Indicator', 'Aggregated Metric Value']],
        body: [
          ['Total Production Logs', scopeTotals.logs.toLocaleString()],
          ['Total Actual Production', `${scopeTotals.outputKg.toLocaleString()} kg`],
          ['Total Target Production', `${scopeTotals.targetKg.toLocaleString()} kg`],
          ['Production Efficiency / Achievement', scopeTotals.efficiencyPct !== null ? `${scopeTotals.efficiencyPct}%` : 'N/A'],
          ['Net Fiber Wastage', `${scopeTotals.wastageKg.toLocaleString()} kg`],
          ['Average Waste Rate', scopeTotals.wastageRatePct !== null ? `${scopeTotals.wastageRatePct}%` : 'N/A'],
          ['Active Machines in View', activeMachinesList.length.toString()]
        ],
        theme: 'striped',
        headStyles: { fillColor: [15, 41, 74] },
        styles: { fontSize: 8.5, cellPadding: 6 }
      });

      if (machineComparisonRows.length > 0) {
        const finalY = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 18 : 280;
        autoTable(doc, {
          startY: finalY,
          head: [['Machine', 'Stage', 'Actual (kg)', 'Target (kg)', 'Achievement %']],
          body: machineComparisonRows.map(m => [
            m.machineId,
            m.stageName,
            m.actual.toLocaleString(),
            m.target.toLocaleString(),
            m.achievementPct !== null ? `${m.achievementPct}%` : 'N/A'
          ]),
          theme: 'striped',
          headStyles: { fillColor: [37, 99, 235] },
          styles: { fontSize: 8, cellPadding: 5 }
        });
      }

      doc.save(`EuroBangla_Production_Unified_Graph_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err: any) {
      console.error('PDF export error:', err);
    } finally {
      setExportMenuOpen(false);
    }
  };

  /** Exports the filtered trend buckets and machine variance rows into a flat CSV file. */
  const handleExportCSV = () => {
    const lines: string[] = [];
    const shiftDisplay = shiftFilter === 'ALL' ? 'All Shifts' : formatShiftLabel(shiftFilter);
    lines.push(`# Production Performance Trend & Machine Comparison (Stages: ${stageSummaryText} | Range: ${fromDate || 'All'} to ${toDate || 'All'} | Shift: ${shiftDisplay})`);
    lines.push('Period,Actual Output (kg),Target (kg),Efficiency (%),Waste Rate (%),Net Wastage (kg),Logs');
    timelineBuckets.forEach(b => {
      lines.push([escapeCsvCell(b.label), b.outputKg, b.targetKg, b.efficiencyPct ?? '', b.wastageRatePct ?? '', b.wastageKg, b.logs].join(','));
    });
    lines.push('');
    lines.push('Machine ID,Stage,Actual Production (kg),Target Production (kg),Difference (kg),Target Achievement (%)');
    machineComparisonRows.forEach(m => {
      lines.push([escapeCsvCell(m.machineId), escapeCsvCell(m.stageName), m.actual, m.target, m.difference, m.achievementPct ?? ''].join(','));
    });
    // Delegate Blob download and URL cleanup to shared utility
    downloadTextFile(lines.join('\n'), `unified-production-trends-${shiftFilter.toLowerCase()}.csv`, 'text/csv;charset=utf-8;');
    setExportMenuOpen(false);
  };

  const hasAnyVisibleMetric = Object.values(visibility).some(Boolean);
  const allMachinesHidden = availableMachinesList.length > 0 && activeMachinesList.length === 0;
  const effectiveHasTrendData = timelineBuckets.length > 0;
  const effectiveHasMachineData = machineComparisonRows.length > 0;

  return (
    <section
      aria-labelledby="production-performance-trends-heading"
      className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
    >
      {/* UNIFIED CARD HEADER */}
      <div className="bg-linear-to-r from-[#0f294a] via-[#13325b] to-[#1a3f73] px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5 text-sky-200" />
          </div>
          <div className="min-w-0">
            <h2
              id="production-performance-trends-heading"
              className="text-base sm:text-lg font-extrabold text-white tracking-tight truncate"
            >
              Production Performance Trend &amp; Machine Comparison Graph
            </h2>
            <p className="text-[11px] text-sky-100/80 mt-0.5 truncate">
              Unified production trend &amp; machine-wise Actual vs Target comparison sharing active date, shift &amp; machine filters.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto" ref={exportMenuRef}>
          {/* Quick Section Jump Pills */}
          <div className="hidden md:inline-flex items-center p-0.5 rounded-lg bg-white/10 border border-white/15">
            <button
              type="button"
              onClick={() => trendSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600/90 hover:bg-blue-500 text-white text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <TrendingUp className="w-3 h-3" />
              <span>Trend View</span>
            </button>
            <button
              type="button"
              onClick={() => machineSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-sky-100 hover:text-white hover:bg-white/10 text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <BarChart3 className="w-3 h-3" />
              <span>Machine Comparison</span>
            </button>
          </div>

          <div className="hidden xl:flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-[11px] font-mono tabular-nums text-sky-50">
            <span>{scopeTotals.logs} logs</span>
            <span className="text-white/30">|</span>
            <span>{scopeTotals.outputKg.toLocaleString()} kg</span>
            <span className="text-white/30">|</span>
            <span>{activeMachinesList.length} machines</span>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen(prev => !prev)}
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-xs border border-blue-400/30 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-80" />
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-56 rounded-xl bg-white border border-slate-200 shadow-lg py-1.5 z-40"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleExportExcel}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Export Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleExportPDF}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-rose-600" />
                  <span>Export PDF Report (.pdf)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleExportCSV}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-teal-600" />
                  <span>Export CSV (.csv)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SHARED FILTER TOOLBAR (Preserves existing DateRangeFilter default & logic) */}
      <div className="bg-slate-50/90 border-b border-slate-200/80 px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <DateRangeFilter value={dateRange} onChange={onDateRangeChange} />
          <MultiSelectStageFilter
            stages={allStageNames}
            selectedStages={effectiveSelectedStages}
            onChange={handleStageFilterChange}
            stageCounts={stageCounts}
            label="Production Stages"
            compact
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Granularity Selector */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide whitespace-nowrap">
              Granularity:
            </span>
            <div className="inline-flex items-center gap-0.5 bg-white p-0.5 rounded-lg border border-slate-200">
              {(
                [
                  { id: 'daily', label: 'Daily' },
                  { id: 'weekly', label: 'Weekly' },
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'yearly', label: 'Yearly' }
                ] as { id: Granularity; label: string }[]
              ).map(item => {
                const active = granularity === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onGranularityChange(item.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={handleResetSelection}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            <span>Reset Selection</span>
          </button>
        </div>
      </div>

      {/* COMPACT SHARED KPI STRIP */}
      <div className="bg-slate-50/50 border-b border-slate-200/80 px-4 sm:px-5 py-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="bg-white rounded-xl px-3.5 py-2.5 border border-slate-200/80 shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-500 truncate">Total Target Production</div>
            <div className="text-base sm:text-lg font-extrabold font-mono text-slate-900 tabular-nums mt-0.5">
              {scopeTotals.targetKg.toLocaleString()} <span className="text-xs font-normal text-slate-500">kg</span>
            </div>
            <div className="text-[10px] text-slate-400 font-mono">Scheduled target volume</div>
          </div>

          <div className="bg-white rounded-xl px-3.5 py-2.5 border border-slate-200/80 shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-500 truncate">Average Production Efficiency</div>
            <div className="text-base sm:text-lg font-extrabold font-mono text-emerald-700 tabular-nums mt-0.5">
              {scopeTotals.efficiencyPct !== null ? `${scopeTotals.efficiencyPct}%` : 'N/A'}
            </div>
            <div className="text-[10px] text-slate-400 font-mono">Overall efficiency index</div>
          </div>

          <div className="bg-white rounded-xl px-3.5 py-2.5 border border-slate-200/80 shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-500 truncate">Average Waste Rate (%)</div>
            <div className="text-base sm:text-lg font-extrabold font-mono text-orange-600 tabular-nums mt-0.5">
              {scopeTotals.wastageRatePct !== null ? `${scopeTotals.wastageRatePct}%` : 'N/A'}
            </div>
            <div className="text-[10px] text-slate-400 font-mono">
              Net Loss: {scopeTotals.wastageKg.toLocaleString()} kg
            </div>
          </div>
        </div>
      </div>

      {/* UNIFIED CARD BODY: TOP TREND + BOTTOM MACHINE COMPARISON + SHARED CONTROLS */}
      <div className="p-4 sm:p-5 space-y-4 bg-slate-50/40">
        {/* TOP SECTION: PRODUCTION PERFORMANCE TREND LINE CHART */}
        <div
          ref={trendSectionRef}
          className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 mb-3">
            <div className="flex items-center gap-2 shrink-0">
              <TrendingUp className="w-4 h-4 text-blue-600 shrink-0" />
              <h3 className="text-sm font-bold text-slate-900">Production Performance Trend</h3>
            </div>

            {/* Inline Chart Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-700">
              <span className={`inline-flex items-center gap-1.5 ${!visibility.actual ? 'opacity-40 line-through' : ''}`}>
                <span className="inline-flex items-center">
                  <span className="w-3 h-0.5 bg-blue-600 inline-block" />
                  <span className="w-2 h-2 rounded-full border-2 border-blue-600 bg-white -mx-1.5 inline-block" />
                  <span className="w-3 h-0.5 bg-blue-600 inline-block" />
                </span>
                <span>Actual Production (kg)</span>
              </span>

              <span className={`inline-flex items-center gap-1.5 ${!visibility.target ? 'opacity-40 line-through' : ''}`}>
                <span className="inline-flex items-center">
                  <span className="w-3 h-0.5 border-t-2 border-dashed border-slate-400 inline-block" />
                  <span className="w-2 h-2 rounded-full border-2 border-slate-400 bg-white -mx-1.5 inline-block" />
                  <span className="w-3 h-0.5 border-t-2 border-dashed border-slate-400 inline-block" />
                </span>
                <span>Target Production (kg)</span>
              </span>

              <span className={`inline-flex items-center gap-1.5 ${!visibility.efficiency ? 'opacity-40 line-through' : ''}`}>
                <span className="inline-flex items-center">
                  <span className="w-2.5 h-0.5 bg-emerald-600 inline-block" />
                  <span
                    className="w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-b-[7px] border-b-emerald-600 -mx-0.5 inline-block"
                  />
                  <span className="w-2.5 h-0.5 bg-emerald-600 inline-block" />
                </span>
                <span>Production Efficiency (%)</span>
              </span>

              <span className={`inline-flex items-center gap-1.5 ${!visibility.wastageRate ? 'opacity-40 line-through' : ''}`}>
                <span className="inline-flex items-center">
                  <span className="w-2.5 h-0.5 bg-orange-500 inline-block" />
                  <span className="w-2 h-2 bg-orange-500 rotate-45 -mx-0.5 inline-block" />
                  <span className="w-2.5 h-0.5 bg-orange-500 inline-block" />
                </span>
                <span>Waste Rate (%)</span>
              </span>
            </div>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-medium text-slate-600 font-mono shrink-0 self-start lg:self-auto">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <span>{activeScopeBadgeText}</span>
            </div>
          </div>

          <div className="h-[270px] sm:h-[310px] w-full relative">
            {allMachinesHidden ? (
              <div className="h-full w-full rounded-xl border border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center text-center p-6 gap-2">
                <SlidersHorizontal className="w-6 h-6 text-slate-400" />
                <p className="text-sm font-bold text-slate-700">All Machines Hidden</p>
                <p className="text-xs text-slate-500">
                  Select at least one machine in the Machines filter below to display the trend and comparison charts.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setMachineViewMode('ALL');
                    setHiddenMachines({});
                  }}
                  className="mt-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  Select All Machines
                </button>
              </div>
            ) : !hasAnyVisibleMetric ? (
              <div className="h-full w-full rounded-xl border border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center text-center p-6 gap-2">
                <SlidersHorizontal className="w-6 h-6 text-slate-400" />
                <p className="text-sm font-bold text-slate-700">All Trend Metrics Hidden</p>
                <p className="text-xs text-slate-500">
                  Enable at least one Production Metric below to render the trend line chart.
                </p>
                <button
                  type="button"
                  onClick={() => setVisibility(DEFAULT_VISIBILITY)}
                  className="mt-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  Show All Metrics
                </button>
              </div>
            ) : !effectiveHasTrendData ? (
              <div className="h-full w-full rounded-xl border border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center text-center p-6 gap-2">
                <Calendar className="w-6 h-6 text-slate-400" />
                <p className="text-sm font-bold text-slate-700">
                  {effectiveSelectedStages.size === 0
                    ? 'No Production Stages Selected'
                    : 'No Production Data Available for Selected Stage, Date & Shift'}
                </p>
                <p className="text-xs text-slate-500 max-w-md">
                  {effectiveSelectedStages.size === 0
                    ? 'Select one or more Production Stages from the stage filter above to display production trends.'
                    : `No validated ERP production logs exist for ${stageSummaryText} between ${fromDate || 'start'} and ${toDate || 'end'} (${shiftFilter === 'ALL' ? 'All Shifts' : formatShiftLabel(shiftFilter)}).`}
                </p>
                <button
                  type="button"
                  onClick={handleResetSelection}
                  className="mt-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <Chart
                type="line"
                data={trendChartData}
                options={trendChartOptions}
              />
            )}
          </div>
        </div>

        {/* BOTTOM SECTION: MACHINE-WISE COMPARISON HORIZONTAL GROUPED BAR CHART */}
        <div
          ref={machineSectionRef}
          className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
            <div className="flex items-center gap-2">
              <Cog className="w-4 h-4 text-blue-600 shrink-0" />
              <h3 className="text-sm font-bold text-slate-900">Machine-Wise Comparison</h3>
              <span className="text-[11px] font-mono text-slate-500">
                ({machineComparisonRows.length} {machineComparisonRows.length === 1 ? 'machine' : 'machines'})
              </span>
            </div>

            <div className="flex items-center gap-4 text-[11px] font-semibold text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-blue-600 inline-block" />
                <span>Actual Production</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-slate-400 inline-block" />
                <span>Target Production</span>
              </span>
            </div>
          </div>

          {allMachinesHidden ? (
            <div className="h-44 rounded-xl border border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center text-center p-6 gap-2">
              <p className="text-xs font-semibold text-slate-600">
                All machines are currently hidden. Use &ldquo;Select All&rdquo; below to compare Actual vs Target output.
              </p>
            </div>
          ) : !effectiveHasMachineData ? (
            <div className="h-44 rounded-xl border border-dashed border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-500">
              No validated production data in this date and shift range.
            </div>
          ) : (
            <div style={{ height: machineChartHeight }} className="w-full relative">
              <Bar
                data={machineComparisonData}
                options={machineComparisonOptions}
                plugins={[horizontalBarValueLabelsPlugin]}
              />
            </div>
          )}
        </div>

        {/* INTEGRATED SHARED CONTROLS FOOTER BAR */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          {/* 1. Production Metrics Checkboxes */}
          <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200/90 px-3.5 py-2.5 flex flex-col justify-center gap-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
              <BarChart3 className="w-3.5 h-3.5 text-slate-500" />
              <span>Production Metrics:</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { key: 'actual', label: 'Actual Production', accent: 'bg-blue-600 border-blue-600' },
                  { key: 'target', label: 'Target Production', accent: 'bg-slate-500 border-slate-500' },
                  { key: 'efficiency', label: 'Production Efficiency', accent: 'bg-emerald-600 border-emerald-600' },
                  { key: 'wastageRate', label: 'Waste Rate', accent: 'bg-orange-500 border-orange-500' }
                ] as { key: keyof SeriesVisibility; label: string; accent: string }[]
              ).map(item => {
                const checked = visibility[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setVisibility(prev => ({ ...prev, [item.key]: !prev[item.key] }))}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      checked
                        ? 'bg-white border-slate-300 text-slate-800 shadow-2xs hover:bg-slate-50'
                        : 'bg-slate-100 border-slate-200 text-slate-400'
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded-xs border flex items-center justify-center ${
                        checked ? `${item.accent} text-white` : 'bg-white border-slate-300'
                      }`}
                    >
                      {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Machines Controls (Select All / Hide All / Machine View) */}
          <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200/90 px-3.5 py-2.5 flex flex-col justify-center gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                <Cog className="w-3.5 h-3.5 text-blue-600" />
                <span>Machines:</span>
                <span className="font-mono text-[10px] text-slate-500">
                  ({activeMachinesList.length}/{availableMachinesList.length})
                </span>
              </div>
              {availableMachinesList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowMachineFilterChips(prev => !prev)}
                  className="text-[10px] font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  {showMachineFilterChips ? 'Close List' : 'Pick Units'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setMachineViewMode('ALL');
                  setHiddenMachines({});
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  machineViewMode === 'ALL' && Object.keys(hiddenMachines).length === 0
                    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => {
                  const allHidden: Record<string, boolean> = {};
                  availableMachinesList.forEach(m => {
                    allHidden[m] = true;
                  });
                  setHiddenMachines(allHidden);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  allMachinesHidden
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Hide All
              </button>
              <select
                aria-label="Machine View Filter"
                value={machineViewMode}
                onChange={(e) => {
                  const next = e.target.value;
                  setMachineViewMode(next);
                  if (next !== 'ALL') {
                    setHiddenMachines(prev => {
                      const updated = { ...prev };
                      delete updated[next];
                      return updated;
                    });
                  }
                }}
                className="flex-1 min-w-[96px] py-1 px-2 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
              >
                <option value="ALL">All ({availableMachinesList.length})</option>
                {availableMachinesList.map(mId => (
                  <option key={mId} value={mId}>Machine {mId}</option>
                ))}
              </select>
            </div>
          </div>

          {/* 3. Shift Selector + Refresh Data Action */}
          <div className="lg:col-span-3 flex flex-col sm:flex-row lg:flex-row gap-2.5 items-stretch">
            <div className="flex-1 bg-white rounded-xl border border-slate-200/90 px-3.5 py-2.5 flex flex-col justify-center gap-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                <Layers className="w-3.5 h-3.5 text-blue-600" />
                <span>Shift:</span>
              </div>
              <select
                aria-label="Shift Filter"
                value={shiftFilter}
                onChange={(e) => setShiftFilter(e.target.value as ShiftFilter)}
                className="w-full py-1 px-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
              >
                <option value="ALL">All Shifts</option>
                <option value="Shift A">Shift A (Morning Shift) · 06:00–14:00</option>
                <option value="Shift B">Shift B (Evening Shift) · 14:00–22:00</option>
                <option value="Shift C">Shift C (Night Shift) · 22:00–06:00</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                if (onRefreshData) {
                  onRefreshData();
                } else {
                  handleResetSelection();
                }
              }}
              disabled={isRefreshing}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Refresh Data</span>
            </button>
          </div>
        </div>

        {/* Optional Expandable Individual Machine Unit Chips */}
        {showMachineFilterChips && availableMachinesList.length > 0 && (
          <div className="bg-white rounded-xl border border-slate-200/90 px-4 py-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 font-mono mb-2">
              Toggle Individual Machines in View ({activeMachinesList.length} of {availableMachinesList.length} active):
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {availableMachinesList.map(mId => {
                const isVisible =
                  !hiddenMachines[mId] && (machineViewMode === 'ALL' || machineViewMode === mId);
                return (
                  <button
                    key={mId}
                    type="button"
                    onClick={() => {
                      if (machineViewMode !== 'ALL') {
                        setMachineViewMode('ALL');
                      }
                      setHiddenMachines(prev => ({ ...prev, [mId]: !prev[mId] }));
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono font-semibold transition-colors cursor-pointer ${
                      isVisible
                        ? 'bg-blue-50 border-blue-200 text-blue-800 hover:bg-blue-100/70'
                        : 'bg-slate-100 border-slate-200 text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${isVisible ? 'bg-blue-600' : 'bg-slate-300'}`}
                    />
                    <span>Machine {mId}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
