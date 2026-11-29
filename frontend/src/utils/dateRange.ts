/**
 * Calendar-safe ISO date range presets, boundary helpers, and compact filter labels.
 * Note: Standalone client utility retained for compatibility; active toolbar date
 * filtering is self-contained inside `components/DateRangeFilter.tsx`.
 */
import { normalizeDateISO } from './machineComparison.ts';

export type DateRangePreset =
  | 'all'
  | 'today'
  | '7d'
  | '14d'
  | '30d'
  | 'this_month'
  | 'this_year'
  | 'custom';

export interface DateRangeValue {
  startDate: string; // 'YYYY-MM-DD' or ''
  endDate: string;   // 'YYYY-MM-DD' or ''
  preset: DateRangePreset;
}

export const EMPTY_DATE_RANGE: DateRangeValue = {
  startDate: '',
  endDate: '',
  preset: 'all'
};

/**
 * Returns local calendar today formatted as YYYY-MM-DD without UTC timezone drift.
 */
export function getTodayLocalISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Pure calendar day arithmetic on YYYY-MM-DD strings.
 */
export function addDaysISO(iso: string, deltaDays: number): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return iso;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Computes canonical Start Date and End Date for common quick filters.
 */
export function computeDateRangePreset(
  preset: Exclude<DateRangePreset, 'custom'>
): DateRangeValue {
  if (preset === 'all') {
    return { ...EMPTY_DATE_RANGE };
  }

  const today = getTodayLocalISO();
  const [yearStr, monthStr] = today.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);

  switch (preset) {
    case 'today':
      return { startDate: today, endDate: today, preset: 'today' };
    case '7d':
      return { startDate: addDaysISO(today, -6), endDate: today, preset: '7d' };
    case '14d':
      return { startDate: addDaysISO(today, -13), endDate: today, preset: '14d' };
    case '30d':
      return { startDate: addDaysISO(today, -29), endDate: today, preset: '30d' };
    case 'this_month': {
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      return {
        startDate: `${yearStr}-${monthStr}-01`,
        endDate: `${yearStr}-${monthStr}-${String(lastDay).padStart(2, '0')}`,
        preset: 'this_month'
      };
    }
    case 'this_year':
      return {
        startDate: `${yearStr}-01-01`,
        endDate: `${yearStr}-12-31`,
        preset: 'this_year'
      };
    default:
      return { ...EMPTY_DATE_RANGE };
  }
}

/**
 * Returns true when either Start Date or End Date is set.
 */
export function isDateRangeActive(range?: DateRangeValue | null): boolean {
  if (!range) return false;
  return Boolean(range.startDate.trim() || range.endDate.trim());
}

/**
 * Filters a record date/timestamp against the active DateRangeValue.
 * Supports YYYY-MM-DD, ISO timestamps (2026-10-24T12:00:00Z), and SQL timestamps.
 */
export function isDateInRange(
  rawDate: string | null | undefined,
  range?: DateRangeValue | null
): boolean {
  if (!isDateRangeActive(range) || !range) return true;
  const iso = normalizeDateISO(rawDate);
  if (!iso) return false;
  const start = range.startDate.trim();
  const end = range.endDate.trim();
  if (start && iso < start) return false;
  if (end && iso > end) return false;
  return true;
}

/**
 * Updates Start Date or End Date while preventing Start Date > End Date.
 */
export function updateDateRangeBound(
  current: DateRangeValue,
  bound: 'startDate' | 'endDate',
  rawValue: string
): DateRangeValue {
  const val = rawValue.trim();
  let startDate = bound === 'startDate' ? val : current.startDate.trim();
  let endDate = bound === 'endDate' ? val : current.endDate.trim();

  if (startDate && endDate && startDate > endDate) {
    if (bound === 'startDate') {
      endDate = startDate;
    } else {
      startDate = endDate;
    }
  }

  if (!startDate && !endDate) {
    return { ...EMPTY_DATE_RANGE };
  }

  return {
    startDate,
    endDate,
    preset: 'custom'
  };
}

export const PRESET_LABELS: Record<DateRangePreset, string> = {
  all: 'All Dates',
  today: 'Today',
  '7d': 'Last 7 Days',
  '14d': 'Last 14 Days',
  '30d': 'Last 30 Days',
  this_month: 'This Month',
  this_year: 'This Year',
  custom: 'Custom Range'
};

/**
 * Produces a concise human-readable label for badges, headers, and exports.
 */
export function formatDateRangeLabel(range?: DateRangeValue | null): string {
  if (!isDateRangeActive(range) || !range) return 'All Dates';
  const { startDate, endDate, preset } = range;
  if (preset === 'today' && startDate) return `Today (${startDate})`;
  if (startDate && endDate) {
    if (startDate === endDate) return startDate;
    return `${startDate} to ${endDate}`;
  }
  if (startDate) return `From ${startDate}`;
  if (endDate) return `Up to ${endDate}`;
  return 'All Dates';
}

/**
 * Compact display for trigger buttons beside date labels.
 */
export function formatDateRangeCompact(range?: DateRangeValue | null): string {
  if (!isDateRangeActive(range) || !range) return 'Date Range';
  const { startDate, endDate, preset } = range;
  if (preset === 'today') return 'Today';
  if (preset === '7d') return 'Last 7 Days';
  if (preset === '14d') return 'Last 14 Days';
  if (preset === '30d') return 'Last 30 Days';
  if (preset === 'this_month') return 'This Month';
  if (preset === 'this_year') return 'This Year';
  if (startDate && endDate) {
    return startDate === endDate ? startDate : `${startDate} → ${endDate}`;
  }
  if (startDate) return `≥ ${startDate}`;
  if (endDate) return `≤ ${endDate}`;
  return 'Date Range';
}

export interface FactoryDateTimeOptions {
  /** Use 12-hour AM/PM clock (true for dashboard headers) or 24-hour factory log clock (false). */
  hour12?: boolean;
  /** Fallback text returned when the input timestamp is null, undefined, or empty. */
  emptyLabel?: string;
}

/**
 * Formats ISO/SQL timestamps consistently for factory tables, audit logs, and header badges.
 * Returns `emptyLabel` when missing and preserves unparseable raw strings verbatim.
 */
export function formatFactoryDateTime(
  isoOrStr?: string | null,
  options: FactoryDateTimeOptions = {}
): string {
  const { hour12 = false, emptyLabel = 'N/A' } = options;
  if (!isoOrStr) return emptyLabel; // Guard against null/empty timestamps on uninitialized records
  const parsed = new Date(isoOrStr);
  if (Number.isNaN(parsed.getTime())) return isoOrStr; // Fall back to raw string if non-ISO label is supplied
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12
  });
}

