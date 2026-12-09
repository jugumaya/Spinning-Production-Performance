/**
 * Root application shell for the EuroBangla IT Spinning Production Monitoring Platform.
 * Manages Supabase Auth session restoration, active dataset scope isolation, RBAC routing,
 * and synchronized backend API fetches across all 9 operational modules (10 canonical tab keys).
 */
// React hooks: useState for component state, useEffect for side effects, useRef for mutable refs that avoid re-render loops
import { useState, useEffect, useRef } from 'react';
// Top header bar (module title, notification bell trigger, user profile menu)
import { Header } from './components/Header.tsx';
// Collapsible dark-navy left navigation sidebar
import { Sidebar } from './components/Sidebar.tsx';
// Authentication & password-recovery screen backed by Supabase Auth + FastAPI RBAC
import { LoginPage } from './components/LoginPage.tsx';
// Public marketing and architecture overview shown before login
import { PublicLandingView } from './components/PublicLandingView.tsx';
// Executive summary dashboard module
import { DashboardView } from './components/DashboardView.tsx';
// ERP CSV/XLSX staging, column-mapping, and upload module
import { DataImportView } from './components/DataImportView.tsx';
// Two-Tier quarantine remediation and revalidation lab module
import { DataValidationView } from './components/DataValidationView.tsx';
// Stage-wise KPI performance analysis module
import { PerformanceAnalysisView } from './components/PerformanceAnalysisView.tsx';
// Rule-based exception alert tracker module
import { ExceptionTrackerView } from './components/ExceptionTrackerView.tsx';
// Immutable audit log, notification activity, and threshold approval queue module
import { AuditTrackerView } from './components/AuditTrackerView.tsx';
// Threshold rules calibration and scoped override module
import { RulesConfigView } from './components/RulesConfigView.tsx';
// Dynamic reporting suite and its report category union type
import { ReportsView, type ReportCategory } from './components/ReportsView.tsx';
// Modal displaying a single exception's evidence and lifecycle workflow actions
import { ExceptionDetailModal } from './components/ExceptionDetailModal.tsx';
// Modal notification hub & threshold request drawer
import { NotificationModal } from './components/NotificationModal.tsx';
// Same-stage machine-vs-machine benchmarking module
import { MachineComparisonSection } from './components/MachineComparisonSection.tsx';
// Persistent top banner controlling active dataset scope across operational tabs
import { ActiveDatasetBar } from './components/ActiveDatasetBar.tsx';
// Global footer rendered inside the authenticated workspace
import { AppFooter } from './components/AppFooter.tsx';
// Shared TypeScript domain contracts used across root state and API handlers
import {
  ConfigurableRules,
  AppNotification,
  NotificationReadStatus,
  NotificationActivityLog,
  ThresholdApprovalRequest,
  ExceptionStatus,
  ImportBatch,
  KPIAggregates,
  NotificationSettings,
  PerformanceException,
  ProductionRecord,
  RawProductionRecord,
  StagedImportPayload,
  ValidationError,
  AuditEvent,
  UserSession
} from './types/index.ts';
// Home icon for the unrecognized-route fallback panel
import { Home } from 'lucide-react';
// Baseline plant threshold defaults prior to loading persisted DB rules
import { DEFAULT_RULES } from './utils/spinningConstants.ts';
// Authenticated fetch wrapper and Supabase JWT reader
import { apiFetch, getAccessToken } from './utils/api.ts';
// Browser Remember Me and ephemeral-tab session lifecycle helpers
import {
  clearRememberMePreference,
  markBrowserSessionAlive,
  shouldClearEphemeralSessionOnBoot,
  supabase
} from './utils/supabaseClient.ts';

// Whitelist of active operational tab IDs (excludes retired routes)
export const VALID_TABS = [
  'dashboard',
  'import',
  'validation',
  'analysis',
  'rules',
  'exceptions',
  'comparison',
  'reports',
  'audit',
  'security'
] as const;

// Narrow union type derived from VALID_TABS for tab routing safety
export type CanonicalTab = typeof VALID_TABS[number];

/** Inspect URL query/hash params for Supabase `type=recovery` password-reset links. */
function detectPasswordRecoveryFromUrl(): boolean {
  try {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('type') === 'recovery') return true;
    const rawHash = window.location.hash.startsWith('#')
      ? window.location.hash.slice(1)
      : window.location.hash;
    const hashParams = new URLSearchParams(rawHash);
    return hashParams.get('type') === 'recovery';
  } catch {
    return false;
  }
}

export default function App() {
  // Navigation & Page Hierarchy (Landing -> Login -> Dashboard & Modules)
  const [currentView, setCurrentView] = useState<'landing' | 'login' | 'app'>(() =>
    detectPasswordRecoveryFromUrl() ? 'login' : 'landing'
  );
  // Responsive left navigation drawer state
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  // Currently active operational module tab inside the authenticated shell
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  // Global API hydration spinner and boot-time auth verification flags
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [isPasswordRecoveryMode, setIsPasswordRecoveryMode] = useState<boolean>(() =>
    detectPasswordRecoveryFromUrl()
  );
  const [hasLoadedDashboardData, setHasLoadedDashboardData] = useState<boolean>(false);
  const [hasLoadedRecords, setHasLoadedRecords] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  // Deep-link selections handed off between Dashboard, Import, Validation Lab, and Reports
  const [selectedValidationBatchId, setSelectedValidationBatchId] = useState<string | null>(null);
  const [pendingStagedImport, setPendingStagedImport] = useState<StagedImportPayload | null>(null);
  const [selectedKpiBatchId, setSelectedKpiBatchId] = useState<string | null>(null);
  const [selectedReportTab, setSelectedReportTab] = useState<ReportCategory>('production');
  // Authoritative active dataset scope (undefined = auto, null = cleared empty view, 'ALL' = combined, or batch_id)
  const [activeBatchId, setActiveBatchId] = useState<string | null | undefined>(undefined);
  const activeBatchScopeRef = useRef<string | null | undefined>(undefined);
  const selectedValidationBatchRef = useRef<string | null>(null);
  const isRecoveryRef = useRef<boolean>(detectPasswordRecoveryFromUrl());
  const isAuthenticatedRef = useRef<boolean>(false);
  const currentViewRef = useRef<'landing' | 'login' | 'app'>(currentView);

  // Synchronize both state and ref so async callbacks always read the selected validation batch
  const setSyncedValidationBatchId = (batchId: string | null) => {
    selectedValidationBatchRef.current = batchId;
    setSelectedValidationBatchId(batchId);
  };

  // Encode dataset scope for backend queries ('__NONE__' forces explicit empty state when cleared)
  const buildBatchQueryParam = (scope: string | null | undefined): string => {
    if (scope === undefined) return '';
    if (scope === null) return 'batch_id=__NONE__';
    return `batch_id=${encodeURIComponent(scope)}`;
  };

  // Active User Session & DB-Verified RBAC Role
  const [currentUser, setCurrentUser] = useState<UserSession | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const canAccessAuditLogsRef = useRef<boolean>(false);

  useEffect(() => {
    canAccessAuditLogsRef.current = Boolean(currentUser?.permissions?.canAccessAuditLogs);
  }, [currentUser]);

  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  useEffect(() => {
    isRecoveryRef.current = isPasswordRecoveryMode;
  }, [isPasswordRecoveryMode]);

  // Core Data States
  const [aggregates, setAggregates] = useState<KPIAggregates>({
    total_output_kg: 0,
    total_target_kg: 0,
    average_achievement_pct: 0,
    total_input_kg: 0,
    net_wastage_kg: 0,
    average_wastage_pct: 0,
    total_downtime_mins: 0,
    total_records: 0,
    valid_records_count: 0,
    invalid_records_count: 0,
    active_exceptions_count: 0,
    critical_exceptions_count: 0
  });

  const [shiftsData, setShiftsData] = useState<Record<string, any>>({});
  const [machinesData, setMachinesData] = useState<any[]>([]);
  const [records, setRecords] = useState<ProductionRecord[]>([]);
  const [validationRecords, setValidationRecords] = useState<ProductionRecord[]>([]);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);
  const [exceptions, setExceptions] = useState<PerformanceException[]>([]);
  const [exceptionsAvailable, setExceptionsAvailable] = useState<boolean>(false);
  const [rules, setRules] = useState<ConfigurableRules>(DEFAULT_RULES);
  const [importHistory, setImportHistory] = useState<ImportBatch[]>([]);
  const [isImportsLoading, setIsImportsLoading] = useState<boolean>(false);
  const [importHistoryError, setImportHistoryError] = useState<string | null>(null);

  // Module 13: In-App Notifications & Threshold Approval State
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notificationActivityLogs, setNotificationActivityLogs] = useState<NotificationActivityLog[]>([]);
  const [thresholdApprovalRequests, setThresholdApprovalRequests] = useState<ThresholdApprovalRequest[]>([]);
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>({
    in_app_critical_alerts: true,
    in_app_warning_alerts: true,
    notify_admins_threshold_requests: true,
    notify_managers_approval_status: true,
    sound_alert_enabled: true
  });
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState<boolean>(false);

  // Selected Exception for Modal
  const [activeModalException, setActiveModalException] = useState<PerformanceException | null>(null);

  // Load initial data from FastAPI (parallel fetch across 9 endpoints, scoped dynamically to activeBatchId)
  const loadAllData = async (explicitScope?: string | null | '__AUTO__') => {
    setIsLoading(true);
    setIsImportsLoading(true);
    setApiError(null);
    // Resolve effective KPI scope ('__AUTO__' lets backend pick active batch; null queries empty context)
    const targetScope =
      explicitScope === undefined
        ? activeBatchScopeRef.current
        : explicitScope === '__AUTO__'
        ? undefined
        : explicitScope;
    const scopeParam = buildBatchQueryParam(targetScope);
    const scopeQs = scopeParam ? `?${scopeParam}` : '';
    // Validation Lab can inspect a specific unactivated batch independently of the active KPI scope
    const valScope =
      targetScope === null
        ? null
        : selectedValidationBatchRef.current !== null
        ? selectedValidationBatchRef.current
        : targetScope;
    const valParam = buildBatchQueryParam(valScope);
    const valQs = valParam ? `?${valParam}` : '';
    const valAmpQs = valParam ? `&${valParam}` : '';

    // Verify an active access token exists before dispatching 9 protected API requests
    const preflightToken = await getAccessToken();
    if (!preflightToken) {
      clearRememberMePreference();
      resetAuthenticatedState();
      setAuthNotice('Your session expired or was revoked. Please sign in again.');
      setCurrentView('login');
      setIsLoading(false);
      setIsImportsLoading(false);
      return;
    }

    // Shared fetch wrapper that forces re-authentication once on expired/revoked FastAPI JWT responses
    let unauthorizedHandled = false;
    const fetchJsonChecked = async (url: string) => {
      const res = await apiFetch(url);
      if (res.status === 401 || res.status === 403) {
        if (!unauthorizedHandled) {
          unauthorizedHandled = true;
          const errPayload = await res.json().catch(() => null);
          if (supabase) {
            await supabase.auth.signOut().catch(() => undefined);
          }
          clearRememberMePreference();
          resetAuthenticatedState();
          setAuthNotice(
            errPayload?.detail ||
              (res.status === 403
                ? 'Your account is unauthorized or has been deactivated. Contact an Admin.'
                : 'Your session expired or was revoked. Please sign in again.')
          );
          setCurrentView('login');
        }
        throw new Error('Session expired or unauthorized. Please sign in again.');
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} while loading ${url}`);
      }
      return res.json();
    };

    try {
      // Fetch core KPI summaries, validated/quarantined records, rules, imports, notifications, and audit trail in parallel
      const [sumRes, recRes, allRecRes, errRes, exRes, rulesRes, impRes, notifRes, auditRes] = await Promise.all([
        fetchJsonChecked(`/api/summary${scopeQs}`),
        fetchJsonChecked(`/api/records${scopeQs}`),
        fetchJsonChecked(`/api/records?include_unvalidated=true${valAmpQs}`),
        fetchJsonChecked(`/api/validation-errors${valQs}`),
        fetchJsonChecked(`/api/exceptions${scopeQs}`),
        fetchJsonChecked('/api/rules'),
        fetchJsonChecked('/api/imports'),
        apiFetch('/api/notifications').then(r => (r.ok ? r.json() : { notifications: [], activities: [], approvalRequests: [], settings: null })).catch(() => ({ notifications: [], activities: [], approvalRequests: [], settings: null })),
        canAccessAuditLogsRef.current
          ? apiFetch('/api/audit-events').then(r => (r.ok ? r.json() : { events: [] })).catch(() => ({ events: [] }))
          : Promise.resolve({ events: [] })
      ]);

      if (targetScope === undefined) {
        const resolvedActive: string | null = sumRes?.active_batch_id ?? null;
        activeBatchScopeRef.current = resolvedActive;
        setActiveBatchId(resolvedActive);
        if (!selectedValidationBatchRef.current && resolvedActive) {
          setSyncedValidationBatchId(resolvedActive);
        }
        if (!selectedKpiBatchId && resolvedActive) {
          setSelectedKpiBatchId(resolvedActive);
        }
      }

      if (sumRes.aggregates) setAggregates(sumRes.aggregates);
      if (sumRes.shifts) setShiftsData(sumRes.shifts);
      if (sumRes.machines) setMachinesData(sumRes.machines);

      if (recRes.records) setRecords(recRes.records);
      if (allRecRes.records) setValidationRecords(allRecRes.records);
      if (errRes.errors) setValidationErrors(errRes.errors);
      if (exRes && Array.isArray(exRes.exceptions)) {
        setExceptions(exRes.exceptions);
        setExceptionsAvailable(true);
        setActiveModalException(prev =>
          prev && !exRes.exceptions.some((ex: PerformanceException) => ex.id === prev.id) ? null : prev
        );
      } else {
        setExceptions([]);
        setExceptionsAvailable(false);
        setActiveModalException(null);
      }
      if (rulesRes) setRules(rulesRes);
      if (Array.isArray(impRes)) {
        setImportHistory(impRes);
        setImportHistoryError(null);
      }

      if (notifRes.notifications) setNotifications(notifRes.notifications);
      if (notifRes.activities) setNotificationActivityLogs(notifRes.activities);
      if (notifRes.approvalRequests) setThresholdApprovalRequests(notifRes.approvalRequests);
      if (notifRes.settings) setNotificationSettings(notifRes.settings);

      if (auditRes.events) setAuditEvents(auditRes.events);
      setHasLoadedDashboardData(true);
      setHasLoadedRecords(true);
      setLastUpdatedAt(new Date().toISOString());
    } catch (err: any) {
      const message = err?.message || 'Unable to connect to production analytics API.';
      console.error('Failed to load production dashboard data:', err);
      setApiError(message);
      setImportHistoryError('Unable to reach backend ingestion service.');
      setRecords([]);
      setValidationRecords([]);
      setValidationErrors([]);
      setExceptions([]);
      setExceptionsAvailable(false);
      setShiftsData({});
      setMachinesData([]);
      setImportHistory([]);
      setAuditEvents([]);
      setNotifications([]);
      setThresholdApprovalRequests([]);
      setAggregates({
        total_output_kg: 0,
        total_target_kg: 0,
        average_achievement_pct: 0,
        total_input_kg: 0,
        net_wastage_kg: 0,
        average_wastage_pct: 0,
        total_downtime_mins: 0,
        total_records: 0,
        valid_records_count: 0,
        invalid_records_count: 0,
        active_exceptions_count: 0,
        critical_exceptions_count: 0
      });
    } finally {
      setIsLoading(false);
      setIsImportsLoading(false);
    }
  };

  // Clear in-memory operational state whenever the user logs out or loses session authorization
  const resetAuthenticatedState = () => {
    canAccessAuditLogsRef.current = false;
    setCurrentUser(null);
    setIsAuthenticated(false);
    setHasLoadedDashboardData(false);
    setHasLoadedRecords(false);
    setRecords([]);
    setValidationRecords([]);
    setValidationErrors([]);
    setExceptions([]);
    setExceptionsAvailable(false);
    setImportHistory([]);
    setAuditEvents([]);
    setNotifications([]);
    setThresholdApprovalRequests([]);
  };

  // Sign out of FastAPI audit session + Supabase Auth, clear storage markers, and return to landing
  const handleLogout = async () => {
    const token = await getAccessToken();
    if (token) {
      await apiFetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      }).catch(() => undefined);
    }
    if (supabase) {
      await supabase.auth.signOut().catch(() => undefined);
    }
    clearRememberMePreference();
    resetAuthenticatedState();
    setAuthNotice(null);
    setIsPasswordRecoveryMode(false);
    setCurrentView('landing');
  };

  // On mount, restore Supabase Auth session, verify RBAC permissions with FastAPI, and subscribe to auth events
  useEffect(() => {
    let mounted = true;
    let bootCompleted = false;

    const verifyWithBackend = async (explicitAccessToken?: string): Promise<boolean> => {
      const headers: Record<string, string> = {};
      if (explicitAccessToken) {
        headers.Authorization = `Bearer ${explicitAccessToken}`;
      }
      const sessionRes = await apiFetch('/api/auth/session', { headers });
      if (!mounted) return false;

      if (sessionRes.ok) {
        const sessionData = await sessionRes.json();
        if (sessionData?.authenticated && sessionData?.user) {
          canAccessAuditLogsRef.current = Boolean(sessionData.user.permissions?.canAccessAuditLogs);
          setCurrentUser(sessionData.user);
          setIsAuthenticated(true);
          setAuthNotice(null);
          return true;
        }
      }

      if (sessionRes.status === 401 || sessionRes.status === 403) {
        const errPayload = await sessionRes.json().catch(() => null);
        if (supabase) {
          await supabase.auth.signOut().catch(() => undefined);
        }
        clearRememberMePreference();
        resetAuthenticatedState();
        if (sessionRes.status === 403) {
          setAuthNotice(
            errPayload?.detail ||
              'Your Supabase Auth account is not authorized or is inactive. Contact an Admin.'
          );
        }
      }
      return false;
    };

    const restoreSessionAndLoad = async () => {
      try {
        if (supabase && shouldClearEphemeralSessionOnBoot()) {
          await supabase.auth.signOut().catch(() => undefined);
          clearRememberMePreference();
        } else {
          markBrowserSessionAlive();
        }

        const recoveryInUrl = detectPasswordRecoveryFromUrl();
        if (recoveryInUrl) {
          if (!mounted) return;
          setIsPasswordRecoveryMode(true);
          setCurrentView('login');
          setIsLoading(false);
          setIsAuthChecking(false);
          bootCompleted = true;
          return;
        }

        let sessionAuthenticated = false;
        const accessToken = await getAccessToken();
        if (accessToken) {
          const backendVerified = await verifyWithBackend(accessToken).catch(() => false);
          if (backendVerified) {
            const activeAfterVerify = await getAccessToken();
            sessionAuthenticated = Boolean(activeAfterVerify);
            if (!sessionAuthenticated) {
              clearRememberMePreference();
              resetAuthenticatedState();
            }
          }
        }

        if (!mounted) return;

        const params = new URLSearchParams(window.location.search);
        const explicitView = params.get('view');
        const tabParam = params.get('tab');

        if (sessionAuthenticated) {
          if (explicitView === 'landing' || explicitView === 'login') {
            setCurrentView(explicitView);
          } else {
            setCurrentView('app');
          }
          await loadAllData();
        } else {
          if (explicitView === 'app' || explicitView === 'login' || tabParam) {
            setCurrentView('login');
          } else {
            setCurrentView('landing');
          }
          setIsLoading(false);
        }
      } finally {
        if (mounted) {
          setIsAuthChecking(false);
          bootCompleted = true;
        }
      }
    };

    restoreSessionAndLoad();

    if (!supabase) {
      return () => {
        mounted = false;
      };
    }

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;

      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecoveryMode(true);
        setCurrentView('login');
        setIsAuthChecking(false);
        return;
      }

      if (event === 'SIGNED_OUT') {
        clearRememberMePreference();
        resetAuthenticatedState();
        if (currentViewRef.current === 'app') {
          setCurrentView('login');
        }
        return;
      }

      if (
        bootCompleted &&
        !isRecoveryRef.current &&
        session?.access_token &&
        (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN')
      ) {
        markBrowserSessionAlive();
        void verifyWithBackend(session.access_token).then((ok) => {
          if (ok && mounted && !isAuthenticatedRef.current) {
            setCurrentView('app');
            void loadAllData();
          }
        });
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Deep-linking URL query param reader (?view=landing|login|app&tab=exceptions&exceptionId=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    const tabParam = params.get('tab');
    const exceptionIdParam = params.get('exceptionId');

    if (detectPasswordRecoveryFromUrl()) {
      setIsPasswordRecoveryMode(true);
      setCurrentView('login');
    } else if (viewParam === 'landing') {
      setCurrentView('landing');
    } else if (viewParam === 'login') {
      setCurrentView('login');
    } else if (viewParam === 'app' || tabParam) {
      if (isAuthenticated) {
        setCurrentView('app');
      } else if (!isAuthChecking) {
        setCurrentView('login');
      }
    }

    if (tabParam) {
      if (tabParam === 'traceability' || tabParam === 'notifications') {
        setActiveTab('audit');
      } else if (VALID_TABS.includes(tabParam as any)) {
        setActiveTab(tabParam);
      } else {
        setActiveTab('dashboard');
      }
    }

    if (exceptionIdParam && exceptions.length > 0) {
      const match = exceptions.find(e => e.id === exceptionIdParam);
      if (match) {
        setActiveModalException(match);
        setActiveTab('exceptions');
      }
    }
  }, [exceptions, isAuthenticated, isAuthChecking]);

  // Guard against orphaned or retired routes (e.g. 'traceability' or 'notifications')
  useEffect(() => {
    if (activeTab === 'traceability' || activeTab === 'notifications') {
      setActiveTab('audit');
    } else if (!VALID_TABS.includes(activeTab as any)) {
      setActiveTab('dashboard');
    }
  }, [activeTab]);

  // Safe tab selection handler ensuring no orphaned routes remain
  const handleSelectTab = (tab: string) => {
    if (tab === 'traceability' || tab === 'notifications') {
      setActiveTab('audit');
    } else if (VALID_TABS.includes(tab as any)) {
      setActiveTab(tab);
    } else {
      setActiveTab('dashboard');
    }
  };

  // Handlers
  const handleOpenExceptionById = (exceptionId: string) => {
    const found = exceptions.find(e => e.id === exceptionId);
    if (found) {
      setActiveModalException(found);
      setActiveTab('exceptions');
    }
  };

  // Module 13: In-App Notification & Threshold Approval Handlers
  const handleToggleNotificationRead = async (notificationId: string, currentStatus: NotificationReadStatus) => {
    const nextStatus = currentStatus === 'unread' ? 'read' : 'unread';
    setNotifications(prev =>
      prev.map(n => n.id === notificationId ? { ...n, read_status: nextStatus } : n)
    );
    try {
      const res = await apiFetch(`/api/notifications/${notificationId}/read`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          read_status: nextStatus,
          actor_name: currentUser?.name ?? '',
          actor_role: currentUser?.roleTitle ?? ''
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.detail || `HTTP ${res.status}: Failed to update notification status.`);
      }
      await loadAllData();
    } catch (err) {
      // Revert optimistic read-state toggle if server persistence failed
      setNotifications(prev =>
        prev.map(n => n.id === notificationId ? { ...n, read_status: currentStatus } : n)
      );
      console.error('Failed to toggle read:', err);
      throw err;
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    const previousNotifications = notifications;
    setNotifications(prev =>
      prev.map(n => ({ ...n, read_status: 'read' as NotificationReadStatus }))
    );
    try {
      const res = await apiFetch('/api/notifications/mark-all-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actor_name: currentUser?.name ?? '',
          actor_role: currentUser?.roleTitle ?? ''
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.detail || `HTTP ${res.status}: Failed to mark notifications as read.`);
      }
      await loadAllData();
    } catch (err) {
      setNotifications(previousNotifications);
      console.error('Failed to mark all read:', err);
      throw err;
    }
  };

  const handleAcknowledgeNotification = async (notificationId: string, note?: string) => {
    const res = await apiFetch(`/api/notifications/${notificationId}/acknowledge`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        actor_name: currentUser?.name ?? '',
        actor_role: currentUser?.roleTitle ?? '',
        user_id: currentUser?.userId ?? '',
        action_note: note
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.detail || `HTTP ${res.status}: Failed to acknowledge alert.`);
    }
    await loadAllData();
  };

  const handleSubmitThresholdRequest = async (data: {
    parameter_name: string;
    stage_or_scope: string;
    previous_value: string | number;
    proposed_value: string | number;
    justification: string;
  }) => {
    const res = await apiFetch('/api/threshold-requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        ...data,
        submitted_by: currentUser?.name ?? '',
        user_role: currentUser?.roleTitle ?? '',
        user_id: currentUser?.userId ?? ''
      })
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.detail || `HTTP ${res.status}: Failed to submit threshold request.`);
    }
    await loadAllData();
  };

  const handleReviewThresholdRequest = async (
    requestId: string,
    decision: 'approved' | 'rejected' | 'more_info_needed',
    notes?: string
  ) => {
    const res = await apiFetch(`/api/threshold-requests/${requestId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        status: decision,
        reviewed_by: currentUser?.name ?? '',
        user_role: currentUser?.roleTitle ?? '',
        user_id: currentUser?.userId ?? '',
        review_notes: notes
      })
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.detail || `HTTP ${res.status}: Failed to review threshold request.`);
    }
    await loadAllData();
  };

  const handleUpdateNotificationSettings = async (newSettings: NotificationSettings) => {
    const res = await apiFetch('/api/notifications/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newSettings)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.detail || `HTTP ${res.status}: Failed to save notification settings.`);
    }
    if (data.settings) {
      setNotificationSettings(data.settings);
    }
  };

  // Switch the active dataset scope (single batch, 'ALL' combined view, or null cleared view) and reload all views
  const handleSwitchActiveDataset = async (nextBatchId: string | null) => {
    setActiveModalException(null);
    setPendingStagedImport(null);

    if (nextBatchId === null) {
      const res = await apiFetch('/api/datasets/deactivate', {
        method: 'POST'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.detail || `HTTP ${res.status}: Unable to clear active dataset.`);
      }
      activeBatchScopeRef.current = null;
      setActiveBatchId(null);
      setSyncedValidationBatchId(null);
      setSelectedKpiBatchId(null);
      await loadAllData(null);
      return;
    }

    if (nextBatchId === 'ALL') {
      activeBatchScopeRef.current = 'ALL';
      setActiveBatchId('ALL');
      setSyncedValidationBatchId(null);
      setSelectedKpiBatchId(null);
      await loadAllData('ALL');
      return;
    }

    const res = await apiFetch(`/api/imports/${encodeURIComponent(nextBatchId)}/activate`, {
      method: 'POST'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.detail || `HTTP ${res.status}: Unable to activate dataset.`);
    }
    activeBatchScopeRef.current = nextBatchId;
    setActiveBatchId(nextBatchId);
    setSyncedValidationBatchId(nextBatchId);
    setSelectedKpiBatchId(nextBatchId);
    await loadAllData(nextBatchId);
  };

  // Delete an uploaded batch and fall back to the next available validated dataset if it was active
  const handleDeleteDataset = async (batchId: string) => {
    const res = await apiFetch(`/api/imports/${encodeURIComponent(batchId)}`, {
      method: 'DELETE'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.detail || `HTTP ${res.status}: Unable to delete dataset.`);
    }
    setActiveModalException(null);
    const wasActive = activeBatchScopeRef.current === batchId;
    if (wasActive) {
      const nextScope: string | null = data?.next_active_batch_id ?? null;
      activeBatchScopeRef.current = nextScope;
      setActiveBatchId(nextScope);
      setSyncedValidationBatchId(nextScope);
      setSelectedKpiBatchId(nextScope);
      await loadAllData(nextScope);
    } else {
      const fallbackId =
        activeBatchScopeRef.current && activeBatchScopeRef.current !== 'ALL'
          ? activeBatchScopeRef.current
          : null;
      if (selectedValidationBatchRef.current === batchId) {
        setSyncedValidationBatchId(fallbackId);
      }
      if (selectedKpiBatchId === batchId) {
        setSelectedKpiBatchId(fallbackId);
      }
      await loadAllData();
    }
  };

  // Submit staged ERP rows to /api/upload for Two-Tier validation, quarantine persistence, and optional activation
  const handleIngestRecords = async (
    filename: string,
    rawRecords: RawProductionRecord[],
    append: boolean,
    fileColumns?: string[],
    stagedBatchId?: string,
    columnMapping?: Record<string, string>
  ) => {
    const res = await apiFetch('/api/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        filename,
        records: rawRecords,
        file_columns: fileColumns,
        staged_batch_id: stagedBatchId,
        column_mapping: columnMapping,
        append
      })
    });
    const data = await res.json();
    if (!res.ok) {
      await loadAllData();
      const detailMessage =
        typeof data?.detail === 'string'
          ? data.detail
          : data?.detail?.message || data?.error || 'Failed to upload production batch';
      throw new Error(detailMessage);
    }
    if (data?.batch?.id) {
      setSyncedValidationBatchId(data.batch.id);
      if (data?.batch?.is_active_scope) {
        activeBatchScopeRef.current = data.batch.id;
        setActiveBatchId(data.batch.id);
        setSelectedKpiBatchId(data.batch.id);
        await loadAllData(data.batch.id);
        return data;
      }
    }
    await loadAllData();
    return data;
  };

  // Transition a single exception's status/assignee from the detail modal with optimistic UI update
  const handleUpdateExceptionStatus = async (
    id: string,
    newStatus: ExceptionStatus,
    noteText: string,
    assignedTo?: string
  ) => {
    // Immediately update local state so UI updates without lag
    setExceptions(prev => prev.map(ex => ex.id === id ? { ...ex, status: newStatus, updated_at: new Date().toISOString() } : ex));
    setActiveModalException(prev => prev && prev.id === id ? { ...prev, status: newStatus } : prev);

    const res = await apiFetch(`/api/exceptions/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        status: newStatus,
        note: noteText,
        assigned_to: assignedTo,
        author: currentUser?.name ?? '',
        role: currentUser?.role ?? 'production_manager',
        userId: currentUser?.userId ?? ''
      })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      await loadAllData();
      throw new Error(data.detail || data.error || 'Permission denied');
    }
    await loadAllData();
  };

  // Single-click status transition from the Exception Tracker card pipeline
  const handleQuickUpdateStatus = async (id: string, newStatus: ExceptionStatus, note?: string) => {
    // Immediately update local state so workflow status counters update instantaneously
    setExceptions(prev => prev.map(ex => ex.id === id ? { ...ex, status: newStatus, updated_at: new Date().toISOString() } : ex));

    const res = await apiFetch(`/api/exceptions/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        status: newStatus,
        note: note || `Status transitioned to ${newStatus} by ${currentUser?.name ?? 'User'}.`,
        author: currentUser?.name ?? '',
        role: currentUser?.role ?? 'production_manager',
        userId: currentUser?.userId ?? ''
      })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      await loadAllData();
      throw new Error(data.detail || data.error || 'HTTP 403 Forbidden: Only authorized Production Managers or Admins can update exceptions.');
    }
    await loadAllData();
  };

  // Bulk status update across multiple selected exceptions via /api/exceptions/bulk-status
  const handleBulkUpdateStatus = async (status: ExceptionStatus, exceptionIds?: string[]) => {
    // Immediately update local state so workflow status counters update instantaneously
    setExceptions(prev => prev.map(ex => (!exceptionIds || exceptionIds.includes(ex.id)) ? { ...ex, status, updated_at: new Date().toISOString() } : ex));

    const res = await apiFetch('/api/exceptions/bulk-status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        status,
        exceptionIds,
        author: currentUser?.name ?? '',
        role: currentUser?.role ?? 'production_manager',
        userId: currentUser?.userId ?? '',
        note: `Bulk transitioned to "${status}" by ${currentUser?.name ?? 'User'}.`
      })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      await loadAllData();
      throw new Error(data.detail || data.error || 'HTTP 403 Forbidden: Only authorized Production Managers or Admins can update exceptions in bulk.');
    }
    await loadAllData();
  };

  // Persist updated threshold rules and reload recalculated exceptions/KPIs
  const handleSaveRules = async (updatedRules: ConfigurableRules) => {
    const res = await apiFetch('/api/rules', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        ...updatedRules,
        modified_by: currentUser?.name ?? '',
        user_role: currentUser?.role ?? 'admin',
        user_id: currentUser?.userId ?? '',
        change_reason: `Threshold calibration updated by ${currentUser?.name ?? ''} (${currentUser?.roleTitle ?? ''})`
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      await loadAllData();
      throw new Error(data.detail || data.error || 'HTTP 403 Forbidden: Only authorized Admins can configure production thresholds. Production Managers have read-only threshold monitoring access.');
    }
    setRules(data?.rules || updatedRules);
    await loadAllData();
  };

  // Persist inline field edits for a quarantined production record
  const handleEditRecord = async (
    rowIndex: number,
    updatedFields: Partial<RawProductionRecord>,
    auditNote?: string,
    recordId?: string,
    batchId?: string | null
  ): Promise<{ success: boolean; is_valid?: boolean; message?: string; record?: ProductionRecord }> => {
    try {
      const res = await apiFetch('/api/records/edit', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          row_index: rowIndex,
          record_id: recordId,
          batch_id: batchId || undefined,
          updated_fields: updatedFields,
          audit_note: auditNote
        })
      });
      const data = await res.json();
      if (data.success) {
        await loadAllData();
        return { success: true, is_valid: data.is_valid, message: data.message, record: data.record };
      }
      return { success: false, message: data.detail || data.error || 'Failed to update record' };
    } catch (err: any) {
      console.error('Failed to update record:', err);
      return { success: false, message: err.message || 'Network error' };
    }
  };

  // Soft-delete an unrecoverable quarantined record with a required justification note
  const handleDeleteRecord = async (
    rowIndex: number,
    deletionReason: string,
    recordId?: string,
    batchId?: string | null
  ): Promise<{ success: boolean; message?: string }> => {
    try {
      const params = new URLSearchParams();
      if (recordId) params.set('record_id', recordId);
      if (batchId) params.set('batch_id', batchId);
      const query = params.toString();
      const res = await apiFetch(`/api/records/by-index/${rowIndex}${query ? `?${query}` : ''}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          deletion_reason: deletionReason,
          record_id: recordId,
          batch_id: batchId || undefined
        })
      });
      const data = await res.json();
      if (data.success) {
        await loadAllData();
        return { success: true, message: data.message };
      }
      return { success: false, message: data.detail || data.error || 'Failed to delete record' };
    } catch (err: any) {
      console.error('Failed to delete record:', err);
      return { success: false, message: err.message || 'Network error' };
    }
  };

  // 1. Public Landing Page
  if (currentView === 'landing') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
        <PublicLandingView
          onGoToLogin={() => {
            setAuthNotice(null);
            setCurrentView('login');
          }}
        />
      </div>
    );
  }

  // 2. Loading Session Gate
  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-[#f4f8ff] flex items-center justify-center p-6 text-slate-900 font-sans">
        <div className="text-center space-y-3">
          <div className="w-9 h-9 border-3 border-[#0b6ef6] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-mono text-slate-600">
            Verifying Supabase Auth session &amp; FastAPI RBAC profile...
          </p>
        </div>
      </div>
    );
  }

  // 3. Authorized Login & Password Recovery Page (Protected Route Guard)
  if (currentView === 'login' || !isAuthenticated || !currentUser || isPasswordRecoveryMode) {
    return (
      <div className="min-h-screen bg-[#f4f8ff] text-slate-900 font-sans">
        <LoginPage
          initialErrorMessage={authNotice}
          isPasswordRecoveryMode={isPasswordRecoveryMode}
          onPasswordResetComplete={() => {
            setIsPasswordRecoveryMode(false);
            if (window.location.hash || window.location.search.includes('type=recovery')) {
              window.history.replaceState(null, '', window.location.pathname);
            }
          }}
          onLoginSuccess={(user) => {
            setAuthNotice(null);
            setIsPasswordRecoveryMode(false);
            canAccessAuditLogsRef.current = Boolean(user.permissions?.canAccessAuditLogs);
            setCurrentUser(user);
            setIsAuthenticated(true);
            setCurrentView('app');
            setActiveTab('dashboard');
            void loadAllData();
          }}
          onBackToLanding={() => {
            setAuthNotice(null);
            setIsPasswordRecoveryMode(false);
            setCurrentView('landing');
          }}
        />
      </div>
    );
  }

  // 4. Authenticated Application (Dashboard + Main Modules + Left Sidebar)
  return (
    <div className="min-h-screen bg-slate-50 flex text-slate-900 font-sans print:bg-white print:min-h-0">
      {/* Sidebar Navigation (Dark navy #0a1e3f) */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={handleSelectTab}
        isOpen={isSidebarOpen}
        onCloseMobile={() => setIsSidebarOpen(false)}
        currentUser={currentUser}
        onLogout={handleLogout}
        unreadNotificationsCount={notifications.filter(n => n.read_status === 'unread').length}
      />

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ${isSidebarOpen ? 'lg:pl-64' : 'lg:pl-0'}`}>
        {/* Top Header Contract */}
        <Header
          activeTab={activeTab}
          onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
          isSidebarOpen={isSidebarOpen}
          onOpenNotifications={() => setIsNotificationModalOpen(true)}
          notificationCount={notifications.filter(n => n.read_status === 'unread').length}
          currentUser={currentUser}
          onLogout={handleLogout}
          onGoToPublicLanding={() => setCurrentView('landing')}
        />

        {/* Viewport Content */}
        <main className="flex-1 w-full p-4 sm:p-6 lg:p-8 print:p-0 print:m-0">
          {isLoading && activeTab !== 'dashboard' ? (
            <div className="p-16 text-center text-xs text-slate-500 space-y-3">
              <div className="w-9 h-9 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="font-mono text-slate-600">Loading Spinning System...</p>
            </div>
          ) : (
            <>
              {/* Persistent Active Dataset Scope Bar shared across all operational & analytical tabs */}
              {['dashboard', 'import', 'validation', 'analysis', 'comparison', 'exceptions', 'reports'].includes(activeTab) && (
                <ActiveDatasetBar
                  importHistory={importHistory}
                  activeBatchId={activeBatchId}
                  isLoading={isLoading}
                  showUploadButton={activeTab === 'import'}
                  onSwitchDataset={handleSwitchActiveDataset}
                  onUploadNewClick={() => {
                    if (activeTab === 'import') {
                      document.getElementById('erp-file-upload-input')?.click();
                    } else {
                      handleSelectTab('import');
                    }
                  }}
                />
              )}

              {/* Active Module Router: renders the currently selected operational tab */}
              {/* Module 1: Executive Spinning Dashboard */}
              {activeTab === 'dashboard' && (
                <DashboardView
                  aggregates={aggregates}
                  shiftsData={shiftsData}
                  machinesData={machinesData}
                  exceptions={exceptions}
                  records={records}
                  validationRecords={validationRecords}
                  validationErrors={validationErrors}
                  importHistory={importHistory}
                  rules={rules}
                  activeBatchId={activeBatchId}
                  isLoading={isLoading}
                  apiError={apiError}
                  hasLoadedDashboardData={hasLoadedDashboardData}
                  hasLoadedRecords={hasLoadedRecords}
                  lastUpdatedAt={lastUpdatedAt}
                  onRefreshData={() => loadAllData()}
                  onSelectException={(ex) => setActiveModalException(ex)}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                  onOpenReportSection={(reportTab) => {
                    setSelectedReportTab(reportTab);
                    setActiveTab('reports');
                  }}
                />
              )}

              {/* Module 2: ERP File Staging, Column Mapping & Dataset Management */}
              {activeTab === 'import' && (
                <DataImportView
                  onIngestRecords={handleIngestRecords}
                  importHistory={importHistory}
                  activeBatchId={activeBatchId}
                  isImportsLoading={isImportsLoading}
                  importHistoryError={importHistoryError}
                  onRefreshData={() => loadAllData()}
                  onActivateDataset={handleSwitchActiveDataset}
                  onDeleteDataset={handleDeleteDataset}
                  currentUser={currentUser}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                  onSendToValidationLab={(batchId) => {
                    setPendingStagedImport(null);
                    setSyncedValidationBatchId(batchId || null);
                    setActiveTab('validation');
                    void loadAllData();
                  }}
                  onStagedUpload={(stagedUpload) => {
                    setPendingStagedImport(stagedUpload);
                    setSyncedValidationBatchId(stagedUpload.staged_batch_id || null);
                    setActiveTab('validation');
                  }}
                  onContinueToKpi={async (batchId) => {
                    if (batchId) {
                      await handleSwitchActiveDataset(batchId);
                    }
                    setActiveTab('analysis');
                  }}
                />
              )}

              {/* Module 3: Two-Tier Quarantine Validation Lab */}
              {activeTab === 'validation' && (
                <DataValidationView
                  records={validationRecords}
                  errors={validationErrors}
                  importHistory={importHistory}
                  auditEvents={auditEvents}
                  selectedBatchId={selectedValidationBatchId}
                  activeBatchId={activeBatchId}
                  pendingStagedImport={pendingStagedImport}
                  onProcessStagedImport={async (stagedImport) => {
                    const result = await handleIngestRecords(
                      stagedImport.filename,
                      stagedImport.records,
                      stagedImport.append,
                      stagedImport.found_columns,
                      stagedImport.staged_batch_id
                    );
                    setPendingStagedImport(null);
                    return result;
                  }}
                  onSelectBatchId={async (batchId) => {
                    setSyncedValidationBatchId(batchId);
                    await loadAllData();
                  }}
                  currentUser={currentUser}
                  onRefreshData={() => loadAllData()}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                  onContinueToKpi={async (batchId) => {
                    if (batchId) {
                      await handleSwitchActiveDataset(batchId);
                    }
                    setActiveTab('analysis');
                  }}
                  onEditRecord={handleEditRecord}
                  onDeleteRecord={handleDeleteRecord}
                />
              )}

              {/* Module 4: Stage & Shift KPI Performance Analysis */}
              {activeTab === 'analysis' && (
                <PerformanceAnalysisView
                  records={records}
                  rules={rules}
                  exceptions={exceptions}
                  selectedBatchId={activeBatchId === 'ALL' ? null : (activeBatchId ?? selectedKpiBatchId)}
                  activeBatchId={activeBatchId}
                  onSelectBatchId={(batchId) => {
                    void handleSwitchActiveDataset(batchId ?? 'ALL');
                  }}
                  importHistory={importHistory}
                  onClearBatchFilter={() => void handleSwitchActiveDataset('ALL')}
                  onRefreshData={() => loadAllData()}
                  onNavigateTab={(tab) => handleSelectTab(tab)}
                />
              )}

              {/* Module 5: Same-Stage Machine-vs-Machine Comparison */}
              {activeTab === 'comparison' && (
                <MachineComparisonSection
                  records={records}
                  machinesData={machinesData}
                  exceptions={exceptions}
                  exceptionsAvailable={exceptionsAvailable}
                  activeBatchId={activeBatchId}
                  onNavigateTab={(tab) => handleSelectTab(tab)}
                />
              )}

              {/* Module 6: Operational Performance Exception Tracker */}
              {activeTab === 'exceptions' && (
                <ExceptionTrackerView
                  exceptions={exceptions}
                  activeBatchId={activeBatchId}
                  onSelectException={(ex) => setActiveModalException(ex)}
                  onQuickUpdateStatus={handleQuickUpdateStatus}
                  onBulkUpdateStatus={handleBulkUpdateStatus}
                  onOpenNotificationHub={() => setIsNotificationModalOpen(true)}
                  currentUser={currentUser}
                  onNavigateTab={(tab) => handleSelectTab(tab)}
                />
              )}

              {/* Module 7: Immutable Audit Trail, Notification Logs & User/Role Governance */}
              {(activeTab === 'audit' || activeTab === 'security') && (
                <AuditTrackerView
                  auditEvents={auditEvents}
                  onRefreshAuditEvents={() => loadAllData()}
                  currentUser={currentUser}
                  notifications={notifications}
                  notificationActivityLogs={notificationActivityLogs}
                  thresholdRequests={thresholdApprovalRequests}
                  onToggleRead={handleToggleNotificationRead}
                  onMarkAllRead={handleMarkAllNotificationsRead}
                  onAcknowledgeAlert={handleAcknowledgeNotification}
                  onReviewThresholdRequest={handleReviewThresholdRequest}
                  onOpenNotificationModal={() => setIsNotificationModalOpen(true)}
                  onSelectExceptionById={handleOpenExceptionById}
                  onSelectThresholdModule={() => setActiveTab('rules')}
                />
              )}

              {/* Module 8: Factory & Scoped Threshold Rules Calibration */}
              {activeTab === 'rules' && (
                <RulesConfigView
                  rules={rules}
                  records={records}
                  activeBatchId={activeBatchId}
                  onSaveRules={handleSaveRules}
                  onResetRules={() => handleSaveRules({ ...DEFAULT_RULES, reset_to_defaults: true })}
                  currentUser={currentUser}
                  onOpenThresholdApprovals={() => setIsNotificationModalOpen(true)}
                  pendingApprovalsCount={thresholdApprovalRequests.filter(r => r.status === 'pending').length}
                  onNavigateTab={(tab) => handleSelectTab(tab)}
                />
              )}

              {/* Module 9: Corporate Analytics Reports & CSV/XLSX/PDF Exports */}
              {activeTab === 'reports' && (
                <ReportsView
                  aggregates={aggregates}
                  records={records}
                  exceptions={exceptions}
                  rules={rules}
                  activeBatchId={activeBatchId}
                  importHistory={importHistory}
                  initialReportTab={selectedReportTab}
                  canExport={currentUser?.permissions?.canExportReports ?? true}
                  onNavigateTab={(tab) => handleSelectTab(tab)}
                  onRefreshData={() => loadAllData()}
                />
              )}




              {/* Graceful Fallback for Unrecognized / Retired Routes */}
              {!VALID_TABS.includes(activeTab as any) && (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center shadow-xs my-6">
                  <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-3">
                    <Home className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-bold text-slate-800">Route Not Found</h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                    The requested view &quot;{activeTab}&quot; has been consolidated into the Audit Tracker or is not recognized. Returning to the Executive Dashboard.
                  </p>
                  <button
                    onClick={() => handleSelectTab('dashboard')}
                    className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl cursor-pointer shadow-xs inline-flex items-center gap-1.5"
                  >
                    <Home className="w-3.5 h-3.5" />
                    <span>Return to Dashboard</span>
                  </button>
                </div>
              )}
            </>
          )}
        </main>

        {/* Modals & Dialogs */}
        {activeModalException && (
          <ExceptionDetailModal
            exception={activeModalException}
            currentUser={currentUser}
            onClose={() => setActiveModalException(null)}
            onUpdateStatus={handleUpdateExceptionStatus}
          />
        )}

        <NotificationModal
          isOpen={isNotificationModalOpen}
          onClose={() => setIsNotificationModalOpen(false)}
          notifications={notifications}
          settings={notificationSettings}
          currentUser={currentUser}
          thresholdRequests={thresholdApprovalRequests}
          activityLogs={notificationActivityLogs}
          onSelectExceptionById={handleOpenExceptionById}
          onSelectThresholdModule={() => {
            setActiveTab('rules');
            setIsNotificationModalOpen(false);
          }}
          onUpdateSettings={handleUpdateNotificationSettings}
          onToggleRead={handleToggleNotificationRead}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onAcknowledgeAlert={handleAcknowledgeNotification}
          onSubmitThresholdRequest={handleSubmitThresholdRequest}
          onReviewThresholdRequest={handleReviewThresholdRequest}
          onRefreshNotifications={loadAllData}
        />

        {/* Global Authenticated Footer */}
        <AppFooter className="mt-auto" />
      </div>
    </div>
  );
}
