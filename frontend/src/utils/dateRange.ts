/**
 * Calendar-safe ISO date arithmetic and 24-hour factory timestamp formatting utilities.
 */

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

interface FactoryDateTimeOptions {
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

