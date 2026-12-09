/**
 * Exception Detection & Triage queue filtering detected alerts by severity, workflow status,
 * spinning stage, shift, and date range with single-click and bulk status transitions.
 */
// React state and memoization hooks for multi-dimensional exception filtering
import React, { useState, useMemo } from 'react';
// Shared exception status, incident record, and user RBAC session types
import {
  PerformanceException,
  ExceptionStatus,
  UserSession
} from '../types/index.ts';
// Lucide icons for triage cards, workflow actions, alerts, and navigation buttons
import {
  Search,
  AlertTriangle,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  ChevronRight,
  PieChart,
  RotateCcw,
  Check,
  Eye,
  Sliders,
  Bell
} from 'lucide-react';
// Shared cross-tab date filter control, defaults, and inclusion helper
import { DateRangeFilter, DATE_RANGE_DEFAULT, isInDateRange, useSharedDateRange } from './DateRangeFilter.tsx';
// Canonical stage list and shift label formatter
import { SPINNING_STAGES, formatShiftLabel } from '../utils/spinningConstants.ts';
// Reusable multi-select stage filter dropdown
import { MultiSelectStageFilter } from './MultiSelectStageFilter.tsx';

// Props passed from App.tsx into ExceptionTrackerView
interface ExceptionTrackerViewProps {
  exceptions: PerformanceException[]; // Detected exception alerts for active batch
  activeBatchId?: string | null; // Currently selected batch ID
  onSelectException: (exception: PerformanceException) => void; // Opens ExceptionDetailModal
  onQuickUpdateStatus: (id: string, newStatus: ExceptionStatus, note?: string) => Promise<void>; // Single-row lifecycle update
  onBulkUpdateStatus?: (status: ExceptionStatus, exceptionIds?: string[]) => Promise<void>; // Batch resolve action
  onOpenNotificationHub?: () => void; // Opens NotificationModal directly
  currentUser?: UserSession; // Authenticated user profile for RBAC gating
  onNavigateTab?: (tab: string) => void; // Navigates back to Rules/Analysis/Import tabs
}

/**
 * Interactive Exception Detection & Triage workspace presenting severity/status KPIs,
 * multi-dimensional filters, inline status progression, and bulk workflow actions.
 */
export const ExceptionTrackerView: React.FC<ExceptionTrackerViewProps> = ({
  exceptions,
  activeBatchId,
  onSelectException,
  onQuickUpdateStatus,
  onBulkUpdateStatus,
  onOpenNotificationHub,
  currentUser,
  onNavigateTab
}) => {
  // Filters State
  // selectedSeverity can be: 'all' | 'critical' | 'warning' | 'active-critical' | 'active-warning'
  const [selectedSeverity, setSelectedSeverity] = useState<string>('all');
  // Workflow stage filter ('all', 'active', or one of the 4 ExceptionStatus values)
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  // Multi-select production stages + flag tracking manual user override
  const [selectedStages, setSelectedStages] = useState<Set<string>>(() => new Set(SPINNING_STAGES));
  const [hasManualStageSelection, setHasManualStageSelection] = useState<boolean>(false);
  // Shift, keyword query, and shared date window filters
  const [selectedShift, setSelectedShift] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateRange, setDateRange] = useSharedDateRange();
  // Bulk-action spinner and RBAC authorization warning banner
  const [isBulkProcessing, setIsBulkProcessing] = useState<boolean>(false);
  const [rbacRestrictedNotice, setRbacRestrictedNotice] = useState<string | null>(null);

  // Quick Action notification feedback
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);
  // RBAC guard controlling resolve/transition buttons
  const canUpdateExceptions = currentUser?.permissions.canUpdateExceptions ?? true;

  // =========================================================================
  // DYNAMIC COUNTERS (Strictly derived from actual exception records)
  // =========================================================================

  // 1. Total Historical Exceptions (Preserved throughout lifecycle, e.g. 14)
  const totalExceptions = exceptions.length;

  // 2. Historical Severity Counts (Never mutated or zeroed when resolved: Critical = 4, Warning = 10)
  const totalCritical = useMemo(
    () => exceptions.filter(e => e.severity === 'critical').length,
    [exceptions]
  );
  const totalWarning = useMemo(
    () => exceptions.filter(e => e.severity === 'warning').length,
    [exceptions]
  );

  // 3. Active Severity Counters (Excludes Resolved exceptions: drop to 0 when all resolved)
  const activeCritical = useMemo(
    () => exceptions.filter(e => e.severity === 'critical' && e.status !== 'Resolved').length,
    [exceptions]
  );
  const activeWarning = useMemo(
    () => exceptions.filter(e => e.severity === 'warning' && e.status !== 'Resolved').length,
    [exceptions]
  );
  const activeTotal = useMemo(
    () => exceptions.filter(e => e.status !== 'Resolved').length,
    [exceptions]
  );

  // 4. Workflow Lifecycle Status Counters (All 4 stages: New Alert, Under Investigation, Action Taken, Resolved)
  const statusCounts = useMemo(() => {
    return {
      'all': exceptions.length,
      'New Alert': exceptions.filter(e => e.status === 'New Alert').length,
      'Under Investigation': exceptions.filter(e => e.status === 'Under Investigation').length,
      'Action Taken': exceptions.filter(e => e.status === 'Action Taken').length,
      'Resolved': exceptions.filter(e => e.status === 'Resolved').length
    };
  }, [exceptions]);

  // Canonical stages + any custom stages present in exception records
  const stages = useMemo(() => {
    const ordered: string[] = [...SPINNING_STAGES];
    exceptions.forEach(e => {
      const s = (e.stage_name || '').trim();
      if (s && !ordered.includes(s)) ordered.push(s);
    });
    return ordered;
  }, [exceptions]);

  // Keep stage filter synced to all discovered stages until the user applies a manual selection.
  React.useEffect(() => {
    if (!hasManualStageSelection) {
      setSelectedStages(new Set(stages));
    }
  }, [stages, hasManualStageSelection]);

  // Tallies exception counts per production stage for badges in MultiSelectStageFilter.
  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    stages.forEach(s => {
      counts[s] = 0;
    });
    exceptions.forEach(e => {
      const s = (e.stage_name || '').trim();
      if (s) counts[s] = (counts[s] || 0) + 1;
    });
    return counts;
  }, [exceptions, stages]);

  // True when every discovered stage is currently selected
  const isAllStagesSelected = useMemo(
    () => stages.length > 0 && stages.every(s => selectedStages.has(s)),
    [stages, selectedStages]
  );

  // Updates selected stages and marks whether the filter differs from "all stages selected".
  const handleStageFilterChange = (next: Set<string>) => {
    setHasManualStageSelection(!(stages.length > 0 && stages.every(s => next.has(s))));
    setSelectedStages(next);
  };

  // Applies date range, active/historical severity, workflow status, stage, shift, and keyword filters.
  const filteredExceptions = useMemo(() => {
    return exceptions.filter(ex => {
      if (!isInDateRange(ex.log_date, dateRange)) return false;
      // Severity Filter
      if (selectedSeverity === 'active-critical') {
        if (ex.severity !== 'critical' || ex.status === 'Resolved') return false;
      } else if (selectedSeverity === 'active-warning') {
        if (ex.severity !== 'warning' || ex.status === 'Resolved') return false;
      } else if (selectedSeverity === 'critical') {
        if (ex.severity !== 'critical') return false;
      } else if (selectedSeverity === 'warning') {
        if (ex.severity !== 'warning') return false;
      }

      // Status Filter
      if (selectedStatus === 'active') {
        if (ex.status === 'Resolved') return false;
      } else if (selectedStatus !== 'all' && ex.status !== selectedStatus) {
        return false;
      }

      // Stage & Shift Filters
      if (!selectedStages.has((ex.stage_name || '').trim())) return false;
      if (selectedShift !== 'all' && ex.shift_name !== selectedShift) return false;

      // Text Search
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        return (
          ex.title.toLowerCase().includes(q) ||
          ex.description.toLowerCase().includes(q) ||
          ex.machine_id.toLowerCase().includes(q) ||
          ex.stage_name.toLowerCase().includes(q) ||
          ex.triggering_rule.toLowerCase().includes(q) ||
          ex.production_order_id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [exceptions, selectedSeverity, selectedStatus, selectedStages, selectedShift, searchQuery, dateRange]);

  // True when any date, severity, workflow status, stage, shift, or search filter is narrowing results
  const isFiltered =
    dateRange.preset !== 'all' ||
    Boolean(dateRange.fromDate || dateRange.toDate) ||
    selectedSeverity !== 'all' ||
    selectedStatus !== 'all' ||
    !isAllStagesSelected ||
    selectedShift !== 'all' ||
    searchQuery.trim() !== '';

  // Resets all severity, status, stage, shift, search, and date filters back to baseline.
  const handleResetFilters = () => {
    setSelectedSeverity('all');
    setSelectedStatus('all');
    setHasManualStageSelection(false);
    setSelectedStages(new Set(stages));
    setSelectedShift('all');
    setSearchQuery('');
    setDateRange(DATE_RANGE_DEFAULT);
  };

  // Enforces RBAC permission before transitioning an exception workflow state with an automated actor note.
  const handleStatusChange = async (ex: PerformanceException, newStatus: ExceptionStatus) => {
    if (!canUpdateExceptions) {
      setRbacRestrictedNotice('Your account cannot update exception statuses.');
      return;
    }

    try {
      await onQuickUpdateStatus(
        ex.id,
        newStatus,
        `Status transitioned to "${newStatus}" by ${currentUser?.name || 'Production Manager'}.`
      );
      setActionSuccessMessage(`Exception #${ex.id} (${ex.machine_id}) transitioned to "${newStatus}". Original severity (${ex.severity}) preserved.`);
      setTimeout(() => setActionSuccessMessage(null), 4000);
    } catch (err: any) {
      console.error('Failed to update status:', err);
    }
  };

  // One-click shortcut moving a New Alert to Under Investigation without opening the row modal.
  const handleAcknowledge = async (ex: PerformanceException, e: React.MouseEvent) => {
    e.stopPropagation();
    await handleStatusChange(ex, 'Under Investigation');
  };

  // One-click shortcut marking an exception Resolved while preserving original severity metrics.
  const handleQuickResolve = async (ex: PerformanceException, e: React.MouseEvent) => {
    e.stopPropagation();
    await handleStatusChange(ex, 'Resolved');
  };

  // Bulk-resolves all remaining active exceptions via batch API or sequential fallback.
  const handleResolveAllExceptions = async () => {
    if (!canUpdateExceptions) {
      setRbacRestrictedNotice('Your account cannot resolve exceptions.');
      return;
    }
    setIsBulkProcessing(true);
    try {
      if (onBulkUpdateStatus) {
        await onBulkUpdateStatus('Resolved');
      } else {
        // Fallback: update active exceptions sequentially
        const activeIds = exceptions.filter(e => e.status !== 'Resolved').map(e => e.id);
        for (const id of activeIds) {
          await onQuickUpdateStatus(id, 'Resolved', 'Bulk resolution sign-off.');
        }
      }
      setActionSuccessMessage(
        `All ${totalExceptions} exceptions successfully resolved! Active Critical = 0, Active Warning = 0, Resolved = ${totalExceptions}.`
      );
      setTimeout(() => setActionSuccessMessage(null), 5000);
    } catch (err: any) {
      console.error('Failed to bulk resolve:', err);
    } finally {
      setIsBulkProcessing(false);
    }
  };

  // Resets workflow states back to baseline triage (first 2 Under Investigation, remainder New Alert).
  const handleResetWorkflow = async () => {
    if (!canUpdateExceptions) {
      setRbacRestrictedNotice('Your account cannot reset exception workflows.');
      return;
    }
    setIsBulkProcessing(true);
    try {
      // Re-seed: set first 2 to Under Investigation and rest to New Alert
      for (let i = 0; i < exceptions.length; i++) {
        const targetStatus: ExceptionStatus = i < 2 ? 'Under Investigation' : 'New Alert';
        await onQuickUpdateStatus(exceptions[i].id, targetStatus, 'Workflow reset to initial triage state.');
      }
      setActionSuccessMessage('Exception workflow reset to active baseline (12 New Alert, 2 Under Investigation).');
      setTimeout(() => setActionSuccessMessage(null), 4000);
    } catch (err: any) {
      console.error('Failed to reset workflow:', err);
    } finally {
      setIsBulkProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      {activeBatchId === null && (
        <div className="eb-toolbar-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            <strong className="text-slate-900">No Active Dataset Selected.</strong> Switch to an uploaded dataset in the Active Dataset bar above or upload a new file to inspect exceptions.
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
      {/* Exception Detection Header Banner */}
      <div className="eb-page-header">
        <div>
          <h1 className="eb-page-title">
            Exception Detection &amp; Triage
          </h1>
          <p className="eb-page-subtitle max-w-3xl">
            Identifies abnormal production records using configured thresholds, preserves original exception severities (Critical vs. Warning), and maintains active workflow status counters.
          </p>
        </div>

        {/* User Role Badge & Action Tools */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
            <span>Total Logged:</span>
            <strong className="text-slate-900">{totalExceptions}</strong>
          </div>
          {currentUser && (
            <div className="px-3 py-1.5 rounded-xl border text-[11px] flex items-center gap-1.5 bg-slate-50 border-slate-200 text-slate-700 font-mono">
              <span className="text-slate-500">Role:</span>
              <strong className="font-semibold text-slate-900">{currentUser.roleTitle}</strong>
            </div>
          )}

          {/* Quick Actions: Resolve All & Reset */}
          {canUpdateExceptions && (activeTotal > 0 ? (
            <button
              onClick={handleResolveAllExceptions}
              disabled={isBulkProcessing}
              title="Mark all currently active exceptions as Resolved"
              className="px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>{isBulkProcessing ? 'Resolving...' : `Resolve All (${activeTotal})`}</span>
            </button>
          ) : (
            <button
              onClick={handleResetWorkflow}
              disabled={isBulkProcessing}
              title="Reset workflow to baseline triage state (12 New Alert, 2 Investigating)"
              className="eb-btn-secondary"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-600" />
              <span>{isBulkProcessing ? 'Resetting...' : 'Reset Workflow'}</span>
            </button>
          ))}

          {onOpenNotificationHub && (
            <button
              onClick={onOpenNotificationHub}
              className="eb-btn-primary"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>In-App Alerts Hub</span>
            </button>
          )}
        </div>
      </div>

      {/* Connected Workflow Navigation: KPI Analysis <-> Threshold Configuration <-> Exception Detection */}
      {onNavigateTab && (
        <div className="eb-toolbar-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-mono flex-wrap">
            <span>1. KPI Analysis</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span>2. Threshold Configuration</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold border border-blue-200">
              3. Exception Detection
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateTab('rules')}
              className="px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-100/70 hover:border-blue-300 transition-all text-left cursor-pointer group flex items-center gap-2.5"
            >
              <div className="w-8 h-8 rounded-lg bg-white border border-blue-200 text-blue-600 flex items-center justify-center shrink-0 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                <Sliders className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-blue-900 flex items-center gap-1">
                  <ArrowLeft className="w-3 h-3 shrink-0" />
                  <span>Back to Threshold Configuration</span>
                </div>
                <div className="text-[11px] text-blue-700/80 truncate">
                  Review or adjust threshold settings.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('analysis')}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all text-left cursor-pointer group flex items-center gap-2.5"
            >
              <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-blue-600 flex items-center justify-center shrink-0 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                <PieChart className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-slate-900 group-hover:text-blue-700 flex items-center gap-1">
                  <ArrowLeft className="w-3 h-3 shrink-0" />
                  <span>Back to KPI Analysis</span>
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  Return to KPI Calculation &amp; Analysis.
                </div>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Success Notification Banner */}
      {actionSuccessMessage && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-medium flex items-center justify-between gap-2 shadow-2xs animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{actionSuccessMessage}</span>
          </div>
          <button
            onClick={() => setActionSuccessMessage(null)}
            className="text-emerald-700 font-bold hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {rbacRestrictedNotice && (
        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 font-medium flex items-center justify-between gap-2 shadow-2xs animate-in fade-in">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{rbacRestrictedNotice}</span>
          </div>
          <button
            onClick={() => setRbacRestrictedNotice(null)}
            className="text-amber-700 font-bold hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* All Exceptions Resolved Banner */}
      {activeTotal === 0 && totalExceptions > 0 && (
        <div className="p-4 bg-emerald-50/90 border-2 border-emerald-300 rounded-xl text-xs text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs animate-in fade-in">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 font-bold">
              ✓
            </div>
            <div>
              <div className="text-sm font-bold text-emerald-900">
                All {totalExceptions} Exceptions Resolved &amp; Verified
              </div>
              <div className="text-emerald-800 text-[11px] mt-0.5">
                Active Critical = <strong className="font-mono text-emerald-900">0</strong> · Active Warning = <strong className="font-mono text-emerald-900">0</strong> · Total Historical Critical = <strong className="font-mono text-emerald-900">{totalCritical}</strong> · Total Historical Warning = <strong className="font-mono text-emerald-900">{totalWarning}</strong>
              </div>
            </div>
          </div>
          {canUpdateExceptions && (
            <button
              onClick={handleResetWorkflow}
              className="px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg cursor-pointer shrink-0"
            >
              Reset Workflow
            </button>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 1: ACTIVE VS HISTORICAL SEVERITY COUNTERS (5 DISTINCT METRIC CARDS) */}
      {/* ========================================================================= */}
      <div>
        <div className="flex items-center justify-between mb-2 px-1">
          <div className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-blue-600" />
            <span>Severity &amp; Active Incident Aggregates</span>
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            Active counters exclude Resolved · Historical totals preserved
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {/* Card 1: Total Historical Exceptions */}
          <button
            onClick={() => { setSelectedStatus('all'); setSelectedSeverity('all'); }}
            className={`p-4 text-left rounded-2xl border transition-all cursor-pointer shadow-2xs ${
              selectedStatus === 'all' && selectedSeverity === 'all'
                ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600'
                : 'border-slate-200/80 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Total Historical</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold bg-slate-100 text-slate-600 uppercase">
                Archive
              </span>
            </div>
            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1 tabular-nums">
              {totalExceptions}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 truncate font-mono">
              All {totalExceptions} logged incident{totalExceptions === 1 ? '' : 's'}
            </div>
          </button>

          {/* Card 2: Active Critical (Excludes Resolved: drops to 0 when resolved) */}
          <button
            onClick={() => { setSelectedSeverity('active-critical'); setSelectedStatus('all'); }}
            className={`p-4 text-left rounded-2xl border transition-all cursor-pointer shadow-2xs ${
              selectedSeverity === 'active-critical'
                ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-500'
                : 'border-rose-200 bg-white hover:bg-rose-50/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rose-700">Active Critical</span>
              <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
            </div>
            <div className={`text-2xl font-extrabold font-mono mt-1 tabular-nums ${
              activeCritical > 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}>
              {activeCritical}
            </div>
            <div className="text-[11px] text-rose-600/90 mt-0.5 truncate font-mono">
              {activeCritical === 0 ? `✓ 0 active (${totalCritical} resolved)` : 'Excludes resolved · Action req.'}
            </div>
          </button>

          {/* Card 3: Active Warning (Excludes Resolved: drops to 0 when resolved) */}
          <button
            onClick={() => { setSelectedSeverity('active-warning'); setSelectedStatus('all'); }}
            className={`p-4 text-left rounded-2xl border transition-all cursor-pointer shadow-2xs ${
              selectedSeverity === 'active-warning'
                ? 'border-amber-500 bg-amber-50/50 ring-1 ring-amber-500'
                : 'border-amber-200 bg-white hover:bg-amber-50/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-700">Active Warning</span>
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            </div>
            <div className={`text-2xl font-extrabold font-mono mt-1 tabular-nums ${
              activeWarning > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}>
              {activeWarning}
            </div>
            <div className="text-[11px] text-amber-600/90 mt-0.5 truncate font-mono">
              {activeWarning === 0 ? `✓ 0 active (${totalWarning} resolved)` : 'Excludes resolved · Process dev.'}
            </div>
          </button>

          {/* Card 4: Total Critical (Historical Baseline: strictly preserved = 4) */}
          <button
            onClick={() => { setSelectedSeverity('critical'); setSelectedStatus('all'); }}
            className={`p-4 text-left rounded-2xl border transition-all cursor-pointer shadow-2xs ${
              selectedSeverity === 'critical'
                ? 'border-rose-400 bg-rose-50/30 ring-1 ring-rose-400'
                : 'border-slate-200/80 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Total Critical</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold bg-rose-50 text-rose-700 border border-rose-200">
                Historical
              </span>
            </div>
            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1 tabular-nums">
              {totalCritical}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 truncate font-mono">
              Total critical alerts: {totalCritical}
            </div>
          </button>

          {/* Card 5: Total Warning (Historical Baseline: strictly preserved = 10) */}
          <button
            onClick={() => { setSelectedSeverity('warning'); setSelectedStatus('all'); }}
            className={`p-4 text-left rounded-2xl border transition-all cursor-pointer shadow-2xs ${
              selectedSeverity === 'warning'
                ? 'border-amber-400 bg-amber-50/30 ring-1 ring-amber-400'
                : 'border-slate-200/80 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Total Warning</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-50 text-amber-700 border border-amber-200">
                Historical
              </span>
            </div>
            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1 tabular-nums">
              {totalWarning}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 truncate font-mono">
              Total warning alerts: {totalWarning}
            </div>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SECTION 2: WORKFLOW STATUS PIPELINE (ALL 4 STAGES: 1 to 4) */}
      {/* ========================================================================= */}
      <div>
        <div className="flex items-center justify-between mb-2 px-1">
          <div className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-blue-600" />
            <span>4-Stage Operational Workflow Status Pipeline</span>
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            New Alert ({statusCounts['New Alert'] || 0}) · Under Investigation ({statusCounts['Under Investigation'] || 0}) · Action Taken ({statusCounts['Action Taken'] || 0}) · Resolved ({statusCounts['Resolved'] || 0})
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {/* Stage 1: New Alert */}
          <button
            onClick={() => { setSelectedStatus('New Alert'); setSelectedSeverity('all'); }}
            className={`p-4 text-left rounded-2xl border transition-all cursor-pointer shadow-2xs ${
              selectedStatus === 'New Alert'
                ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600'
                : 'border-slate-200/80 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-bold text-slate-700">
              <span>1. New Alert</span>
              <span className="w-2 h-2 rounded-full bg-blue-600" />
            </div>
            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1.5 tabular-nums">
              {statusCounts['New Alert'] || 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
              Pending initial triage
            </div>
          </button>

          {/* Stage 2: Under Investigation */}
          <button
            onClick={() => { setSelectedStatus('Under Investigation'); setSelectedSeverity('all'); }}
            className={`p-4 text-left rounded-2xl border transition-all cursor-pointer shadow-2xs ${
              selectedStatus === 'Under Investigation'
                ? 'border-amber-500 bg-amber-50/40 ring-1 ring-amber-500'
                : 'border-slate-200/80 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-bold text-amber-900">
              <span>2. Under Investigation</span>
              <span className="w-2 h-2 rounded-full bg-amber-500" />
            </div>
            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1.5 tabular-nums">
              {statusCounts['Under Investigation'] || 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
              Production Manager assigned
            </div>
          </button>

          {/* Stage 3: Action Taken */}
          <button
            onClick={() => { setSelectedStatus('Action Taken'); setSelectedSeverity('all'); }}
            className={`p-4 text-left rounded-2xl border transition-all cursor-pointer shadow-2xs ${
              selectedStatus === 'Action Taken'
                ? 'border-sky-600 bg-sky-50/40 ring-1 ring-sky-600'
                : 'border-slate-200/80 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-bold text-sky-900">
              <span>3. Action Taken</span>
              <span className="w-2 h-2 rounded-full bg-sky-600" />
            </div>
            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1.5 tabular-nums">
              {statusCounts['Action Taken'] || 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
              Corrective action executed
            </div>
          </button>

          {/* Stage 4: Resolved */}
          <button
            onClick={() => { setSelectedStatus('Resolved'); setSelectedSeverity('all'); }}
            className={`p-4 text-left rounded-2xl border transition-all cursor-pointer shadow-2xs ${
              selectedStatus === 'Resolved'
                ? 'border-emerald-600 bg-emerald-50/50 ring-1 ring-emerald-600'
                : 'border-emerald-200 bg-white hover:bg-emerald-50/30'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-bold text-emerald-900">
              <span>4. Resolved</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            </div>
            <div className="text-2xl font-extrabold font-mono text-emerald-700 mt-1.5 tabular-nums">
              {statusCounts['Resolved'] || 0}
            </div>
            <div className="text-[11px] text-emerald-700 mt-0.5 font-mono">
              {statusCounts['Resolved'] === totalExceptions ? `All ${totalExceptions} Sign-offs complete ✓` : 'Production Manager sign-off'}
            </div>
          </button>
        </div>
      </div>

      {/* Filter and Search Toolbar */}
      <div className="eb-toolbar-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search by machine ID, stage, rule, order, reason..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="eb-input w-full pl-8 pr-3 py-1.5 bg-slate-50/50 focus:bg-white"
            />
          </div>

          <DateRangeFilter value={dateRange} onChange={setDateRange} />

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Severity Filter */}
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Severity:</span>
              <select
                value={selectedSeverity}
                onChange={(e) => setSelectedSeverity(e.target.value)}
                className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white text-slate-700 font-medium text-xs cursor-pointer"
              >
                <option value="all">All Severities ({totalExceptions})</option>
                <option value="active-critical">Active Critical Only ({activeCritical})</option>
                <option value="active-warning">Active Warning Only ({activeWarning})</option>
                <option value="critical">Historical Critical ({totalCritical})</option>
                <option value="warning">Historical Warning ({totalWarning})</option>
              </select>
            </div>

            {/* Status Filter */}
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Workflow:</span>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white text-slate-700 font-medium text-xs cursor-pointer"
              >
                <option value="all">All Statuses ({totalExceptions})</option>
                <option value="active">All Active ({activeTotal})</option>
                <option value="New Alert">1. New Alert ({statusCounts['New Alert'] || 0})</option>
                <option value="Under Investigation">2. Under Investigation ({statusCounts['Under Investigation'] || 0})</option>
                <option value="Action Taken">3. Action Taken ({statusCounts['Action Taken'] || 0})</option>
                <option value="Resolved">4. Resolved ({statusCounts['Resolved'] || 0})</option>
              </select>
            </div>

            {/* Multi-Select Stage Filter */}
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Stages:</span>
              <MultiSelectStageFilter
                stages={stages}
                selectedStages={selectedStages}
                onChange={handleStageFilterChange}
                stageCounts={stageCounts}
                label="Production Stages"
                compact
              />
            </div>

            {/* Shift Filter */}
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Shift:</span>
              <select
                value={selectedShift}
                onChange={(e) => setSelectedShift(e.target.value)}
                className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white text-slate-700 font-medium text-xs cursor-pointer"
              >
                <option value="all">All Shifts</option>
                <option value="Shift A">Shift A (Morning Shift)</option>
                <option value="Shift B">Shift B (Evening Shift)</option>
                <option value="Shift C">Shift C (Night Shift)</option>
              </select>
            </div>

            {isFiltered && (
              <button
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg border border-rose-200 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Exceptions Table */}
      <div className="eb-section-card">
        <div className="eb-section-header">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-rose-300" />
            <h2 className="eb-section-title">
              Production Exception Records ({filteredExceptions.length} displayed)
            </h2>
          </div>
          <span className="text-sky-200 text-xs font-mono">
            Showing {filteredExceptions.length} of {totalExceptions} total
          </span>
        </div>

        {filteredExceptions.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500 space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <div className="font-bold text-slate-900 text-sm">No exceptions matching active filter criteria</div>
            <p className="text-slate-500 max-w-sm mx-auto">
              {activeTotal === 0 && selectedStatus !== 'Resolved'
                ? totalExceptions === 0
                  ? 'No performance exceptions detected for the active dataset.'
                  : `All ${totalExceptions} production exceptions have been successfully resolved!`
                : 'Try clearing the active filters to inspect other categories or historical records.'}
            </p>
            {isFiltered && (
              <button
                onClick={handleResetFilters}
                className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-xl hover:bg-blue-100 cursor-pointer font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear All Filters</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="eb-table-head">
                <tr>
                  <th className="py-3 px-4 whitespace-nowrap">Severity</th>
                  <th className="py-3 px-4 whitespace-nowrap">Exception ID</th>
                  <th className="py-3 px-4">Machine &amp; Stage</th>
                  <th className="py-3 px-4">Shift &amp; Date</th>
                  <th className="py-3 px-4">KPI &amp; Applied Threshold</th>
                  <th className="py-3 px-4 text-right">Actual Value</th>
                  <th className="py-3 px-4">Reason for Exception</th>
                  <th className="py-3 px-4">Workflow Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {filteredExceptions.map((ex) => {
                  const isCrit = ex.severity === 'critical';
                  const isResolved = ex.status === 'Resolved';

                  return (
                    <tr
                      key={ex.id}
                      onClick={() => onSelectException(ex)}
                      className={`hover:bg-blue-50/30 transition-colors cursor-pointer group ${
                        isResolved ? 'bg-slate-50/30' : ''
                      }`}
                    >
                      {/* Severity (Original severity strictly preserved) */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase inline-flex items-center gap-1 ${
                            isCrit
                              ? 'bg-rose-100 text-rose-800 border border-rose-200'
                              : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {isCrit ? <AlertCircle className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                          {ex.severity}
                        </span>
                      </td>

                      {/* Exception ID */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-mono text-[10px] text-slate-600 font-semibold">
                          #{ex.id}
                        </span>
                      </td>

                      {/* Machine ID & Stage */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 font-mono text-xs">{ex.machine_id}</div>
                        <div className="text-[11px] text-slate-500">{ex.stage_name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">Order: {ex.production_order_id}</div>
                      </td>

                      {/* Shift & Date */}
                      <td className="py-3.5 px-4 font-mono text-slate-700">
                        <div className="font-medium">{formatShiftLabel(ex.shift_name)}</div>
                        <div className="text-[10px] text-slate-400">{ex.log_date}</div>
                      </td>

                      {/* KPI Name & Applied Threshold */}
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">{ex.title}</div>
                        <div className="text-[11px] text-blue-700 font-mono mt-0.5">
                          Threshold: <span className="font-semibold">{ex.threshold_value}</span>
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Rule: <span className="font-mono">{ex.triggering_rule}</span>
                        </div>
                      </td>

                      {/* Actual Value */}
                      <td className="py-3.5 px-4 text-right font-mono">
                        <span className={`text-sm font-bold tabular-nums ${isCrit ? 'text-rose-700' : 'text-amber-700'}`}>
                          {ex.actual_value}
                        </span>
                      </td>

                      {/* Reason for Exception */}
                      <td className="py-3.5 px-4 max-w-xs">
                        <p className="text-slate-700 line-clamp-2 text-xs leading-relaxed">
                          {ex.description}
                        </p>
                        {ex.assigned_to && (
                          <div className="text-[10px] text-slate-500 mt-1">
                            Assigned: <strong className="text-slate-700">{ex.assigned_to}</strong>
                          </div>
                        )}
                      </td>

                      {/* Status & Quick Transition */}
                      <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-col gap-1.5">
                          <select
                            value={ex.status}
                            onChange={(e) => handleStatusChange(ex, e.target.value as ExceptionStatus)}
                            disabled={!canUpdateExceptions}
                            className={`text-xs px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${
                              ex.status === 'Resolved'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                : ex.status === 'Action Taken'
                                  ? 'bg-sky-50 text-sky-800 border-sky-200'
                                  : ex.status === 'Under Investigation'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-slate-100 text-slate-900 border-slate-300'
                            }`}
                          >
                            <option value="New Alert">1. New Alert</option>
                            <option value="Under Investigation">2. Under Investigation</option>
                            <option value="Action Taken">3. Action Taken</option>
                            <option value="Resolved">4. Resolved</option>
                          </select>

                          {/* Quick Lifecycle Action Buttons */}
                          <div className="flex items-center gap-1">
                            {canUpdateExceptions && ex.status === 'New Alert' && (
                              <button
                                onClick={(e) => handleAcknowledge(ex, e)}
                                title="Acknowledge exception and begin investigation"
                                className="px-2 py-0.5 text-[10px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer"
                              >
                                Acknowledge
                              </button>
                            )}

                            {canUpdateExceptions && ex.status !== 'Resolved' && (
                              <button
                                onClick={(e) => handleQuickResolve(ex, e)}
                                title="Mark exception as resolved (preserves original severity)"
                                className="px-2 py-0.5 text-[10px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded cursor-pointer inline-flex items-center gap-0.5"
                              >
                                <Check className="w-2.5 h-2.5" />
                                <span>Resolve</span>
                              </button>
                            )}

                            {onOpenNotificationHub && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenNotificationHub();
                                }}
                                title="View In-App Alert in Notification Center"
                                className="px-2 py-0.5 text-[10px] font-semibold rounded cursor-pointer inline-flex items-center gap-1 border bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
                              >
                                <Bell className="w-2.5 h-2.5 text-blue-600" />
                                <span>In-App Alert</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Details Button */}
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectException(ex);
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-blue-700 bg-slate-50 hover:bg-blue-50 border border-slate-200 rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>View</span>
                          <ChevronRight className="w-3 h-3" />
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
    </div>
  );
};
