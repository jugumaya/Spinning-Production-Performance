/**
 * Audit Tracker & Activity Log displaying immutable security/operational events, notification
 * acknowledgment feeds, and threshold approval governance requests for authorized roles.
 */
// React hooks for audit ledger filtering, inline notification previews, alert acknowledgments, and user governance
import React, { useState, useMemo, useEffect, useCallback } from 'react';
// Governance icons for audit immutability, security intercepts, notifications, batch lineage, and user governance
import {
  FileCheck2,
  Search,
  Filter,
  Download,
  RotateCcw,
  Clock,
  ShieldCheck,
  User,
  Users,
  UserPlus,
  Trash2,
  Bell,
  Sliders,
  CheckCircle2,
  ExternalLink,
  CheckCheck,
  Eye,
  EyeOff,
  GitBranch,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
// Shared interfaces for audit events, notifications, activity logs, threshold approvals, and managed users
import {
  AuditEvent,
  UserSession,
  UserRole,
  ManagedUserRecord,
  AppNotification,
  NotificationCategory,
  NotificationReadStatus,
  NotificationActivityLog,
  ThresholdApprovalRequest
} from '../types/index.ts';
// Shared date range filter control and ISO timestamp range matcher
import { DateRangeFilter, DATE_RANGE_DEFAULT, isTimestampInDateRange, useSharedDateRange } from './DateRangeFilter.tsx';
import { downloadTextFile, escapeCsvCell } from '../utils/download.ts'; // Shared CSV Blob download & cell sanitizer
import { apiFetch } from '../utils/api.ts';

// Props injected from the main workspace for ledger events, notification actions, and governance shortcuts
interface AuditTrackerViewProps {
  auditEvents: AuditEvent[];
  auditEventsError?: string | null;
  onRefreshAuditEvents?: () => void;
  currentUser?: UserSession;
  notifications?: AppNotification[];
  notificationActivityLogs?: NotificationActivityLog[];
  thresholdRequests?: ThresholdApprovalRequest[];
  onToggleRead?: (notificationId: string, currentStatus: NotificationReadStatus) => Promise<void>;
  onMarkAllRead?: () => Promise<void>;
  onAcknowledgeAlert?: (notificationId: string, note?: string) => Promise<void>;
  onReviewThresholdRequest?: (
    requestId: string,
    decision: 'approved' | 'rejected' | 'more_info_needed',
    notes?: string
  ) => Promise<void>;
  onOpenNotificationModal?: () => void;
  onSelectExceptionById?: (id: string) => void;
  onSelectThresholdModule?: () => void;
  initialSubTab?: 'ledger' | 'notifications' | 'lineage' | 'users';
}

/**
 * Unified governance console combining the immutable application-wide Audit Ledger,
 * In-App Notification & Alert Acknowledgment Hub, Threshold Approval Governance,
 * Batch Lineage, and Admin-only Two-Role User Governance.
 */
export const AuditTrackerView: React.FC<AuditTrackerViewProps> = ({
  auditEvents = [],
  auditEventsError = null,
  onRefreshAuditEvents,
  currentUser,
  notifications = [],
  notificationActivityLogs = [],
  thresholdRequests = [],
  onToggleRead,
  onMarkAllRead,
  onAcknowledgeAlert,
  onReviewThresholdRequest,
  onOpenNotificationModal,
  onSelectExceptionById,
  onSelectThresholdModule,
  initialSubTab = 'ledger'
}) => {
  const isAdminUser = Boolean(
    currentUser?.permissions?.isAdmin || currentUser?.permissions?.canManageUsers
  );

  const [activeTab, setActiveTab] = useState<'ledger' | 'notifications' | 'lineage' | 'users'>(
    initialSubTab === 'users' && !isAdminUser ? 'ledger' : initialSubTab
  );

  // Filters State for Ledger
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [userFilter, setUserFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateRange, setDateRange] = useSharedDateRange();

  // Filters State for Notifications Tab
  const [notifCategoryFilter, setNotifCategoryFilter] = useState<'all' | NotificationCategory>('all');
  const [notifStatusFilter, setNotifStatusFilter] = useState<'all' | 'unread' | 'read' | 'pending-ack'>('all');

  // Selected event for quick detail drawer
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);

  // Selected notification for inline preview & acknowledgment
  const [previewNotification, setPreviewNotification] = useState<AppNotification | null>(null);
  const [ackNote, setAckNote] = useState<string>('');
  const [isSubmittingAck, setIsSubmittingAck] = useState<boolean>(false);
  const [ackSuccessMessage, setAckSuccessMessage] = useState<string | null>(null);
  const [ackErrorMessage, setAckErrorMessage] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Admin-only User & Role Governance state (/api/users)
  const [managedUsers, setManagedUsers] = useState<ManagedUserRecord[]>([]);
  const [usersLoading, setUsersLoading] = useState<boolean>(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [usersNotice, setUsersNotice] = useState<string | null>(null);
  const [newUserEmail, setNewUserEmail] = useState<string>('');
  const [newUserFullName, setNewUserFullName] = useState<string>('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('production_manager');
  const [newUserSupabaseId, setNewUserSupabaseId] = useState<string>('');
  const [newUserRoleTitle, setNewUserRoleTitle] = useState<string>('');
  const [newUserDepartment, setNewUserDepartment] = useState<string>('');
  const [newUserIsActive, setNewUserIsActive] = useState<boolean>(true);
  const [isCreatingUser, setIsCreatingUser] = useState<boolean>(false);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [pendingRevokeUserId, setPendingRevokeUserId] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab === 'users' && !isAdminUser) {
      setActiveTab('ledger');
    }
  }, [activeTab, isAdminUser]);

  const loadManagedUsers = useCallback(async () => {
    if (!isAdminUser) return;
    setUsersLoading(true);
    setUsersError(null);
    try {
      const res = await apiFetch('/api/users');
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || `Failed to load authorized users (HTTP ${res.status}).`);
      }
      setManagedUsers(Array.isArray(data?.users) ? data.users : []);
    } catch (err: any) {
      setUsersError(err?.message || 'Unable to load authorized users.');
    } finally {
      setUsersLoading(false);
    }
  }, [isAdminUser]);

  useEffect(() => {
    if (isAdminUser && activeTab === 'users') {
      void loadManagedUsers();
    }
  }, [isAdminUser, activeTab, loadManagedUsers]);

  const handleCreateAuthorizedUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminUser) return;
    setUsersError(null);
    setUsersNotice(null);
    setIsCreatingUser(true);
    try {
      const payload: Record<string, any> = {
        email: newUserEmail.trim(),
        full_name: newUserFullName.trim(),
        role: newUserRole,
        is_active: newUserIsActive
      };
      if (newUserSupabaseId.trim()) payload.supabase_user_id = newUserSupabaseId.trim();
      if (newUserRoleTitle.trim()) payload.role_title = newUserRoleTitle.trim();
      if (newUserDepartment.trim()) payload.department = newUserDepartment.trim();

      const res = await apiFetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || `Failed to authorize user (HTTP ${res.status}).`);
      }

      setNewUserEmail('');
      setNewUserFullName('');
      setNewUserRole('production_manager');
      setNewUserSupabaseId('');
      setNewUserRoleTitle('');
      setNewUserDepartment('');
      setNewUserIsActive(true);
      setUsersNotice(
        `Authorized ${data?.user?.full_name || payload.full_name} (${payload.email}) as ${
          payload.role === 'admin' ? 'Admin' : 'Production Manager'
        }.`
      );
      await loadManagedUsers();
      onRefreshAuditEvents?.();
    } catch (err: any) {
      setUsersError(err?.message || 'Failed to authorize user.');
    } finally {
      setIsCreatingUser(false);
    }
  };

  const handleUpdateUserRole = async (user: ManagedUserRecord, nextRole: UserRole) => {
    if (!isAdminUser || user.role === nextRole) return;
    setUpdatingUserId(user.id);
    setUsersError(null);
    setUsersNotice(null);
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || `Failed to update role (HTTP ${res.status}).`);
      }
      setUsersNotice(
        `Updated ${user.full_name}'s role to ${
          nextRole === 'admin' ? 'Admin' : 'Production Manager'
        }.`
      );
      await loadManagedUsers();
      onRefreshAuditEvents?.();
    } catch (err: any) {
      setUsersError(err?.message || 'Failed to update user role.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleToggleUserActive = async (user: ManagedUserRecord) => {
    if (!isAdminUser) return;
    setUpdatingUserId(user.id);
    setUsersError(null);
    setUsersNotice(null);
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !user.is_active })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || `Failed to update account status (HTTP ${res.status}).`);
      }
      setUsersNotice(
        `${user.full_name} is now ${!user.is_active ? 'Active' : 'Inactive'}.`
      );
      await loadManagedUsers();
      onRefreshAuditEvents?.();
    } catch (err: any) {
      setUsersError(err?.message || 'Failed to update account status.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleRevokeUser = async (user: ManagedUserRecord) => {
    if (!isAdminUser) return;
    setUpdatingUserId(user.id);
    setUsersError(null);
    setUsersNotice(null);
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(user.id)}`, {
        method: 'DELETE'
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || `Failed to revoke user access (HTTP ${res.status}).`);
      }
      setPendingRevokeUserId(null);
      setUsersNotice(`Revoked system access for ${user.full_name} (${user.email}).`);
      await loadManagedUsers();
      onRefreshAuditEvents?.();
    } catch (err: any) {
      setUsersError(err?.message || 'Failed to revoke user access.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  // Extracts unique user ID/name pairs from recorded events to populate the user filter dropdown.
  const distinctUsers = useMemo(() => {
    const map = new Map<string, string>();
    auditEvents.forEach(e => {
      if (e.userId && e.userName) {
        map.set(e.userId, e.userName);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [auditEvents]);

  // Filters immutable audit events by scope category (including legacy EMAIL_ACTIVITY), status, user, date range, and text query.
  const filteredEvents = useMemo(() => {
    return auditEvents.filter(ev => {
      if (categoryFilter !== 'all') {
        if (categoryFilter === 'NOTIFICATION_ACTIVITY') {
          if (ev.category !== 'NOTIFICATION_ACTIVITY' && (ev.category as any) !== 'EMAIL_ACTIVITY') return false;
        } else if (ev.category !== categoryFilter) {
          return false;
        }
      }
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
      if (userFilter !== 'all' && ev.userId !== userFilter) return false;
      if (!isTimestampInDateRange(ev.timestamp, dateRange)) return false;
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const match =
          ev.action.toLowerCase().includes(q) ||
          ev.details.toLowerCase().includes(q) ||
          ev.userName.toLowerCase().includes(q) ||
          (ev.targetResource && ev.targetResource.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });
  }, [auditEvents, categoryFilter, statusFilter, userFilter, searchQuery, dateRange]);

  // Filters in-app notifications by alert category and read/acknowledgment state.
  const filteredNotifications = useMemo(() => {
    return notifications.filter(notif => {
      if (notifCategoryFilter !== 'all' && notif.category !== notifCategoryFilter) return false;
      if (notifStatusFilter === 'unread' && notif.read_status !== 'unread') return false;
      if (notifStatusFilter === 'read' && notif.read_status !== 'read') return false;
      if (notifStatusFilter === 'pending-ack' && notif.acknowledged) return false;
      return true;
    });
  }, [notifications, notifCategoryFilter, notifStatusFilter]);

  // Tracks unread alerts for tab badge indicators and Mark-All-Read availability.
  const unreadNotificationsCount = useMemo(() => {
    return notifications.filter(n => n.read_status === 'unread').length;
  }, [notifications]);

  // Restores all ledger search and filter controls back to default unfiltered values.
  const handleResetFilters = () => {
    setCategoryFilter('all');
    setStatusFilter('all');
    setUserFilter('all');
    setSearchQuery('');
    setDateRange(DATE_RANGE_DEFAULT);
  };

  // Exports currently filtered audit entries to a UTF-8 BOM CSV spreadsheet for compliance review.
  const handleExportCSV = () => {
    if (filteredEvents.length === 0) {
      setExportNotice('No audit events match current filters to export.');
      setTimeout(() => setExportNotice(null), 4000);
      return;
    }
    setExportNotice(null);

    const headers = [
      'Event ID',
      'Timestamp (ISO 8601)',
      'User ID',
      'User Name',
      'User Role',
      'Category',
      'Action',
      'Target Resource',
      'Status',
      'Details',
      'Previous Value',
      'New Value'
    ];

    const rows = filteredEvents.map(e => [
      e.id,
      e.timestamp,
      e.userId,
      escapeCsvCell(e.userName),
      escapeCsvCell(e.userRole),
      e.category,
      escapeCsvCell(e.action),
      escapeCsvCell(e.targetResource || 'N/A'),
      e.status,
      escapeCsvCell(e.details),
      escapeCsvCell(e.previous_value ?? ''),
      escapeCsvCell(e.new_value ?? '')
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    // Export filtered audit trail rows as UTF-8 BOM CSV via shared download helper
    downloadTextFile(
      csvContent,
      `EuroBangla_Audit_Trail_${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8;'
    );
  };

  // Persists alert acknowledgment with an optional action note and refreshes the audit ledger.
  const handleAcknowledgeSubmit = async () => {
    if (!previewNotification || !onAcknowledgeAlert) return;
    setIsSubmittingAck(true);
    setAckErrorMessage(null);
    try {
      await onAcknowledgeAlert(previewNotification.id, ackNote.trim() || undefined);
      setAckSuccessMessage(`Alert ${previewNotification.id} successfully acknowledged and signed by ${currentUser?.name || 'Production Manager'}.`);
      setAckNote('');
      setTimeout(() => setAckSuccessMessage(null), 3000);
      if (onRefreshAuditEvents) onRefreshAuditEvents();
    } catch (err: any) {
      setAckErrorMessage(err?.message || 'Failed to acknowledge alert.');
    } finally {
      setIsSubmittingAck(false);
    }
  };

  return (
    <div className="space-y-6 text-left selection:bg-blue-600 selection:text-white">
      {/* ========================================================================= */}
      {/* 1. HEADER BANNER */}
      {/* ========================================================================= */}
      <div className="eb-page-header md:flex-row md:items-center">
        <div className="max-w-xl">
          <div className="mb-1.5">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-blue-50 text-blue-700 border border-blue-200">
              Unified System Governance
            </span>
          </div>
          <h1 className="eb-page-title">
            Audit Tracker &amp; Activity Log
          </h1>
          <p className="eb-page-subtitle leading-relaxed">
            Immutable tracking of user authentication, finalized ERP file uploads, record validation, threshold changes, exception triage, in-app notification activity, and alert governance.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={handleExportCSV}
            className="eb-btn-primary"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Audit Trail (CSV)</span>
          </button>

          {onRefreshAuditEvents && (
            <button
              onClick={onRefreshAuditEvents}
              className="eb-btn-secondary"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
              <span>Refresh Ledger</span>
            </button>
          )}
        </div>
      </div>

      {auditEventsError && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
        >
          <span>
            Audit records could not be loaded from the backend: {auditEventsError}
          </span>
          {onRefreshAuditEvents && (
            <button
              type="button"
              onClick={onRefreshAuditEvents}
              className="shrink-0 font-bold text-rose-700 hover:text-rose-900 underline cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {exportNotice && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-800 flex items-center justify-between gap-2"
        >
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="font-bold text-amber-700 hover:text-amber-900 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. STATS OVERVIEW CARDS */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Audit Events */}
        <div className="eb-kpi-card flex items-center justify-between">
          <div>
            <span className="eb-kpi-label block">
              Total Audit Entries
            </span>
            <div className="eb-kpi-value">
              {auditEvents.length}
            </div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>API Immutability Gate (HTTP 403)</span>
            </div>
          </div>
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <FileCheck2 className="w-6 h-6 stroke-[2.2]" />
          </div>
        </div>

        {/* Authentication Events */}
        <div className="eb-kpi-card flex items-center justify-between">
          <div>
            <span className="eb-kpi-label block">
              Auth &amp; Login Sessions
            </span>
            <div className="eb-kpi-value">
              {auditEvents.filter(e => e.category === 'AUTH').length}
            </div>
            <div className="text-[11px] text-blue-600 font-medium mt-0.5">
              Role-verified access logs
            </div>
          </div>
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <User className="w-6 h-6 stroke-[2.2]" />
          </div>
        </div>

        {/* Threshold & Triage Actions */}
        <div className="eb-kpi-card flex items-center justify-between">
          <div>
            <span className="eb-kpi-label block">
              Threshold &amp; Triage Actions
            </span>
            <div className="eb-kpi-value">
              {auditEvents.filter(e => e.category === 'THRESHOLD_CHANGE' || e.category === 'EXCEPTION_WORKFLOW').length}
            </div>
            <div className="text-[11px] text-sky-600 font-medium mt-0.5">
              Rules &amp; Exception lifecycle
            </div>
          </div>
          <div className="w-12 h-12 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <Sliders className="w-6 h-6 stroke-[2.2]" />
          </div>
        </div>

        {/* In-App Alerts & Notifications */}
        <div className="eb-kpi-card flex items-center justify-between">
          <div>
            <span className="eb-kpi-label block">
              In-App Alerts &amp; Notifications
            </span>
            <div className="eb-kpi-value flex items-center gap-2">
              <span>{notifications.length}</span>
              {unreadNotificationsCount > 0 && (
                <span className="px-2 py-0.5 text-xs font-bold rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                  {unreadNotificationsCount} Unread
                </span>
              )}
            </div>
            <div className="text-[11px] text-blue-600 font-medium mt-0.5">
              Integrated notification tracking
            </div>
          </div>
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Bell className="w-6 h-6 stroke-[2.2]" />
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. SUB-TAB SWITCHER */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-1.5 flex flex-wrap items-center gap-2 shadow-2xs">
        <button
          onClick={() => setActiveTab('ledger')}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 min-w-[200px] ${
            activeTab === 'ledger'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50/50'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>Activity Ledger ({filteredEvents.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('notifications')}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 min-w-[240px] ${
            activeTab === 'notifications'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50/50'
          }`}
        >
          <Bell className="w-4 h-4" />
          <span>In-App Notification &amp; Alert Tracking ({notifications.length})</span>
          {unreadNotificationsCount > 0 && (
            <span className="px-1.5 py-0.2 bg-rose-500 text-white text-[9px] font-bold rounded-full">
              {unreadNotificationsCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('lineage')}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 min-w-[200px] ${
            activeTab === 'lineage'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50/50'
          }`}
        >
          <GitBranch className="w-4 h-4" />
          <span>Operational Lineage &amp; Provenance</span>
        </button>

        {isAdminUser && (
          <button
            onClick={() => setActiveTab('users')}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 min-w-[200px] ${
              activeTab === 'users'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50/50'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>User &amp; Role Governance</span>
          </button>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 4. TAB 1: APPLICATION-WIDE ACTIVITY LEDGER */}
      {/* ========================================================================= */}
      {activeTab === 'ledger' && (
        <div className="eb-section-card p-5 space-y-5">
          {/* Filters Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 flex-1">
              {/* Category Filter */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Activity Scope
                </label>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="eb-input w-full"
                >
                  <option value="all">All Application Activities</option>
                  <option value="AUTH">User Authentication &amp; Access</option>
                  <option value="USER_MANAGEMENT">User &amp; Role Management</option>
                  <option value="FILE_UPLOAD">File Ingestion (CSV/Excel)</option>
                  <option value="USER_OPERATION">Validation &amp; KPI Operations</option>
                  <option value="THRESHOLD_CHANGE">Threshold Configuration</option>
                  <option value="EXCEPTION_WORKFLOW">Exception Triage &amp; Resolution</option>
                  <option value="NOTIFICATION_ACTIVITY">In-App Alerts &amp; Notifications</option>
                  <option value="UNAUTHORIZED_ACCESS">Security Intercepts</option>
                </select>
              </div>

              {/* User Identity Filter */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  User Identity
                </label>
                <select
                  value={userFilter}
                  onChange={(e) => setUserFilter(e.target.value)}
                  className="eb-input w-full"
                >
                  <option value="all">All Authorized Users</option>
                  {distinctUsers.map(u => (
                    <option key={u.id} value={u.id}>{u.name} ({u.id})</option>
                  ))}
                </select>
              </div>

              {/* Status Filter */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Outcome Status
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="eb-input w-full"
                >
                  <option value="all">All Statuses</option>
                  <option value="SUCCESS">SUCCESS</option>
                  <option value="FAILED">FAILED</option>
                  <option value="BLOCKED">BLOCKED / INTERCEPTED</option>
                  <option value="WARNING">WARNING</option>
                </select>
              </div>

              {/* Search Box */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Search Details
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search action or details..."
                    className="eb-input w-full pl-8"
                  />
                </div>
              </div>

              <DateRangeFilter value={dateRange} onChange={setDateRange} />
            </div>

            {/* Reset Button */}
            {(categoryFilter !== 'all' || statusFilter !== 'all' || userFilter !== 'all' || searchQuery || dateRange.preset !== 'all') && (
              <button
                onClick={handleResetFilters}
                className="self-end px-3 py-1.5 text-xs text-rose-600 hover:text-rose-800 font-semibold cursor-pointer flex items-center gap-1 shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* Table of Events */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs divide-y divide-slate-200">
              <thead className="eb-table-head">
                <tr>
                  <th className="py-3 px-3.5">Timestamp (UTC)</th>
                  <th className="py-3 px-3">User &amp; Role</th>
                  <th className="py-3 px-3">Scope / Category</th>
                  <th className="py-3 px-3">Action Performed</th>
                  <th className="py-3 px-3">Details &amp; Resource</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredEvents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400 text-xs">
                      No audit entries match the current filter selection.
                    </td>
                  </tr>
                ) : (
                  filteredEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-blue-50/30 transition-colors">
                      <td className="py-3 px-3.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {ev.timestamp.replace('T', ' ').slice(0, 19)}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-bold text-slate-900 text-xs">
                          {ev.userName}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {ev.userRole} · {ev.userId}
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                          ev.category === 'AUTH'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : ev.category === 'USER_MANAGEMENT'
                            ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                            : ev.category === 'FILE_UPLOAD'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : ev.category === 'THRESHOLD_CHANGE'
                            ? 'bg-sky-50 text-sky-700 border border-sky-200'
                            : ev.category === 'EXCEPTION_WORKFLOW'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : ev.category === 'NOTIFICATION_ACTIVITY' || (ev.category as any) === 'EMAIL_ACTIVITY'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : ev.category === 'UNAUTHORIZED_ACCESS'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}>
                          {ev.category === 'NOTIFICATION_ACTIVITY' || (ev.category as any) === 'EMAIL_ACTIVITY'
                            ? 'IN-APP ALERT'
                            : ev.category === 'USER_MANAGEMENT'
                            ? 'USER & ROLE'
                            : ev.category.replace('_', ' ')}
                        </span>
                      </td>

                      <td className="py-3 px-3 font-semibold text-slate-900 text-xs">
                        {ev.action}
                      </td>

                      <td className="py-3 px-3 text-slate-600 max-w-xs truncate text-[11px]">
                        {ev.details}
                        {ev.previous_value !== undefined && ev.new_value !== undefined && (
                          <span className="block font-mono text-[10px] text-blue-600">
                            Δ: {String(ev.previous_value)} → {String(ev.new_value)}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase inline-flex items-center gap-1 ${
                          ev.status === 'SUCCESS'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : ev.status === 'BLOCKED' || ev.status === 'FAILED'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}>
                          {ev.status === 'SUCCESS' ? '✓ SUCCESS' : ev.status}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => setSelectedEvent(ev)}
                          className="px-2.5 py-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Bottom Security Assurance Tag */}
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-2 border-t border-slate-100">
            <div className="flex items-center gap-1.5 font-medium">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Immutable Ledger: PUT, PATCH, and DELETE requests against /api/audit-events are permanently rejected with HTTP 403 Forbidden (optional DB triggers in database/supabase_schema.sql).</span>
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              Audit Scope: All Features &amp; In-App Notifications
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. TAB 2: IN-APP NOTIFICATION & ALERT TRACKING */}
      {/* ========================================================================= */}
      {activeTab === 'notifications' && (
        <div className="space-y-6">
          {/* Notification Hub Header Card */}
          <div className="eb-section-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Bell className="w-4 h-4 text-blue-600" />
                  <span>Integrated In-App Notification Hub &amp; Alert Governance</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Real-time operational alerts for production exceptions, machine stoppages, and production manager threshold change requests.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onMarkAllRead && unreadNotificationsCount > 0 && (
                  <button
                    onClick={async () => {
                      try {
                        await onMarkAllRead();
                      } catch (err: any) {
                        setExportNotice(err?.message || 'Failed to mark notifications as read.');
                      }
                    }}
                    className="eb-btn-secondary text-blue-700 border-blue-200 bg-blue-50 hover:bg-blue-100"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Mark All as Read</span>
                  </button>
                )}

                {onOpenNotificationModal && (
                  <button
                    onClick={onOpenNotificationModal}
                    className="eb-btn-primary"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Alert Settings</span>
                  </button>
                )}
              </div>
            </div>

            {/* Notification Filters */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-600 mr-1 flex items-center gap-1">
                <Filter className="w-3 h-3 text-slate-400" /> Filter Alerts:
              </span>

              <button
                onClick={() => setNotifCategoryFilter('all')}
                className={`px-3 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                  notifCategoryFilter === 'all'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All Categories ({notifications.length})
              </button>

              <button
                onClick={() => setNotifCategoryFilter('PRODUCTION_EXCEPTION')}
                className={`px-3 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                  notifCategoryFilter === 'PRODUCTION_EXCEPTION'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Production Exceptions ({notifications.filter(n => n.category === 'PRODUCTION_EXCEPTION').length})
              </button>

              <button
                onClick={() => setNotifCategoryFilter('THRESHOLD_APPROVAL')}
                className={`px-3 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                  notifCategoryFilter === 'THRESHOLD_APPROVAL'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Threshold Requests ({notifications.filter(n => n.category === 'THRESHOLD_APPROVAL').length})
              </button>

              <div className="h-4 w-px bg-slate-200 mx-1 hidden sm:block" />

              <button
                onClick={() => setNotifStatusFilter(notifStatusFilter === 'unread' ? 'all' : 'unread')}
                className={`px-3 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                  notifStatusFilter === 'unread'
                    ? 'bg-rose-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Unread Only ({unreadNotificationsCount})
              </button>

              <button
                onClick={() => setNotifStatusFilter(notifStatusFilter === 'pending-ack' ? 'all' : 'pending-ack')}
                className={`px-3 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                  notifStatusFilter === 'pending-ack'
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Pending Acknowledgment ({notifications.filter(n => n.category === 'PRODUCTION_EXCEPTION' && !n.acknowledged).length})
              </button>
            </div>

            {/* Notification List Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs divide-y divide-slate-200">
                <thead className="eb-table-head">
                  <tr>
                    <th className="py-3 px-3.5">Created Time</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Alert Title &amp; Details</th>
                    <th className="py-3 px-3">Severity</th>
                    <th className="py-3 px-3">Target Role</th>
                    <th className="py-3 px-3">Read Status</th>
                    <th className="py-3 px-3">Acknowledgment</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredNotifications.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400 text-xs">
                        No notifications match the active filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredNotifications.map((notif) => (
                      <tr key={notif.id} className={`hover:bg-blue-50/30 transition-colors ${notif.read_status === 'unread' ? 'bg-blue-50/15' : ''}`}>
                        <td className="py-3 px-3.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {notif.created_at ? notif.created_at.replace('T', ' ').slice(0, 19) : 'Live'}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            notif.category === 'PRODUCTION_EXCEPTION'
                              ? 'bg-blue-50 text-blue-800 border border-blue-200'
                              : 'bg-sky-50 text-sky-800 border border-sky-200'
                          }`}>
                            {notif.category === 'PRODUCTION_EXCEPTION' ? 'Exception Alert' : 'Threshold Request'}
                          </span>
                        </td>
                        <td className="py-3 px-3 max-w-xs">
                          <div className="font-semibold text-slate-900 text-xs truncate flex items-center gap-1.5">
                            {notif.read_status === 'unread' && (
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                            )}
                            <span className="truncate">{notif.title}</span>
                          </div>
                          <div className="text-slate-500 text-[11px] truncate">{notif.description}</div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                            notif.severity === 'critical' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                            notif.severity === 'warning' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                            'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}>
                            {notif.severity}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap">
                          <span className="font-medium text-slate-800">{notif.recipient_role}</span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                            notif.read_status === 'unread'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}>
                            {notif.read_status === 'unread' ? '● UNREAD' : '✓ READ'}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {notif.acknowledged_at ? (
                            <span className="text-[10px] text-emerald-600 font-mono font-bold flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                              <span>Ack By {notif.acknowledged_by || 'User'}</span>
                            </span>
                          ) : notif.category === 'PRODUCTION_EXCEPTION' ? (
                            <span className="text-[10px] text-amber-600 font-mono font-semibold flex items-center gap-1">
                              <Clock className="w-3 h-3 text-amber-500" />
                              <span>Pending Sign-off</span>
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400 font-mono">Info Only</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap space-x-1.5">
                          {onToggleRead && (
                            <button
                              onClick={async () => {
                                try {
                                  await onToggleRead(notif.id, notif.read_status);
                                } catch (err: any) {
                                  setExportNotice(err?.message || 'Failed to update read status.');
                                }
                              }}
                              title={notif.read_status === 'unread' ? 'Mark as Read' : 'Mark as Unread'}
                              className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-slate-100 cursor-pointer inline-flex items-center"
                            >
                              {notif.read_status === 'unread' ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                            </button>
                          )}

                          <button
                            onClick={() => setPreviewNotification(notif)}
                            className="px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer transition-colors"
                          >
                            Preview &amp; Action
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pending Threshold Requests Governance Section */}
          {thresholdRequests && thresholdRequests.length > 0 && (
            <div className="eb-section-card p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-blue-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Threshold Calibration Change Requests ({thresholdRequests.length})
                  </h3>
                </div>
                {onSelectThresholdModule && (
                  <button
                    onClick={onSelectThresholdModule}
                    className="text-xs font-semibold text-blue-600 hover:text-blue-800 underline cursor-pointer"
                  >
                    Open Threshold Configuration
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {thresholdRequests.map((req) => (
                  <div key={req.id} className="eb-subcard space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 text-xs">{req.parameter_name}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono ${
                        req.status === 'pending' ? 'bg-amber-100 text-amber-800' :
                        req.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                      }`}>
                        {req.status}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-600">
                      Scope: <strong className="text-slate-800">{req.stage_or_scope}</strong> · Submitted by: <strong>{req.submitted_by}</strong> ({req.user_role})
                    </div>

                    <div className="p-2 bg-white rounded-lg border border-slate-200 font-mono text-[11px] flex items-center justify-between">
                      <span>Baseline: <span className="text-slate-500">{String(req.previous_value)}</span></span>
                      <span>→</span>
                      <span>Proposed: <span className="font-bold text-blue-700">{String(req.proposed_value)}</span></span>
                    </div>

                    <p className="text-[11px] text-slate-600 italic bg-white p-2 rounded border border-slate-200/80">
                      &quot;{req.justification}&quot;
                    </p>

                    {req.status === 'pending' && currentUser?.permissions.canConfigureThresholds && onReviewThresholdRequest && (
                      <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                        <button
                          onClick={async () => {
                            try {
                              await onReviewThresholdRequest(req.id, 'rejected', 'Threshold proposal rejected by Admin.');
                            } catch (err: any) {
                              setExportNotice(err?.message || 'Failed to reject threshold request.');
                            }
                          }}
                          className="px-3 py-1 bg-white hover:bg-rose-50 text-rose-600 font-bold rounded-lg border border-rose-200 text-xs cursor-pointer"
                        >
                          Reject
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              await onReviewThresholdRequest(req.id, 'approved', 'Threshold proposal verified and approved by Admin.');
                            } catch (err: any) {
                              setExportNotice(err?.message || 'Failed to approve threshold request.');
                            }
                          }}
                          className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs cursor-pointer shadow-2xs"
                        >
                          Approve &amp; Activate
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Notification Activity Log (Historical Audit Trail) */}
          {notificationActivityLogs && notificationActivityLogs.length > 0 && (
            <div className="eb-section-card p-5 space-y-3">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-blue-600" />
                <span>Notification Interaction Activity History</span>
              </h4>

              <div className="divide-y divide-slate-100 text-xs">
                {notificationActivityLogs.slice(0, 8).map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${
                        log.action === 'ACKNOWLEDGED' ? 'bg-emerald-500' :
                        log.action === 'READ' ? 'bg-blue-500' :
                        log.action === 'ACTION_TAKEN' ? 'bg-sky-500' : 'bg-slate-400'
                      }`} />
                      <span className="font-semibold text-slate-800">{log.action}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-600">{log.details}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 shrink-0">
                      {log.timestamp.replace('T', ' ').slice(0, 19)} · {log.actor_name}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 6. TAB 3: OPERATIONAL LINEAGE & PROVENANCE */}
      {/* ========================================================================= */}
      {activeTab === 'lineage' && (
        <div className="eb-section-card p-5 space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-blue-600" />
              <span>Operational Dataset Lineage &amp; Immutability Provenance</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Parent-child batch lineage records ensuring non-repudiation and zero-ERP mutation compliance.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="eb-subcard space-y-2">
              <span className="text-[10px] font-bold uppercase font-mono text-blue-700 block">Governance Guarantee</span>
              <h4 className="font-bold text-slate-900 text-sm">Zero-ERP Mutation</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Raw ERP files are ingested as read-only snapshots. The platform never writes directly into enterprise databases.
              </p>
            </div>

            <div className="eb-subcard space-y-2">
              <span className="text-[10px] font-bold uppercase font-mono text-blue-700 block">Provenance Trace</span>
              <h4 className="font-bold text-slate-900 text-sm">Parent-Child Batch Linking</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Remediated batches link back to original raw batches via <code className="text-blue-600 font-mono">parent_batch_id</code>, maintaining version history (<code className="text-blue-600 font-mono">v1.0 → v1.1</code>).
              </p>
            </div>

            <div className="eb-subcard space-y-2">
              <span className="text-[10px] font-bold uppercase font-mono text-blue-700 block">Tamper Protection</span>
              <h4 className="font-bold text-slate-900 text-sm">Append-Only HTTP 403 Protection</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                FastAPI permanently blocks <code className="text-rose-600 font-mono">PUT</code>, <code className="text-rose-600 font-mono">PATCH</code>, and <code className="text-rose-600 font-mono">DELETE</code> on system audit ledgers with HTTP 403 (with optional DB triggers in <code className="text-blue-600 font-mono">database/supabase_schema.sql</code>).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 7. TAB 4: ADMIN-ONLY USER & TWO-ROLE RBAC GOVERNANCE */}
      {/* ========================================================================= */}
      {activeTab === 'users' && isAdminUser && (
        <div className="space-y-6">
          {/* Governance Header & Authorize New User Form */}
          <div className="eb-section-card p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-600" />
                  <span>Authorized User &amp; Two-Role Governance</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Strictly two RBAC roles are permitted: <strong>Admin</strong> and <strong>Production Manager</strong>. Accounts authenticate through Supabase Auth; unrecognized or inactive accounts receive HTTP 403.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadManagedUsers()}
                disabled={usersLoading}
                className="eb-btn-secondary shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${usersLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Users</span>
              </button>
            </div>

            {usersError && (
              <div role="alert" className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-center justify-between gap-2">
                <span>{usersError}</span>
                <button
                  type="button"
                  onClick={() => setUsersError(null)}
                  className="font-bold text-rose-700 hover:text-rose-900 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            {usersNotice && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{usersNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setUsersNotice(null)}
                  className="font-bold text-emerald-700 hover:text-emerald-900 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            <form onSubmit={handleCreateAuthorizedUser} className="p-4 bg-slate-50/80 border border-slate-200 rounded-xl space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <UserPlus className="w-4 h-4 text-blue-600" />
                <span>Authorize Supabase Auth Account</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Email (Must Match Supabase Auth) *
                  </label>
                  <input
                    type="email"
                    required
                    value={newUserEmail}
                    onChange={(e) => setNewUserEmail(e.target.value)}
                    placeholder="manager@eurobangla-it.com"
                    className="eb-input w-full"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={newUserFullName}
                    onChange={(e) => setNewUserFullName(e.target.value)}
                    placeholder="Md. Tariqul Islam"
                    className="eb-input w-full"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Assigned RBAC Role *
                  </label>
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                    className="eb-input w-full"
                  >
                    <option value="production_manager">Production Manager</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Supabase User UUID (Optional)
                  </label>
                  <input
                    type="text"
                    value={newUserSupabaseId}
                    onChange={(e) => setNewUserSupabaseId(e.target.value)}
                    placeholder="Auto-binds on first verified login if empty"
                    className="eb-input w-full font-mono text-[11px]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Role Title (Optional)
                  </label>
                  <input
                    type="text"
                    value={newUserRoleTitle}
                    onChange={(e) => setNewUserRoleTitle(e.target.value)}
                    placeholder="Defaults from selected role"
                    className="eb-input w-full"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Department (Optional)
                  </label>
                  <input
                    type="text"
                    value={newUserDepartment}
                    onChange={(e) => setNewUserDepartment(e.target.value)}
                    placeholder="Spinning Production Operations"
                    className="eb-input w-full"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newUserIsActive}
                    onChange={(e) => setNewUserIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Account Active Immediately Upon Creation</span>
                </label>

                <button
                  type="submit"
                  disabled={isCreatingUser}
                  className="eb-btn-primary shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{isCreatingUser ? 'Authorizing...' : 'Authorize User'}</span>
                </button>
              </div>
            </form>

            {/* Authorized Users Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs divide-y divide-slate-200">
                <thead className="eb-table-head">
                  <tr>
                    <th className="py-3 px-3.5">Authorized User</th>
                    <th className="py-3 px-3">Department &amp; Title</th>
                    <th className="py-3 px-3">Supabase Auth Link</th>
                    <th className="py-3 px-3">RBAC Role</th>
                    <th className="py-3 px-3">Access Status</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {usersLoading && managedUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400 text-xs">
                        Loading authorized users...
                      </td>
                    </tr>
                  ) : managedUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400 text-xs">
                        No managed users returned.
                      </td>
                    </tr>
                  ) : (
                    managedUsers.map((u) => {
                      const isSelf = u.id === currentUser?.userId;
                      const isBusy = updatingUserId === u.id;
                      return (
                        <tr key={u.id} className="hover:bg-blue-50/30 transition-colors">
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <div className="font-bold text-slate-900 flex items-center gap-1.5">
                              <span>{u.full_name}</span>
                              {isSelf && (
                                <span className="px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase rounded bg-blue-50 text-blue-700 border border-blue-200">
                                  You
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">{u.email}</div>
                            <div className="text-[10px] font-mono text-slate-400">{u.id}</div>
                          </td>

                          <td className="py-3 px-3">
                            <div className="text-xs font-medium text-slate-800">{u.role_title}</div>
                            <div className="text-[11px] text-slate-500">{u.department}</div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            {u.supabase_user_id ? (
                              <span
                                title={u.supabase_user_id}
                                className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"
                              >
                                Linked · {u.supabase_user_id.slice(0, 8)}...
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                Pending First Sign-In
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <select
                              aria-label={`Role for ${u.full_name}`}
                              value={u.role}
                              disabled={isSelf || isBusy}
                              onChange={(e) => void handleUpdateUserRole(u, e.target.value as UserRole)}
                              className="eb-input text-xs py-1 px-2 disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                              <option value="admin">Admin</option>
                              <option value="production_manager">Production Manager</option>
                            </select>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <button
                              type="button"
                              disabled={isSelf || isBusy}
                              onClick={() => void handleToggleUserActive(u)}
                              title={isSelf ? 'Cannot deactivate your own account' : 'Toggle active status'}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                                u.is_active
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                              }`}
                            >
                              {u.is_active ? '✓ ACTIVE' : '✕ INACTIVE'}
                            </button>
                          </td>

                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            {pendingRevokeUserId === u.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleRevokeUser(u)}
                                  className="px-2 py-1 text-[10px] font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-lg cursor-pointer"
                                >
                                  Confirm Revoke
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setPendingRevokeUserId(null)}
                                  className="px-2 py-1 text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isSelf || isBusy}
                                onClick={() => setPendingRevokeUserId(u.id)}
                                title={isSelf ? 'Cannot revoke your own account' : 'Revoke access'}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Revoke</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 8. INSPECT AUDIT EVENT DETAIL MODAL */}
      {/* ========================================================================= */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="eb-modal-card max-w-lg w-full animate-in fade-in zoom-in-95 duration-150 text-left">
            <div className="eb-modal-header">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="w-5 h-5 text-blue-300" />
                <h3 className="font-bold text-white text-sm tracking-tight">
                  Audit Record Details · {selectedEvent.id}
                </h3>
              </div>
              <button
                onClick={() => setSelectedEvent(null)}
                className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors text-xs font-bold cursor-pointer"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2 p-3 bg-slate-50 rounded-xl border border-slate-200/80">
                  <div>
                    <span className="text-[10px] uppercase font-mono text-slate-400 block">User Name</span>
                    <span className="font-bold text-slate-900">{selectedEvent.userName}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-mono text-slate-400 block">User Role</span>
                    <span className="font-bold text-slate-900">{selectedEvent.userRole}</span>
                  </div>
                  <div className="mt-1">
                    <span className="text-[10px] uppercase font-mono text-slate-400 block">User ID</span>
                    <span className="font-mono text-slate-700">{selectedEvent.userId}</span>
                  </div>
                  <div className="mt-1">
                    <span className="text-[10px] uppercase font-mono text-slate-400 block">Outcome Status</span>
                    <span className="font-mono font-bold text-emerald-600">{selectedEvent.status}</span>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] uppercase font-mono text-slate-400 block mb-0.5">Action Executed</span>
                  <div className="font-bold text-slate-900 bg-blue-50/50 p-2 rounded-lg border border-blue-100">
                    {selectedEvent.action}
                  </div>
                </div>

                <div>
                  <span className="text-[10px] uppercase font-mono text-slate-400 block mb-0.5">Full Details</span>
                  <p className="text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-200">
                    {selectedEvent.details}
                  </p>
                </div>

                {(selectedEvent.previous_value !== undefined || selectedEvent.new_value !== undefined) && (
                  <div className="grid grid-cols-2 gap-2 p-3 bg-slate-50 rounded-xl border border-slate-200 font-mono text-[11px]">
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Previous Value</span>
                      <span className="text-rose-600 font-bold">{String(selectedEvent.previous_value ?? 'N/A')}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Updated Value</span>
                      <span className="text-emerald-600 font-bold">{String(selectedEvent.new_value ?? 'N/A')}</span>
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400 font-mono">
                  <span>Timestamp: {selectedEvent.timestamp}</span>
                  <span>Signed: SHA-256</span>
                </div>
              </div>

              <div className="pt-2 flex justify-end border-t border-slate-100">
                <button
                  onClick={() => setSelectedEvent(null)}
                  className="eb-btn-primary"
                >
                  Close Record
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 8. INLINE NOTIFICATION PREVIEW & ACKNOWLEDGMENT MODAL */}
      {/* ========================================================================= */}
      {previewNotification && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="eb-modal-card max-w-lg w-full animate-in fade-in zoom-in-95 duration-150 text-left">
            <div className="eb-modal-header">
              <div className="flex items-center gap-2.5">
                <Bell className="w-5 h-5 text-blue-300" />
                <h3 className="font-bold text-white text-sm tracking-tight">
                  Notification Preview &amp; Alert Action
                </h3>
              </div>
              <button
                onClick={() => setPreviewNotification(null)}
                className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors text-xs font-bold cursor-pointer"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="space-y-3 text-xs">
                {/* Alert Status Banner */}
                <div className={`p-3 rounded-xl border flex items-center justify-between ${
                  previewNotification.severity === 'critical' ? 'bg-rose-50 border-rose-200 text-rose-900' :
                  previewNotification.severity === 'warning' ? 'bg-amber-50 border-amber-200 text-amber-900' :
                  'bg-blue-50 border-blue-200 text-blue-900'
                }`}>
                  <div>
                    <div className="font-bold text-xs">{previewNotification.title}</div>
                    <div className="text-[11px] opacity-80 mt-0.5">{previewNotification.category.replace('_', ' ')} · {previewNotification.severity.toUpperCase()}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono ${
                    previewNotification.read_status === 'unread' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
                  }`}>
                    {previewNotification.read_status}
                  </span>
                </div>

                {/* Message Details */}
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <span className="text-[10px] font-bold uppercase font-mono text-slate-400 block">Alert Description</span>
                  <p className="text-slate-700 leading-relaxed font-medium">
                    {previewNotification.description}
                  </p>

                  {(previewNotification.metadata?.machine_id || previewNotification.metadata?.stage_name) && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 text-[11px]">
                      <div>
                        <span className="text-slate-400 block text-[10px]">Machine</span>
                        <strong className="text-slate-800">{previewNotification.metadata?.machine_id || 'N/A'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Spinning Stage</span>
                        <strong className="text-slate-800">{previewNotification.metadata?.stage_name || 'N/A'}</strong>
                      </div>
                    </div>
                  )}
                </div>

                {/* Success & Error Feedback */}
                {ackSuccessMessage && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>{ackSuccessMessage}</span>
                  </div>
                )}
                {ackErrorMessage && (
                  <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{ackErrorMessage}</span>
                  </div>
                )}

                {/* Acknowledgment Action Box */}
                <div className="p-3 bg-blue-50/40 rounded-xl border border-blue-100 space-y-2">
                  <span className="text-[10px] font-bold uppercase font-mono text-blue-800 block">
                    Production Manager Alert Acknowledgment
                  </span>

                  {previewNotification.acknowledged_at ? (
                    <div className="text-xs text-emerald-700 bg-emerald-50 p-2.5 rounded-lg border border-emerald-200">
                      <div className="font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Already Acknowledged</span>
                      </div>
                      <div className="text-[11px] mt-0.5">
                        Signed by: <strong>{previewNotification.acknowledged_by || 'Production Manager'}</strong> at {previewNotification.acknowledged_at.replace('T', ' ').slice(0, 19)}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={ackNote}
                        onChange={(e) => setAckNote(e.target.value)}
                        placeholder="Add operational observation or action note..."
                        className="eb-input w-full"
                      />
                      <button
                        onClick={handleAcknowledgeSubmit}
                        disabled={isSubmittingAck}
                        className="eb-btn-primary w-full"
                      >
                        {isSubmittingAck ? 'Committing to Audit Trail...' : 'Sign & Acknowledge Alert'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Exception Navigation Shortcut */}
                {previewNotification.related_record_id && onSelectExceptionById && (
                  <div className="pt-1">
                    <button
                      onClick={() => {
                        onSelectExceptionById(previewNotification.related_record_id);
                        setPreviewNotification(null);
                      }}
                      className="eb-btn-secondary w-full"
                    >
                      <span>Investigate Exception ({previewNotification.related_record_id})</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="pt-3 flex items-center justify-between border-t border-slate-100">
                {onToggleRead && (
                  <button
                    onClick={async () => {
                      setAckErrorMessage(null);
                      try {
                        await onToggleRead(previewNotification.id, previewNotification.read_status);
                        setPreviewNotification(prev => prev ? {
                          ...prev,
                          read_status: prev.read_status === 'unread' ? 'read' : 'unread'
                        } : null);
                      } catch (err: any) {
                        setAckErrorMessage(err?.message || 'Failed to update notification read status.');
                      }
                    }}
                    className="text-xs font-semibold text-slate-600 hover:text-blue-600 cursor-pointer flex items-center gap-1"
                  >
                    {previewNotification.read_status === 'unread' ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{previewNotification.read_status === 'unread' ? 'Mark as Read' : 'Mark as Unread'}</span>
                  </button>
                )}

                <button
                  onClick={() => setPreviewNotification(null)}
                  className="eb-btn-secondary"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
