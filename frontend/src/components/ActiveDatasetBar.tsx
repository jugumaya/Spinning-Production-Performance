/**
 * Persistent dataset scope selector allowing users to switch between uploaded
 * ERP import batches, combined analysis, or an empty clean state.
 */
// React hooks for dropdown open state, search filtering, and outside-click dismissal
import React, { useEffect, useMemo, useRef, useState } from 'react';
// Dataset selector, search, and upload action icons
import {
  Check,
  ChevronDown,
  Database,
  FileSpreadsheet,
  Layers,
  Search,
  UploadCloud,
  XCircle
} from 'lucide-react';
// Batch metadata contract shared with root App state
import type { ImportBatch } from '../types/index.ts';

// Props controlling available uploaded datasets and scope switch callbacks
interface ActiveDatasetBarProps {
  importHistory: ImportBatch[];
  activeBatchId: string | null | undefined;
  isLoading?: boolean;
  showUploadButton?: boolean;
  onSwitchDataset: (batchId: string | null) => Promise<void> | void;
  onUploadNewClick?: () => void;
}

/** Formats ISO upload timestamps into a compact 24-hour date-time label. */
function formatShortDate(iso?: string | null): string {
  if (!iso) return 'N/A';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

/** Maps raw backend batch status codes to consistent human-readable UI badges. */
function getStatusLabel(batch: ImportBatch): string {
  const s = String(batch.status || '').toLowerCase();
  if (s === 'validated' || s === 'completed') return 'Validated';
  if (s === 'completed_with_warnings') return 'Validated (Warnings)';
  if (s === 'partially_validated') return 'Partially Validated';
  if (s === 'validation_required') return 'Validation Required';
  if (s === 'uploaded') return 'Staged';
  return batch.status_label || batch.status;
}

export const ActiveDatasetBar: React.FC<ActiveDatasetBarProps> = ({
  importHistory,
  activeBatchId,
  isLoading = false,
  showUploadButton = false,
  onSwitchDataset,
  onUploadNewClick
}) => {
  // Local dropdown state, search query, switching spinner, and inline error banner
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSwitching, setIsSwitching] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // All non-failed uploaded datasets — zero artificial cap
  const availableDatasets = useMemo(() => {
    return importHistory.filter(
      (b) =>
        b &&
        b.status !== 'failed' &&
        b.status !== 'uploaded'
    );
  }, [importHistory]);

  // Filter stored batches by filename, batch ID, or uploader for quick lookup
  const filteredDatasets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return availableDatasets;
    return availableDatasets.filter((b) => {
      const name = String(b.original_filename || b.filename || '').toLowerCase();
      const id = String(b.id || '').toLowerCase();
      const uploader = String(b.uploaded_by || '').toLowerCase();
      return name.includes(q) || id.includes(q) || uploader.includes(q);
    });
  }, [availableDatasets, searchQuery]);

  // Resolve metadata for the currently focused single-batch scope (null when ALL or empty)
  const activeDataset = useMemo(() => {
    if (!activeBatchId || activeBatchId === 'ALL') return null;
    return availableDatasets.find((b) => b.id === activeBatchId) ||
      importHistory.find((b) => b.id === activeBatchId) ||
      null;
  }, [activeBatchId, availableDatasets, importHistory]);

  // Close the switcher dropdown whenever the user clicks outside the bar
  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  // Clear previous switch errors when the active batch scope changes
  useEffect(() => {
    setActionError(null);
  }, [activeBatchId]);

  /** Triggers parent dataset reload for `'ALL'`, `null` (empty), or a specific batch ID. */
  const handleSelect = async (nextId: string | null) => {
    setIsOpen(false);
    setActionError(null);
    setIsSwitching(true);
    try {
      await onSwitchDataset(nextId);
    } catch (err: any) {
      setActionError(err?.message || 'Unable to switch active dataset.');
    } finally {
      setIsSwitching(false);
    }
  };

  // Derive mutually exclusive display modes for the dataset summary badge
  const isCombinedMode = activeBatchId === 'ALL';
  const isEmptyMode = activeBatchId === null;

  return (
    <div
      ref={containerRef}
      className="no-print mb-5 bg-white border border-slate-200/90 rounded-xl shadow-2xs px-4 py-3"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Left: Active Dataset Summary (clean unboxed metadata separated by middle dots) */}
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
              isEmptyMode
                ? 'bg-slate-50 border-slate-200 text-slate-500'
                : isCombinedMode
                ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                : 'bg-blue-50 border-blue-200 text-blue-700'
            }`}
          >
            {isCombinedMode ? (
              <Layers className="w-4 h-4" />
            ) : (
              <FileSpreadsheet className="w-4 h-4" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Active Dataset
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-bold text-slate-900 truncate max-w-[320px] sm:max-w-[440px]">
                {isCombinedMode
                  ? `All Validated Datasets Combined (${availableDatasets.length} files)`
                  : isEmptyMode
                  ? 'No Active Dataset Selected'
                  : activeDataset
                  ? activeDataset.original_filename || activeDataset.filename
                  : activeBatchId
                  ? `Batch ${activeBatchId}`
                  : 'Syncing Dataset Scope…'}
              </span>
            </div>

            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 truncate">
              {isCombinedMode ? (
                <>
                  Combined Scope · Showing aggregated KPIs &amp; records across {availableDatasets.length} stored files
                </>
              ) : isEmptyMode ? (
                <>
                  Empty Context · Select a stored dataset below or upload a new CSV/XLSX file
                </>
              ) : activeDataset ? (
                <>
                  {activeDataset.id} · {activeDataset.valid_rows}/{activeDataset.total_rows} valid rows ·{' '}
                  {getStatusLabel(activeDataset)} · Uploaded {formatShortDate(activeDataset.upload_date)}
                </>
              ) : (
                <>Loading active dataset metadata…</>
              )}
            </div>
          </div>
        </div>

        {/* Right: Switcher, Inline Delete Confirm, Upload Action */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Searchable Unlimited Dataset Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsOpen((prev) => !prev)}
              disabled={isLoading || isSwitching}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              aria-expanded={isOpen}
              aria-haspopup="listbox"
            >
              <Database className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>
                Switch Dataset ({availableDatasets.length})
              </span>
              <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
              <div
                className="absolute right-0 mt-1.5 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg z-40 overflow-hidden"
                role="listbox"
                aria-label="Available Uploaded Datasets"
              >
                <div className="p-2.5 border-b border-slate-200 bg-slate-50/70">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter uploaded files by name or batch ID..."
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-blue-600"
                      autoFocus
                    />
                  </div>
                </div>

                {/* Quick Scope Modes */}
                <div className="p-1.5 border-b border-slate-200 space-y-1 bg-slate-50/40">
                  <button
                    type="button"
                    onClick={() => void handleSelect('ALL')}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isCombinedMode
                        ? 'bg-indigo-50 text-indigo-800 font-semibold'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="truncate">Combined View · All Validated Files ({availableDatasets.length})</span>
                    {isCombinedMode && <Check className="w-3.5 h-3.5 text-indigo-700 shrink-0" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSelect(null)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isEmptyMode
                        ? 'bg-slate-200/70 text-slate-900 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <XCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>Clear Active Selection (Empty View)</span>
                    </span>
                    {isEmptyMode && <Check className="w-3.5 h-3.5 text-slate-800 shrink-0" />}
                  </button>
                </div>

                {/* Full Dynamic Scrollable List of Uploaded Datasets (No Hardcoded Limit) */}
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {filteredDatasets.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-slate-500">
                      {availableDatasets.length === 0
                        ? 'No uploaded datasets stored yet.'
                        : 'No stored datasets match your search.'}
                    </div>
                  ) : (
                    filteredDatasets.map((batch) => {
                      const isCurrent = batch.id === activeBatchId;
                      return (
                        <button
                          key={batch.id}
                          type="button"
                          onClick={() => void handleSelect(batch.id)}
                          className={`w-full text-left px-3 py-2.5 transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                            isCurrent ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className={`text-xs truncate ${isCurrent ? 'font-bold text-blue-900' : 'font-semibold text-slate-900'}`}>
                              {batch.original_filename || batch.filename}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5 truncate">
                              {batch.id} · {batch.valid_rows}/{batch.total_rows} valid · {getStatusLabel(batch)}
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                              {formatShortDate(batch.upload_date)} · {batch.uploaded_by}
                            </div>
                          </div>
                          {isCurrent && (
                            <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Upload New File Quick Trigger — visible only in Data Import */}
          {showUploadButton && onUploadNewClick && (
            <button
              type="button"
              onClick={onUploadNewClick}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
            >
              <UploadCloud className="w-3.5 h-3.5 shrink-0" />
              <span>Upload New File</span>
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div role="alert" className="mt-2 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-700 font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
};
