/**
 * Reports & Analytics Export hub rendering live backend previews across 5 operational report
 * tabs with CSV, multi-sheet Excel (.xlsx), PDF downloads, and browser Print support.
 */
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Printer,
  Download,
  FileSpreadsheet,
  FileText,
  CheckCircle2,
  Search,
  Filter,
  RotateCcw,
  BarChart3,
  PieChart,
  Wrench,
  AlertTriangle,
  CheckCircle
} from 'lucide-react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import {
  ConfigurableRules,
  ImportBatch,
  KPIAggregates,
  PerformanceException,
  ProductionRecord
} from '../types/index.ts';
import { DEFAULT_RULES, SPINNING_STAGES, formatShiftLabel } from '../utils/spinningConstants.ts';
import { apiFetch } from '../utils/api.ts';
import { DateRangeFilter, DATE_RANGE_DEFAULT, isInDateRange, useSharedDateRange } from './DateRangeFilter.tsx';
import { MultiSelectStageFilter } from './MultiSelectStageFilter.tsx';
import { downloadBlobFile } from '../utils/download.ts'; // Shared Blob download helper
import {
  calculateNetWastageKg,
  calculateSpinningYieldPct,
  calculateTargetAchievementPct,
  calculateWastagePct
} from '../utils/engine.ts';

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend
);

interface ReportsViewProps {
  aggregates: KPIAggregates;
  records: ProductionRecord[];
  exceptions: PerformanceException[];
  rules?: ConfigurableRules;
  activeBatchId?: string | null;
  importHistory?: ImportBatch[];
  initialReportTab?: ReportCategory;
  canExport?: boolean;
  onNavigateTab?: (tab: string) => void;
  onRefreshData?: () => Promise<void> | void;
}

export type ReportCategory = 'production' | 'kpi' | 'machine' | 'validation' | 'exceptions';

const REPORT_API_TYPES: Record<ReportCategory, string> = {
  production: 'production',
  kpi: 'target_vs_actual',
  machine: 'machine_performance',
  validation: 'validation',
  exceptions: 'exception_analytics',
};

export const REPORT_TAB_TITLES: Record<ReportCategory, string> = {
  production: 'Production Summary Report',
  kpi: 'KPI Performance Analysis',
  machine: 'Machine Performance Report',
  validation: 'Validation Summary Report',
  exceptions: 'Exception Summary Report',
};

interface ValidationSummaryPayload {
  total_records: number;
  valid_records: number;
  flagged_records: number;
  pass_rate_pct: number | null;
  manually_edited_count: number;
  unresolved_issues_count: number;
}

interface ValidationErrorBreakdownItem {
  code: string;
  field: string;
  severity: string;
  count: number;
  sample_message: string;
}

interface ExceptionSummaryPayload {
  total_exceptions: number;
  critical_count: number;
  warning_count: number;
  open_count: number;
  resolved_count: number;
}

interface ExceptionCategoryBreakdownItem {
  category: string;
  total: number;
  critical: number;
  warning: number;
  open: number;
  resolved: number;
}

interface ReportPreviewData {
  report_type?: string;
  title?: string;
  active_batch_id?: string | null;
  dataset_scope_mode?: string;
  dataset_filename?: string | null;
  aggregates?: Record<string, number>;
  records: ProductionRecord[];
  exceptions: PerformanceException[];
  stage_performance?: Array<Record<string, any>>;
  machine_performance?: Array<Record<string, any>>;
  shift_performance?: Array<Record<string, any>>;
  period_performance?: Array<Record<string, any>>;
  maintenance_incidents?: Array<Record<string, any>>;
  validation_summary?: ValidationSummaryPayload;
  validation_error_breakdown?: ValidationErrorBreakdownItem[];
  exception_summary?: ExceptionSummaryPayload;
  exception_category_breakdown?: ExceptionCategoryBreakdownItem[];
}

/**
 * Renders the Reports & Analytics Export hub across five operational report categories
 * (Production Summary, KPI Performance Analysis, Machine Performance, Validation Summary,
 * and Exception Summary), synchronizing filter scopes with backend preview/export endpoints.
 */
export const ReportsView: React.FC<ReportsViewProps> = ({
  aggregates,
  records,
  exceptions,
  rules = DEFAULT_RULES,
  activeBatchId,
  importHistory = [],
  initialReportTab = 'production',
  canExport = false,
  onNavigateTab,
  onRefreshData
}) => {
  const [activeReportTab, setActiveReportTab] = useState<ReportCategory>(initialReportTab);

  // Sync active report tab and reset table pagination when parent deep-links to a report category
  useEffect(() => {
    setActiveReportTab(initialReportTab);
    setPreviewPage(1);
  }, [initialReportTab]);

  // Extract sorted production dates and ordered stage lists (canonical stages + custom stages)
  const uniqueDates = useMemo(
    () => Array.from(new Set(records.map(r => r.log_date))).filter(Boolean).sort(),
    [records]
  );
  const uniqueStages = useMemo(() => {
    const ordered: string[] = [...SPINNING_STAGES];
    records.forEach(r => {
      const s = (r.stage_name || '').trim();
      if (s && !ordered.includes(s)) ordered.push(s);
    });
    exceptions.forEach(e => {
      const s = (e.stage_name || '').trim();
      if (s && !ordered.includes(s)) ordered.push(s);
    });
    return ordered;
  }, [records, exceptions]);
  const uniqueShifts = ['Shift A', 'Shift B', 'Shift C'];

  // Filter toolbar selections driving both local fallback memos and backend report queries
  const [selectedDate, setSelectedDate] = useState<string>('all');
  const [selectedStages, setSelectedStages] = useState<Set<string>>(() => new Set(SPINNING_STAGES));
  const [hasManualStageSelection, setHasManualStageSelection] = useState<boolean>(false);
  const [selectedShift, setSelectedShift] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateRange, setDateRange] = useSharedDateRange();

  // Keep all stages checked automatically unless the user manually customized the selection
  useEffect(() => {
    if (!hasManualStageSelection) {
      setSelectedStages(new Set(uniqueStages));
    }
  }, [uniqueStages, hasManualStageSelection]);

  // Compute record counts per stage for display inside the multi-select dropdown
  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    uniqueStages.forEach(s => {
      counts[s] = 0;
    });
    records.forEach(r => {
      const s = (r.stage_name || '').trim();
      if (s) counts[s] = (counts[s] || 0) + 1;
    });
    return counts;
  }, [records, uniqueStages]);

  const orderedSelectedStages = useMemo(
    () => uniqueStages.filter(s => selectedStages.has(s)),
    [uniqueStages, selectedStages]
  );

  const isAllStagesSelected = useMemo(
    () => uniqueStages.length > 0 && orderedSelectedStages.length === uniqueStages.length,
    [uniqueStages.length, orderedSelectedStages.length]
  );

  const stageSummaryLabel = useMemo(() => {
    if (orderedSelectedStages.length === 0) return 'None';
    if (isAllStagesSelected) return 'All Stages';
    if (orderedSelectedStages.length <= 2) return orderedSelectedStages.join(' + ');
    return `${orderedSelectedStages.length} Stages (${orderedSelectedStages.join(', ')})`;
  }, [orderedSelectedStages, isAllStagesSelected]);

  // Updates selected stages and resets table pagination back to page 1
  const handleStageFilterChange = (next: Set<string>) => {
    setHasManualStageSelection(!(uniqueStages.length > 0 && uniqueStages.every(s => next.has(s))));
    setSelectedStages(next);
    setPreviewPage(1);
  };

  const activeReportTitle = REPORT_TAB_TITLES[activeReportTab];
  const reportApiType = REPORT_API_TYPES[activeReportTab];

  // Formats the active date filter window for display in the report header banner
  const reportDateScope = useMemo(() => {
    const rangeLabel = dateRange.fromDate && dateRange.toDate
      ? `${dateRange.fromDate} – ${dateRange.toDate}`
      : dateRange.fromDate
        ? `From ${dateRange.fromDate}`
        : dateRange.toDate
          ? `Through ${dateRange.toDate}`
          : 'All Dates';
    return selectedDate === 'all' ? rangeLabel : `${rangeLabel} · ${selectedDate}`;
  }, [dateRange.fromDate, dateRange.toDate, selectedDate]);

  // Serializes dataset scope and toolbar filters into query parameters shared by preview and export APIs
  const reportQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (activeBatchId === null) {
      params.set('batch_id', '__NONE__');
    } else if (activeBatchId !== undefined) {
      params.set('batch_id', activeBatchId);
    }
    if (dateRange.fromDate) params.set('from_date', dateRange.fromDate);
    if (dateRange.toDate) params.set('to_date', dateRange.toDate);
    if (selectedDate !== 'all') params.set('selected_date', selectedDate);
    if (!isAllStagesSelected) {
      if (orderedSelectedStages.length === 0) {
        params.append('stage_names', '__NONE__');
      } else {
        orderedSelectedStages.forEach(st => params.append('stage_names', st));
        if (orderedSelectedStages.length === 1) {
          params.set('stage_name', orderedSelectedStages[0]);
        }
      }
    }
    if (selectedShift !== 'all') params.set('shift_name', selectedShift);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    params.set('granularity', 'daily');
    params.set('report_title', activeReportTitle);
    return params.toString();
  }, [activeBatchId, dateRange.fromDate, dateRange.toDate, selectedDate, isAllStagesSelected, orderedSelectedStages, selectedShift, searchQuery, activeReportTitle]);

  // Loading/export spinners, sequence-guarded preview snapshot, and feedback banners
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [reportLoadError, setReportLoadError] = useState<string | null>(null);
  const [reportRetry, setReportRetry] = useState(0);
  const [reportSnapshot, setReportSnapshot] = useState<{ type: string; query: string; data: ReportPreviewData } | null>(null);
  const reportRequestSequence = useRef(0);
  const [downloadSuccessMsg, setDownloadSuccessMsg] = useState<string | null>(null);
  const [exportErrorMsg, setExportErrorMsg] = useState<string | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const PREVIEW_PAGE_SIZE = 12;

  // Use the backend preview snapshot only when it matches the active tab and exact filter query
  const currentReportData = (
    reportSnapshot?.type === reportApiType && reportSnapshot.query === reportQuery
  ) ? reportSnapshot.data : null;

  const isFiltered =
    dateRange.preset !== 'all' ||
    Boolean(dateRange.fromDate || dateRange.toDate) ||
    selectedDate !== 'all' ||
    !isAllStagesSelected ||
    selectedShift !== 'all' ||
    searchQuery.trim() !== '';

  // Clears all filter criteria and resets table preview pagination to the first page
  const handleResetFilters = () => {
    setSelectedDate('all');
    setHasManualStageSelection(false);
    setSelectedStages(new Set(uniqueStages));
    setSelectedShift('all');
    setSearchQuery('');
    setDateRange(DATE_RANGE_DEFAULT);
    setPreviewPage(1);
  };

  // Switches between the 5 operational report views and resets row pagination
  const handleSelectReportTab = (tab: ReportCategory) => {
    setActiveReportTab(tab);
    setPreviewPage(1);
  };

  // Displays a temporary emerald confirmation notice after a report download succeeds
  const triggerSuccessFeedback = (msg: string) => {
    setExportErrorMsg(null);
    setDownloadSuccessMsg(msg);
    setTimeout(() => setDownloadSuccessMsg(null), 4500);
  };

  // Displays a temporary rose error banner if export permissions or server generation fail
  const triggerErrorFeedback = (msg: string) => {
    setDownloadSuccessMsg(null);
    setExportErrorMsg(msg);
    setTimeout(() => setExportErrorMsg(null), 5000);
  };

  // Fingerprint of parent dataset records/exceptions so edits or batch switches invalidate cached previews
  const dataVersionKey = useMemo(
    () =>
      `${activeBatchId ?? '__NONE__'}|${records.length}:${records.map(r => `${r.id}-${r.output_qty_kg}-${r.is_valid ? 1 : 0}`).join(',')}|${exceptions.length}:${exceptions.map(e => `${e.id}-${e.status}`).join(',')}|${aggregates.total_output_kg}:${aggregates.valid_records_count}`,
    [activeBatchId, records, exceptions, aggregates]
  );

  // Resolves a human-readable dataset label for the report banner header
  const activeDatasetLabel = useMemo(() => {
    if (activeBatchId === null) return 'No Active Dataset Selected';
    if (activeBatchId === 'ALL') return 'All Validated Datasets Combined';
    if (currentReportData?.dataset_filename) return currentReportData.dataset_filename;
    const match = importHistory.find((b) => b.id === activeBatchId);
    if (match) return match.original_filename || match.filename;
    return activeBatchId || 'Active Dataset';
  }, [activeBatchId, currentReportData?.dataset_filename, importHistory]);

  // Fetches live backend-computed report preview payloads whenever filters or dataset state change
  useEffect(() => {
    if (activeBatchId === null) {
      setReportSnapshot(null);
      setReportLoadError(null);
      setIsLoadingReport(false);
      return;
    }
    const requestId = ++reportRequestSequence.current;
    setIsLoadingReport(true);
    setReportLoadError(null);
    apiFetch(`/api/reports/preview/${reportApiType}?${reportQuery}`)
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.detail || `HTTP ${response.status}`);
        // Guard against out-of-order responses overwriting newer filter results
        if (requestId === reportRequestSequence.current) {
          setReportSnapshot({ type: reportApiType, query: reportQuery, data: payload as ReportPreviewData });
        }
      })
      .catch((error: unknown) => {
        if (requestId === reportRequestSequence.current) {
          setReportLoadError(error instanceof Error ? error.message : 'Unable to load report preview.');
        }
      })
      .finally(() => {
        if (requestId === reportRequestSequence.current) setIsLoadingReport(false);
      });
    return () => {
      if (reportRequestSequence.current === requestId) reportRequestSequence.current += 1;
    };
  }, [activeBatchId, reportApiType, reportQuery, reportRetry, dataVersionKey]);

  // Downloads CSV, multi-sheet Excel (.xlsx), or PDF files from the FastAPI reporting service
  const downloadBackendReport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    if (!canExport) {
      triggerErrorFeedback('Your account does not have permission to export reports.');
      return;
    }
    if (isLoadingReport) {
      triggerErrorFeedback('Wait for the current report filters to finish loading before exporting.');
      return;
    }
    if (format === 'csv') setIsExportingCsv(true);
    if (format === 'xlsx') setIsExportingExcel(true);
    if (format === 'pdf') setIsExportingPdf(true);
    try {
      const response = await apiFetch(
        `/api/reports/export/${reportApiType}?format=${format}&${reportQuery}`
      );
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || `Report export failed (HTTP ${response.status}).`);
      }
      const contentDisposition = response.headers.get('content-disposition') || '';
      const filename = contentDisposition.match(/filename="?([^";]+)"?/i)?.[1]
        || `${reportApiType}_report.${format}`;
      // Stream report attachment (CSV/XLSX/PDF) with delayed URL cleanup via shared download helper
      downloadBlobFile(await response.blob(), filename, 1000);
      if (onRefreshData) {
        await onRefreshData();
      }
      triggerSuccessFeedback(`Generated ${format.toUpperCase()} (${activeReportTitle}): ${filename}`);
    } catch (error: unknown) {
      triggerErrorFeedback(error instanceof Error ? error.message : 'Report export failed.');
    } finally {
      if (format === 'csv') setIsExportingCsv(false);
      if (format === 'xlsx') setIsExportingExcel(false);
      if (format === 'pdf') setIsExportingPdf(false);
    }
  };

  // Filters production records locally (preferring the live backend preview slice when loaded)
  const filteredRecords = useMemo(() => {
    const sourceRecords = currentReportData?.records || records;
    return sourceRecords.filter((r: ProductionRecord) => {
      if (!isInDateRange(r.log_date, dateRange)) return false;
      if (selectedDate !== 'all' && r.log_date !== selectedDate) return false;
      if (!selectedStages.has((r.stage_name || '').trim())) return false;
      if (selectedShift !== 'all' && r.shift_name !== selectedShift) return false;
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const match =
          r.production_order_id.toLowerCase().includes(q) ||
          r.machine_id.toLowerCase().includes(q) ||
          r.operator_name.toLowerCase().includes(q) ||
          r.yarn_count.toLowerCase().includes(q) ||
          r.stage_name.toLowerCase().includes(q) ||
          r.batch_no.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [records, currentReportData, selectedDate, selectedStages, selectedShift, searchQuery, dateRange]);

  // Filters exceptions consistently with the active report scope and keyword search
  const filteredExceptions = useMemo(() => {
    const sourceExceptions = currentReportData?.exceptions || exceptions;
    return sourceExceptions.filter((e: PerformanceException) => {
      if (!isInDateRange(e.log_date, dateRange)) return false;
      if (selectedDate !== 'all' && e.log_date !== selectedDate) return false;
      if (!selectedStages.has((e.stage_name || '').trim())) return false;
      if (selectedShift !== 'all' && e.shift_name !== selectedShift) return false;
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        return (
          e.title.toLowerCase().includes(q) ||
          e.machine_id.toLowerCase().includes(q) ||
          e.stage_name.toLowerCase().includes(q) ||
          e.triggering_rule.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [exceptions, currentReportData, selectedDate, selectedStages, selectedShift, searchQuery, dateRange]);

  // Computes summary KPIs for valid records, giving precedence to authoritative backend preview aggregates
  const liveAggregates = useMemo(() => {
    const count = filteredRecords.length;
    const valid = filteredRecords.filter(r => r.is_valid);
    const totalOutput = Number(valid.reduce((acc, r) => acc + (r.output_qty_kg || 0), 0).toFixed(2));
    const totalTarget = Number(valid.reduce((acc, r) => acc + (r.target_qty_kg || 0), 0).toFixed(2));
    const totalInput = Number(valid.reduce((acc, r) => acc + (r.input_qty_kg || 0), 0).toFixed(2));
    const netWastage = calculateNetWastageKg(totalInput, totalOutput);
    const totalDowntime = valid.reduce((acc, r) => acc + (r.downtime_mins || 0), 0);
    const uniqueMachinesCount = new Set(valid.map(r => r.machine_id).filter(Boolean)).size;

    const achPct = calculateTargetAchievementPct(totalOutput, totalTarget);
    const wstPct = calculateWastagePct(netWastage, totalInput);
    const spinningYieldPct = calculateSpinningYieldPct(totalOutput, totalInput);

    const calculated = {
      totalRecords: count,
      validCount: valid.length,
      invalidCount: count - valid.length,
      uniqueMachinesCount,
      totalOutput,
      totalTarget,
      varianceKg: Number((totalOutput - totalTarget).toFixed(2)),
      totalInput,
      netWastage,
      totalDowntime,
      achPct,
      wstPct,
      spinningYieldPct
    };
    const backend = currentReportData?.aggregates;
    if (!backend) return calculated;
    const hasBackendRecords = (backend.eligible_records || 0) > 0;
    const out = backend.output_kg ?? totalOutput;
    const tgt = backend.target_kg ?? totalTarget;
    return {
      totalRecords: backend.total_records ?? count,
      validCount: backend.valid_records_count ?? valid.length,
      invalidCount: backend.invalid_records_count ?? (count - valid.length),
      uniqueMachinesCount: backend.machines ?? uniqueMachinesCount,
      totalOutput: out,
      totalTarget: tgt,
      varianceKg: backend.variance_kg ?? Number((out - tgt).toFixed(2)),
      totalInput: backend.input_kg ?? totalInput,
      netWastage: backend.wastage_kg ?? netWastage,
      totalDowntime: backend.downtime_mins ?? totalDowntime,
      achPct: hasBackendRecords ? (backend.target_achievement_pct ?? achPct) : null,
      wstPct: hasBackendRecords && backend.input_kg > 0 ? (backend.wastage_pct ?? wstPct) : null,
      spinningYieldPct: hasBackendRecords && backend.input_kg > 0
        ? (backend.spinning_yield_pct ?? spinningYieldPct)
        : null,
    };
  }, [filteredRecords, currentReportData]);

  // Builds stage-wise yield and material balance metrics from backend preview rows or valid local logs
  const liveStagesData = useMemo(() => {
    if (Array.isArray(currentReportData?.stage_performance)) {
      return Object.fromEntries(currentReportData.stage_performance.map((row: any) => [
        row['Stage Name'],
        {
          input: row.input_kg,
          output: row.output_kg,
          target: row.target_kg,
          variance: row.variance_kg ?? Number(((row.output_kg || 0) - (row.target_kg || 0)).toFixed(2)),
          wastage: row.wastage_kg,
          downtime: row.downtime_mins,
          count: row.record_count,
          target_achievement_pct: row.target_achievement_pct,
          wastage_pct: row.wastage_pct,
          spinning_yield_pct: row.spinning_yield_pct,
        },
      ]));
    }
    const stageMap: Record<string, { input: number; output: number; target: number; variance: number; wastage: number; downtime: number; count: number }> = {};
    filteredRecords.filter(r => r.is_valid).forEach(r => {
      const st = r.stage_name;
      if (!stageMap[st]) {
        stageMap[st] = { input: 0, output: 0, target: 0, variance: 0, wastage: 0, downtime: 0, count: 0 };
      }
      stageMap[st].input += r.input_qty_kg || 0;
      stageMap[st].output += r.output_qty_kg || 0;
      stageMap[st].target += r.target_qty_kg || 0;
      stageMap[st].downtime += r.downtime_mins || 0;
      stageMap[st].count += 1;
    });
    Object.values(stageMap).forEach(st => {
      st.wastage = calculateNetWastageKg(st.input, st.output);
      st.variance = Number((st.output - st.target).toFixed(2));
    });
    return stageMap;
  }, [filteredRecords, currentReportData]);

  // Aggregates KPI efficiency metrics per shift (Shift A/B/C) for the KPI Performance Analysis tab
  const shiftPerformanceRows = useMemo(() => {
    if (Array.isArray(currentReportData?.shift_performance)) {
      return currentReportData.shift_performance.map((row: any) => ({
        shift_name: row['Shift Name'],
        record_count: row.record_count ?? 0,
        output_kg: row.output_kg ?? 0,
        target_kg: row.target_kg ?? 0,
        variance_kg: row.variance_kg ?? Number(((row.output_kg || 0) - (row.target_kg || 0)).toFixed(2)),
        wastage_kg: row.wastage_kg ?? 0,
        downtime_mins: row.downtime_mins ?? 0,
        target_achievement_pct: row.target_achievement_pct ?? null,
        wastage_pct: row.wastage_pct ?? null,
        spinning_yield_pct: row.spinning_yield_pct ?? null,
      }));
    }
    const sMap: Record<string, { shift_name: string; record_count: number; output_kg: number; target_kg: number; input_kg: number; downtime_mins: number }> = {};
    filteredRecords.filter(r => r.is_valid).forEach(r => {
      const sh = r.shift_name;
      if (!sMap[sh]) {
        sMap[sh] = { shift_name: sh, record_count: 0, output_kg: 0, target_kg: 0, input_kg: 0, downtime_mins: 0 };
      }
      sMap[sh].record_count += 1;
      sMap[sh].output_kg += r.output_qty_kg || 0;
      sMap[sh].target_kg += r.target_qty_kg || 0;
      sMap[sh].input_kg += r.input_qty_kg || 0;
      sMap[sh].downtime_mins += r.downtime_mins || 0;
    });
    return Object.values(sMap).sort((a, b) => a.shift_name.localeCompare(b.shift_name)).map(s => {
      const wst = calculateNetWastageKg(s.input_kg, s.output_kg);
      return {
        ...s,
        variance_kg: Number((s.output_kg - s.target_kg).toFixed(2)),
        wastage_kg: wst,
        target_achievement_pct: calculateTargetAchievementPct(s.output_kg, s.target_kg),
        wastage_pct: calculateWastagePct(wst, s.input_kg),
        spinning_yield_pct: calculateSpinningYieldPct(s.output_kg, s.input_kg),
      };
    });
  }, [filteredRecords, currentReportData]);

  // Aggregates daily Target vs. Actual rows ordered chronologically for the KPI Performance Analysis tab
  const periodPerformanceRows = useMemo(() => {
    if (Array.isArray(currentReportData?.period_performance)) {
      return currentReportData.period_performance.map((row: any) => ({
        period: row['Period'],
        record_count: row.record_count ?? 0,
        output_kg: row.output_kg ?? 0,
        target_kg: row.target_kg ?? 0,
        variance_kg: row.variance_kg ?? Number(((row.output_kg || 0) - (row.target_kg || 0)).toFixed(2)),
        input_kg: row.input_kg ?? 0,
        wastage_kg: row.wastage_kg ?? 0,
        downtime_mins: row.downtime_mins ?? 0,
        target_achievement_pct: row.target_achievement_pct ?? null,
        wastage_pct: row.wastage_pct ?? null,
        spinning_yield_pct: row.spinning_yield_pct ?? null,
      }));
    }
    const pMap: Record<string, { period: string; record_count: number; output_kg: number; target_kg: number; input_kg: number; downtime_mins: number }> = {};
    filteredRecords.filter(r => r.is_valid).forEach(r => {
      const dt = r.log_date || 'Unknown';
      if (!pMap[dt]) {
        pMap[dt] = { period: dt, record_count: 0, output_kg: 0, target_kg: 0, input_kg: 0, downtime_mins: 0 };
      }
      pMap[dt].record_count += 1;
      pMap[dt].output_kg += r.output_qty_kg || 0;
      pMap[dt].target_kg += r.target_qty_kg || 0;
      pMap[dt].input_kg += r.input_qty_kg || 0;
      pMap[dt].downtime_mins += r.downtime_mins || 0;
    });
    return Object.values(pMap).sort((a, b) => a.period.localeCompare(b.period)).map(p => {
      const wst = calculateNetWastageKg(p.input_kg, p.output_kg);
      return {
        ...p,
        variance_kg: Number((p.output_kg - p.target_kg).toFixed(2)),
        wastage_kg: wst,
        target_achievement_pct: calculateTargetAchievementPct(p.output_kg, p.target_kg),
        wastage_pct: calculateWastagePct(wst, p.input_kg),
        spinning_yield_pct: calculateSpinningYieldPct(p.output_kg, p.input_kg),
      };
    });
  }, [filteredRecords, currentReportData]);

  // Aggregates per-machine production totals and open exception counts for Machine Performance Report
  const machinePerformanceData = useMemo(() => {
    if (Array.isArray(currentReportData?.machine_performance)) {
      const exceptionCounts = new Map<string, number>();
      filteredExceptions.forEach((exception) => {
        if (exception.status !== 'Resolved') {
          exceptionCounts.set(exception.machine_id, (exceptionCounts.get(exception.machine_id) || 0) + 1);
        }
      });
      return currentReportData.machine_performance.map((row: any) => ({
        machine_id: row['Machine Id'],
        stage: row.stage_name || '-',
        input: row.input_kg,
        output: row.output_kg,
        target: row.target_kg,
        wastage: row.wastage_kg,
        downtime: row.downtime_mins,
        count: row.record_count,
        validCount: row.record_count,
        exceptions: row.active_exceptions ?? (exceptionCounts.get(row['Machine Id']) || 0),
        target_achievement_pct: row.target_achievement_pct,
        wastage_pct: row.wastage_pct,
        spinning_yield_pct: row.spinning_yield_pct,
      }));
    }
    const mMap: Record<string, { machine_id: string; stage: string; input: number; output: number; target: number; wastage: number; downtime: number; count: number; validCount: number; exceptions: number; target_achievement_pct?: number | null; wastage_pct?: number | null; spinning_yield_pct?: number | null }> = {};
    filteredRecords.forEach(r => {
      const mid = r.machine_id;
      if (!mMap[mid]) {
        mMap[mid] = { machine_id: mid, stage: r.stage_name, input: 0, output: 0, target: 0, wastage: 0, downtime: 0, count: 0, validCount: 0, exceptions: 0 };
      }
      if (r.is_valid) {
        mMap[mid].input += r.input_qty_kg || 0;
        mMap[mid].output += r.output_qty_kg || 0;
        mMap[mid].target += r.target_qty_kg || 0;
        mMap[mid].downtime += r.downtime_mins || 0;
        mMap[mid].validCount += 1;
      }
      mMap[mid].count += 1;
    });
    Object.values(mMap).forEach(m => {
      m.wastage = calculateNetWastageKg(m.input, m.output);
    });

    filteredExceptions.forEach(e => {
      if (e.status !== 'Resolved' && mMap[e.machine_id]) {
        mMap[e.machine_id].exceptions += 1;
      }
    });

    return Object.values(mMap).sort((a, b) => b.output - a.output);
  }, [filteredRecords, filteredExceptions, currentReportData]);

  // Computes record validation pass-rate, manual edit counts, and unresolved validation rule totals
  const validationStats = useMemo(() => {
    if (currentReportData?.validation_summary) {
      return currentReportData.validation_summary;
    }
    const total = filteredRecords.length;
    const valid = filteredRecords.filter(r => r.is_valid).length;
    const flagged = total - valid;
    const manuallyEdited = filteredRecords.filter(r => r.manually_edited).length;
    const unresolved = filteredRecords.reduce(
      (sum, r) => sum + (r.validation_errors || []).filter(e => !e.is_resolved && !e.resolved).length,
      0
    );
    return {
      total_records: total,
      valid_records: valid,
      flagged_records: flagged,
      pass_rate_pct: total > 0 ? Number(((valid / total) * 100).toFixed(2)) : null,
      manually_edited_count: manuallyEdited,
      unresolved_issues_count: unresolved,
    };
  }, [filteredRecords, currentReportData]);

  // Groups unresolved validation errors by rule code, field, and severity ordered by frequency
  const validationErrorBreakdown = useMemo(() => {
    if (Array.isArray(currentReportData?.validation_error_breakdown)) {
      return currentReportData.validation_error_breakdown;
    }
    const groups: Record<string, ValidationErrorBreakdownItem> = {};
    filteredRecords.forEach(rec => {
      (rec.validation_errors || []).forEach(err => {
        if (err.is_resolved || err.resolved) return;
        const key = `${err.code}|${err.field}|${err.severity}`;
        if (!groups[key]) {
          groups[key] = {
            code: err.code || 'VALIDATION_ERROR',
            field: err.field || '-',
            severity: String(err.severity || 'critical').toUpperCase(),
            count: 0,
            sample_message: err.message || '',
          };
        }
        groups[key].count += 1;
      });
    });
    return Object.values(groups).sort((a, b) => b.count - a.count);
  }, [filteredRecords, currentReportData]);

  // Computes summary totals for open, resolved, critical, and warning production exceptions
  const exceptionStats = useMemo(() => {
    if (currentReportData?.exception_summary) {
      return currentReportData.exception_summary;
    }
    const total = filteredExceptions.length;
    const critical = filteredExceptions.filter(e => e.severity === 'critical').length;
    const warning = total - critical;
    const resolved = filteredExceptions.filter(e => e.status === 'Resolved').length;
    const open = total - resolved;
    return {
      total_exceptions: total,
      critical_count: critical,
      warning_count: warning,
      open_count: open,
      resolved_count: resolved,
    };
  }, [filteredExceptions, currentReportData]);

  // Breaks down exceptions by operational category with severity and resolution sub-counts
  const exceptionCategoryBreakdown = useMemo(() => {
    if (Array.isArray(currentReportData?.exception_category_breakdown)) {
      return currentReportData.exception_category_breakdown;
    }
    const groups: Record<string, ExceptionCategoryBreakdownItem> = {};
    filteredExceptions.forEach(ex => {
      const cat = ex.category || 'General';
      if (!groups[cat]) {
        groups[cat] = { category: cat, total: 0, critical: 0, warning: 0, open: 0, resolved: 0 };
      }
      groups[cat].total += 1;
      if (ex.severity === 'critical') groups[cat].critical += 1;
      else groups[cat].warning += 1;
      if (ex.status === 'Resolved') groups[cat].resolved += 1;
      else groups[cat].open += 1;
    });
    return Object.values(groups).sort((a, b) => b.total - a.total);
  }, [filteredExceptions, currentReportData]);

  // Chart.js configuration comparing actual vs. planned output across active spinning stages
  const stageLabels = useMemo(() => Object.keys(liveStagesData), [liveStagesData]);

  const stageComparisonChartData = useMemo(() => {
    return {
      labels: stageLabels,
      datasets: [
        {
          label: 'Actual Output (kg)',
          data: stageLabels.map(s => liveStagesData[s]?.output || 0),
          backgroundColor: '#2563eb',
          borderRadius: 4,
          barPercentage: 0.65
        },
        {
          label: 'Planned Target (kg)',
          data: stageLabels.map(s => liveStagesData[s]?.target || 0),
          backgroundColor: '#93c5fd',
          borderRadius: 4,
          barPercentage: 0.65
        }
      ]
    };
  }, [stageLabels, liveStagesData]);

  const stageComparisonChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 0 },
    plugins: {
      legend: {
        position: 'top' as const,
        align: 'end' as const,
        labels: { boxWidth: 10, boxHeight: 10, font: { size: 10, weight: 'bold' as const }, color: '#334155' }
      }
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 9 }, color: '#475569' } },
      y: {
        beginAtZero: true,
        grid: { color: '#f1f5f9' },
        ticks: { font: { size: 8, family: 'monospace' }, color: '#64748b', callback: (value: any) => `${value} kg` }
      }
    }
  };

  // Slice filtered records for the on-screen 12-row report preview table
  const totalPreviewPages = Math.ceil(filteredRecords.length / PREVIEW_PAGE_SIZE);
  const pagedRecords = useMemo(() => {
    const start = (previewPage - 1) * PREVIEW_PAGE_SIZE;
    return filteredRecords.slice(start, start + PREVIEW_PAGE_SIZE);
  }, [filteredRecords, previewPage]);

  // Identify the highest-output machine in the current scope for the Machine Performance KPI card
  const topOutputMachine = useMemo(() => {
    if (machinePerformanceData.length === 0) return null;
    return [...machinePerformanceData].sort((a, b) => b.output - a.output)[0];
  }, [machinePerformanceData]);

  // Format-specific wrappers delegating to the unified backend export handler
  const handleDownloadCSV = () => downloadBackendReport('csv');
  const handleDownloadExcel = () => downloadBackendReport('xlsx');
  const handleDownloadPDF = () => downloadBackendReport('pdf');

  return (
    <div className="space-y-6">
      {/* Top Header & Export Action Hub */}
      <div className="no-print space-y-4">
        <div className="eb-page-header lg:flex-row lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="eb-page-title">
                Reports &amp; Analytics Export
              </h1>
              <span className="px-2 py-0.5 text-[11px] font-mono font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded-md">
                {activeReportTitle}
              </span>
            </div>
            <p className="eb-page-subtitle max-w-3xl">
              Generate, preview, and export report-specific production summaries, KPI performance analysis, machine breakdowns, validation audits, and exception analytics.
            </p>
          </div>

          {/* Export Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleDownloadCSV}
              disabled={!canExport || isLoadingReport || isExportingCsv}
              title={!canExport ? 'Report export permission is required.' : undefined}
              className="eb-btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isExportingCsv ? 'Exporting...' : 'Download CSV'}</span>
            </button>

            <button
              onClick={handleDownloadExcel}
              disabled={!canExport || isLoadingReport || isExportingExcel}
              className="px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>{isExportingExcel ? 'Exporting...' : 'Export Excel (.xlsx)'}</span>
            </button>

            <button
              onClick={handleDownloadPDF}
              disabled={!canExport || isLoadingReport || isExportingPdf}
              className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              <span>{isExportingPdf ? 'Exporting...' : 'Export PDF'}</span>
            </button>

            <button
              onClick={() => window.print()}
              disabled={!canExport}
              title={!canExport ? 'Report export permission is required.' : undefined}
              className="eb-btn-secondary disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Printer className="w-3.5 h-3.5 text-slate-600" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Feedback Alerts */}
        {downloadSuccessMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-medium flex items-center justify-between animate-in fade-in">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{downloadSuccessMsg}</span>
            </div>
            <button
              onClick={() => setDownloadSuccessMsg(null)}
              className="text-xs text-emerald-700 hover:text-emerald-900 font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        {exportErrorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-medium flex items-center justify-between animate-in fade-in">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600" />
              <span>{exportErrorMsg}</span>
            </div>
            <button
              onClick={() => setExportErrorMsg(null)}
              className="text-xs text-rose-700 hover:text-rose-900 font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* 5 Mandated Report Category Tabs */}
        <div className="border-b border-slate-200 bg-white rounded-t-2xl px-4 pt-2 flex items-center gap-2 overflow-x-auto">
          <button
            onClick={() => handleSelectReportTab('production')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeReportTab === 'production'
                ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>1. Production Summary Report</span>
          </button>

          <button
            onClick={() => handleSelectReportTab('kpi')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeReportTab === 'kpi'
                ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <PieChart className="w-3.5 h-3.5" />
            <span>2. KPI Performance Analysis</span>
          </button>

          <button
            onClick={() => handleSelectReportTab('machine')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeReportTab === 'machine'
                ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>3. Machine Performance Report</span>
          </button>

          <button
            onClick={() => handleSelectReportTab('validation')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeReportTab === 'validation'
                ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <CheckCircle className="w-3.5 h-3.5" />
            <span>4. Validation Summary Report</span>
          </button>

          <button
            onClick={() => handleSelectReportTab('exceptions')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeReportTab === 'exceptions'
                ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>5. Exception Summary Report</span>
          </button>
        </div>

        {/* Global Report Filters Toolbar */}
        <div className="bg-white border border-slate-200/80 rounded-b-2xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <Filter className="w-3.5 h-3.5 text-blue-600" />
              <span>Filter Scope for {activeReportTitle}</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 font-mono">
                Matched: <strong className="text-slate-900">{filteredRecords.length}</strong> records /{' '}
                <strong className="text-slate-900">{filteredExceptions.length}</strong> exceptions
              </span>
              {isFiltered && (
                <button
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-800 font-medium cursor-pointer ml-2"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          <div className="mb-3"><DateRangeFilter value={dateRange} onChange={(next) => { setDateRange(next); setPreviewPage(1); }} /></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Search Keywords</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  placeholder="Order, machine, operator..."
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); setPreviewPage(1); }}
                  className="eb-input w-full pl-8 pr-2.5"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Production Date</label>
              <select
                value={selectedDate}
                onChange={(e) => { setSelectedDate(e.target.value); setPreviewPage(1); }}
                className="eb-input w-full cursor-pointer"
              >
                <option value="all">All Dates ({uniqueDates.length})</option>
                {uniqueDates.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Working Shift</label>
              <select
                value={selectedShift}
                onChange={(e) => { setSelectedShift(e.target.value); setPreviewPage(1); }}
                className="eb-input w-full cursor-pointer"
              >
                <option value="all">All Shifts</option>
                {uniqueShifts.map(s => <option key={s} value={s}>{formatShiftLabel(s)}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Spinning Stages</label>
              <MultiSelectStageFilter
                stages={uniqueStages}
                selectedStages={selectedStages}
                onChange={handleStageFilterChange}
                stageCounts={stageCounts}
                label="Production Stages"
                compact
                className="w-full"
              />
            </div>
          </div>
        </div>
      </div>

      {isLoadingReport && (
        <div role="status" className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs text-blue-800">
          Updating preview for {activeReportTitle}. Export is paused until the backend response is ready.
        </div>
      )}
      {reportLoadError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
          <span>Report preview could not be refreshed: {reportLoadError}</span>
          <button type="button" onClick={() => setReportRetry((attempt) => attempt + 1)} className="shrink-0 font-semibold underline">
            Retry
          </button>
        </div>
      )}

      {activeBatchId === null && (
        <div className="eb-section-card p-8 text-center space-y-2.5">
          <FileSpreadsheet className="w-8 h-8 text-blue-600 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">No Active Dataset Selected</h3>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Select a stored CSV/XLSX dataset from the Switch Dataset menu above or upload a new file in Data Import to generate, preview, and export reports.
          </p>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('import')}
              className="eb-btn-primary"
            >
              <span>Go to Data Import</span>
            </button>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* REPORT CONTENT PREVIEW CONTAINER (Dashboard Navy & White Layout)          */}
      {/* ========================================================================= */}
      <div className="print-report-container bg-white border border-slate-200/90 rounded-2xl p-6 sm:p-8 shadow-xs max-w-5xl mx-auto print:border-none print:shadow-none print:p-0 space-y-6">
        {/* Document Header Banner */}
        <div className="bg-[#0f294a] text-white rounded-xl p-5 border-b-4 border-blue-600">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <div className="mb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-widest text-sky-300 font-mono">
                  Integrated Textile ERP
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-white mt-1">
                {activeReportTitle}
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                Dataset Scope: <strong className="text-white">{activeDatasetLabel}</strong>
              </p>
            </div>
            <div className="sm:text-right text-xs font-mono space-y-0.5 text-slate-300">
              <div>Ref: <strong className="text-sky-300">EBIT-REP-2026</strong></div>
              <div>Generated: {new Date().toLocaleDateString()}</div>
              <div>Scope: <span className="font-semibold text-white">{reportDateScope}</span></div>
            </div>
          </div>

          <div className="mt-4 pt-2.5 border-t border-white/15 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 font-mono tabular-nums">
            <span>Report: <strong className="text-white">{activeReportTitle}</strong></span>
            <span className="text-slate-500">·</span>
            <span>Stage: <strong className="text-white">{stageSummaryLabel}</strong></span>
            <span className="text-slate-500">·</span>
            <span>Shift: <strong className="text-white">{selectedShift === 'all' ? 'All Shifts' : formatShiftLabel(selectedShift)}</strong></span>
          </div>
        </div>

        {/* ===================================================================== */}
        {/* REPORT 1: PRODUCTION SUMMARY REPORT                                   */}
        {/* ===================================================================== */}
        {activeReportTab === 'production' && (
          <>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                1. Production Output &amp; Material Balance Summary ({liveAggregates.validCount} Valid Logs · {liveAggregates.uniqueMachinesCount} Active Machines)
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Total Output (kg)</span>
                  <span className="text-base font-bold font-mono text-slate-900 tabular-nums block mt-0.5">
                    {liveAggregates.validCount > 0 ? `${liveAggregates.totalOutput.toLocaleString()} kg` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Target: {liveAggregates.validCount > 0 ? `${liveAggregates.totalTarget.toLocaleString()} kg` : 'N/A'}
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Total Fiber Input (kg)</span>
                  <span className="text-base font-bold font-mono text-slate-900 tabular-nums block mt-0.5">
                    {liveAggregates.validCount > 0 ? `${liveAggregates.totalInput.toLocaleString()} kg` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Net Loss: {liveAggregates.validCount > 0 ? `${liveAggregates.netWastage.toLocaleString()} kg` : 'N/A'}
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Target Achievement</span>
                  <span className="text-base font-bold font-mono text-blue-800 tabular-nums block mt-0.5">
                    {liveAggregates.achPct !== null ? `${liveAggregates.achPct}%` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Variance: {liveAggregates.validCount > 0 ? `${liveAggregates.varianceKg.toLocaleString()} kg` : 'N/A'}
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Spinning Yield (%)</span>
                  <span className="text-base font-bold font-mono text-emerald-700 tabular-nums block mt-0.5">
                    {liveAggregates.spinningYieldPct !== null ? `${liveAggregates.spinningYieldPct}%` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Wastage: {liveAggregates.wstPct !== null ? `${liveAggregates.wstPct}%` : 'N/A'}
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Downtime &amp; Logs</span>
                  <span className="text-base font-bold font-mono text-slate-900 tabular-nums block mt-0.5">
                    {liveAggregates.validCount > 0 ? `${liveAggregates.totalDowntime.toLocaleString()} mins` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Valid: {liveAggregates.validCount} / {liveAggregates.totalRecords} logs
                  </span>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-blue-600 no-print" />
                  <span>2. Stage Output vs Planned Target Comparison (kg)</span>
                </span>
                <span className="text-[10px] text-slate-500 font-mono font-normal">
                  Stage Output Distribution
                </span>
              </h2>
              <div className="p-4 bg-blue-50/30 rounded-xl border border-blue-100">
                {stageLabels.length > 0 ? (
                  <div className="h-48 w-full">
                    <Bar data={stageComparisonChartData} options={stageComparisonChartOptions} />
                  </div>
                ) : (
                  <div className="h-48 w-full flex items-center justify-center text-xs text-slate-500 font-medium">
                    No Data Available
                  </div>
                )}
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                3. Stage-Wise Yield &amp; Material Balance
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0f294a] font-mono text-white uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Spinning Stage</th>
                      <th className="p-2.5 text-right">Input (kg)</th>
                      <th className="p-2.5 text-right">Actual Output</th>
                      <th className="p-2.5 text-right">Planned Target</th>
                      <th className="p-2.5 text-right">Ach %</th>
                      <th className="p-2.5 text-right">Net Loss</th>
                      <th className="p-2.5 text-right">Wastage %</th>
                      <th className="p-2.5 text-right">Yield %</th>
                      <th className="p-2.5 text-right">Downtime</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {stageLabels.length > 0 ? (
                      stageLabels.map(s => {
                        const val = liveStagesData[s];
                        const ach = currentReportData ? val.target_achievement_pct : calculateTargetAchievementPct(val.output, val.target);
                        const wst = currentReportData ? val.wastage_pct : calculateWastagePct(val.wastage, val.input);
                        const yld = currentReportData ? val.spinning_yield_pct : calculateSpinningYieldPct(val.output, val.input);
                        return (
                          <tr key={s} className="hover:bg-blue-50/40">
                            <td className="p-2.5 font-semibold text-slate-900">{s}</td>
                            <td className="p-2.5 text-right font-mono text-slate-700 tabular-nums">{val.input.toLocaleString()} kg</td>
                            <td className="p-2.5 text-right font-mono text-slate-900 font-medium tabular-nums">{val.output.toLocaleString()} kg</td>
                            <td className="p-2.5 text-right font-mono text-slate-500 tabular-nums">{val.target.toLocaleString()} kg</td>
                            <td className="p-2.5 text-right font-mono font-bold text-blue-700 tabular-nums">{ach !== null ? `${ach}%` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono text-slate-800 tabular-nums">{val.wastage.toLocaleString()} kg</td>
                            <td className="p-2.5 text-right font-mono tabular-nums">{wst !== null ? `${wst}%` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono text-emerald-700 font-semibold tabular-nums">{yld !== null ? `${yld}%` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono text-slate-700 tabular-nums">{val.downtime}m</td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={9} className="p-4 text-center text-slate-500">
                          No Data Available
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                4. Production Records Detail Log ({filteredRecords.length} records)
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-[#0f294a] uppercase text-[10px] text-white">
                    <tr>
                      <th className="p-2.5">Order ID</th>
                      <th className="p-2.5">Date</th>
                      <th className="p-2.5">Machine</th>
                      <th className="p-2.5">Stage</th>
                      <th className="p-2.5">Shift</th>
                      <th className="p-2.5 text-right">Output (kg)</th>
                      <th className="p-2.5 text-right">Target (kg)</th>
                      <th className="p-2.5 text-right">Ach %</th>
                      <th className="p-2.5 text-right">Wst %</th>
                      <th className="p-2.5 text-right">Yield %</th>
                      <th className="p-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {pagedRecords.length > 0 ? (
                      pagedRecords.map((r, i) => {
                        const ach = r.is_valid ? r.target_achievement_pct : null;
                        const wst = r.is_valid ? r.wastage_pct : null;
                        const yld = r.is_valid ? r.spinning_yield_pct : null;
                        return (
                          <tr key={r.id || i} className="hover:bg-blue-50/40">
                            <td className="p-2.5 font-semibold text-slate-900">{r.production_order_id}</td>
                            <td className="p-2.5 text-slate-600">{r.log_date}</td>
                            <td className="p-2.5 text-slate-800">{r.machine_id}</td>
                            <td className="p-2.5 text-slate-700 font-sans">{r.stage_name}</td>
                            <td className="p-2.5 text-slate-600">{formatShiftLabel(r.shift_name)}</td>
                            <td className="p-2.5 text-right text-slate-900 font-bold">{r.output_qty_kg.toLocaleString()}</td>
                            <td className="p-2.5 text-right text-slate-500">{r.target_qty_kg.toLocaleString()}</td>
                            <td className="p-2.5 text-right font-bold text-blue-700">{ach !== null ? `${ach}%` : 'N/A'}</td>
                            <td className="p-2.5 text-right">{wst !== null ? `${wst}%` : 'N/A'}</td>
                            <td className="p-2.5 text-right text-emerald-700 font-semibold">{yld !== null ? `${yld}%` : 'N/A'}</td>
                            <td className="p-2.5">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                r.is_valid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                              }`}>
                                {r.is_valid ? 'VALID' : 'FLAGGED'}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={11} className="p-4 text-center text-slate-500 font-sans">
                          No Data Available
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {totalPreviewPages > 1 && (
                <div className="no-print mt-3 flex items-center justify-between text-xs text-slate-500">
                  <div>Page {previewPage} of {totalPreviewPages}</div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => setPreviewPage(p => Math.max(1, p - 1))}
                      disabled={previewPage === 1}
                      className="px-2.5 py-1 border border-slate-200 rounded-lg cursor-pointer disabled:opacity-40 hover:bg-slate-50"
                    >
                      Prev
                    </button>
                    <button
                      onClick={() => setPreviewPage(p => Math.min(totalPreviewPages, p + 1))}
                      disabled={previewPage === totalPreviewPages}
                      className="px-2.5 py-1 border border-slate-200 rounded-lg cursor-pointer disabled:opacity-40 hover:bg-slate-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* ===================================================================== */}
        {/* REPORT 2: KPI PERFORMANCE ANALYSIS                                    */}
        {/* ===================================================================== */}
        {activeReportTab === 'kpi' && (
          <>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                1. KPI Benchmark &amp; Efficiency Performance Indicators
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Target Achievement (%)</span>
                  <span className="text-base font-bold font-mono text-blue-800 tabular-nums block mt-0.5">
                    {liveAggregates.achPct !== null ? `${liveAggregates.achPct}%` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Benchmark: &ge; {rules.min_target_achievement_warning}%
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Target Variance (kg)</span>
                  <span className={`text-base font-bold font-mono tabular-nums block mt-0.5 ${
                    liveAggregates.varianceKg < 0 ? 'text-rose-700' : 'text-emerald-700'
                  }`}>
                    {liveAggregates.validCount > 0 ? `${liveAggregates.varianceKg >= 0 ? '+' : ''}${liveAggregates.varianceKg.toLocaleString()} kg` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    {liveAggregates.totalOutput.toLocaleString()} vs {liveAggregates.totalTarget.toLocaleString()} kg
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Spinning Yield (%)</span>
                  <span className="text-base font-bold font-mono text-emerald-700 tabular-nums block mt-0.5">
                    {liveAggregates.spinningYieldPct !== null ? `${liveAggregates.spinningYieldPct}%` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Output / Input Ratio
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Fiber Wastage (%)</span>
                  <span className="text-base font-bold font-mono text-slate-900 tabular-nums block mt-0.5">
                    {liveAggregates.wstPct !== null ? `${liveAggregates.wstPct}%` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Net Loss: {liveAggregates.validCount > 0 ? `${liveAggregates.netWastage.toLocaleString()} kg` : 'N/A'}
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Avg Downtime / Log</span>
                  <span className="text-base font-bold font-mono text-slate-900 tabular-nums block mt-0.5">
                    {liveAggregates.validCount > 0
                      ? `${(liveAggregates.totalDowntime / liveAggregates.validCount).toFixed(1)} mins`
                      : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Total: {liveAggregates.totalDowntime.toLocaleString()} mins ({liveAggregates.validCount} logs)
                  </span>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-blue-600 no-print" />
                  <span>2. Stage Output vs Target Achievement Trend</span>
                </span>
                <span className="text-[10px] text-slate-500 font-mono font-normal">
                  KPI Variance View
                </span>
              </h2>
              <div className="p-4 bg-blue-50/30 rounded-xl border border-blue-100">
                {stageLabels.length > 0 ? (
                  <div className="h-48 w-full">
                    <Bar data={stageComparisonChartData} options={stageComparisonChartOptions} />
                  </div>
                ) : (
                  <div className="h-48 w-full flex items-center justify-center text-xs text-slate-500 font-medium">
                    No Data Available
                  </div>
                )}
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                3. Stage-Wise KPI Performance Matrix
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0f294a] font-mono text-white uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Spinning Stage</th>
                      <th className="p-2.5 text-right">Logs</th>
                      <th className="p-2.5 text-right">Output (kg)</th>
                      <th className="p-2.5 text-right">Target (kg)</th>
                      <th className="p-2.5 text-right">Variance (kg)</th>
                      <th className="p-2.5 text-right">Ach %</th>
                      <th className="p-2.5 text-right">Wastage %</th>
                      <th className="p-2.5 text-right">Yield %</th>
                      <th className="p-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {stageLabels.length > 0 ? (
                      stageLabels.map(s => {
                        const val = liveStagesData[s];
                        const ach = currentReportData ? val.target_achievement_pct : calculateTargetAchievementPct(val.output, val.target);
                        const wst = currentReportData ? val.wastage_pct : calculateWastagePct(val.wastage, val.input);
                        const yld = currentReportData ? val.spinning_yield_pct : calculateSpinningYieldPct(val.output, val.input);
                        const variance = val.variance ?? Number((val.output - val.target).toFixed(2));
                        const kpiStatus =
                          ach !== null && ach < rules.min_target_achievement_critical
                            ? 'Critical'
                            : ach !== null && ach < rules.min_target_achievement_warning
                              ? 'Warning'
                              : 'On Target';
                        return (
                          <tr key={s} className="hover:bg-blue-50/40">
                            <td className="p-2.5 font-semibold text-slate-900">{s}</td>
                            <td className="p-2.5 text-right font-mono text-slate-600 tabular-nums">{val.count}</td>
                            <td className="p-2.5 text-right font-mono text-slate-900 font-medium tabular-nums">{val.output.toLocaleString()} kg</td>
                            <td className="p-2.5 text-right font-mono text-slate-500 tabular-nums">{val.target.toLocaleString()} kg</td>
                            <td className={`p-2.5 text-right font-mono font-semibold tabular-nums ${variance < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                              {variance >= 0 ? '+' : ''}{variance.toLocaleString()} kg
                            </td>
                            <td className="p-2.5 text-right font-mono font-bold text-blue-700 tabular-nums">{ach !== null ? `${ach}%` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono tabular-nums">{wst !== null ? `${wst}%` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono text-emerald-700 font-semibold tabular-nums">{yld !== null ? `${yld}%` : 'N/A'}</td>
                            <td className="p-2.5 text-center">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                kpiStatus === 'Critical'
                                  ? 'bg-rose-100 text-rose-800'
                                  : kpiStatus === 'Warning'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-800'
                              }`}>
                                {kpiStatus}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={9} className="p-4 text-center text-slate-500">
                          No Data Available
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                4. Shift-Wise KPI Comparison
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0f294a] font-mono text-white uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Shift Name</th>
                      <th className="p-2.5 text-right">Logs</th>
                      <th className="p-2.5 text-right">Output (kg)</th>
                      <th className="p-2.5 text-right">Target (kg)</th>
                      <th className="p-2.5 text-right">Variance (kg)</th>
                      <th className="p-2.5 text-right">Ach %</th>
                      <th className="p-2.5 text-right">Wastage %</th>
                      <th className="p-2.5 text-right">Yield %</th>
                      <th className="p-2.5 text-right">Downtime</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {shiftPerformanceRows.length > 0 ? (
                      shiftPerformanceRows.map((sh) => (
                        <tr key={sh.shift_name} className="hover:bg-blue-50/40">
                          <td className="p-2.5 font-semibold text-slate-900">{formatShiftLabel(sh.shift_name)}</td>
                          <td className="p-2.5 text-right font-mono text-slate-600 tabular-nums">{sh.record_count}</td>
                          <td className="p-2.5 text-right font-mono text-slate-900 font-medium tabular-nums">{Number(sh.output_kg).toLocaleString()} kg</td>
                          <td className="p-2.5 text-right font-mono text-slate-500 tabular-nums">{Number(sh.target_kg).toLocaleString()} kg</td>
                          <td className={`p-2.5 text-right font-mono font-semibold tabular-nums ${sh.variance_kg < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                            {sh.variance_kg >= 0 ? '+' : ''}{Number(sh.variance_kg).toLocaleString()} kg
                          </td>
                          <td className="p-2.5 text-right font-mono font-bold text-blue-700 tabular-nums">
                            {sh.target_achievement_pct !== null ? `${sh.target_achievement_pct}%` : 'N/A'}
                          </td>
                          <td className="p-2.5 text-right font-mono tabular-nums">
                            {sh.wastage_pct !== null ? `${sh.wastage_pct}%` : 'N/A'}
                          </td>
                          <td className="p-2.5 text-right font-mono text-emerald-700 font-semibold tabular-nums">
                            {sh.spinning_yield_pct !== null ? `${sh.spinning_yield_pct}%` : 'N/A'}
                          </td>
                          <td className="p-2.5 text-right font-mono text-slate-700 tabular-nums">{sh.downtime_mins}m</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={9} className="p-4 text-center text-slate-500">
                          No Data Available
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                5. Period Target vs Actual Performance Breakdown ({periodPerformanceRows.length} periods)
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-[#0f294a] uppercase text-[10px] text-white">
                    <tr>
                      <th className="p-2.5">Period</th>
                      <th className="p-2.5 text-right">Logs</th>
                      <th className="p-2.5 text-right">Output (kg)</th>
                      <th className="p-2.5 text-right">Target (kg)</th>
                      <th className="p-2.5 text-right">Variance (kg)</th>
                      <th className="p-2.5 text-right">Ach %</th>
                      <th className="p-2.5 text-right">Wastage %</th>
                      <th className="p-2.5 text-right">Yield %</th>
                      <th className="p-2.5 text-right">Downtime</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {periodPerformanceRows.length > 0 ? (
                      periodPerformanceRows.map((p) => (
                        <tr key={p.period} className="hover:bg-blue-50/40">
                          <td className="p-2.5 font-semibold text-slate-900">{p.period}</td>
                          <td className="p-2.5 text-right text-slate-600">{p.record_count}</td>
                          <td className="p-2.5 text-right font-bold text-slate-900">{Number(p.output_kg).toLocaleString()} kg</td>
                          <td className="p-2.5 text-right text-slate-500">{Number(p.target_kg).toLocaleString()} kg</td>
                          <td className={`p-2.5 text-right font-semibold ${p.variance_kg < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                            {p.variance_kg >= 0 ? '+' : ''}{Number(p.variance_kg).toLocaleString()} kg
                          </td>
                          <td className="p-2.5 text-right font-bold text-blue-700">
                            {p.target_achievement_pct !== null ? `${p.target_achievement_pct}%` : 'N/A'}
                          </td>
                          <td className="p-2.5 text-right">{p.wastage_pct !== null ? `${p.wastage_pct}%` : 'N/A'}</td>
                          <td className="p-2.5 text-right text-emerald-700 font-semibold">
                            {p.spinning_yield_pct !== null ? `${p.spinning_yield_pct}%` : 'N/A'}
                          </td>
                          <td className="p-2.5 text-right text-slate-700">{p.downtime_mins}m</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={9} className="p-4 text-center text-slate-500 font-sans">
                          No Data Available
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* ===================================================================== */}
        {/* REPORT 3: MACHINE PERFORMANCE REPORT                                  */}
        {/* ===================================================================== */}
        {activeReportTab === 'machine' && (
          <>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                1. Machine Fleet Performance KPIs
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Active Machines</span>
                  <span className="text-base font-bold font-mono text-slate-900 tabular-nums block mt-0.5">
                    {machinePerformanceData.length}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    {liveAggregates.validCount} machine logs
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Top Output Machine</span>
                  <span className="text-base font-bold font-mono text-blue-800 tabular-nums block mt-0.5">
                    {topOutputMachine ? topOutputMachine.machine_id : 'N/A'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    {topOutputMachine ? `${topOutputMachine.output.toLocaleString()} kg output` : 'No data'}
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Fleet Achievement</span>
                  <span className="text-base font-bold font-mono text-emerald-700 tabular-nums block mt-0.5">
                    {liveAggregates.achPct !== null ? `${liveAggregates.achPct}%` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Yield: {liveAggregates.spinningYieldPct !== null ? `${liveAggregates.spinningYieldPct}%` : 'N/A'}
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-lg border border-blue-200">
                  <span className="text-blue-800 font-semibold block">Total Fleet Downtime</span>
                  <span className="text-base font-bold font-mono text-slate-900 tabular-nums block mt-0.5">
                    {liveAggregates.validCount > 0 ? `${liveAggregates.totalDowntime.toLocaleString()} mins` : 'No Data Available'}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    {currentReportData?.maintenance_incidents?.length || 0} maintenance incident(s)
                  </span>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                2. Individual Machine Performance &amp; Stoppage Analysis
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0f294a] font-mono text-white uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Machine ID</th>
                      <th className="p-2.5">Spinning Stage</th>
                      <th className="p-2.5 text-right">Actual Output</th>
                      <th className="p-2.5 text-right">Planned Target</th>
                      <th className="p-2.5 text-right">Ach %</th>
                      <th className="p-2.5 text-right">Wastage %</th>
                      <th className="p-2.5 text-right">Yield %</th>
                      <th className="p-2.5 text-right">Downtime (mins)</th>
                      <th className="p-2.5 text-right">Active Exceptions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {machinePerformanceData.length > 0 ? (
                      machinePerformanceData.map((m) => {
                        const ach = currentReportData ? m.target_achievement_pct : calculateTargetAchievementPct(m.output, m.target);
                        const wst = currentReportData ? m.wastage_pct : calculateWastagePct(m.wastage, m.input);
                        const yld = currentReportData ? m.spinning_yield_pct : calculateSpinningYieldPct(m.output, m.input);
                        return (
                          <tr key={m.machine_id} className="hover:bg-blue-50/40">
                            <td className="p-2.5 font-bold font-mono text-slate-900">{m.machine_id}</td>
                            <td className="p-2.5 text-slate-700">{m.stage}</td>
                            <td className="p-2.5 text-right font-mono text-slate-900">{m.validCount > 0 ? `${m.output.toLocaleString()} kg` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono text-slate-500">{m.validCount > 0 ? `${m.target.toLocaleString()} kg` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono font-bold text-blue-700">{ach !== null ? `${ach}%` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono text-slate-800">{wst !== null ? `${wst}%` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono text-emerald-700 font-semibold">{yld !== null ? `${yld}%` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono text-slate-700">{m.validCount > 0 ? `${m.downtime}m` : 'N/A'}</td>
                            <td className="p-2.5 text-right font-mono">
                              {m.exceptions > 0 ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                  {m.exceptions} active
                                </span>
                              ) : (
                                <span className="text-emerald-700 font-medium">0</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={9} className="p-4 text-center text-slate-500">
                          No Data Available
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {(currentReportData?.maintenance_incidents?.length || 0) > 0 && (
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                  3. Machine Maintenance &amp; Stoppage Incidents
                </h2>
                <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0f294a] font-mono text-white uppercase text-[10px]">
                      <tr>
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5">Machine</th>
                        <th className="p-2.5">Stage</th>
                        <th className="p-2.5">Shift</th>
                        <th className="p-2.5">Reason</th>
                        <th className="p-2.5">Status</th>
                        <th className="p-2.5 text-right">Duration (mins)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {(currentReportData?.maintenance_incidents ?? []).map((incident, index) => (
                        <tr key={`${incident.machine_id}-${incident.date}-${index}`} className="hover:bg-blue-50/40">
                          <td className="p-2.5">{incident.date}</td>
                          <td className="p-2.5 font-mono font-semibold">{incident.machine_id}</td>
                          <td className="p-2.5">{incident.stage_name}</td>
                          <td className="p-2.5">{formatShiftLabel(incident.shift_name)}</td>
                          <td className="p-2.5">{incident.reason}</td>
                          <td className="p-2.5">{incident.status}</td>
                          <td className="p-2.5 text-right font-mono">{incident.duration_mins}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {/* ===================================================================== */}
        {/* REPORT 4: VALIDATION SUMMARY REPORT                                   */}
        {/* ===================================================================== */}
        {activeReportTab === 'validation' && (
          <>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                1. Data Validation &amp; Quarantine Summary
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-lg">
                  <span className="text-blue-800 block text-[11px] font-semibold">Total Evaluated Records</span>
                  <span className="text-xl font-bold font-mono text-slate-900 block mt-0.5">{validationStats.total_records}</span>
                  <span className="text-[10px] text-slate-500">Manually edited: {validationStats.manually_edited_count}</span>
                </div>
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                  <span className="text-emerald-800 block text-[11px] font-semibold">Valid Approved Records</span>
                  <span className="text-xl font-bold font-mono text-emerald-900 block mt-0.5">{validationStats.valid_records}</span>
                  <span className="text-[10px] text-emerald-700">Passed mathematical &amp; range rules</span>
                </div>
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg">
                  <span className="text-rose-800 block text-[11px] font-semibold">Flagged / Quarantined</span>
                  <span className="text-xl font-bold font-mono text-rose-900 block mt-0.5">{validationStats.flagged_records}</span>
                  <span className="text-[10px] text-rose-700">{validationStats.unresolved_issues_count} unresolved issue(s)</span>
                </div>
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                  <span className="text-blue-800 block text-[11px] font-semibold">Validation Pass Rate</span>
                  <span className="text-xl font-bold font-mono text-blue-900 block mt-0.5">
                    {validationStats.pass_rate_pct !== null ? `${validationStats.pass_rate_pct}%` : 'No Data'}
                  </span>
                  <span className="text-[10px] text-blue-700">Dataset integrity score</span>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                2. Validation Rule Violations Breakdown ({validationErrorBreakdown.length} rule categories)
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0f294a] font-mono text-white uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Rule Code</th>
                      <th className="p-2.5">Field</th>
                      <th className="p-2.5">Severity</th>
                      <th className="p-2.5 text-right">Affected Rows</th>
                      <th className="p-2.5">Diagnostic Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {validationErrorBreakdown.length > 0 ? (
                      validationErrorBreakdown.map((item) => (
                        <tr key={`${item.code}-${item.field}`} className="hover:bg-blue-50/40">
                          <td className="p-2.5 font-mono font-bold text-slate-900">{item.code}</td>
                          <td className="p-2.5 font-mono text-slate-700">{item.field}</td>
                          <td className="p-2.5">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              item.severity === 'CRITICAL' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                            }`}>
                              {item.severity}
                            </span>
                          </td>
                          <td className="p-2.5 text-right font-mono font-bold text-slate-900">{item.count}</td>
                          <td className="p-2.5 text-slate-700">{item.sample_message}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="p-4 text-center text-emerald-700 font-medium">
                          Zero unresolved validation errors found across the active dataset.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                3. Record-Level Validation Audit ({filteredRecords.length} records)
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-[#0f294a] uppercase text-[10px] text-white">
                    <tr>
                      <th className="p-2.5">Order ID</th>
                      <th className="p-2.5">Date</th>
                      <th className="p-2.5">Machine</th>
                      <th className="p-2.5">Stage</th>
                      <th className="p-2.5 text-right">Output</th>
                      <th className="p-2.5 text-right">Target</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5">Validation Issues</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {pagedRecords.length > 0 ? (
                      pagedRecords.map(r => {
                        const unresolved = (r.validation_errors || []).filter(e => !e.is_resolved && !e.resolved);
                        return (
                          <tr key={r.id} className="hover:bg-blue-50/40">
                            <td className="p-2.5 font-bold text-slate-900">{r.production_order_id}</td>
                            <td className="p-2.5 text-slate-600">{r.log_date}</td>
                            <td className="p-2.5 text-slate-800">{r.machine_id}</td>
                            <td className="p-2.5 text-slate-700 font-sans">{r.stage_name}</td>
                            <td className="p-2.5 text-right text-slate-900 font-bold">{r.output_qty_kg.toLocaleString()}</td>
                            <td className="p-2.5 text-right text-slate-500">{r.target_qty_kg.toLocaleString()}</td>
                            <td className="p-2.5">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                r.is_valid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                              }`}>
                                {r.is_valid ? 'VALID' : 'FLAGGED'}
                              </span>
                            </td>
                            <td className="p-2.5 font-sans text-slate-700 max-w-xs">
                              {unresolved.length > 0
                                ? unresolved.map(u => u.message || u.code).join('; ')
                                : 'Passed all checks'}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={8} className="p-4 text-center text-slate-500 font-sans">
                          No Data Available
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {totalPreviewPages > 1 && (
                <div className="no-print mt-3 flex items-center justify-between text-xs text-slate-500">
                  <div>Page {previewPage} of {totalPreviewPages}</div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => setPreviewPage(p => Math.max(1, p - 1))}
                      disabled={previewPage === 1}
                      className="px-2.5 py-1 border border-slate-200 rounded-lg cursor-pointer disabled:opacity-40 hover:bg-slate-50"
                    >
                      Prev
                    </button>
                    <button
                      onClick={() => setPreviewPage(p => Math.min(totalPreviewPages, p + 1))}
                      disabled={previewPage === totalPreviewPages}
                      className="px-2.5 py-1 border border-slate-200 rounded-lg cursor-pointer disabled:opacity-40 hover:bg-slate-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* ===================================================================== */}
        {/* REPORT 5: EXCEPTION SUMMARY REPORT                                    */}
        {/* ===================================================================== */}
        {activeReportTab === 'exceptions' && (
          <>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                1. Exception Analytics Overview
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="p-3 bg-blue-50/50 border border-blue-200 rounded-lg">
                  <span className="text-blue-800 block font-semibold">Total Exceptions</span>
                  <span className="text-xl font-bold font-mono text-slate-900 block mt-0.5">{exceptionStats.total_exceptions}</span>
                  <span className="text-[10px] text-slate-500">Threshold breaches</span>
                </div>
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg">
                  <span className="text-rose-800 block font-semibold">Critical Severity</span>
                  <span className="text-xl font-bold font-mono text-rose-900 block mt-0.5">{exceptionStats.critical_count}</span>
                  <span className="text-[10px] text-rose-700">Immediate attention</span>
                </div>
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                  <span className="text-amber-800 block font-semibold">Warning Severity</span>
                  <span className="text-xl font-bold font-mono text-amber-900 block mt-0.5">{exceptionStats.warning_count}</span>
                  <span className="text-[10px] text-amber-700">Review advised</span>
                </div>
                <div className="p-3 bg-blue-50/50 border border-blue-200 rounded-lg">
                  <span className="text-blue-800 block font-semibold">Open / In Review</span>
                  <span className="text-xl font-bold font-mono text-blue-900 block mt-0.5">{exceptionStats.open_count}</span>
                  <span className="text-[10px] text-slate-500">Pending closure</span>
                </div>
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                  <span className="text-emerald-800 block font-semibold">Resolved</span>
                  <span className="text-xl font-bold font-mono text-emerald-900 block mt-0.5">{exceptionStats.resolved_count}</span>
                  <span className="text-[10px] text-emerald-700">Closed incidents</span>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                2. Exception Category &amp; Severity Breakdown
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0f294a] font-mono text-white uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Exception Category</th>
                      <th className="p-2.5 text-right">Total</th>
                      <th className="p-2.5 text-right">Critical</th>
                      <th className="p-2.5 text-right">Warning</th>
                      <th className="p-2.5 text-right">Open</th>
                      <th className="p-2.5 text-right">Resolved</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {exceptionCategoryBreakdown.length > 0 ? (
                      exceptionCategoryBreakdown.map(cat => (
                        <tr key={cat.category} className="hover:bg-blue-50/40">
                          <td className="p-2.5 font-semibold text-slate-900">{cat.category}</td>
                          <td className="p-2.5 text-right font-mono font-bold text-slate-900">{cat.total}</td>
                          <td className="p-2.5 text-right font-mono text-rose-700 font-semibold">{cat.critical}</td>
                          <td className="p-2.5 text-right font-mono text-amber-700 font-semibold">{cat.warning}</td>
                          <td className="p-2.5 text-right font-mono text-blue-700 font-semibold">{cat.open}</td>
                          <td className="p-2.5 text-right font-mono text-emerald-700 font-semibold">{cat.resolved}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="p-4 text-center text-slate-500">
                          No operational exceptions matched the active filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">
                3. Operational Exceptions &amp; Resolution Log ({filteredExceptions.length} incidents)
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0f294a] font-mono text-white uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Severity</th>
                      <th className="p-2.5">Machine &amp; Stage</th>
                      <th className="p-2.5">Shift &amp; Date</th>
                      <th className="p-2.5">Exception Title &amp; Rule</th>
                      <th className="p-2.5 text-right">Actual vs Threshold</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5">Assigned To</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredExceptions.length > 0 ? (
                      filteredExceptions.map(ex => {
                        const isCrit = ex.severity === 'critical';
                        return (
                          <tr key={ex.id} className="hover:bg-blue-50/40">
                            <td className="p-2.5">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                isCrit ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                              }`}>
                                {ex.severity}
                              </span>
                            </td>
                            <td className="p-2.5">
                              <div className="font-bold font-mono text-slate-900">{ex.machine_id}</div>
                              <div className="text-[11px] text-slate-500">{ex.stage_name}</div>
                            </td>
                            <td className="p-2.5 font-mono text-slate-700">
                              <div>{formatShiftLabel(ex.shift_name)}</div>
                              <div className="text-[10px] text-slate-400">{ex.log_date}</div>
                            </td>
                            <td className="p-2.5">
                              <div className="font-semibold text-slate-900">{ex.title}</div>
                              <div className="text-[10px] text-slate-500 font-mono">{ex.triggering_rule}</div>
                            </td>
                            <td className="p-2.5 text-right font-mono text-slate-800 font-bold">
                              {ex.actual_value} / {ex.threshold_value}
                            </td>
                            <td className="p-2.5 font-semibold text-slate-800">
                              {ex.status}
                            </td>
                            <td className="p-2.5 text-slate-600">
                              {ex.assigned_to || 'Unassigned'}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={7} className="p-4 text-center text-slate-500">
                          No Data Available
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* Official Signatures */}
        <div className="print-signature-block mt-10 pt-6 border-t border-blue-200 grid grid-cols-3 gap-6 text-xs text-center text-slate-600">
          <div>
            <div className="border-t border-slate-400 pt-2 font-semibold text-slate-900">Shift Production In-Charge</div>
            <div className="text-[10px] text-slate-400">Date &amp; Shift Verification</div>
          </div>
          <div>
            <div className="border-t border-slate-400 pt-2 font-semibold text-slate-900">Quality Assurance Specialist</div>
            <div className="text-[10px] text-slate-400">Jugumaya Saha Disha (Lead QA Analyst)</div>
          </div>
          <div>
            <div className="border-t border-slate-400 pt-2 font-semibold text-slate-900">Plant Operations Admin</div>
            <div className="text-[10px] text-slate-400">EuroBangla IT Operations</div>
          </div>
        </div>
      </div>
    </div>
  );
};
