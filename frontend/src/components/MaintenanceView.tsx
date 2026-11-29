/**
 * Maintenance Analysis workspace tracking scheduled vs. unscheduled downtime incidents,
 * ISO stoppage reason codes, technician assignments, and MTTR KPIs.
 */
import React, { useState, useMemo } from 'react';
import {
  Wrench,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Filter,
  Search,
  RotateCcw,
  Plus,
  Download,
  X,
  User,
  Tag,
  Check,
  Zap,
  Cog
} from 'lucide-react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';
import {
  DowntimeReasonCategory,
  DowntimeReasonCode,
  DowntimeType,
  MaintenanceIncident,
  MaintenanceStatus,
  MaintenanceSummary,
  SpinningStage
} from '../types/index.ts';
import {
  MACHINE_STAGE_MAPPING,
  PLANT_MACHINES,
  STANDARD_REASON_CODES
} from '../utils/maintenanceConstants.ts';
import { DateRangeFilter, DATE_RANGE_DEFAULT, isInDateRange, useSharedDateRange } from './DateRangeFilter.tsx';
import { SPINNING_STAGES, getCanonicalStageForMachine, formatShiftLabel } from '../utils/spinningConstants.ts';
import { MultiSelectStageFilter } from './MultiSelectStageFilter.tsx';
import { downloadTextFile, escapeCsvCell } from '../utils/download.ts'; // Shared CSV Blob download & cell sanitizer

// Register ChartJS elements
ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend
);

interface MaintenanceViewProps {
  incidents: MaintenanceIncident[];
  summary: MaintenanceSummary;
  maintenanceDataError?: string | null;
  hasLoadedMaintenanceData?: boolean;
  reasonCodes: DowntimeReasonCode[];
  activeBatchId?: string | null;
  onNavigateTab?: (tab: string) => void;
  onLogIncident: (incidentData: Partial<MaintenanceIncident>) => Promise<void>;
  onUpdateIncident: (id: string, updates: Partial<MaintenanceIncident>) => Promise<void>;
  onDeleteIncident: (id: string) => Promise<void>;
}

/**
 * Renders the Maintenance Analysis & Downtime Tracking workspace.
 * Displays MTTR and scheduled/unscheduled downtime KPIs, interactive stage/category charts,
 * filterable stoppage logs, new incident logging, detail inspection, and ISO reason code catalogs.
 */
export const MaintenanceView: React.FC<MaintenanceViewProps> = ({
  incidents,
  summary,
  maintenanceDataError = null,
  hasLoadedMaintenanceData = true,
  reasonCodes = STANDARD_REASON_CODES,
  activeBatchId,
  onNavigateTab,
  onLogIncident,
  onUpdateIncident,
  onDeleteIncident
}) => {
  // Interactive toolbar filter state (stages default to all canonical spinning stages)
  const [selectedStages, setSelectedStages] = useState<Set<string>>(() => new Set(SPINNING_STAGES));
  const [hasManualStageSelection, setHasManualStageSelection] = useState<boolean>(false);
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedMachine, setSelectedMachine] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateRange, setDateRange] = useSharedDateRange();

  // Modal visibility, toast banners, and two-step delete confirmation state
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [activeDetailIncident, setActiveDetailIncident] = useState<MaintenanceIncident | null>(null);
  const [isCatalogModalOpen, setIsCatalogModalOpen] = useState(false);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isMutatingDetail, setIsMutatingDetail] = useState<boolean>(false);

  // Controlled form state for logging a new scheduled or unscheduled downtime incident
  const [formType, setFormType] = useState<DowntimeType>('unscheduled');
  const [formMachine, setFormMachine] = useState<string>('RF-03');
  const [formStage, setFormStage] = useState<SpinningStage>(MACHINE_STAGE_MAPPING['RF-03'] || 'Ring Spinning');
  const [formShift, setFormShift] = useState<string>('Shift A');
  const [formDate, setFormDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [formDuration, setFormDuration] = useState<number>(30);
  const [formReasonCode, setFormReasonCode] = useState<string>('ELEC-INV');
  const [formCustomReasonCode, setFormCustomReasonCode] = useState<string>('');
  const [formCategory, setFormCategory] = useState<DowntimeReasonCategory>('Electrical');
  const [formDescription, setFormDescription] = useState<string>('');
  const [formCorrectiveAction, setFormCorrectiveAction] = useState<string>('');
  const [formTechnician, setFormTechnician] = useState<string>('Engr. Al-Amin');
  const [formStatus, setFormStatus] = useState<MaintenanceStatus>('Resolved');
  const [formOrderId, setFormOrderId] = useState<string>('PO-2026-1042');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Shows a temporary emerald confirmation banner and clears any stale error toast
  const showToast = (msg: string) => {
    setErrorToast(null);
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), 3500);
  };

  // Shows a temporary rose alert banner when logging, updating, deleting, or exporting fails
  const showErrorToast = (msg: string) => {
    setSuccessToast(null);
    setErrorToast(msg);
    setTimeout(() => setErrorToast(null), 5000);
  };

  // Build the ordered stage list by appending any custom stage names seen in loaded incidents
  const availableStages = useMemo(() => {
    const ordered: string[] = [...SPINNING_STAGES];
    incidents.forEach(inc => {
      const s = (inc.stage_name || '').trim();
      if (s && !ordered.includes(s)) ordered.push(s);
    });
    return ordered;
  }, [incidents]);

  // Keep all stages selected automatically until the user manually narrows the stage filter
  React.useEffect(() => {
    if (!hasManualStageSelection) {
      setSelectedStages(new Set(availableStages));
    }
  }, [availableStages, hasManualStageSelection]);

  // Count how many maintenance incidents exist per spinning stage for filter badge display
  const stageIncidentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    availableStages.forEach(s => {
      counts[s] = 0;
    });
    incidents.forEach(inc => {
      const s = (inc.stage_name || '').trim();
      if (s) counts[s] = (counts[s] || 0) + 1;
    });
    return counts;
  }, [incidents, availableStages]);

  const isAllStagesSelected = useMemo(
    () => availableStages.length > 0 && availableStages.every(s => selectedStages.has(s)),
    [availableStages, selectedStages]
  );

  // Tracks whether the user customized the stage selection away from "all stages"
  const handleStageFilterChange = (next: Set<string>) => {
    setHasManualStageSelection(!(availableStages.length > 0 && availableStages.every(s => next.has(s))));
    setSelectedStages(next);
  };

  // Combine standard plant machines with any additional machine IDs found in maintenance logs
  const allMachineStageEntries = useMemo(() => {
    const map = new Map<string, string>();
    PLANT_MACHINES.forEach(m => {
      map.set(m, MACHINE_STAGE_MAPPING[m] || getCanonicalStageForMachine(m) || 'Ring Spinning');
    });
    incidents.forEach(inc => {
      const m = (inc.machine_id || '').trim();
      if (m && !map.has(m)) {
        map.set(m, (inc.stage_name || '').trim() || getCanonicalStageForMachine(m) || 'Ring Spinning');
      }
    });
    return Array.from(map.entries()).map(([machine_id, stage_name]) => ({ machine_id, stage_name }));
  }, [incidents]);

  // Restrict the Machine Unit dropdown to machines belonging to currently selected stages
  const machineFilterOptions = useMemo(() => {
    return allMachineStageEntries.filter(m => selectedStages.has(m.stage_name));
  }, [allMachineStageEntries, selectedStages]);

  const isFiltered =
    dateRange.preset !== 'all' ||
    Boolean(dateRange.fromDate || dateRange.toDate) ||
    !isAllStagesSelected ||
    selectedType !== 'all' ||
    selectedMachine !== 'all' ||
    selectedCategory !== 'all' ||
    selectedStatus !== 'all' ||
    searchQuery.trim() !== '';

  // Restores all stage, classification, machine, category, status, search, and date filters
  const handleResetFilters = () => {
    setHasManualStageSelection(false);
    setSelectedStages(new Set(availableStages));
    setSelectedType('all');
    setSelectedMachine('all');
    setSelectedCategory('all');
    setSelectedStatus('all');
    setSearchQuery('');
    setDateRange(DATE_RANGE_DEFAULT);
  };

  // Automatically maps the selected machine ID to its spinning stage in the New Incident modal
  const handleMachineSelect = (mId: string) => {
    setFormMachine(mId);
    const mapped =
      MACHINE_STAGE_MAPPING[mId] ||
      getCanonicalStageForMachine(mId) ||
      (allMachineStageEntries.find(e => e.machine_id === mId)?.stage_name as SpinningStage | undefined);
    if (mapped) {
      setFormStage(mapped);
    }
  };

  // Automatically sets root-cause category and scheduled/unscheduled type from the selected ISO code
  const handleReasonCodeChange = (codeVal: string) => {
    setFormReasonCode(codeVal);
    const found = reasonCodes.find(r => r.code === codeVal);
    if (found) {
      setFormCategory(found.category);
      setFormType(found.default_type);
    }
  };

  // Applies date range, stage, classification, machine, category, status, and keyword filters
  const filteredIncidents = useMemo(() => {
    return incidents.filter(inc => {
      if (!isInDateRange(inc.log_date, dateRange)) return false;
      if (!selectedStages.has((inc.stage_name || '').trim())) return false;
      if (selectedType !== 'all' && inc.downtime_type !== selectedType) return false;
      if (selectedMachine !== 'all' && inc.machine_id !== selectedMachine) return false;
      if (selectedCategory !== 'all' && inc.reason_category !== selectedCategory) return false;
      if (selectedStatus !== 'all' && inc.status !== selectedStatus) return false;
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const match =
          inc.machine_id.toLowerCase().includes(q) ||
          inc.reason_code.toLowerCase().includes(q) ||
          inc.description.toLowerCase().includes(q) ||
          inc.technician_name.toLowerCase().includes(q) ||
          (inc.corrective_action && inc.corrective_action.toLowerCase().includes(q)) ||
          (inc.production_order_id && inc.production_order_id.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });
  }, [incidents, selectedStages, selectedType, selectedMachine, selectedCategory, selectedStatus, searchQuery, dateRange]);

  // Validates and submits a new maintenance stoppage record to the backend API
  const handleSubmitNewIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formMachine || formDuration <= 0) return;

    setIsSubmitting(true);
    try {
      const finalCode = formReasonCode === 'CUSTOM' ? formCustomReasonCode.trim() : formReasonCode;
      await onLogIncident({
        machine_id: formMachine,
        stage_name: formStage,
        shift_name: formShift,
        log_date: formDate,
        duration_mins: Number(formDuration),
        downtime_type: formType,
        reason_code: finalCode || 'MECH-GEN',
        reason_category: formCategory,
        description: formDescription.trim() || `${formType === 'scheduled' ? 'Scheduled maintenance' : 'Unscheduled breakdown'} on ${formMachine}`,
        corrective_action: formCorrectiveAction.trim(),
        technician_name: formTechnician.trim() || 'Assigned Technician',
        status: formStatus,
        production_order_id: formOrderId.trim()
      });
      setIsLogModalOpen(false);
      showToast(`Downtime incident logged successfully for ${formMachine}!`);
      // Reset free-text fields after saving while preserving convenient defaults for repeat entries
      setFormDescription('');
      setFormCorrectiveAction('');
      setFormCustomReasonCode('');
    } catch (err: any) {
      showErrorToast(`Failed to log downtime incident: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Builds and downloads a UTF-8 BOM CSV containing filter metadata and filtered stoppage rows
  const handleExportMaintenanceCSV = () => {
    if (filteredIncidents.length === 0) {
      showErrorToast('No maintenance records match current filters to export.');
      return;
    }

    const headers = [
      'Incident ID',
      'Date',
      'Machine ID',
      'Spinning Stage',
      'Shift',
      'Classification Type',
      'Reason Code',
      'Reason Category',
      'Downtime Duration (mins)',
      'Status',
      'Assigned Technician',
      'Order Ref',
      'Description / Symptom',
      'Corrective Action'
    ];

    const rows = filteredIncidents.map(inc => [
      inc.id,
      inc.log_date,
      inc.machine_id,
      escapeCsvCell(inc.stage_name),
      escapeCsvCell(formatShiftLabel(inc.shift_name)),
      inc.downtime_type.toUpperCase(),
      inc.reason_code,
      escapeCsvCell(inc.reason_category),
      inc.duration_mins,
      inc.status,
      escapeCsvCell(inc.technician_name),
      escapeCsvCell(inc.production_order_id || ''),
      escapeCsvCell(inc.description),
      escapeCsvCell(inc.corrective_action || '')
    ]);

    const selectedStageLabel = isAllStagesSelected
      ? 'All Stages'
      : availableStages.filter(s => selectedStages.has(s)).join(', ') || 'None';
    const metadata = [
      '# EUROBANGLA IT - SPINNING MACHINE MAINTENANCE LOG',
      `# Export Timestamp: ${new Date().toISOString()}`,
      `# Filter Criteria: Stages=${selectedStageLabel} | Type=${selectedType} | Machine=${selectedMachine} | Category=${selectedCategory} | Status=${selectedStatus}`,
      `# Total Records: ${filteredIncidents.length} | Scheduled: ${summary.scheduled_downtime_mins} mins | Unscheduled: ${summary.unscheduled_downtime_mins} mins`,
      ''
    ].join('\n');

    const csvContent = '\uFEFF' + metadata + '\n' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    // Trigger UTF-8 BOM CSV download and release temporary object URL via shared helper
    downloadTextFile(
      csvContent,
      `EuroBangla_Maintenance_Log_${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8;'
    );
    showToast(`Maintenance log (${filteredIncidents.length} records) downloaded as CSV!`);
  };

  // -------------------------------------------------------------
  // Visual Chart 1: Scheduled vs. Unscheduled Downtime by Stage
  // -------------------------------------------------------------
  const stagesList = useMemo(
    () => availableStages.filter(s => selectedStages.has(s)),
    [availableStages, selectedStages]
  );
  // Aggregates scheduled and unscheduled stoppage minutes per spinning stage for stacked bar rendering
  const stageDowntimeData = useMemo(() => {
    const scheduledByStage: Record<string, number> = {};
    const unscheduledByStage: Record<string, number> = {};
    stagesList.forEach(st => {
      scheduledByStage[st] = 0;
      unscheduledByStage[st] = 0;
    });

    filteredIncidents.forEach(inc => {
      const st = inc.stage_name || 'Ring Spinning';
      if (inc.downtime_type === 'scheduled') {
        scheduledByStage[st] = (scheduledByStage[st] || 0) + inc.duration_mins;
      } else {
        unscheduledByStage[st] = (unscheduledByStage[st] || 0) + inc.duration_mins;
      }
    });

    return {
      labels: stagesList,
      datasets: [
        {
          label: 'Scheduled Maintenance (mins)',
          data: stagesList.map(st => scheduledByStage[st] || 0),
          backgroundColor: '#475569', // Slate-600
          borderRadius: 2,
          stack: 'downtime'
        },
        {
          label: 'Unscheduled Breakdown (mins)',
          data: stagesList.map(st => unscheduledByStage[st] || 0),
          backgroundColor: '#e11d48', // Rose-600
          borderRadius: 2,
          stack: 'downtime'
        }
      ]
    };
  }, [filteredIncidents, stagesList]);

  const stageDowntimeOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top' as const,
        align: 'end' as const,
        labels: {
          boxWidth: 10,
          font: { size: 9, family: 'Plus Jakarta Sans', weight: 'bold' as const },
          color: '#334155'
        }
      },
      tooltip: {
        callbacks: {
          label: (ctx: any) => ` ${ctx.dataset.label}: ${ctx.raw} mins`
        }
      }
    },
    scales: {
      x: {
        stacked: true,
        grid: { display: false },
        ticks: { font: { size: 8.5 }, color: '#475569' }
      },
      y: {
        stacked: true,
        beginAtZero: true,
        grid: { color: '#f1f5f9' },
        ticks: {
          font: { size: 8, family: 'JetBrains Mono' },
          color: '#64748b',
          callback: (v: any) => `${v}m`
        }
      }
    }
  };

  // -------------------------------------------------------------
  // Visual Chart 2: Reason Code Category Breakdown
  // -------------------------------------------------------------
  // Sums downtime minutes across the 6 standardized root-cause categories for doughnut chart rendering
  const categoryChartData = useMemo(() => {
    const counts: Record<string, number> = {
      Electrical: 0,
      Mechanical: 0,
      Pneumatic: 0,
      'Preventive / Routine': 0,
      'Operational / Cleaning': 0,
      'Raw Material / Jam': 0
    };

    filteredIncidents.forEach(inc => {
      const cat = inc.reason_category || 'Mechanical';
      counts[cat] = (counts[cat] || 0) + inc.duration_mins;
    });

    const labels = Object.keys(counts);
    const data = Object.values(counts);

    return {
      labels,
      datasets: [
        {
          data,
          backgroundColor: [
            '#f59e0b', // Amber (Electrical)
            '#e11d48', // Rose (Mechanical)
            '#0284c7', // Sky (Pneumatic)
            '#10b981', // Emerald (Preventive)
            '#64748b', // Slate (Operational)
            '#8b5cf6'  // Purple (Raw Material)
          ],
          borderWidth: 1.5,
          borderColor: '#ffffff'
        }
      ]
    };
  }, [filteredIncidents]);

  const categoryChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'right' as const,
        labels: {
          boxWidth: 9,
          font: { size: 8.5, family: 'Plus Jakarta Sans' },
          color: '#334155'
        }
      },
      tooltip: {
        callbacks: {
          label: (ctx: any) => ` ${ctx.label}: ${ctx.raw} mins`
        }
      }
    }
  };

  return (
    <div className="space-y-6">
      {activeBatchId === null && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            <strong className="text-slate-900">No Active Dataset Selected.</strong> Production downtime incidents from uploaded datasets are hidden until you select or upload a dataset.
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('import')}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              Go to Data Import
            </button>
          )}
        </div>
      )}
      {maintenanceDataError && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>{hasLoadedMaintenanceData ? 'Maintenance refresh failed.' : 'Maintenance data is unavailable.'}</strong>{' '}
          {maintenanceDataError}{' '}
          {hasLoadedMaintenanceData && 'Previously loaded values are retained.'}
        </div>
      )}
      {/* Maintenance Header Bar */}
      <div className="eb-page-header">
        <div>
          <h1 className="eb-page-title">
            Maintenance Analysis &amp; Downtime Tracking
          </h1>
          <p className="eb-page-subtitle">
            Scheduled preventive maintenance, unscheduled breakdown tracking, standardized reason codes, and MTTR analysis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() => setIsCatalogModalOpen(true)}
            className="eb-btn-secondary"
          >
            <Tag className="w-3.5 h-3.5 text-slate-500" />
            <span>Reason Code Catalog</span>
          </button>

          <button
            onClick={handleExportMaintenanceCSV}
            className="eb-btn-secondary"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Export Log (CSV)</span>
          </button>

          <button
            onClick={() => setIsLogModalOpen(true)}
            className="eb-btn-primary"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Log Downtime Incident</span>
          </button>
        </div>
      </div>

      {/* Success Notification Banner */}
      {successToast && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-medium flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{successToast}</span>
          </div>
          <button
            onClick={() => setSuccessToast(null)}
            className="text-xs text-emerald-700 hover:text-emerald-900 cursor-pointer font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Inline Error Notification Banner */}
      {errorToast && (
        <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 font-medium flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorToast}</span>
          </div>
          <button
            onClick={() => setErrorToast(null)}
            className="text-xs text-rose-700 hover:text-rose-900 cursor-pointer font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* KPI Metric Strip (1 Row, 4 Responsive Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        {/* Card 1: Total Downtime */}
        <div className="eb-kpi-card">
          <div className="flex items-center justify-between text-slate-500">
            <span className="eb-kpi-label">Total Stoppage Time</span>
            <Clock className="w-4 h-4 text-blue-600" />
          </div>
          <div className="eb-kpi-value mt-2">
            {hasLoadedMaintenanceData ? summary.total_downtime_mins : '—'} {hasLoadedMaintenanceData && <span className="text-sm font-sans font-normal text-slate-500">mins</span>}
          </div>
          <div className="eb-kpi-subtext mt-1 flex items-center justify-between">
            <span>{hasLoadedMaintenanceData ? `${summary.total_incidents} logged incidents` : 'Incident count unavailable'}</span>
            <span className="font-mono text-blue-700 font-semibold">{hasLoadedMaintenanceData ? `${summary.in_progress_count} active` : '—'}</span>
          </div>
        </div>

        {/* Card 2: Scheduled Maintenance */}
        <div className="eb-kpi-card">
          <div className="flex items-center justify-between text-slate-500">
            <span className="eb-kpi-label">Scheduled Maintenance</span>
            <Cog className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="eb-kpi-value mt-2">
            {hasLoadedMaintenanceData ? summary.scheduled_downtime_mins : '—'} {hasLoadedMaintenanceData && <span className="text-sm font-sans font-normal text-slate-500">mins</span>}
          </div>
          <div className="eb-kpi-subtext mt-1 flex items-center justify-between">
            <span className="text-emerald-700 font-semibold font-mono">{hasLoadedMaintenanceData ? `${summary.scheduled_percentage}% share` : '—'}</span>
            <span>Preventive &amp; Cleaning</span>
          </div>
        </div>

        {/* Card 3: Unscheduled Breakdowns */}
        <div className="eb-kpi-card">
          <div className="flex items-center justify-between text-slate-500">
            <span className="eb-kpi-label">Unscheduled Breakdowns</span>
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="eb-kpi-value text-rose-700 mt-2">
            {hasLoadedMaintenanceData ? summary.unscheduled_downtime_mins : '—'} {hasLoadedMaintenanceData && <span className="text-sm font-sans font-normal text-slate-500">mins</span>}
          </div>
          <div className="eb-kpi-subtext mt-1 flex items-center justify-between">
            <span className="text-rose-700 font-semibold font-mono">{hasLoadedMaintenanceData ? `${summary.unscheduled_percentage}% of total` : '—'}</span>
            <span>Trips &amp; Mech Failures</span>
          </div>
        </div>

        {/* Card 4: MTTR / Top Affected Machine */}
        <div className="eb-kpi-card">
          <div className="flex items-center justify-between text-slate-500">
            <span className="eb-kpi-label">MTTR &amp; Top Bottleneck</span>
            <Zap className="w-4 h-4 text-amber-600" />
          </div>
          <div className="eb-kpi-value mt-2">
            {hasLoadedMaintenanceData ? summary.mttr_mins : '—'} {hasLoadedMaintenanceData && <span className="text-sm font-sans font-normal text-slate-500">mins MTTR</span>}
          </div>
          <div className="eb-kpi-subtext mt-1 flex items-center justify-between">
            <span>Machine: <strong className="font-mono text-slate-900">{hasLoadedMaintenanceData ? summary.highest_downtime_machine : '—'}</strong></span>
            <span>Top: <strong className="font-mono text-blue-700">{hasLoadedMaintenanceData ? summary.most_frequent_reason : '—'}</strong></span>
          </div>
        </div>
      </div>

      {/* Visual Analytics Section (Dual Charts) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Chart 1: Scheduled vs Unscheduled by Stage */}
        <div className="eb-section-card p-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Scheduled vs. Unscheduled Downtime by Stage
              </h2>
              <p className="text-xs text-slate-500">Total duration distribution across spinning sequence</p>
            </div>
            <span className="text-[11px] font-mono text-slate-500">Stacked Minutes</span>
          </div>
          <div className="h-56 w-full">
            <Bar data={stageDowntimeData} options={stageDowntimeOptions} />
          </div>
        </div>

        {/* Chart 2: Downtime by Root-Cause Reason Category */}
        <div className="eb-section-card p-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Downtime Duration by Root-Cause Category
              </h2>
              <p className="text-xs text-slate-500">Pareto distribution of maintenance causes</p>
            </div>
            <span className="text-[11px] font-mono text-slate-500">Category Share</span>
          </div>
          <div className="h-56 w-full flex items-center justify-center">
            <Doughnut data={categoryChartData} options={categoryChartOptions} />
          </div>
        </div>
      </div>

      {/* Interactive Filter Toolbar */}
      <div className="eb-toolbar-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
            <Filter className="w-3.5 h-3.5 text-blue-600" />
            <span>Filter Maintenance Incidents</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-mono">
              Showing <strong className="text-slate-900">{filteredIncidents.length}</strong> of{' '}
              <strong className="text-slate-700">{incidents.length}</strong> logs
            </span>
            {isFiltered && (
              <button
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-800 font-medium cursor-pointer ml-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <DateRangeFilter value={dateRange} onChange={setDateRange} />
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Production Stages:</span>
            <MultiSelectStageFilter
              stages={availableStages}
              selectedStages={selectedStages}
              onChange={handleStageFilterChange}
              stageCounts={stageIncidentCounts}
              label="Production Stages"
              compact
              align="right"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          {/* Keyword Search */}
          <div className="relative">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Search Incidents</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                placeholder="Machine, code, tech, order..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="eb-input w-full pl-8 pr-2.5 py-1.5"
              />
            </div>
          </div>

          {/* Type Filter */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Classification Type</label>
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="eb-input w-full px-2.5 py-1.5"
            >
              <option value="all">All Classifications</option>
              <option value="scheduled">Scheduled Maintenance</option>
              <option value="unscheduled">Unscheduled Breakdown</option>
            </select>
          </div>

          {/* Machine Filter */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Machine Unit</label>
            <select
              value={selectedMachine}
              onChange={(e) => setSelectedMachine(e.target.value)}
              className="eb-input w-full px-2.5 py-1.5"
            >
              <option value="all">All Machines ({machineFilterOptions.length})</option>
              {machineFilterOptions.map(m => (
                <option key={m.machine_id} value={m.machine_id}>
                  {m.machine_id} ({m.stage_name})
                </option>
              ))}
            </select>
          </div>

          {/* Reason Category Filter */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Root-Cause Category</label>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="eb-input w-full px-2.5 py-1.5"
            >
              <option value="all">All Categories</option>
              <option value="Electrical">Electrical</option>
              <option value="Mechanical">Mechanical</option>
              <option value="Pneumatic">Pneumatic</option>
              <option value="Preventive / Routine">Preventive / Routine</option>
              <option value="Operational / Cleaning">Operational / Cleaning</option>
              <option value="Raw Material / Jam">Raw Material / Jam</option>
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Lifecycle Status</label>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="eb-input w-full px-2.5 py-1.5"
            >
              <option value="all">All Statuses</option>
              <option value="In Progress">In Progress</option>
              <option value="Resolved">Resolved</option>
              <option value="Scheduled">Scheduled</option>
            </select>
          </div>
        </div>
      </div>

      {/* Incidents Data Table */}
      <div className="eb-section-card">
        <div className="eb-section-header">
          <div className="flex items-center gap-2.5">
            <Wrench className="w-5 h-5 text-sky-300" />
            <h2 className="eb-section-title">
              Downtime Incident Log ({filteredIncidents.length} items)
            </h2>
          </div>
          <span className="text-sky-200 font-mono text-xs">
            ISO spinning stoppage codes &amp; MTTR ledger
          </span>
        </div>

        {filteredIncidents.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500 space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
            <div className="font-semibold text-slate-900">No maintenance downtime incidents match criteria</div>
            <p className="text-slate-500">Try clearing filters or click "Log Downtime Incident" to record a new stoppage.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="eb-table-head whitespace-nowrap">
                <tr>
                  <th className="py-3 px-4 w-28">Log ID</th>
                  <th className="py-3 px-3">Machine / Stage</th>
                  <th className="py-3 px-3">Classification</th>
                  <th className="py-3 px-3">Reason Code &amp; Root Cause</th>
                  <th className="py-3 px-3 text-right">Duration</th>
                  <th className="py-3 px-3">Shift &amp; Date</th>
                  <th className="py-3 px-3">Technician</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {filteredIncidents.map((inc) => {
                  const isScheduled = inc.downtime_type === 'scheduled';
                  return (
                    <tr key={inc.id} className="hover:bg-slate-50/80 transition-colors">
                      {/* ID */}
                      <td className="p-3 font-mono text-[11px] font-semibold text-slate-900 whitespace-nowrap">
                        {inc.id}
                      </td>

                      {/* Machine & Stage */}
                      <td className="p-3 whitespace-nowrap">
                        <div className="font-bold text-slate-900 font-mono">{inc.machine_id}</div>
                        <div className="text-[11px] text-slate-500">{inc.stage_name}</div>
                      </td>

                      {/* Classification Badge */}
                      <td className="p-3 whitespace-nowrap">
                        {isScheduled ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-300">
                            <Cog className="w-3 h-3 text-slate-500" />
                            <span>SCHEDULED</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            <AlertTriangle className="w-3 h-3 text-rose-600" />
                            <span>BREAKDOWN</span>
                          </span>
                        )}
                      </td>

                      {/* Reason Code & Details */}
                      <td className="p-3 max-w-xs">
                        <div className="flex items-center gap-1.5 font-mono text-[11px]">
                          <span className="font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                            {inc.reason_code}
                          </span>
                          <span className="text-slate-500">· {inc.reason_category}</span>
                        </div>
                        <p className="text-slate-700 text-xs mt-1 line-clamp-1" title={inc.description}>
                          {inc.description}
                        </p>
                      </td>

                      {/* Duration */}
                      <td className="p-3 text-right whitespace-nowrap font-mono tabular-nums">
                        <span className="text-sm font-bold text-slate-900">{inc.duration_mins}</span>
                        <span className="text-[10px] text-slate-500 ml-1">mins</span>
                      </td>

                      {/* Shift & Date */}
                      <td className="p-3 whitespace-nowrap font-mono text-[11px] text-slate-600">
                        <div>{inc.log_date}</div>
                        <div className="text-[10px] text-slate-400">{formatShiftLabel(inc.shift_name)}</div>
                      </td>

                      {/* Technician */}
                      <td className="p-3 whitespace-nowrap text-slate-700">
                        <div className="flex items-center gap-1 text-xs">
                          <User className="w-3 h-3 text-slate-400" />
                          <span>{inc.technician_name}</span>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="p-3 whitespace-nowrap">
                        <select
                          value={inc.status}
                          onChange={(e) => onUpdateIncident(inc.id, { status: e.target.value as MaintenanceStatus })}
                          className={`text-xs px-2 py-1 rounded font-semibold border ${
                            inc.status === 'Resolved'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : inc.status === 'In Progress'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-800 border-slate-300'
                          }`}
                        >
                          <option value="Resolved">Resolved</option>
                          <option value="In Progress">In Progress</option>
                          <option value="Scheduled">Scheduled</option>
                        </select>
                      </td>

                      {/* Actions */}
                      <td className="p-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => setActiveDetailIncident(inc)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded transition-colors cursor-pointer"
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ------------------------------------------------------------- */}
      {/* Modal 1: Log Downtime Incident Form Modal                     */}
      {/* ------------------------------------------------------------- */}
      {isLogModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="eb-modal-card max-w-2xl w-full animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]">
            <div className="eb-modal-header">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-sky-300">
                  <Wrench className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Log Machine Downtime Incident</h3>
                  <p className="text-xs text-sky-200">Record scheduled preventive work or unscheduled machine breakdown</p>
                </div>
              </div>
              <button
                onClick={() => setIsLogModalOpen(false)}
                className="text-slate-300 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitNewIncident} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {/* Classification Type Selector (Scheduled vs Unscheduled) */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  Downtime Classification Type
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setFormType('unscheduled')}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                      formType === 'unscheduled'
                        ? 'border-rose-600 bg-rose-50/40 ring-1 ring-rose-600'
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700">
                      <AlertTriangle className="w-4 h-4" />
                      <span>Unscheduled Breakdown</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Unexpected trip, motor fault, bearing seizure, or component failure.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormType('scheduled')}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                      formType === 'scheduled'
                        ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600'
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Cog className="w-4 h-4 text-blue-600" />
                      <span>Scheduled Maintenance</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Planned preventive lubrication, cot buffing, cleaning, or lot changeover.
                    </p>
                  </button>
                </div>
              </div>

              {/* Machine Unit & Stage Auto-fill */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Machine Unit ID <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formMachine}
                    onChange={(e) => handleMachineSelect(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded text-slate-900 font-mono font-semibold"
                  >
                    {allMachineStageEntries.map(m => (
                      <option key={m.machine_id} value={m.machine_id}>
                        {m.machine_id} ({m.stage_name})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Spinning Stage (Auto-Mapped)
                  </label>
                  <input
                    type="text"
                    disabled
                    value={formStage}
                    className="w-full px-3 py-1.5 border border-slate-200 bg-slate-100 rounded text-slate-700 font-medium"
                  >
                  </input>
                </div>
              </div>

              {/* Date, Shift, & Duration */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Log Date</label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded font-mono text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Production Shift</label>
                  <select
                    value={formShift}
                    onChange={(e) => setFormShift(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded text-slate-900 font-medium"
                  >
                    <option value="Shift A">Shift A (Morning Shift) · 06:00–14:00</option>
                    <option value="Shift B">Shift B (Evening Shift) · 14:00–22:00</option>
                    <option value="Shift C">Shift C (Night Shift) · 22:00–06:00</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Duration (Minutes) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="480"
                    required
                    value={formDuration}
                    onChange={(e) => setFormDuration(Math.max(1, parseInt(e.target.value) || 0))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded font-mono text-slate-900 font-bold"
                  />
                </div>
              </div>

              {/* Reason Code & Category Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Standard Reason Code <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formReasonCode}
                    onChange={(e) => handleReasonCodeChange(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded font-mono text-slate-900"
                  >
                    <optgroup label="Electrical Stoppages">
                      {reasonCodes.filter(r => r.category === 'Electrical').map(r => (
                        <option key={r.code} value={r.code}>{r.code} - {r.name}</option>
                      ))}
                    </optgroup>
                    <optgroup label="Mechanical Stoppages">
                      {reasonCodes.filter(r => r.category === 'Mechanical').map(r => (
                        <option key={r.code} value={r.code}>{r.code} - {r.name}</option>
                      ))}
                    </optgroup>
                    <optgroup label="Pneumatic Stoppages">
                      {reasonCodes.filter(r => r.category === 'Pneumatic').map(r => (
                        <option key={r.code} value={r.code}>{r.code} - {r.name}</option>
                      ))}
                    </optgroup>
                    <optgroup label="Preventive Maintenance">
                      {reasonCodes.filter(r => r.category === 'Preventive / Routine').map(r => (
                        <option key={r.code} value={r.code}>{r.code} - {r.name}</option>
                      ))}
                    </optgroup>
                    <optgroup label="Operational & Cleaning">
                      {reasonCodes.filter(r => r.category === 'Operational / Cleaning').map(r => (
                        <option key={r.code} value={r.code}>{r.code} - {r.name}</option>
                      ))}
                    </optgroup>
                    <optgroup label="Raw Material / Jam">
                      {reasonCodes.filter(r => r.category === 'Raw Material / Jam').map(r => (
                        <option key={r.code} value={r.code}>{r.code} - {r.name}</option>
                      ))}
                    </optgroup>
                    <option value="CUSTOM">+ Custom / User-Defined Code</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Reason Category</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as DowntimeReasonCategory)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded text-slate-900"
                  >
                    <option value="Mechanical">Mechanical</option>
                    <option value="Electrical">Electrical</option>
                    <option value="Pneumatic">Pneumatic</option>
                    <option value="Preventive / Routine">Preventive / Routine</option>
                    <option value="Operational / Cleaning">Operational / Cleaning</option>
                    <option value="Raw Material / Jam">Raw Material / Jam</option>
                  </select>
                </div>
              </div>

              {/* Custom Reason Code if chosen */}
              {formReasonCode === 'CUSTOM' && (
                <div>
                  <label className="block font-semibold text-blue-700 mb-1">
                    Custom Reason Code Identifier
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. MECH-GEAR-02 or QUAL-NEP"
                    value={formCustomReasonCode}
                    onChange={(e) => setFormCustomReasonCode(e.target.value.toUpperCase())}
                    className="eb-input w-full px-3 py-1.5 border-blue-300 font-mono text-slate-900"
                  />
                </div>
              )}

              {/* Technician & Order Ref */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Assigned Technician / Lead Engineer
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Engr. Al-Amin"
                    value={formTechnician}
                    onChange={(e) => setFormTechnician(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Production Order Reference (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. PO-2026-1042"
                    value={formOrderId}
                    onChange={(e) => setFormOrderId(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded font-mono text-slate-900"
                  />
                </div>
              </div>

              {/* Description & Symptoms */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Incident Description & Root Cause Symptoms <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder="Describe machine behavior, alarm code displayed, vibration, or parts inspected..."
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded text-slate-900 resize-none font-sans"
                />
              </div>

              {/* Corrective Action Taken */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Corrective Action Taken & Replacement Parts
                </label>
                <textarea
                  rows={2}
                  placeholder="Parts replaced, adjustments executed, or post-repair calibration results..."
                  value={formCorrectiveAction}
                  onChange={(e) => setFormCorrectiveAction(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded text-slate-900 resize-none font-sans"
                />
              </div>

              {/* Status */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Incident Status</label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as MaintenanceStatus)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded text-slate-900 font-semibold"
                >
                  <option value="Resolved">Resolved (Machine Back in Production)</option>
                  <option value="In Progress">In Progress (Active Maintenance)</option>
                  <option value="Scheduled">Scheduled (Planned Window)</option>
                </select>
              </div>

              {/* Form Actions */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsLogModalOpen(false)}
                  className="eb-btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="eb-btn-primary px-5 py-2"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSubmitting ? 'Saving...' : 'Save Downtime Incident'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* Modal 2: Incident Detail & Root Cause Modal                   */}
      {/* ------------------------------------------------------------- */}
      {activeDetailIncident && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="eb-modal-card max-w-xl w-full animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[85vh]">
            <div className="eb-modal-header">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/15 text-sky-300 flex items-center justify-center">
                  <Wrench className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white font-mono">
                    {activeDetailIncident.id} · {activeDetailIncident.machine_id}
                  </h3>
                  <p className="text-xs text-sky-200">{activeDetailIncident.stage_name} · {formatShiftLabel(activeDetailIncident.shift_name)}</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setConfirmDeleteId(null);
                  setActiveDetailIncident(null);
                }}
                className="text-slate-300 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {/* Top Meta Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-semibold">Classification</span>
                  <span className={`font-bold block mt-0.5 ${activeDetailIncident.downtime_type === 'scheduled' ? 'text-slate-900' : 'text-rose-700'}`}>
                    {activeDetailIncident.downtime_type.toUpperCase()}
                  </span>
                </div>

                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-semibold">Duration</span>
                  <span className="font-bold font-mono text-slate-900 block mt-0.5 tabular-nums">
                    {activeDetailIncident.duration_mins} mins
                  </span>
                </div>

                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-semibold">Reason Code</span>
                  <span className="font-bold font-mono text-blue-700 block mt-0.5">
                    {activeDetailIncident.reason_code}
                  </span>
                </div>

                <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-semibold">Current Status</span>
                  <span className="font-bold text-emerald-700 block mt-0.5">
                    {activeDetailIncident.status}
                  </span>
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1">
                <h4 className="font-semibold text-slate-700">Root Cause Description</h4>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded text-slate-800 leading-relaxed font-sans">
                  {activeDetailIncident.description}
                </div>
              </div>

              {/* Corrective Action */}
              <div className="space-y-1">
                <h4 className="font-semibold text-slate-700">Corrective Action & Parts Replaced</h4>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded text-slate-800 leading-relaxed font-sans">
                  {activeDetailIncident.corrective_action || 'No corrective action recorded yet.'}
                </div>
              </div>

              {/* Metadata */}
              <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-2 text-[11px] text-slate-500 font-mono">
                <div>Assigned: <strong>{activeDetailIncident.technician_name}</strong></div>
                <div>Date: <strong>{activeDetailIncident.log_date}</strong></div>
                {activeDetailIncident.production_order_id && (
                  <div>Order: <strong>{activeDetailIncident.production_order_id}</strong></div>
                )}
                {activeDetailIncident.estimated_output_loss_kg && (
                  <div>Est. Loss: <strong>~{activeDetailIncident.estimated_output_loss_kg} kg</strong></div>
                )}
              </div>

              {/* Two-Step Delete Confirmation & Status Actions */}
              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                {confirmDeleteId === activeDetailIncident.id ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-rose-700">Confirm permanent delete?</span>
                    <button
                      type="button"
                      disabled={isMutatingDetail}
                      onClick={async () => {
                        setIsMutatingDetail(true);
                        try {
                          await onDeleteIncident(activeDetailIncident.id);
                          setConfirmDeleteId(null);
                          setActiveDetailIncident(null);
                          showToast('Maintenance incident deleted.');
                        } catch (err: any) {
                          showErrorToast(`Failed to delete incident: ${err?.message || 'Permission denied or server error.'}`);
                        } finally {
                          setIsMutatingDetail(false);
                        }
                      }}
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer disabled:opacity-50"
                    >
                      {isMutatingDetail ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      disabled={isMutatingDetail}
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isMutatingDetail}
                    onClick={() => setConfirmDeleteId(activeDetailIncident.id)}
                    className="text-xs text-rose-600 hover:text-rose-800 font-medium cursor-pointer disabled:opacity-50"
                  >
                    Delete Incident
                  </button>
                )}

                <div className="flex items-center gap-2">
                  {activeDetailIncident.status !== 'Resolved' && (
                    <button
                      type="button"
                      disabled={isMutatingDetail}
                      onClick={async () => {
                        setIsMutatingDetail(true);
                        try {
                          await onUpdateIncident(activeDetailIncident.id, { status: 'Resolved' });
                          setConfirmDeleteId(null);
                          setActiveDetailIncident(null);
                          showToast(`Machine ${activeDetailIncident.machine_id} marked as Resolved!`);
                        } catch (err: any) {
                          showErrorToast(`Failed to resolve incident: ${err?.message || 'Permission denied or server error.'}`);
                        } finally {
                          setIsMutatingDetail(false);
                        }
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded transition-colors inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Mark as Resolved</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setActiveDetailIncident(null);
                    }}
                    className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* Modal 3: Downtime Reason Code Catalog Modal                   */}
      {/* ------------------------------------------------------------- */}
      {isCatalogModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="eb-modal-card max-w-2xl w-full animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[85vh]">
            <div className="eb-modal-header">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/15 text-sky-300 flex items-center justify-center">
                  <Tag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Standard Downtime Reason Codes</h3>
                  <p className="text-xs text-sky-200">EuroBangla IT Spinning Division ISO Stoppage Dictionary</p>
                </div>
              </div>
              <button
                onClick={() => setIsCatalogModalOpen(false)}
                className="text-slate-300 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              <div className="divide-y divide-slate-100">
                {reasonCodes.map((r) => (
                  <div key={r.code} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200 text-[11px]">
                          {r.code}
                        </span>
                        <span className="font-semibold text-slate-900">{r.name}</span>
                        <span className="text-[10px] text-slate-400">· {r.category}</span>
                      </div>
                      <p className="text-slate-600 text-xs">{r.description}</p>
                    </div>

                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap uppercase ${
                      r.default_type === 'scheduled' ? 'bg-slate-100 text-slate-700' : 'bg-rose-50 text-rose-700'
                    }`}>
                      {r.default_type}
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsCatalogModalOpen(false)}
                  className="eb-btn-secondary"
                >
                  Close Catalog
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
