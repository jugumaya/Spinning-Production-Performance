/**
 * Machine Analysis view providing side-by-side same-stage machine benchmarking and
 * shift-level performance variance tables.
 */
// React hooks for local sorting/stage filter state and memoized chart datasets
import React, { useMemo, useState } from 'react';
// Chart.js primitives for horizontal bar comparisons
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, type ChartOptions, type ChartData } from 'chart.js';
// React wrapper rendering Chart.js bar charts
import { Bar } from 'react-chartjs-2';
// Lucide icons for warnings, sort indicators, empty states, and close action
import { AlertTriangle, ArrowUpDown, Info, RotateCcw, X } from 'lucide-react';
// Shared production record and exception alert types
import type { ProductionRecord, PerformanceException } from '../types/index.ts';
// Ordered canonical spinning stage list
import { SPINNING_STAGES } from '../utils/spinningConstants.ts';
// Shared cross-view date range filter control and context hook
import { DateRangeFilter, useSharedDateRange } from './DateRangeFilter.tsx';
// Reusable multi-select spinning stage dropdown
import { MultiSelectStageFilter } from './MultiSelectStageFilter.tsx';
// Machine roster builder and KPI aggregation helpers
import { buildMachineList, computeMachineMetrics, getValidatedRecords, type DateRangeFilter as MachineDateRange } from '../utils/machineComparison.ts';

// Register horizontal bar chart primitives used for all-machine benchmarking.
ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

// Props passed from App.tsx into the Machine Comparison module
interface MachineComparisonSectionProps {
  records?: ProductionRecord[]; // Active dataset production logs
  machinesData?: any[]; // Optional API machine summary rows
  exceptions?: PerformanceException[] | null; // Active dataset exception alerts
  exceptionsAvailable?: boolean; // Whether exception counts finished loading
  activeBatchId?: string | null; // Currently selected batch ID (null when empty)
  onNavigateTab?: (tab: string) => void; // Switches workspace tab (e.g. to Data Import)
  onClose?: () => void; // Optional close handler when rendered embedded
}

// Sortable column keys supported in the Machine Performance Ranking table
type RankingSortField = 'achievementPct' | 'output' | 'yieldPct' | 'wastagePct' | 'downtime' | 'activeExceptionCount';

/**
 * Cross-machine benchmarking workspace comparing output, target variance, achievement %,
 * fiber wastage, downtime, and active exceptions across selected spinning stages and dates.
 */
export const MachineComparisonSection: React.FC<MachineComparisonSectionProps> = ({
  records = [],
  machinesData = [],
  exceptions,
  exceptionsAvailable,
  activeBatchId,
  onNavigateTab,
  onClose
}) => {
  // Shared date range filter synchronized across analytics tabs
  const [dateRangeValue, setDateRangeValue] = useSharedDateRange();
  const startDate = dateRangeValue.fromDate;
  const endDate = dateRangeValue.toDate;
  // Ranking table sort column and direction
  const [rankingSortBy, setRankingSortBy] = useState<RankingSortField>('achievementPct');
  const [rankingSortOrder, setRankingSortOrder] = useState<'asc' | 'desc'>('desc');

  // Active stage filter set (defaults to all 6 canonical spinning stages)
  const [selectedStages, setSelectedStages] = useState<Set<string>>(() => new Set(SPINNING_STAGES));

  // Flag inverted date ranges so invalid bounds show a clear warning banner
  const isDateRangeInvalid = Boolean(startDate && endDate && startDate > endDate);
  // Normalized optional date range passed into machine comparison utilities
  const dateRange: MachineDateRange | undefined = useMemo(() => {
    if (!startDate && !endDate) return undefined;
    return { startDate: startDate || undefined, endDate: endDate || undefined };
  }, [startDate, endDate]);
  // Merge machines seen in validated records, exceptions, and canonical stage rosters.
  const allMachineList = useMemo(
    () =>
      buildMachineList(records, machinesData, exceptions, {
        includeCanonical: activeBatchId !== null
      }),
    [records, machinesData, exceptions, activeBatchId]
  );
  // Canonical stages extended with any custom stages discovered in uploaded records
  const availableStages = useMemo(() => {
    const ordered: string[] = [...SPINNING_STAGES];
    allMachineList.forEach(m => {
      if (m.stage_name && m.stage_name !== 'Unknown Stage' && !ordered.includes(m.stage_name)) {
        ordered.push(m.stage_name);
      }
    });
    return ordered;
  }, [allMachineList]);
  const stageMachineCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    availableStages.forEach(s => {
      counts[s] = 0;
    });
    allMachineList.forEach(m => {
      if (m.stage_name in counts) counts[m.stage_name] += 1;
    });
    return counts;
  }, [allMachineList, availableStages]);
  // Restrict comparison charts and ranking table to machines belonging to currently checked stages.
  const machineList = useMemo(
    () => allMachineList.filter(m => selectedStages.has(m.stage_name)),
    [allMachineList, selectedStages]
  );
  // Pre-filter validated records by date range and stage selection before aggregating per machine.
  const filteredValidRecords = useMemo(
    () =>
      isDateRangeInvalid
        ? []
        : getValidatedRecords(records, dateRange).filter(r =>
            selectedStages.has((r.stage_name || '').trim())
          ),
    [records, dateRange, isDateRangeInvalid, selectedStages]
  );
  const metricsOptions = useMemo(() => ({ dateRange, exceptionsAvailable }), [dateRange, exceptionsAvailable]);
  // Aggregate KPI metrics per machine in deterministic alphabetical ID order for side-by-side charts.
  const machineMetrics = useMemo(
    () => machineList
      .map(machine => computeMachineMetrics(
        machine.machine_id,
        filteredValidRecords,
        exceptions,
        machineList,
        metricsOptions
      ))
      .sort((a, b) => a.machineId.localeCompare(b.machineId)),
    [machineList, filteredValidRecords, exceptions, metricsOptions]
  );

  // Toggles ranking direction on repeat clicks, or defaults lower-is-better metrics (wastage/downtime/exceptions) to ascending.
  const handleRankingSort = (field: RankingSortField) => {
    if (rankingSortBy === field) {
      setRankingSortOrder(order => order === 'desc' ? 'asc' : 'desc');
    } else {
      setRankingSortBy(field);
      setRankingSortOrder(field === 'wastagePct' || field === 'downtime' || field === 'activeExceptionCount' ? 'asc' : 'desc');
    }
  };

  // Sorts machines by the active metric while pushing machines without production data to the bottom.
  const rankedMachines = useMemo(() => [...machineMetrics].sort((a, b) => {
    const valueA = !a.hasData && rankingSortBy !== 'activeExceptionCount' ? null : a[rankingSortBy];
    const valueB = !b.hasData && rankingSortBy !== 'activeExceptionCount' ? null : b[rankingSortBy];
    if (valueA === null && valueB === null) return a.machineId.localeCompare(b.machineId);
    if (valueA === null) return 1;
    if (valueB === null) return -1;
    if (valueA === valueB) return a.machineId.localeCompare(b.machineId);
    return rankingSortOrder === 'desc' ? valueB - valueA : valueA - valueB;
  }), [machineMetrics, rankingSortBy, rankingSortOrder]);

  // Build Chart.js dataset objects for the 4 horizontal comparison cards.
  const labels = machineMetrics.map(machine => machine.machineId);
  const productionData = useMemo(() => ({
    labels,
    datasets: [
      { label: 'Actual Production (kg)', data: machineMetrics.map(m => m.hasData ? m.output : null), backgroundColor: '#2563eb', borderRadius: 4 },
      { label: 'Target Production (kg)', data: machineMetrics.map(m => m.hasData ? m.target : null), backgroundColor: '#94a3b8', borderRadius: 4 }
    ]
  }), [machineMetrics]);
  const differenceData = useMemo(() => ({
    labels,
    datasets: [{
      label: 'Actual - Target (kg)',
      data: machineMetrics.map(m => m.hasData && m.output !== null && m.target !== null ? Number((m.output - m.target).toFixed(2)) : null),
      backgroundColor: machineMetrics.map(m => m.output !== null && m.target !== null && m.output >= m.target ? '#059669' : '#e11d48'),
      borderRadius: 4
    }]
  }), [machineMetrics]);
  const efficiencyData = useMemo(() => ({
    labels,
    datasets: [{ label: 'Target Achievement / Efficiency (%)', data: machineMetrics.map(m => m.hasData ? m.achievementPct : null), backgroundColor: '#0d9488', borderRadius: 4 }]
  }), [machineMetrics]);
  const wastageData = useMemo(() => ({
    labels,
    datasets: [{ label: 'Fiber Wastage (%)', data: machineMetrics.map(m => m.hasData ? m.wastagePct : null), backgroundColor: '#f59e0b', borderRadius: 4 }]
  }), [machineMetrics]);

  // Base Chart.js options for kilogram volume bar charts
  const baseChartOptions: ChartOptions<'bar'> = {
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 10 } } },
      tooltip: { callbacks: { label: context => context.raw === null ? `${context.dataset.label}: No Data Available` : `${context.dataset.label}: ${Number(context.raw).toLocaleString()}` } }
    },
    scales: {
      x: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#64748b', font: { size: 10 } } },
      y: { grid: { display: false }, ticks: { color: '#475569', font: { size: 10 } } }
    }
  };
  // Chart.js options formatting X-axis ticks as percentages for Efficiency and Wastage charts
  const percentageChartOptions: ChartOptions<'bar'> = {
    ...baseChartOptions,
    scales: {
      x: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#64748b', font: { size: 10 }, callback: value => `${value}%` } },
      y: { grid: { display: false }, ticks: { color: '#475569', font: { size: 10 } } }
    }
  };
  // Dynamically scales chart container height based on visible machine count so bars remain readable.
  const chartHeight = Math.max(220, labels.length * 34 + 70);
  // Renders a standardized Chart.js horizontal bar card with an empty-state fallback when no rows qualify.
  const renderChart = (title: string, data: ChartData<'bar'>, options: ChartOptions<'bar'> = baseChartOptions) => (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 min-w-0">
      <h3 className="text-sm font-bold text-slate-900 mb-3">{title}</h3>
      {machineMetrics.some(machine => machine.hasData) ? (
        <div style={{ height: chartHeight }}><Bar data={data} options={options} /></div>
      ) : (
        <div className="h-56 rounded-xl border border-dashed border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-500">No validated production data in this date range.</div>
      )}
    </section>
  );

  return (
    <div className="eb-section-card transition-all">
      {/* Module Header Banner */}
      <div className="eb-section-header flex-col md:flex-row md:items-center">
        <div>
          <h2 className="eb-section-title">Machine Analysis: All Machine Comparison</h2>
          <p className="text-xs text-sky-200 mt-0.5">Compare production, target achievement, and wastage across every available machine in the selected date range.</p>
        </div>
        {onClose && <button onClick={onClose} className="p-1.5 text-sky-200 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer" title="Close Comparison"><X className="w-5 h-5" /></button>}
      </div>

      <div className="p-5 space-y-5">
        {/* Stage & Date Range Filter Toolbar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-2 border-b border-slate-100">
          <div className="text-xs text-slate-500">
            {machineList.length} machine{machineList.length === 1 ? '' : 's'} included across{' '}
            {selectedStages.size === availableStages.length
              ? `all ${availableStages.length} production stages`
              : `${selectedStages.size} selected stage${selectedStages.size === 1 ? '' : 's'}`}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <MultiSelectStageFilter
              stages={availableStages}
              selectedStages={selectedStages}
              onChange={setSelectedStages}
              stageCounts={stageMachineCounts}
              label="Production Stages"
              compact
              align="right"
            />
            <DateRangeFilter value={dateRangeValue} onChange={setDateRangeValue} />
          </div>
        </div>

        {/* Inverted Date Range Warning Banner */}
        {isDateRangeInvalid && <div role="alert" className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-900 flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" /><span>Invalid date range selected: <strong>{startDate}</strong> is after <strong>{endDate}</strong>. Adjust the start or end date to evaluate validated production records.</span></div>}

        {/* Empty State or 4-Chart Benchmarking Grid + Ranking Table */}
        {machineList.length === 0 ? (
          <div className="p-8 rounded-xl border border-slate-200 bg-slate-50 text-center space-y-2.5">
            <Info className="w-8 h-8 text-blue-600 mx-auto" />
            <h3 className="text-sm font-bold text-slate-900">
              {activeBatchId === null
                ? 'No Active Dataset Selected'
                : selectedStages.size === 0
                  ? 'No Production Stages Selected'
                  : 'No Data Available'}
            </h3>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              {activeBatchId === null
                ? 'Select a stored dataset from the Active Dataset bar above or upload a new CSV/XLSX file to compare machine performance.'
                : selectedStages.size === 0
                  ? 'Select one or more Production Stages from the stage filter above to compare machines.'
                  : 'No machines are available in the current production dataset for the selected stages.'}
            </p>
            {selectedStages.size === 0 && activeBatchId !== null && (
              <button
                type="button"
                onClick={() => setSelectedStages(new Set(availableStages))}
                className="eb-btn-primary"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Select All Stages</span>
              </button>
            )}
            {activeBatchId === null && onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('import')}
                className="eb-btn-primary"
              >
                <span>Go to Data Import</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Four Horizontal Bar Comparison Charts */}
            <div className="grid grid-cols-1 2xl:grid-cols-2 gap-4">
              {renderChart('Production Comparison: Actual vs Target', productionData)}
              {renderChart('Production Difference: Actual vs Target', differenceData)}
              {renderChart('Efficiency Comparison: Target Achievement', efficiencyData, percentageChartOptions)}
              {renderChart('Wastage Comparison: Fiber Wastage %', wastageData, percentageChartOptions)}
            </div>

            {/* Sortable Machine Performance Ranking Table */}
            <section className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-2">
                <div><h3 className="text-sm font-bold text-slate-900">Machine Performance Ranking</h3><p className="text-xs text-slate-500 mt-0.5">All machines are ranked together; production stage is shown for reference only.</p></div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {([
                    ['achievementPct', 'Target Ach.'], ['output', 'Output'], ['yieldPct', 'Yield'], ['wastagePct', 'Wastage'], ['downtime', 'Downtime'], ['activeExceptionCount', 'Exceptions']
                  ] as [RankingSortField, string][]).map(([field, label]) => <button key={field} type="button" onClick={() => handleRankingSort(field)} className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${rankingSortBy === field ? 'bg-blue-600 text-white shadow-2xs' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'}`}><span>{label}</span>{rankingSortBy === field && <span className="font-mono">{rankingSortOrder === 'desc' ? '↓' : '↑'}</span>}</button>)}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead><tr className="eb-table-head">
                    <th className="py-3 px-3 w-14 text-center">Rank</th><th className="py-3 px-3">Machine ID</th><th className="py-3 px-3">Spinning Stage</th>
                    <th className="py-3 px-3 text-right">Output (kg) <ArrowUpDown className="inline w-3 h-3" /></th><th className="py-3 px-3 text-right">Target Ach. % <ArrowUpDown className="inline w-3 h-3" /></th><th className="py-3 px-3 text-right">Fiber Wastage <ArrowUpDown className="inline w-3 h-3" /></th><th className="py-3 px-3 text-right">Material Yield % <ArrowUpDown className="inline w-3 h-3" /></th><th className="py-3 px-3 text-right">Downtime (mins) <ArrowUpDown className="inline w-3 h-3" /></th><th className="py-3 px-3 text-center">Active Exceptions <ArrowUpDown className="inline w-3 h-3" /></th><th className="py-3 px-3 text-center">Compare</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-200/70">
                    {rankedMachines.length === 0 ? <tr><td colSpan={10} className="py-6 text-center text-slate-500">No machines in the selected date range.</td></tr> : rankedMachines.map((machine, index) => (
                      <tr key={machine.machineId} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3 text-center">{machine.hasData ? <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full font-mono text-[11px] font-bold ${index === 0 ? 'bg-blue-600 text-white' : index === 1 ? 'bg-blue-100 text-blue-800 border border-blue-200' : 'bg-slate-100 text-slate-700'}`}>#{index + 1}</span> : <span className="text-slate-400">—</span>}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{machine.machineId}</td>
                        <td className="py-2.5 px-3 text-slate-700 font-medium">{machine.stageName || 'Unknown Stage'}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{machine.hasData && machine.output !== null ? `${machine.output.toLocaleString()} kg` : 'No Data Available'}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{machine.hasData && machine.achievementPct !== null ? `${machine.achievementPct}%` : 'N/A'}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{!machine.hasData ? 'No Data Available' : machine.wastage !== null ? <>{machine.wastage.toLocaleString()} kg <span className="text-[10px] text-slate-500">({machine.wastagePct !== null ? `${machine.wastagePct}%` : 'N/A'})</span></> : 'N/A'}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{machine.hasData && machine.yieldPct !== null ? `${machine.yieldPct}%` : 'N/A'}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{machine.hasData && machine.downtime !== null ? `${machine.downtime} mins` : 'N/A'}</td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums">{!machine.hasExceptionData || machine.activeExceptionCount === null ? 'No Data Available' : machine.activeExceptionCount}</td>
                        <td className="py-2.5 px-3 text-center"><span className="text-[10px] text-blue-700 font-semibold">Included</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
