/**
 * Accessible multi-select dropdown filter allowing independent toggling of spinning stages
 * across analytical views, trends, and report previews.
 */
// React hooks for popover visibility, DOM click-outside detection, and memoized labels
import React, { useEffect, useMemo, useRef, useState } from 'react';
// Stage filter trigger and checkbox icons
import { ChevronDown, Check, Layers } from 'lucide-react';

// Props controlling available stages, active selection Set, and optional per-stage counts
interface MultiSelectStageFilterProps {
  stages: string[];
  selectedStages: Set<string>;
  onChange: (next: Set<string>) => void;
  stageCounts?: Record<string, number>;
  label?: string;
  compact?: boolean;
  align?: 'left' | 'right';
  className?: string;
}

/**
 * Popover multi-select stage filter enabling fine-grained selection of spinning stages
 * with per-stage record counts and bulk Select All / Clear Selection controls.
 */
export const MultiSelectStageFilter: React.FC<MultiSelectStageFilterProps> = ({
  stages,
  selectedStages,
  onChange,
  stageCounts,
  label = 'Production Stages',
  compact = false,
  align = 'left',
  className = ''
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Dismiss the popover when clicking outside or pressing Escape
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Preserve canonical stage order when generating the trigger summary badge
  const orderedSelected = useMemo(
    () => stages.filter((s) => selectedStages.has(s)),
    [stages, selectedStages]
  );

  // Show concise pill text: exact stage names for 1-2 selections, count otherwise
  const summaryLabel = useMemo(() => {
    if (orderedSelected.length === 0) return 'No Stage Selected';
    if (stages.length > 0 && orderedSelected.length === stages.length) {
      return `All Stages (${stages.length})`;
    }
    if (orderedSelected.length <= 2) {
      return orderedSelected.join(' + ');
    }
    return `${orderedSelected.length} Stages Selected`;
  }, [orderedSelected, stages.length]);

  const allSelected = stages.length > 0 && orderedSelected.length === stages.length;
  const noneSelected = orderedSelected.length === 0;

  /** Toggles a single spinning stage in or out of the active filter set. */
  const toggleStage = (stage: string) => {
    const next = new Set(selectedStages);
    if (next.has(stage)) {
      next.delete(stage);
    } else {
      next.add(stage);
    }
    onChange(next);
  };

  /** Selects every available spinning stage at once. */
  const handleSelectAll = () => {
    onChange(new Set(stages));
  };

  /** Clears all selected stages so users can pick a fresh subset. */
  const handleClearSelection = () => {
    onChange(new Set());
  };

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      {/* Trigger button showing selected stage count or abbreviated names */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={label}
        className={`inline-flex items-center justify-between gap-2 rounded-xl border font-medium transition-colors shadow-2xs focus:outline-hidden focus:ring-1 focus:ring-blue-600 cursor-pointer ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs sm:text-sm'
        } ${
          noneSelected
            ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
            : !allSelected
              ? 'border-blue-300 bg-blue-50/70 text-blue-700 hover:bg-blue-50'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 truncate max-w-[240px]">
          <Layers className="w-3.5 h-3.5 shrink-0 text-blue-600" />
          <span className="truncate font-semibold">{summaryLabel}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Dropdown popover with Select All / Clear controls and stage checkboxes */}
      {isOpen && (
        <div
          className={`absolute z-40 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white shadow-xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
          role="dialog"
          aria-label={`${label} options`}
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2.5 bg-slate-50/70 rounded-t-xl">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                {label}
              </p>
              <p className="text-[11px] text-slate-500">
                {orderedSelected.length} of {stages.length} selected
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSelectAll}
                disabled={allSelected}
                className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={handleClearSelection}
                disabled={noneSelected}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Clear Selection
              </button>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
            {stages.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-400">
                No production stages available
              </div>
            ) : (
              stages.map((stage) => {
                const isChecked = selectedStages.has(stage);
                const count = stageCounts?.[stage];
                return (
                  <label
                    key={stage}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                      isChecked
                        ? 'bg-blue-50/80 text-slate-900 font-semibold'
                        : 'text-slate-700 hover:bg-slate-50 font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleStage(stage)}
                        className="sr-only"
                      />
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                          isChecked
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 bg-white text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                      <span className="truncate">{stage}</span>
                    </span>
                    {typeof count === 'number' && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                        {count}
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
