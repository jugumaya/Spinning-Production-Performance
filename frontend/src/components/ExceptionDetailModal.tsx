/**
 * Exception investigation modal displaying benchmark vs. actual telemetry, review history,
 * assignee selection, and lifecycle status transitions.
 */
// React hooks for syncing draft modal edits to the selected exception record
import React, { useEffect, useState } from 'react';
// Modal close icon
import { X } from 'lucide-react';
// Shared exception and user RBAC types
import { ExceptionStatus, PerformanceException, UserSession } from '../types/index.ts';
// Shift display helper formatting 'Shift A' -> readable shift label
import { formatShiftLabel } from '../utils/spinningConstants.ts';

// Props passed from App.tsx when inspecting an exception row
interface ExceptionDetailModalProps {
  exception: PerformanceException | null; // Currently inspected exception; null closes modal
  currentUser?: UserSession; // Authenticated user profile for author attribution
  onClose: () => void; // Closes the modal without saving
  onUpdateStatus: (id: string, newStatus: ExceptionStatus, noteText: string, assignedTo?: string) => Promise<void>; // Persists lifecycle change + review note
}

/**
 * Modal dialog for inspecting a single exception alert, transitioning its investigation
 * lifecycle stage, assigning an investigator, and appending production manager review notes.
 */
export const ExceptionDetailModal: React.FC<ExceptionDetailModalProps> = ({
  exception,
  currentUser,
  onClose,
  onUpdateStatus
}) => {
  // Draft workflow status selected inside the 4-step progress bar
  const [selectedStatus, setSelectedStatus] = useState<ExceptionStatus>(exception?.status ?? 'New Alert');
  // New investigation note text appended on submit
  const [newNote, setNewNote] = useState('');
  // Investigator/technician name assigned to resolve the alert
  const [assignedTo, setAssignedTo] = useState(exception?.assigned_to || '');
  // Disables form submission while API PATCH request is in flight
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sync modal form fields whenever a different exception record is opened.
  useEffect(() => {
    if (exception) {
      setSelectedStatus(exception.status);
      setAssignedTo(exception.assigned_to || '');
      setNewNote('');
    }
  }, [exception]);

  // Render nothing when no exception is selected
  if (!exception) return null;

  // Attribution label displayed next to the review note form
  const authorLabel = currentUser?.name
    ? `${currentUser.name} (${currentUser.roleTitle || currentUser.role})`
    : 'Authenticated Production Manager';
  // Ordered 4-stage incident triage workflow states
  const statuses: ExceptionStatus[] = ['New Alert', 'Under Investigation', 'Action Taken', 'Resolved'];

  // Persists status/assignee changes and review notes, or closes immediately when nothing changed.
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim() && selectedStatus === exception.status && assignedTo === exception.assigned_to) {
      onClose();
      return;
    }

    setIsSubmitting(true);
    try {
      await onUpdateStatus(exception.id, selectedStatus, newNote.trim(), assignedTo.trim() || undefined);
      setNewNote('');
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  // Renders header severity label styled for contrast against the dark modal banner.
  const getSeverityBadge = () => {
    switch (exception.severity) {
      case 'critical':
        return <span className="text-rose-300 font-semibold">Critical Severity</span>;
      case 'warning':
        return <span className="text-amber-300 font-semibold">Warning Level</span>;
      default:
        return <span className="text-sky-200 font-semibold">Information</span>;
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="eb-modal-card max-w-2xl w-full animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="eb-modal-header">
          <div>
            <div className="flex items-center gap-2 text-xs text-sky-200 font-mono mb-1">
              <span>{exception.id}</span>
              <span aria-hidden="true">·</span>
              <span>{exception.category.replace('_', ' ')}</span>
              <span aria-hidden="true">·</span>
              {getSeverityBadge()}
            </div>
            <h2 className="text-base font-bold text-white">{exception.title}</h2>
          </div>
          <button
            onClick={onClose}
            className="text-slate-300 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Rule and Description */}
          <div className="eb-subcard text-xs space-y-2">
            <div className="flex items-center justify-between text-slate-500">
              <span className="font-semibold text-slate-700">Triggering Rule:</span>
              <span className="font-mono font-semibold text-blue-700">{exception.triggering_rule}</span>
            </div>
            <p className="text-slate-700 text-sm">{exception.description}</p>
          </div>

          {/* Context Details Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl border border-slate-200/80 bg-white">
              <span className="text-slate-500 block">Stage</span>
              <span className="font-semibold text-slate-900">{exception.stage_name}</span>
            </div>
            <div className="p-3 rounded-xl border border-slate-200/80 bg-white">
              <span className="text-slate-500 block">Machine ID</span>
              <span className="font-mono font-semibold text-slate-900">{exception.machine_id}</span>
            </div>
            <div className="p-3 rounded-xl border border-slate-200/80 bg-white">
              <span className="text-slate-500 block">Shift & Date</span>
              <span className="font-medium text-slate-900">{formatShiftLabel(exception.shift_name)} · {exception.log_date}</span>
            </div>
            <div className="p-3 rounded-xl border border-slate-200/80 bg-white">
              <span className="text-slate-500 block">Actual vs Target</span>
              <span className="font-mono font-semibold text-slate-900">{exception.actual_value} / {exception.threshold_value}</span>
            </div>
          </div>

          {/* Lifecycle Progress Bar */}
          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-2">Lifecycle Stage Transition</label>
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200">
              {statuses.map((st, idx) => {
                const isActive = selectedStatus === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setSelectedStatus(st)}
                    className={`py-1.5 px-2 text-xs font-medium rounded-lg transition-colors text-center truncate cursor-pointer ${
                      isActive
                        ? 'bg-blue-600 text-white shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                    }`}
                  >
                    {idx + 1}. {st}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Assignee */}
          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">Assigned Investigator / Technician</label>
            <input
              type="text"
              value={assignedTo}
              onChange={(e) => setAssignedTo(e.target.value)}
              placeholder="e.g. Rashidul Hasan (Production Manager) or Shift Engineering Team"
              className="eb-input w-full px-3 py-2"
            />
          </div>

          {/* Audit Notes Timeline */}
          <div>
            <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
              Investigation Notes & Traceability ({exception.review_notes.length})
            </h4>
            <div className="space-y-2.5 max-h-44 overflow-y-auto pr-1">
              {exception.review_notes.length === 0 ? (
                <p className="text-xs text-slate-400 italic">No review notes logged yet.</p>
              ) : (
                exception.review_notes.map((note) => (
                  <div key={note.id} className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-xs">
                    <div className="flex items-center justify-between text-slate-500 mb-1">
                      <span className="font-semibold text-slate-900">
                        {note.author} <span className="font-normal text-slate-500">({note.role})</span>
                      </span>
                      <span className="font-mono text-[11px]">
                        {new Date(note.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-slate-700">{note.note}</p>
                    {note.status_transition && (
                      <span className="inline-block mt-1 text-[11px] font-mono text-blue-700 font-medium">
                        Transitioned ➔ {note.status_transition}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Add New Note */}
          <form onSubmit={handleSave} className="space-y-3 pt-3 border-t border-slate-200">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">Add Production Manager Review Note</label>
              <textarea
                rows={2}
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Log physical inspection findings, root cause, or mechanical corrective actions taken..."
                className="eb-input w-full p-2.5"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <div className="text-xs text-slate-500">
                Log author: <span className="text-slate-700 font-medium">{authorLabel}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="eb-btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="eb-btn-primary whitespace-nowrap"
                >
                  {isSubmitting ? 'Updating...' : 'Save & Update Status'}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
