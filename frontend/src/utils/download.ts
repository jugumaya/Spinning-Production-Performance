/**
 * Shared client-side file download helpers eliminating duplicated Blob + <a download>
 * DOM boilerplate across Data Import, Data Validation Lab, Dashboard Trends, Reports,
 * Audit Tracker, and Maintenance exports.
 */

/**
 * Triggers a browser file download from an existing binary `Blob` (e.g., XLSX, PDF, or
 * streamed server attachments) and releases the temporary object URL after click dispatch.
 */
export function downloadBlobFile(
  blob: Blob,
  filename: string,
  revokeDelayMs = 0
): void {
  const url = URL.createObjectURL(blob); // Allocate temporary in-memory object URL for the Blob
  const link = document.createElement('a'); // Create detached anchor element to trigger native download
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link); // Append temporarily so Firefox/Safari honors programmatic click()
  link.click();
  document.body.removeChild(link); // Immediately clean up temporary DOM node
  if (revokeDelayMs > 0) {
    window.setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs); // Delay revocation for streamed binary downloads
  } else {
    URL.revokeObjectURL(url); // Free browser memory immediately after synchronous download dispatch
  }
}

/**
 * Wraps generated text content (such as UTF-8 BOM CSV exports) in a `Blob` and
 * triggers a client-side file download via `downloadBlobFile`.
 */
export function downloadTextFile(
  content: string,
  filename: string,
  mimeType = 'text/csv;charset=utf-8;',
  revokeDelayMs = 0
): void {
  const blob = new Blob([content], { type: mimeType }); // Package text payload with explicit MIME charset
  downloadBlobFile(blob, filename, revokeDelayMs);
}

/**
 * Neutralizes spreadsheet formula prefixes on exported string values so CSV/XLSX cells
 * cannot execute formulas when opened in spreadsheet software, while keeping numbers intact.
 */
export function sanitizeSpreadsheetValue(value: unknown): string | number | boolean {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const str = String(value);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

/**
 * Formats a single CSV cell per RFC 4180 quoting rules with formula-prefix neutralization.
 */
export function escapeCsvCell(value: unknown): string {
  const safe = sanitizeSpreadsheetValue(value);
  const str = String(safe);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
