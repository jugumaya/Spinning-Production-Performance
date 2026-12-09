/**
 * DateRangeFilter – Unified date-range control used across all 8 modules.
 *
 * Shows:
 *   • A "Data Range" dropdown (Daily / Weekly / Monthly / Last 7 / Last 14 / Last 30 / Custom)
 *   • A "From Date" date-picker
 *   • A "To Date" date-picker
 *   • A Reset button
 *
 * Layout: horizontal flex that wraps on small screens.
 * Selecting a preset automatically populates From/To dates.
 * Manually editing a date switches preset to "custom".
 * Prevents To < From.
 */

// React store synchronization and memoized callback hooks
import React, { useCallback, useEffect, useSyncExternalStore } from 'react';
// Calendar and reset action icons for the date filter bar
import { CalendarDays, RotateCcw } from 'lucide-react';
import { addDaysISO } from '../utils/dateRange.ts'; // Shared pure calendar day arithmetic helper

// Quick-select preset identifiers plus custom manual date mode
export type DateRangePreset =
  | 'all'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'last7'
  | 'last14'
  | 'last30'
  | 'custom';

// Active date-range filter state shared across analytical views
export interface DateRangeValue {
  preset: DateRangePreset;
  fromDate: string; // YYYY-MM-DD  (empty string = no bound)
  toDate: string;   // YYYY-MM-DD  (empty string = no bound)
}

export const DATE_RANGE_DEFAULT: DateRangeValue = {
  preset: 'all',
  fromDate: '',
  toDate: '',
};

// Lightweight external store so the selected date filter stays synced across tabs
let sharedDateRange = DATE_RANGE_DEFAULT;
const sharedDateRangeListeners = new Set<() => void>();

/** Registers a listener for shared date range changes and returns its unsubscribe callback. */
function subscribeToSharedDateRange(listener: () => void) {
  sharedDateRangeListeners.add(listener);
  return () => sharedDateRangeListeners.delete(listener);
}

/** Snapshot selector consumed by React's `useSyncExternalStore`. */
function getSharedDateRangeSnapshot() {
  return sharedDateRange;
}

/** Updates the module-wide date range only when preset or bounds actually changed. */
function updateSharedDateRange(next: DateRangeValue) {
  if (next.preset === sharedDateRange.preset && next.fromDate === sharedDateRange.fromDate && next.toDate === sharedDateRange.toDate) return;
  sharedDateRange = next;
  sharedDateRangeListeners.forEach(listener => listener());
}

/** Shared reporting scope for the dashboard and date-filtered application modules. */
export function useSharedDateRange(): [DateRangeValue, (next: DateRangeValue) => void] {
  const value = useSyncExternalStore(subscribeToSharedDateRange, getSharedDateRangeSnapshot, getSharedDateRangeSnapshot);
  return [value, updateSharedDateRange];
}

interface Props {
  value: DateRangeValue;
  onChange: (v: DateRangeValue) => void;
  /** Max allowed date (defaults to today). Pass '' to remove the cap. */
  maxDate?: string;
  className?: string;
}

/** Returns the user's current local calendar date formatted as YYYY-MM-DD. */
function todayISO(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

/** Computes the Monday of the ISO week containing `iso`. */
function startOfWeek(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z');
  const day = d.getUTCDay(); // ISO week starts Monday
  d.setUTCDate(d.getUTCDate() - ((day + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Computes the first day of the calendar month containing `iso`. */
function startOfMonth(iso: string): string {
  return iso.slice(0, 7) + '-01';
}

/** Resolves explicit `fromDate` and `toDate` bounds for a quick date preset. */
function computePreset(preset: DateRangePreset): { fromDate: string; toDate: string } {
  const today = todayISO();
  switch (preset) {
    case 'all':
      return { fromDate: '', toDate: '' };
    case 'daily':
      return { fromDate: today, toDate: today };
    case 'weekly':
      return { fromDate: startOfWeek(today), toDate: today };
    case 'monthly':
      return { fromDate: startOfMonth(today), toDate: today };
    case 'last7':
      return { fromDate: addDaysISO(today, -6), toDate: today }; // Inclusive 7-day trailing window
    case 'last14':
      return { fromDate: addDaysISO(today, -13), toDate: today }; // Inclusive 14-day trailing window
    case 'last30':
      return { fromDate: addDaysISO(today, -29), toDate: today }; // Inclusive 30-day trailing window
    case 'custom':
      return { fromDate: '', toDate: '' };
  }
}

const PRESET_LABELS: Record<DateRangePreset, string> = {
  all: 'All Dates',
  daily: 'Daily (Today)',
  weekly: 'This Week',
  monthly: 'This Month',
  last7: 'Last 7 Days',
  last14: 'Last 14 Days',
  last30: 'Last 30 Days',
  custom: 'Custom Range',
};

export const DateRangeFilter: React.FC<Props> = ({
  value,
  onChange,
  maxDate,
  className = '',
}) => {
  const max = maxDate !== undefined ? maxDate : todayISO();

  /* Recompute from/to whenever a non-custom preset is chosen */
  useEffect(() => {
    if (value.preset !== 'custom') {
      const { fromDate, toDate } = computePreset(value.preset);
      if (fromDate !== value.fromDate || toDate !== value.toDate) {
        onChange({ ...value, fromDate, toDate });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.preset]);

  // Update preset and apply freshly computed ISO start/end dates
  const handlePreset = useCallback(
    (preset: DateRangePreset) => {
      const { fromDate, toDate } = computePreset(preset);
      onChange({ preset, fromDate, toDate });
    },
    [onChange]
  );

  // Switch to custom mode on manual start date edit and clamp end date forward if needed
  const handleFromDate = useCallback(
    (from: string) => {
      let to = value.toDate;
      if (to && from && from > to) to = from; // prevent invalid range
      onChange({ preset: 'custom', fromDate: from, toDate: to });
    },
    [onChange, value.toDate]
  );

  // Switch to custom mode on manual end date edit and clamp start date backward if needed
  const handleToDate = useCallback(
    (to: string) => {
      let from = value.fromDate;
      if (from && to && to < from) from = to; // keep from ≤ to
      onChange({ preset: 'custom', fromDate: from, toDate: to });
    },
    [onChange, value.fromDate]
  );

  // Clear active date bounds back to unrestricted 'all' dates
  const handleReset = useCallback(() => {
    onChange(DATE_RANGE_DEFAULT);
  }, [onChange]);

  const isActive = value.preset !== 'all' || value.fromDate !== '' || value.toDate !== '';

  return (
    <div className={`flex flex-wrap items-center gap-2 text-xs ${className}`}>
      {/* Preset dropdown */}
      <div className="flex items-center gap-1.5">
        <CalendarDays className="w-3.5 h-3.5 text-blue-600 shrink-0" />
        <span className="text-slate-500 font-medium whitespace-nowrap">Date Range:</span>
        <select
          value={value.preset}
          onChange={(e) => handlePreset(e.target.value as DateRangePreset)}
          className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
          aria-label="Select date range preset"
        >
          {(Object.keys(PRESET_LABELS) as DateRangePreset[]).map((p) => (
            <option key={p} value={p}>
              {PRESET_LABELS[p]}
            </option>
          ))}
        </select>
      </div>

      {/* From date */}
      <div className="flex items-center gap-1">
        <span className="text-slate-500 font-medium whitespace-nowrap">From:</span>
        <input
          type="date"
          value={value.fromDate}
          max={max || undefined}
          onChange={(e) => handleFromDate(e.target.value)}
          className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-700 font-mono focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
          aria-label="From date"
        />
      </div>

      {/* To date */}
      <div className="flex items-center gap-1">
        <span className="text-slate-500 font-medium whitespace-nowrap">To:</span>
        <input
          type="date"
          value={value.toDate}
          min={value.fromDate || undefined}
          max={max || undefined}
          onChange={(e) => handleToDate(e.target.value)}
          className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-700 font-mono focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
          aria-label="To date"
        />
      </div>

      {/* Reset */}
      {isActive && (
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-rose-600 hover:text-rose-800 hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors cursor-pointer"
          aria-label="Reset date range"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      )}

      {/* Active indicator pill */}
      {isActive && (
        <span className="px-1.5 py-0.5 bg-blue-50 border border-blue-200 text-blue-700 rounded text-[10px] font-semibold whitespace-nowrap">
          {value.fromDate && value.toDate
            ? `${value.fromDate} → ${value.toDate}`
            : value.fromDate
            ? `From ${value.fromDate}`
            : value.toDate
            ? `To ${value.toDate}`
            : PRESET_LABELS[value.preset]}
        </span>
      )}
    </div>
  );
};

/**
 * Helper: returns true if `dateStr` (YYYY-MM-DD) falls within the range.
 * Both bounds are optional.
 */
export function isInDateRange(dateStr: string | null | undefined, range: DateRangeValue): boolean {
  if (!dateStr) return true; // no date = include by default
  const { fromDate, toDate } = range;
  if (fromDate && dateStr < fromDate) return false;
  if (toDate && dateStr > toDate) return false;
  return true;
}

/**
 * Helper for ISO timestamp strings – converts to YYYY-MM-DD then checks range.
 */
export function isTimestampInDateRange(
  ts: string | null | undefined,
  range: DateRangeValue
): boolean {
  if (!ts) return true;
  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) return false;
  const dateOnly = parsed.toISOString().slice(0, 10);
  return isInDateRange(dateOnly, range);
}
