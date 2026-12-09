/**
 * In-App Notification Hub & Threshold Approval modal handling alert filtering, read/acknowledge
 * toggles, admin approval reviews, and persisted PostgreSQL alert preferences.
 */
// React hooks for modal tab/filter state, memoized counters, and settings sync
import React, { useState, useMemo, useEffect } from 'react';
// Lucide icons for alert severities, approval workflows, and search controls
import {
  X,
  Bell,
  CheckCircle2,
  Clock,
  AlertTriangle,
  AlertCircle,
  RefreshCw,
  Sliders,
  Check,
  CheckCheck,
  Search,
  ExternalLink,
  ShieldCheck,
  Eye,
  EyeOff,
  ChevronRight,
  Info,
} from 'lucide-react';
// Notification, threshold governance, activity log, and session types
import {
  AppNotification,
  NotificationCategory,
  NotificationSeverity,
  NotificationReadStatus,
  NotificationSettings,
  ThresholdApprovalRequest,
  NotificationActivityLog,
  UserSession
} from '../types/index.ts';

// Props passed from App.tsx controlling NotificationModal data and mutations
interface NotificationModalProps {
  notifications: AppNotification[]; // Full list of in-app alerts
  settings: NotificationSettings; // Persisted notification trigger preferences
  isOpen: boolean; // Modal visibility flag
  onClose: () => void; // Closes the modal
  onSelectExceptionById?: (exceptionId: string) => void; // Jumps to a linked exception alert
  onSelectThresholdModule?: () => void; // Switches workspace tab to threshold rules
  onUpdateSettings?: (newSettings: NotificationSettings) => Promise<void>; // Saves user alert toggles
  onToggleRead?: (notificationId: string, currentStatus: NotificationReadStatus) => Promise<void>; // Toggles read/unread state
  onMarkAllRead?: () => Promise<void>; // Marks all alerts as read
  onAcknowledgeAlert?: (notificationId: string, note?: string) => Promise<void>; // Logs alert acknowledgment
  onSubmitThresholdRequest?: (data: {
    parameter_name: string;
    stage_or_scope: string;
    previous_value: string | number;
    proposed_value: string | number;
    justification: string;
  }) => Promise<void>; // Submits a production manager threshold change request
  onReviewThresholdRequest?: (
    requestId: string,
    decision: 'approved' | 'rejected' | 'more_info_needed',
    notes?: string
  ) => Promise<void>; // Records an admin approval decision
  onRefreshNotifications?: () => Promise<void>; // Refreshes feed, approvals, and history from FastAPI
  currentUser?: UserSession; // Active RBAC user profile
  thresholdRequests?: ThresholdApprovalRequest[]; // Pending and historical threshold requests
  activityLogs?: NotificationActivityLog[]; // Chronological notification lifecycle events
}

/**
 * Renders the multi-tab In-App Notification Hub & Threshold Approval modal.
 * Provides an alert inspector with read/acknowledge workflows, a production-manager-to-admin
 * threshold governance ledger, a chronological notification audit trail, and user alert settings.
 */
export const NotificationModal: React.FC<NotificationModalProps> = ({
  notifications,
  settings,
  isOpen,
  onClose,
  onSelectExceptionById,
  onSelectThresholdModule,
  onUpdateSettings,
  onToggleRead,
  onMarkAllRead,
  onAcknowledgeAlert,
  onSubmitThresholdRequest,
  onReviewThresholdRequest,
  onRefreshNotifications,
  currentUser,
  thresholdRequests = [],
  activityLogs = []
}) => {
  // Center list navigation, category/read-status filters, and currently selected alert card
  const [activeTab, setActiveTab] = useState<'center' | 'approvals' | 'history' | 'settings'>('center');
  const [selectedCategory, setSelectedCategory] = useState<'all' | NotificationCategory>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<'all' | 'unread' | 'read' | 'pending-ack'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedNotificationId, setSelectedNotificationId] = useState<string>(
    notifications[0]?.id || ''
  );

  // Quick Action States
  const [isProcessing, setIsProcessing] = useState(false);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [acknowledgeNote, setAcknowledgeNote] = useState<string>('');
  const [showAcknowledgeDialog, setShowAcknowledgeDialog] = useState<string | null>(null);

  // Threshold Request Form State (for Production Managers & Admins)
  const [showNewRequestForm, setShowNewRequestForm] = useState(false);
  const [newReqParam, setNewReqParam] = useState('max_downtime_critical_mins');
  const [newReqScope, setNewReqScope] = useState('Ring Spinning Line 01');
  const [newReqPrevVal, setNewReqPrevVal] = useState('75');
  const [newReqProposedVal, setNewReqProposedVal] = useState('85');
  const [newReqJustification, setNewReqJustification] = useState('');

  // Threshold Review Decision Dialog (for Admins)
  const [reviewDialogReq, setReviewDialogReq] = useState<ThresholdApprovalRequest | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'approved' | 'rejected' | 'more_info_needed'>('approved');
  const [reviewNotes, setReviewNotes] = useState('');

  // RBAC capabilities for submitting vs. approving threshold modification requests
  const canRequestThresholdChanges =
    currentUser?.permissions.canRequestThresholdChanges ??
    (currentUser?.role === 'admin' || currentUser?.role === 'production_manager');
  const canApproveThresholdRequests =
    currentUser?.permissions.isAdmin ?? currentUser?.role === 'admin';

  // In-App Notification Settings State (kept synchronized with persisted backend settings)
  const [localSettings, setLocalSettings] = useState<NotificationSettings>(settings);
  useEffect(() => {
    setLocalSettings(settings);
  }, [settings]);

  // Resolves the currently inspected alert card, falling back to the first available alert
  const selectedNotification = useMemo(() => {
    return notifications.find((n) => n.id === selectedNotificationId) || notifications[0] || null;
  }, [notifications, selectedNotificationId]);

  // Derived badge counters displayed across header pills and category filter chips
  const unreadCount = useMemo(() => {
    return notifications.filter((n) => n.read_status === 'unread').length;
  }, [notifications]);

  // Count of notifications tied to production exceptions
  const prodExCount = useMemo(() => {
    return notifications.filter((n) => n.category === 'PRODUCTION_EXCEPTION').length;
  }, [notifications]);

  // Count of notifications tied to threshold governance approvals
  const threshCount = useMemo(() => {
    return notifications.filter((n) => n.category === 'THRESHOLD_APPROVAL').length;
  }, [notifications]);

  // Count of threshold change requests awaiting an Admin review decision
  const pendingApprovalsCount = useMemo(() => {
    return thresholdRequests.filter((r) => r.status === 'pending').length;
  }, [thresholdRequests]);

  // Filters notifications by category, read/acknowledgment status, and metadata keyword search
  const filteredNotifications = useMemo(() => {
    return notifications.filter((notif) => {
      // Category filter
      if (selectedCategory !== 'all' && notif.category !== selectedCategory) {
        return false;
      }
      // Read / acknowledgment status filter
      if (selectedStatusFilter === 'unread' && notif.read_status !== 'unread') {
        return false;
      }
      if (selectedStatusFilter === 'read' && notif.read_status !== 'read') {
        return false;
      }
      if (selectedStatusFilter === 'pending-ack' && notif.acknowledged) {
        return false;
      }
      // Keyword match across title, description, related record ID, machine, stage, and parameter
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const text = `${notif.title} ${notif.description} ${notif.related_record_id} ${
          notif.metadata?.machine_id || ''
        } ${notif.metadata?.stage_name || ''} ${notif.metadata?.parameter_name || ''}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, selectedCategory, selectedStatusFilter, searchQuery]);

  // Filters notification audit history rows by the currently chosen category filter
  const filteredActivityLogs = useMemo(() => {
    return activityLogs.filter((log) => {
      if (selectedCategory !== 'all' && log.category !== selectedCategory) {
        return false;
      }
      return true;
    });
  }, [activityLogs, selectedCategory]);

  // Short-circuit UI rendering only after all React hooks have executed unconditionally.
  if (!isOpen) return null;

  // Toggles a single alert between unread and read states without bubbling card click selection
  const handleToggleReadStatus = async (notif: AppNotification, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!onToggleRead) return;
    setErrorNotice(null);
    try {
      await onToggleRead(notif.id, notif.read_status);
      setSuccessNotice(`Notification marked as ${notif.read_status === 'unread' ? 'read' : 'unread'}.`);
      setTimeout(() => setSuccessNotice(null), 3000);
    } catch (err: any) {
      setErrorNotice(err?.message || 'Failed to update read status.');
    }
  };

  // Marks every unread notification in the user's feed as read
  const handleMarkAllAsReadClick = async () => {
    if (!onMarkAllRead) return;
    setIsProcessing(true);
    setErrorNotice(null);
    try {
      await onMarkAllRead();
      setSuccessNotice('All in-app notifications marked as read.');
      setTimeout(() => setSuccessNotice(null), 3500);
    } catch (err: any) {
      setErrorNotice(err?.message || 'Failed to mark all notifications as read.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Records an alert acknowledgment note and refreshes the notification feed/audit history
  const handleConfirmAcknowledge = async (notifId: string) => {
    if (!onAcknowledgeAlert) return;
    setIsProcessing(true);
    setErrorNotice(null);
    try {
      await onAcknowledgeAlert(
        notifId,
        acknowledgeNote.trim() || 'Reviewed and acknowledged in Notification Center.'
      );
      setShowAcknowledgeDialog(null);
      setAcknowledgeNote('');
      setSuccessNotice('Alert acknowledged and logged in Notification Activity History.');
      setTimeout(() => setSuccessNotice(null), 3500);
      if (onRefreshNotifications) await onRefreshNotifications();
    } catch (err: any) {
      setErrorNotice(err?.message || 'Failed to acknowledge alert.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Routes the user from an alert card directly to the linked exception modal or threshold approval tab
  const handleNavigateToRelated = (notif: AppNotification) => {
    if (notif.category === 'PRODUCTION_EXCEPTION') {
      onClose();
      if (onSelectExceptionById) {
        onSelectExceptionById(notif.related_record_id);
      }
    } else if (notif.category === 'THRESHOLD_APPROVAL') {
      setActiveTab('approvals');
    }
  };

  // Submits a production manager threshold modification request for Admin review
  const handleSubmitNewRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitThresholdRequest) return;
    setIsProcessing(true);
    setErrorNotice(null);
    try {
      await onSubmitThresholdRequest({
        parameter_name: newReqParam,
        stage_or_scope: newReqScope,
        previous_value: newReqPrevVal,
        proposed_value: newReqProposedVal,
        justification: newReqJustification || 'Process adjustment requested by Production Manager.'
      });
      setShowNewRequestForm(false);
      setNewReqJustification('');
      setSuccessNotice('Threshold approval request submitted! Notification sent to Admin.');
      setTimeout(() => setSuccessNotice(null), 4000);
      if (onRefreshNotifications) await onRefreshNotifications();
    } catch (err: any) {
      setErrorNotice(err?.message || 'Failed to submit threshold approval request.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Records an Admin decision (approve, reject, or request more info) on a pending request
  const handleRenderReviewDecision = async () => {
    if (!reviewDialogReq || !onReviewThresholdRequest) return;
    setIsProcessing(true);
    setErrorNotice(null);
    try {
      await onReviewThresholdRequest(reviewDialogReq.id, reviewDecision, reviewNotes);
      setReviewDialogReq(null);
      setReviewNotes('');
      setSuccessNotice(
        `Threshold request #${reviewDialogReq.id} marked as "${reviewDecision}". Notification sent to Production Managers.`
      );
      setTimeout(() => setSuccessNotice(null), 4500);
      if (onRefreshNotifications) await onRefreshNotifications();
    } catch (err: any) {
      setErrorNotice(err?.message || 'Failed to submit threshold review decision.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Persists in-app notification trigger toggles to PostgreSQL via the parent callback
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateSettings) return;
    setIsProcessing(true);
    setErrorNotice(null);
    try {
      await onUpdateSettings(localSettings);
      setSuccessNotice('In-app notification preferences saved successfully.');
      setTimeout(() => setSuccessNotice(null), 3500);
    } catch (err: any) {
      setErrorNotice(err?.message || 'Failed to save notification preferences.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Maps alert severity (`critical`, `warning`, or default notice) to a color-coded status badge
  const getSeverityBadge = (sev: NotificationSeverity) => {
    switch (sev) {
      case 'critical':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-rose-50 text-rose-700 border border-rose-200">
            <AlertCircle className="w-3 h-3 text-rose-600" />
            Critical
          </span>
        );
      case 'warning':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200">
            <AlertTriangle className="w-3 h-3 text-amber-600" />
            Warning
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-blue-50 text-blue-700 border border-blue-200">
            <Info className="w-3 h-3 text-blue-600" />
            Notice
          </span>
        );
    }
  };

  // Renders a category pill distinguishing Production Exception alerts from Threshold Approval workflows
  const getCategoryBadge = (cat: NotificationCategory | 'ALL') => {
    if (cat === 'ALL') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-50 text-slate-700 border border-slate-200">
          All Notification Categories
        </span>
      );
    }
    if (cat === 'PRODUCTION_EXCEPTION') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200">
          <AlertCircle className="w-3 h-3 text-blue-600" />
          Production Exception
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-sky-50 text-sky-800 border border-sky-200">
        <Sliders className="w-3 h-3 text-sky-600" />
        Threshold Approval
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-xs animate-in fade-in">
      <div className="eb-modal-card w-full max-w-6xl max-h-[92vh] flex flex-col text-slate-800">
        {/* ========================================================================= */}
        {/* TOP HEADER: BRANDING & NOTIFICATION TITLE */}
        {/* ========================================================================= */}
        <div className="eb-modal-header">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-bold text-white tracking-tight">
                Audit Tracker &amp; Activity Log · In-App Notifications
              </h3>
              <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-blue-500/30 text-blue-200 border border-blue-400/40 rounded-full">
                Internal Notification Hub
              </span>
            </div>
            <p className="text-xs text-blue-200/80 mt-0.5">
              Real-time in-app exception alerts, threshold approval workflow notifications, and activity tracking.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {unreadCount > 0 && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-rose-600 text-white">
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                {unreadCount} Unread
              </span>
            )}
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-blue-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Close Notification Hub"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* NAVIGATION TABS BAR (Blue & White Theme) */}
        {/* ========================================================================= */}
        <div className="bg-slate-50 border-b border-slate-200 px-6 pt-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setActiveTab('center')}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all cursor-pointer flex items-center gap-2 border-b-2 ${
                activeTab === 'center'
                  ? 'border-blue-600 bg-white text-blue-700 shadow-2xs'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
              }`}
            >
              <Bell className="w-4 h-4" />
              <span>Notification Center</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                unreadCount > 0 ? 'bg-rose-100 text-rose-700' : 'bg-slate-200 text-slate-700'
              }`}>
                {notifications.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('approvals')}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all cursor-pointer flex items-center gap-2 border-b-2 ${
                activeTab === 'approvals'
                  ? 'border-blue-600 bg-white text-blue-700 shadow-2xs'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>Threshold Approval Hub</span>
              {pendingApprovalsCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold bg-amber-100 text-amber-800">
                  {pendingApprovalsCount} Pending
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('history')}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all cursor-pointer flex items-center gap-2 border-b-2 ${
                activeTab === 'history'
                  ? 'border-blue-600 bg-white text-blue-700 shadow-2xs'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>Notification Activity History</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold bg-slate-200 text-slate-700">
                {activityLogs.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('settings')}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-xl transition-all cursor-pointer flex items-center gap-2 border-b-2 ${
                activeTab === 'settings'
                  ? 'border-blue-600 bg-white text-blue-700 shadow-2xs'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>In-App Preferences</span>
            </button>
          </div>

          <div className="flex items-center gap-2 pb-2">
            {onRefreshNotifications && (
              <button
                onClick={onRefreshNotifications}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-blue-700 hover:bg-white rounded-lg border border-slate-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
                title="Refresh notification data"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}
          </div>
        </div>

        {/* Success & Error Banners */}
        {successNotice && (
          <div className="px-6 py-2.5 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-800 font-medium flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successNotice}</span>
            </div>
            <button
              onClick={() => setSuccessNotice(null)}
              className="text-emerald-700 font-bold hover:underline cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}
        {errorNotice && (
          <div role="alert" className="px-6 py-2.5 bg-rose-50 border-b border-rose-200 text-xs text-rose-800 font-medium flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorNotice}</span>
            </div>
            <button
              onClick={() => setErrorNotice(null)}
              className="text-rose-700 font-bold hover:underline cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 1: NOTIFICATION CENTER */}
        {/* ========================================================================= */}
        {activeTab === 'center' && (
          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
            {/* Left Side: Filterable Notification List */}
            <div className="w-full lg:w-3/5 border-r border-slate-200 flex flex-col overflow-hidden bg-white">
              {/* Filter Toolbar */}
              <div className="p-4 border-b border-slate-100 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Category Pills */}
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setSelectedCategory('all')}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-colors cursor-pointer ${
                        selectedCategory === 'all'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      All ({notifications.length})
                    </button>
                    <button
                      onClick={() => setSelectedCategory('PRODUCTION_EXCEPTION')}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-colors cursor-pointer ${
                        selectedCategory === 'PRODUCTION_EXCEPTION'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Exceptions ({prodExCount})
                    </button>
                    <button
                      onClick={() => setSelectedCategory('THRESHOLD_APPROVAL')}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-colors cursor-pointer ${
                        selectedCategory === 'THRESHOLD_APPROVAL'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Approvals ({threshCount})
                    </button>
                  </div>

                  {/* Mark All Read Button */}
                  {unreadCount > 0 && (
                    <button
                      onClick={handleMarkAllAsReadClick}
                      disabled={isProcessing}
                      className="px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5 text-blue-600" />
                      <span>Mark All Read</span>
                    </button>
                  )}
                </div>

                {/* Sub-filters: Read/Unread Status & Search */}
                <div className="flex flex-col sm:flex-row items-center gap-2">
                  <div className="relative flex-1 w-full">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search alerts by machine, stage, order, keyword..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="eb-input w-full pl-8 pr-3 text-slate-900 placeholder:text-slate-400"
                    />
                  </div>

                  <select
                    value={selectedStatusFilter}
                    onChange={(e) => setSelectedStatusFilter(e.target.value as any)}
                    className="eb-input w-full sm:w-auto"
                  >
                    <option value="all">Status: All</option>
                    <option value="unread">Unread Only</option>
                    <option value="read">Read Only</option>
                    <option value="pending-ack">Pending Acknowledgment</option>
                  </select>
                </div>
              </div>

              {/* Notification Cards List */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {filteredNotifications.length === 0 ? (
                  <div className="p-12 text-center text-slate-400 space-y-2">
                    <Bell className="w-8 h-8 text-slate-300 mx-auto stroke-[1.5]" />
                    <div className="text-xs font-semibold text-slate-600">No matching in-app alerts found</div>
                    <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
                      All production exceptions and threshold approval requests will appear here dynamically.
                    </p>
                  </div>
                ) : (
                  filteredNotifications.map((notif) => {
                    const isSelected = selectedNotification?.id === notif.id;
                    const isUnread = notif.read_status === 'unread';

                    return (
                      <div
                        key={notif.id}
                        onClick={() => setSelectedNotificationId(notif.id)}
                        className={`p-4 transition-all cursor-pointer relative ${
                          isSelected
                            ? 'bg-blue-50/60 border-l-4 border-l-blue-600'
                            : isUnread
                            ? 'bg-blue-50/20 hover:bg-slate-50 border-l-4 border-l-blue-400'
                            : 'bg-white hover:bg-slate-50/80 border-l-4 border-l-transparent'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {getCategoryBadge(notif.category)}
                              {getSeverityBadge(notif.severity)}
                              {isUnread && (
                                <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" title="Unread" />
                              )}
                              <span className="text-[10px] font-mono text-slate-400">
                                {notif.created_at ? notif.created_at.replace('T', ' ').slice(0, 16) : ''}
                              </span>
                            </div>

                            <h4 className={`text-xs tracking-tight truncate ${
                              isUnread ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'
                            }`}>
                              {notif.title}
                            </h4>

                            <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                              {notif.description}
                            </p>

                            {/* Metadata Pills */}
                            <div className="flex flex-wrap items-center gap-2 pt-1 text-[10px] text-slate-500 font-mono">
                              {notif.metadata?.machine_id && (
                                <span className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700 font-bold">
                                  Machine: {notif.metadata.machine_id}
                                </span>
                              )}
                              {notif.metadata?.stage_name && (
                                <span className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                                  Stage: {notif.metadata.stage_name}
                                </span>
                              )}
                              {notif.metadata?.parameter_name && (
                                <span className="bg-sky-50 text-sky-800 px-1.5 py-0.5 rounded font-bold">
                                  Param: {notif.metadata.parameter_name}
                                </span>
                              )}
                              {notif.acknowledged ? (
                                <span className="bg-emerald-50 text-emerald-800 px-1.5 py-0.5 rounded font-semibold inline-flex items-center gap-1">
                                  <Check className="w-3 h-3 text-emerald-600" />
                                  Acknowledged
                                </span>
                              ) : (
                                <span className="bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded font-semibold">
                                  Pending Ack
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Quick Card Action Buttons */}
                          <div className="flex items-center gap-1 shrink-0 pt-0.5">
                            <button
                              onClick={(e) => handleToggleReadStatus(notif, e)}
                              className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-white transition-colors cursor-pointer"
                              title={isUnread ? 'Mark as read' : 'Mark as unread'}
                            >
                              {isUnread ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                            </button>
                            <ChevronRight className="w-4 h-4 text-slate-400" />
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Side: Notification Details Inspector */}
            <div className="w-full lg:w-2/5 flex flex-col bg-slate-50/40 p-5 overflow-y-auto">
              {selectedNotification ? (
                <div className="space-y-5">
                  {/* Top Details Card */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        {getCategoryBadge(selectedNotification.category)}
                        {getSeverityBadge(selectedNotification.severity)}
                      </div>
                      <span className="text-[11px] font-mono text-slate-500">
                        ID: {selectedNotification.id}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-slate-900 leading-snug">
                        {selectedNotification.title}
                      </h3>
                      <p className="text-xs text-slate-600 mt-2 leading-relaxed whitespace-pre-wrap">
                        {selectedNotification.description}
                      </p>
                    </div>

                    {/* Metadata Table */}
                    <div className="bg-slate-50 rounded-lg p-3 text-xs space-y-1.5 font-mono">
                      <div className="flex justify-between text-slate-600">
                        <span className="text-slate-400">Recipient Target:</span>
                        <span className="font-semibold text-slate-800">{selectedNotification.recipient_role}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span className="text-slate-400">Created At:</span>
                        <span className="text-slate-800">{selectedNotification.created_at?.replace('T', ' ').slice(0, 19)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span className="text-slate-400">Related Record:</span>
                        <span className="font-bold text-blue-700">{selectedNotification.related_record_id}</span>
                      </div>
                      {selectedNotification.metadata?.machine_id && (
                        <div className="flex justify-between text-slate-600">
                          <span className="text-slate-400">Machine &amp; Stage:</span>
                          <span className="font-bold text-slate-800">
                            {selectedNotification.metadata.machine_id} ({selectedNotification.metadata.stage_name})
                          </span>
                        </div>
                      )}
                      {selectedNotification.metadata?.actual_value !== undefined && (
                        <div className="flex justify-between text-slate-600">
                          <span className="text-slate-400">Measured Value:</span>
                          <span className="font-bold text-rose-700">{selectedNotification.metadata.actual_value}</span>
                        </div>
                      )}
                      {selectedNotification.metadata?.threshold_value !== undefined && (
                        <div className="flex justify-between text-slate-600">
                          <span className="text-slate-400">Threshold Boundary:</span>
                          <span className="text-slate-800">{selectedNotification.metadata.threshold_value}</span>
                        </div>
                      )}
                      {selectedNotification.metadata?.proposed_value !== undefined && (
                        <div className="flex justify-between text-slate-600">
                          <span className="text-slate-400">Proposed Change:</span>
                          <span className="font-bold text-blue-700">
                            {selectedNotification.metadata.previous_value} &rarr; {selectedNotification.metadata.proposed_value}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Acknowledgment & Resolution Status */}
                    <div className="p-3 rounded-lg border text-xs space-y-1 bg-white">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-700">Acknowledgment Status:</span>
                        {selectedNotification.acknowledged ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800">
                            ✓ Acknowledged
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-100 text-amber-800">
                            Pending Review
                          </span>
                        )}
                      </div>
                      {selectedNotification.acknowledged && (
                        <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                          <div>Acknowledged by: <strong>{selectedNotification.acknowledged_by || 'Production Manager'}</strong></div>
                          {selectedNotification.acknowledged_at && (
                            <div>Time: {selectedNotification.acknowledged_at.replace('T', ' ').slice(0, 19)}</div>
                          )}
                          {selectedNotification.action_taken && (
                            <div className="mt-1 text-slate-700 bg-slate-50 p-2 rounded">
                              Action Note: "{selectedNotification.action_taken}"
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="pt-2 flex flex-col gap-2">
                      {!selectedNotification.acknowledged && currentUser?.permissions.canDispatchAlerts ? (
                        <button
                          onClick={() => setShowAcknowledgeDialog(selectedNotification.id)}
                          className="w-full py-2 px-3 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Acknowledge Alert &amp; Log Action</span>
                        </button>
                      ) : null}

                      <button
                        onClick={() => handleNavigateToRelated(selectedNotification)}
                        className="w-full py-2 px-3 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>
                          {selectedNotification.category === 'PRODUCTION_EXCEPTION'
                            ? `Navigate to Exception ${selectedNotification.related_record_id}`
                            : `View in Threshold Approval Ledger`}
                        </span>
                      </button>

                      {selectedNotification.category === 'THRESHOLD_APPROVAL' && onSelectThresholdModule && (
                        <button
                          onClick={() => {
                            onClose();
                            onSelectThresholdModule();
                          }}
                          className="w-full py-1.5 px-3 text-xs font-semibold text-slate-700 hover:text-blue-700 bg-slate-50 hover:bg-blue-50 border border-slate-200 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          <Sliders className="w-3.5 h-3.5 text-slate-500" />
                          <span>Open Threshold Configuration</span>
                        </button>
                      )}

                      <button
                        onClick={(e) => handleToggleReadStatus(selectedNotification, e)}
                        className="w-full py-1.5 px-3 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1"
                      >
                        {selectedNotification.read_status === 'unread' ? 'Mark as Read' : 'Mark as Unread'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                  Select an alert to inspect details
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: THRESHOLD APPROVAL WORKFLOW HUB (Requirement 2) */}
        {/* ========================================================================= */}
        {activeTab === 'approvals' && (
          <div className="flex-1 p-6 overflow-y-auto space-y-6 bg-slate-50/50">
            {/* Header with Production Manager Request Button */}
            <div className="eb-section-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Threshold Change Governance &amp; Multi-Role Approvals
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Production Managers submit parameter modification requests with operational justification. Admins review and render binding decisions with automated in-app feedback.
                </p>
              </div>

              {canRequestThresholdChanges && (
                <button
                  onClick={() => setShowNewRequestForm(!showNewRequestForm)}
                  className="eb-btn-primary shrink-0"
                >
                  <Sliders className="w-4 h-4" />
                  <span>{showNewRequestForm ? 'Cancel Request' : '+ Submit Threshold Change Request'}</span>
                </button>
              )}
            </div>

            {/* Production Manager Submit Request Form */}
            {showNewRequestForm && canRequestThresholdChanges && (
              <form
                onSubmit={handleSubmitNewRequest}
                className="bg-white rounded-2xl border-2 border-blue-200 p-5 shadow-xs space-y-4 animate-in fade-in"
              >
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h4 className="text-xs font-bold text-blue-900 uppercase tracking-wide">
                    New Threshold Modification Request
                  </h4>
                  <span className="text-[11px] text-slate-500 font-mono">
                    Submitting as: {currentUser?.name || 'Production Manager'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Threshold Parameter</label>
                    <select
                      value={newReqParam}
                      onChange={(e) => setNewReqParam(e.target.value)}
                      className="eb-input w-full"
                    >
                      <option value="max_downtime_critical_mins">Max Downtime Critical (mins)</option>
                      <option value="max_downtime_warning_mins">Max Downtime Warning (mins)</option>
                      <option value="min_target_achievement_critical">Min Target Achievement Critical (%)</option>
                      <option value="min_target_achievement_warning">Min Target Achievement Warning (%)</option>
                      <option value="Carding Wastage Critical %">Carding Wastage Critical %</option>
                      <option value="Blow Room Wastage Critical %">Blow Room Wastage Critical %</option>
                      <option value="Ring Spinning Wastage Critical %">Ring Spinning Wastage Critical %</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Production Stage / Scope</label>
                    <input
                      type="text"
                      value={newReqScope}
                      onChange={(e) => setNewReqScope(e.target.value)}
                      className="eb-input w-full"
                      placeholder="e.g. Ring Spinning Line 02, Carding..."
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Current Value</label>
                    <input
                      type="text"
                      value={newReqPrevVal}
                      onChange={(e) => setNewReqPrevVal(e.target.value)}
                      className="eb-input w-full font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Proposed Value</label>
                    <input
                      type="text"
                      value={newReqProposedVal}
                      onChange={(e) => setNewReqProposedVal(e.target.value)}
                      className="eb-input w-full border-blue-400 bg-blue-50/30 font-mono font-bold text-blue-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1 text-xs">
                    Operational Justification (Mandatory for Management Audit)
                  </label>
                  <textarea
                    rows={2}
                    value={newReqJustification}
                    onChange={(e) => setNewReqJustification(e.target.value)}
                    required
                    placeholder="Describe reason: e.g., machinery upgrade, raw cotton lot variation, temporary overhaul..."
                    className="eb-input w-full py-2"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowNewRequestForm(false)}
                    className="eb-btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="eb-btn-primary"
                  >
                    {isProcessing ? 'Submitting...' : 'Submit Request to Operations Manager'}
                  </button>
                </div>
              </form>
            )}

            {/* Threshold Approval Requests Table */}
            <div className="eb-section-card">
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                    Approval Ledger ({thresholdRequests.length} Requests)
                  </h4>
                  <span className="text-[11px] text-slate-500 font-mono">
                    Admins &amp; Managers render decisions
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="eb-table-head">
                    <tr>
                      <th className="py-3 px-4">Request ID</th>
                      <th className="py-3 px-3">Submitted By</th>
                      <th className="py-3 px-3">Scope / Parameter</th>
                      <th className="py-3 px-3">Proposed Change</th>
                      <th className="py-3 px-3">Justification</th>
                      <th className="py-3 px-3">Approval Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {thresholdRequests.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          No threshold change requests found.
                        </td>
                      </tr>
                    ) : (
                      thresholdRequests.map((req) => (
                        <tr key={req.id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-blue-700 whitespace-nowrap">
                            {req.id}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-900">{req.submitted_by}</div>
                            <div className="text-[10px] text-slate-400 font-mono">{req.user_role}</div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-800">{req.parameter_name}</div>
                            <div className="text-[10px] text-slate-500">{req.stage_or_scope}</div>
                          </td>
                          <td className="py-3 px-3 font-mono whitespace-nowrap">
                            <span className="text-slate-500">{req.previous_value}</span>
                            <span className="text-slate-400 mx-1">&rarr;</span>
                            <strong className="text-blue-700">{req.proposed_value}</strong>
                          </td>
                          <td className="py-3 px-3 text-slate-600 max-w-xs truncate" title={req.justification}>
                            {req.justification}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {req.status === 'pending' && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                                Pending Approval
                              </span>
                            )}
                            {req.status === 'approved' && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                ✓ Approved
                              </span>
                            )}
                            {req.status === 'rejected' && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-rose-50 text-rose-700 border border-rose-200">
                                ✕ Rejected
                              </span>
                            )}
                            {req.status === 'more_info_needed' && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-blue-50 text-blue-700 border border-blue-200">
                                Info Needed
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {req.status === 'pending' ? (
                              canApproveThresholdRequests ? (
                                <button
                                  onClick={() => {
                                    setReviewDialogReq(req);
                                    setReviewDecision('approved');
                                    setReviewNotes('');
                                  }}
                                  className="px-2.5 py-1 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer"
                                >
                                  Review Decision
                                </button>
                              ) : (
                                <span className="text-[11px] text-amber-700 font-mono">
                                  Pending Admin Review
                                </span>
                              )
                            ) : (
                              <span className="text-[11px] text-slate-400 font-mono">
                                Decided by {req.reviewed_by?.split(' ')[0] || 'Admin'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 3: NOTIFICATION ACTIVITY HISTORY (Requirement 4) */}
        {/* ========================================================================= */}
        {activeTab === 'history' && (
          <div className="flex-1 p-6 overflow-y-auto space-y-4 bg-slate-50/50">
            <div className="eb-section-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  Notification Lifecycle Activity Audit Log
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chronological trail tracking alert creation, recipient role, read acknowledgments, and management decisions.
                </p>
              </div>

              {/* Category Filter */}
              <div className="flex items-center gap-1.5 text-xs font-medium">
                <span className="text-slate-500 font-mono">Category:</span>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value as any)}
                  className="eb-input"
                >
                  <option value="all">All Categories</option>
                  <option value="PRODUCTION_EXCEPTION">Production Exception Alerts</option>
                  <option value="THRESHOLD_APPROVAL">Threshold Approval Notifications</option>
                </select>
              </div>
            </div>

            <div className="eb-section-card">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="eb-table-head">
                    <tr>
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-3">Category</th>
                      <th className="py-3 px-3">Action</th>
                      <th className="py-3 px-3">Actor / Performed By</th>
                      <th className="py-3 px-4">Details &amp; Audit Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {filteredActivityLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-12 text-center text-slate-400 font-sans">
                          No notification activity records found.
                        </td>
                      </tr>
                    ) : (
                      filteredActivityLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-3 px-4 text-slate-500 whitespace-nowrap text-[11px]">
                            {log.timestamp ? log.timestamp.replace('T', ' ').slice(0, 19) : ''}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {getCategoryBadge(log.category)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              log.action === 'CREATED' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                              log.action === 'ACKNOWLEDGED' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                              log.action === 'RESOLVED' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                              'bg-slate-100 text-slate-700'
                            }`}>
                              {log.action}
                            </span>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-slate-800 font-sans">
                            <div className="font-semibold text-xs">{log.actor_name}</div>
                            <div className="text-[10px] text-slate-400 font-mono">{log.actor_role}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-700 font-sans text-xs max-w-md">
                            {log.details}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 4: IN-APP ALERT PREFERENCES */}
        {/* ========================================================================= */}
        {activeTab === 'settings' && (
          <div className="flex-1 p-6 overflow-y-auto space-y-6 bg-slate-50/50">
            <div className="max-w-2xl eb-section-card p-6 space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  In-App Alert &amp; Notification Preferences
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Configure internal in-app notification display triggers and production manager workflow alerts. All alerts are delivered and tracked internally within the platform.
                </p>
              </div>

              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div className="p-4 rounded-xl border border-slate-200 space-y-4">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localSettings.in_app_critical_alerts}
                      onChange={(e) =>
                        setLocalSettings({ ...localSettings, in_app_critical_alerts: e.target.checked })
                      }
                      className="mt-1 w-4 h-4 rounded text-blue-600"
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        In-App Critical Production Alerts
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Automatically generate high-priority in-app alerts when stoppage or target thresholds breach critical limits.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localSettings.in_app_warning_alerts}
                      onChange={(e) =>
                        setLocalSettings({ ...localSettings, in_app_warning_alerts: e.target.checked })
                      }
                      className="mt-1 w-4 h-4 rounded text-blue-600"
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        In-App Warning Level Notifications
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Surface process drift and elevated wastage alerts for production manager awareness.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localSettings.notify_admins_threshold_requests}
                      onChange={(e) =>
                        setLocalSettings({ ...localSettings, notify_admins_threshold_requests: e.target.checked })
                      }
                      className="mt-1 w-4 h-4 rounded text-blue-600"
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Notify Admins on Threshold Change Requests
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Dispatch immediate in-app approval requests whenever a Production Manager proposes changing a KPI threshold.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localSettings.notify_managers_approval_status}
                      onChange={(e) =>
                        setLocalSettings({ ...localSettings, notify_managers_approval_status: e.target.checked })
                      }
                      className="mt-1 w-4 h-4 rounded text-blue-600"
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Notify Production Managers on Admin Approval Decisions
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Notify Production Managers when their threshold requests are approved, rejected, or require additional notes.
                      </div>
                    </div>
                  </label>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="eb-btn-primary"
                  >
                    {isProcessing ? 'Saving Preferences...' : 'Save In-App Preferences'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* ACKNOWLEDGE ALERT DIALOG MODAL */}
        {/* ========================================================================= */}
        {showAcknowledgeDialog && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-xs">
            <div className="eb-modal-card max-w-md w-full">
              <div className="eb-modal-header">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-blue-300" />
                  <h4 className="text-sm font-bold text-white tracking-tight">Acknowledge Production Alert</h4>
                </div>
                <button
                  onClick={() => setShowAcknowledgeDialog(null)}
                  className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors text-xs font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <div className="p-5 space-y-4">
                <p className="text-xs text-slate-600">
                  Log operational acknowledgment for this in-app alert. This marks the alert as acknowledged in the Notification Center and updates the Audit Tracker &amp; Activity Log.
                </p>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Investigation / Action Note (Optional)
                  </label>
                  <textarea
                    rows={3}
                    value={acknowledgeNote}
                    onChange={(e) => setAcknowledgeNote(e.target.value)}
                    placeholder="e.g. Technician dispatched to inspect spindle traveler breakdown..."
                    className="eb-input w-full py-2"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    onClick={() => setShowAcknowledgeDialog(null)}
                    className="eb-btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleConfirmAcknowledge(showAcknowledgeDialog)}
                    disabled={isProcessing}
                    className="eb-btn-primary"
                  >
                    {isProcessing ? 'Saving...' : 'Confirm Acknowledgment'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* THRESHOLD DECISION DIALOG MODAL (For Admins & Operations Managers) */}
        {/* ========================================================================= */}
        {reviewDialogReq && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-xs">
            <div className="eb-modal-card max-w-lg w-full">
              <div className="eb-modal-header">
                <h4 className="text-sm font-bold text-white tracking-tight">
                  Review Threshold Request #{reviewDialogReq.id}
                </h4>
                <button
                  onClick={() => setReviewDialogReq(null)}
                  className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors text-xs font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-xs font-mono space-y-1">
                  <div>Parameter: <strong>{reviewDialogReq.parameter_name}</strong></div>
                  <div>Scope: <strong>{reviewDialogReq.stage_or_scope}</strong></div>
                  <div>Change: {reviewDialogReq.previous_value} &rarr; <strong className="text-blue-700">{reviewDialogReq.proposed_value}</strong></div>
                  <div>Submitted by: {reviewDialogReq.submitted_by} ({reviewDialogReq.user_role})</div>
                  <div className="text-slate-600 font-sans mt-1">Justification: "{reviewDialogReq.justification}"</div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Decision</label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setReviewDecision('approved')}
                      className={`py-2 px-2 text-xs font-bold rounded-lg border text-center transition-all cursor-pointer ${
                        reviewDecision === 'approved'
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      ✓ Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewDecision('rejected')}
                      className={`py-2 px-2 text-xs font-bold rounded-lg border text-center transition-all cursor-pointer ${
                        reviewDecision === 'rejected'
                          ? 'border-rose-600 bg-rose-50 text-rose-800 ring-1 ring-rose-600'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      ✕ Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewDecision('more_info_needed')}
                      className={`py-2 px-2 text-xs font-bold rounded-lg border text-center transition-all cursor-pointer ${
                        reviewDecision === 'more_info_needed'
                          ? 'border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      ? More Info
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Management Decision Note
                  </label>
                  <textarea
                    rows={2}
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="Enter feedback or operational instructions for the Production Manager..."
                    className="eb-input w-full py-2"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setReviewDialogReq(null)}
                    className="eb-btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleRenderReviewDecision}
                    disabled={isProcessing}
                    className="eb-btn-primary"
                  >
                    {isProcessing ? 'Saving...' : 'Render Decision & Notify Production Manager'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
