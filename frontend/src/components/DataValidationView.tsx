/**
 * Interactive Validation Lab & Quarantine table for diagnosing cell-level Tier 1/2 errors,
 * applying guided fixes or edits with mandatory audit reasons, revalidating, and releasing to KPIs.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  Filter,
  FlaskConical,
  History,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  X
} from 'lucide-react';
import {
  AuditEvent,
  BatchRevalidationResult,
  ImportBatch,
  ProductionRecord,
  RawProductionRecord,
  StagedImportPayload,
  UserSession,
  ValidationError,
  ValidationErrorCode
} from '../types/index.ts';
import { SPINNING_STAGES, formatShiftLabel } from '../utils/spinningConstants.ts';
import { apiFetch } from '../utils/api.ts';
import { DateRangeFilter, isInDateRange, useSharedDateRange } from './DateRangeFilter.tsx';
import { MultiSelectStageFilter } from './MultiSelectStageFilter.tsx';
import { formatFactoryDateTime } from '../utils/dateRange.ts'; // Shared 24-hour factory timestamp formatter
import { downloadBlobFile, downloadTextFile, escapeCsvCell } from '../utils/download.ts'; // Shared Blob download & CSV cell sanitizer

interface DataValidationViewProps {
  records: ProductionRecord[];
  errors: ValidationError[];
  importHistory?: ImportBatch[];
  auditEvents?: AuditEvent[];
  selectedBatchId?: string | null;
  activeBatchId?: string | null;
  pendingStagedImport?: StagedImportPayload | null;
  onProcessStagedImport?: (stagedImport: StagedImportPayload) => Promise<any>;
  onSelectBatchId?: (batchId: string | null) => void;
  currentUser?: UserSession;
  onRefreshData?: () => Promise<void> | void;
  onNavigateTab: (tab: string) => void;
  onContinueToKpi?: (batchId?: string) => void;
  onEditRecord?: (
    rowIndex: number,
    updatedFields: Partial<RawProductionRecord>,
    auditNote?: string,
    correctionMethod?: 'Fix' | 'Edit',
    recordId?: string,
    batchId?: string | null
  ) => Promise<{ success: boolean; is_valid?: boolean; message?: string; record?: ProductionRecord }>;
  onDeleteRecord?: (
    rowIndex: number,
    deletionReason: string,
    recordId?: string,
    batchId?: string | null
  ) => Promise<{ success: boolean; message?: string }>;
  onResolveValidationIssue?: (
    issue: ValidationError,
    resolutionNote?: string
  ) => Promise<{ success: boolean; message?: string }>;
}

interface BatchAuditItem {
  id: string;
  timestamp: string;
  userName: string;
  userRole: string;
  action: string;
  details: string;
  status: string;
  previous_value?: string | null;
  new_value?: string | null;
  action_result?: string | null;
  related_batch_id?: string | null;
  metadata?: Record<string, any>;
}

const PAGE_SIZE = 10;

const CATEGORY_LABELS: Record<ValidationErrorCode | string, string> = {
  MISSING_FIELD: 'Missing Fields',
  NEGATIVE_QTY: 'Negative Quantities',
  INVALID_TARGET: 'Invalid Targets',
  DUPLICATE_RECORD: 'Duplicate Records',
  INCONSISTENT_WASTAGE: 'Negative Wastage',
  INVALID_DATE: 'Invalid Dates',
  INVALID_TYPE: 'Invalid Data Types',
  INVALID_CATEGORY: 'Invalid Categories / Specs',
  OUT_OF_RANGE: 'Out of Range Values'
};

// Extracts the original raw cell value (or composite key summary) for display in quarantine error badges.
function resolveRawFieldValue(
  rec: ProductionRecord | undefined,
  field: string,
  err?: ValidationError
): string {
  if (err?.original_value !== undefined && err.original_value !== null && err.original_value !== '') {
    return String(err.original_value);
  }
  if (!rec) return '(empty)';
  const rawSource: any = rec.raw_record || rec;
  if (field === 'output_qty_kg/input_qty_kg') {
    return `Out: ${rawSource.output_qty_kg ?? rec.output_qty_kg} / In: ${rawSource.input_qty_kg ?? rec.input_qty_kg}`;
  }
  if (field === 'log_date+machine_id+shift_name+stage_name') {
    const shiftVal = rawSource.shift_name ?? rec.shift_name;
    return `${rawSource.log_date ?? rec.log_date} | ${rawSource.machine_id ?? rec.machine_id} | ${shiftVal ? formatShiftLabel(String(shiftVal)) : ''}`;
  }
  const rawVal = rawSource[field] !== undefined ? rawSource[field] : (rec as any)[field];
  if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
    return '(empty)';
  }
  return String(rawVal);
}

const EDITABLE_RAW_FIELDS: Array<keyof RawProductionRecord> = [
  'production_order_id',
  'log_date',
  'stage_name',
  'machine_id',
  'shift_name',
  'output_qty_kg',
  'target_qty_kg',
  'input_qty_kg',
  'downtime_mins',
  'batch_no',
  'operator_name',
  'yarn_count'
];

// Builds a stringified initial snapshot of editable raw fields so the editor only patches modified cells.
function buildRawEditSnapshot(rec: ProductionRecord): Partial<RawProductionRecord> {
  const src: any = rec.raw_record || rec;
  const toFormStr = (val: any): string => {
    if (val === null || val === undefined) return '';
    return String(val);
  };
  return {
    production_order_id: toFormStr(src.production_order_id),
    log_date: toFormStr(src.log_date),
    stage_name: toFormStr(src.stage_name),
    machine_id: toFormStr(src.machine_id),
    shift_name: toFormStr(src.shift_name),
    output_qty_kg: toFormStr(src.output_qty_kg),
    target_qty_kg: toFormStr(src.target_qty_kg),
    input_qty_kg: toFormStr(src.input_qty_kg),
    downtime_mins: toFormStr(src.downtime_mins ?? 0),
    batch_no: toFormStr(src.batch_no ?? rec.batch_no ?? ''),
    operator_name: toFormStr(src.operator_name ?? rec.operator_name ?? ''),
    yarn_count: toFormStr(src.yarn_count ?? rec.yarn_count ?? '')
  };
}

// Produces concise human-readable remediation guidance for each Tier 1/Tier 2 validation error code.
function getSuggestedCorrectionText(
  err: ValidationError,
  rec: ProductionRecord | undefined
): string {
  switch (err.code) {
    case 'MISSING_FIELD':
      return `Supply missing ${err.field} from ERP ticket`;
    case 'NEGATIVE_QTY':
      return `Correct negative sign or enter verified kg`;
    case 'INVALID_TARGET':
      return `Set positive target (> 0 kg)`;
    case 'DUPLICATE_RECORD':
      return `Delete duplicate or fix shift/machine`;
    case 'INCONSISTENT_WASTAGE':
      return `Ensure output <= input (${rec?.input_qty_kg ?? '?'} kg)`;
    case 'INVALID_DATE':
      return `Convert date to YYYY-MM-DD`;
    case 'INVALID_TYPE':
      return `Enter valid numeric value`;
    default:
      return `Review and correct ${err.field}`;
  }
}

/**
 * Parses ONLY unambiguous date strings into YYYY-MM-DD without inventing dates.
 * Returns null if ambiguous (e.g. both parts <= 12) or unparseable.
 */
function tryUnambiguousIsoDate(raw: string): { iso: string; note: string } | null {
  const s = (raw || '').trim();
  if (!s || /^\d{4}-\d{2}-\d{2}$/.test(s)) return null;

  // YYYY/MM/DD or YYYY.MM.DD
  let m = s.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (m) {
    const [, y, mo, d] = m;
    const month = Number(mo);
    const day = Number(d);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const iso = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      return { iso, note: `Standardized unambiguous separator format (${s} -> ${iso})` };
    }
  }

  // DD/MM/YYYY or MM/DD/YYYY (only deterministic when first or second part > 12)
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    const y = m[3];
    if (p1 > 12 && p1 <= 31 && p2 >= 1 && p2 <= 12) {
      const iso = `${y}-${String(p2).padStart(2, '0')}-${String(p1).padStart(2, '0')}`;
      return { iso, note: `Parsed unambiguous DD/MM/YYYY date (${s} -> ${iso})` };
    }
    if (p2 > 12 && p2 <= 31 && p1 >= 1 && p1 <= 12) {
      const iso = `${y}-${String(p1).padStart(2, '0')}-${String(p2).padStart(2, '0')}`;
      return { iso, note: `Parsed unambiguous MM/DD/YYYY date (${s} -> ${iso})` };
    }
  }

  return null;
}

/**
 * Interactive Validation Lab & Quarantine workspace for reviewing ERP structural mismatches,
 * inspecting cell-level Tier 1/2 errors, applying audited fixes or soft-deletes,
 * revalidating batches, and gating clean export or KPI release.
 */
export const DataValidationView: React.FC<DataValidationViewProps> = ({
  records,
  errors,
  importHistory = [],
  auditEvents = [],
  selectedBatchId = null,
  activeBatchId: globalActiveBatchId,
  pendingStagedImport = null,
  onProcessStagedImport,
  onSelectBatchId,
  currentUser,
  onRefreshData,
  onNavigateTab,
  onContinueToKpi,
  onEditRecord,
  onDeleteRecord,
  onResolveValidationIssue
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSeverity, setSelectedSeverity] = useState<string>('all');
  const [selectedStages, setSelectedStages] = useState<Set<string>>(() => new Set(SPINNING_STAGES));
  const [hasManualStageSelection, setHasManualStageSelection] = useState<boolean>(false);
  const [selectedShift, setSelectedShift] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateRange, setDateRange] = useSharedDateRange();
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [isProcessingStagedImport, setIsProcessingStagedImport] = useState(false);
  const autoProcessingBatchId = useRef<string | null>(null);
  const autoNavigationTimer = useRef<number | null>(null);

  // Full Edit Modal State
  const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);
  const [editingFocusedError, setEditingFocusedError] = useState<ValidationError | null>(null);
  const [editFormData, setEditFormData] = useState<Partial<RawProductionRecord>>({});
  const [editInitialData, setEditInitialData] = useState<Partial<RawProductionRecord>>({});
  const [editAuditNote, setEditAuditNote] = useState<string>('');
  const [isSubmittingEdit, setIsSubmittingEdit] = useState<boolean>(false);
  const [modalFeedback, setModalFeedback] = useState<{ error?: string; success?: string; warning?: string } | null>(
    null
  );

  // Safe Deterministic Fix Modal State
  const [quickFixError, setQuickFixError] = useState<ValidationError | null>(null);
  const [quickFixVerifiedValue, setQuickFixVerifiedValue] = useState<string>('');
  const [quickFixJustification, setQuickFixJustification] = useState<string>('');
  const [quickFixFeedback, setQuickFixFeedback] = useState<string | null>(null);
  const [isApplyingQuickFix, setIsApplyingQuickFix] = useState<boolean>(false);

  // Soft Delete Confirmation Modal State
  const [deletingRowIndex, setDeletingRowIndex] = useState<number | null>(null);
  const [deletingRecordId, setDeletingRecordId] = useState<string | null>(null);
  const [deletingBatchId, setDeletingBatchId] = useState<string | null>(null);
  const [deletionReason, setDeletionReason] = useState<string>('');
  const [deleteFeedback, setDeleteFeedback] = useState<string | null>(null);
  const [isSubmittingDelete, setIsSubmittingDelete] = useState<boolean>(false);

  // Revalidation, KPI Release, Export & Persisted Batch Details State
  const [isRevalidating, setIsRevalidating] = useState<boolean>(false);
  const [revalidationSummary, setRevalidationSummary] = useState<BatchRevalidationResult | null>(null);
  const [isReleasingKpi, setIsReleasingKpi] = useState<boolean>(false);
  const [isExportingXlsx, setIsExportingXlsx] = useState<boolean>(false);
  const [isExportingCsv, setIsExportingCsv] = useState<boolean>(false);
  const [batchDetailsLoading, setBatchDetailsLoading] = useState<boolean>(false);
  const [batchAuditHistory, setBatchAuditHistory] = useState<BatchAuditItem[]>([]);
  const [batchDeletedRecords, setBatchDeletedRecords] = useState<ProductionRecord[]>([]);
  const [resolvingIssueKey, setResolvingIssueKey] = useState<string | null>(null);

  const canEditRecords = currentUser?.permissions.canEditRecords ?? true;
  const canDeleteRecords = currentUser?.permissions.canDeleteRecords ?? true;

  // Displays an auto-dismissing feedback toast banner at the top of the Validation Lab.
  const showToast = useCallback((type: 'success' | 'warning' | 'error', text: string) => {
    setToastMessage({ type, text });
    setTimeout(() => setToastMessage(null), 6500);
  }, []);

  // Executes backend record validation on a staged upload and auto-releases to KPI analysis when zero errors exist.
  const handleProcessStagedImport = useCallback(async () => {
    if (!pendingStagedImport || !onProcessStagedImport) return;
    if (!pendingStagedImport.format_report.is_erp_format_match) {
      showToast('error', 'The file does not match the ERP export format. Correct it and upload again.');
      return;
    }
    setIsProcessingStagedImport(true);
    try {
      const result = await onProcessStagedImport(pendingStagedImport);
      const invalidRecords = result?.processedSummary?.invalidRecords;
      const validationErrorCount = result?.processedSummary?.validationErrorsCount;
      if (!Number.isInteger(invalidRecords) || invalidRecords < 0) {
        throw new Error('The server did not return a valid record-validation summary.');
      }
      if (invalidRecords === 0 && onContinueToKpi) {
        const releaseRes = await apiFetch('/api/validation/release-kpi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            batch_id: pendingStagedImport.staged_batch_id || null,
            released_by: currentUser?.name || 'Production Manager',
            released_by_id: currentUser?.userId || 'USR-PM-01',
            user_role: currentUser?.roleTitle || 'Production Manager'
          })
        }).catch(() => null);
        if (onRefreshData) {
          await onRefreshData();
        }
        if (releaseRes && releaseRes.ok) {
          showToast('success', 'All records passed critical validation. Opening KPI Calculation.');
          autoNavigationTimer.current = window.setTimeout(
            () => onContinueToKpi(pendingStagedImport.staged_batch_id),
            1200
          );
        } else {
          showToast(
            'warning',
            'All records passed validation checks. Production Manager sign-off is required before releasing this batch to KPI Calculation.'
          );
        }
      } else {
        showToast(
          invalidRecords > 0 ? 'warning' : 'success',
          invalidRecords > 0
            ? `ERP structure matched. ${Number.isInteger(validationErrorCount) ? validationErrorCount : invalidRecords} validation error(s) across ${invalidRecords} record(s). Review and correct them in the Validation Lab.`
            : 'ERP structure matched. Record validation results are now loaded below.'
        );
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Unable to validate the staged ERP records.');
    } finally {
      setIsProcessingStagedImport(false);
    }
  }, [pendingStagedImport, onProcessStagedImport, onContinueToKpi, currentUser, onRefreshData, showToast]);

  // Clear pending auto-navigation timer if component unmounts before redirect fires.
  useEffect(() => {
    return () => {
      if (autoNavigationTimer.current !== null) {
        window.clearTimeout(autoNavigationTimer.current);
      }
    };
  }, []);

  // Automatically triggers record validation once per staged batch when ERP column headers match.
  useEffect(() => {
    if (!pendingStagedImport) {
      autoProcessingBatchId.current = null;
      return;
    }
    if (
      !pendingStagedImport.format_report.is_erp_format_match ||
      autoProcessingBatchId.current === pendingStagedImport.staged_batch_id
    ) {
      return;
    }
    autoProcessingBatchId.current = pendingStagedImport.staged_batch_id;
    void handleProcessStagedImport();
  }, [
    pendingStagedImport?.staged_batch_id,
    pendingStagedImport?.format_report.is_erp_format_match,
    handleProcessStagedImport
  ]);

  // Active batch IDs represented in active DB records + recent non-uploaded batches needing review
  const selectableBatches = useMemo(() => {
    const activeIds = new Set<string>();
    records.forEach((r) => {
      if (r.import_batch_id) activeIds.add(r.import_batch_id);
    });
    const list: Array<{ id: string; label: string; isActiveInTable: boolean }> = [];
    const seen = new Set<string>();

    importHistory.forEach((b) => {
      if (b.status === 'uploaded') return;
      if (activeIds.has(b.id) || b.id === selectedBatchId || b.invalid_rows > 0 || (b.deleted_rows || 0) > 0) {
        seen.add(b.id);
        list.push({
          id: b.id,
          label: `${b.id} — ${b.original_filename || b.filename}`,
          isActiveInTable: activeIds.has(b.id)
        });
      }
    });

    activeIds.forEach((bid) => {
      if (!seen.has(bid)) {
        list.push({ id: bid, label: bid, isActiveInTable: true });
      }
    });
    return list;
  }, [records, importHistory, selectedBatchId]);

  const availableActiveBatchIds = useMemo(() => {
    const ids = new Set<string>();
    records.forEach((r) => {
      if (r.import_batch_id) ids.add(r.import_batch_id);
    });
    return Array.from(ids);
  }, [records]);

  const activeBatchId = useMemo(() => {
    if (selectedBatchId && (availableActiveBatchIds.includes(selectedBatchId) || importHistory.some((b) => b.id === selectedBatchId))) {
      return selectedBatchId;
    }
    if (availableActiveBatchIds.length === 1) {
      return availableActiveBatchIds[0];
    }
    return null;
  }, [selectedBatchId, availableActiveBatchIds, importHistory]);

  const activeBatchMeta: ImportBatch | null = useMemo(() => {
    if (!activeBatchId) return null;
    return importHistory.find((b) => b.id === activeBatchId) || null;
  }, [activeBatchId, importHistory]);

  // Fetch persisted batch details & audit trail whenever activeBatchId or records change
  const loadBatchDetails = async (batchIdToFetch: string | null) => {
    if (!batchIdToFetch) {
      setBatchAuditHistory([]);
      setBatchDeletedRecords([]);
      return;
    }
    setBatchDetailsLoading(true);
    try {
      const res = await apiFetch(`/api/imports/${encodeURIComponent(batchIdToFetch)}`);
      if (res.ok) {
        const data = await res.json();
        setBatchAuditHistory(Array.isArray(data.audit_events) ? data.audit_events : []);
        setBatchDeletedRecords(Array.isArray(data.deleted_records) ? data.deleted_records : []);
      }
    } catch {
      // Fallback safely to global auditEvents prop
    } finally {
      setBatchDetailsLoading(false);
    }
  };

  useEffect(() => {
    loadBatchDetails(activeBatchId);
  }, [activeBatchId, records.length, auditEvents.length]);

  const scopedRecords = useMemo(() => {
    if (!selectedBatchId) return records;
    return records.filter((r) => r.import_batch_id === selectedBatchId);
  }, [records, selectedBatchId]);

  const scopedRecordIdSet = useMemo(
    () => new Set(scopedRecords.map((r) => r.id)),
    [scopedRecords]
  );

  const scopedRecordRowSet = useMemo(
    () => new Set(scopedRecords.map((r) => r.row_index)),
    [scopedRecords]
  );

  // Resolves the exact production record linked to a validation error by UUID first, then batch + row_index.
  const findRecordForError = useCallback(
    (err: ValidationError): ProductionRecord | undefined => {
      if (err.record_id) {
        const byId = scopedRecords.find((r) => r.id === err.record_id) || records.find((r) => r.id === err.record_id);
        if (byId) return byId;
      }
      return (
        scopedRecords.find(
          (r) => r.row_index === err.row_index && (!err.import_batch_id || r.import_batch_id === err.import_batch_id)
        ) ||
        records.find(
          (r) => r.row_index === err.row_index && (!err.import_batch_id || r.import_batch_id === err.import_batch_id)
        )
      );
    },
    [scopedRecords, records]
  );

  const scopedErrors = useMemo(() => {
    if (!selectedBatchId) return errors;
    return errors.filter(
      (err) =>
        err.import_batch_id === selectedBatchId ||
        (err.record_id ? scopedRecordIdSet.has(err.record_id) : scopedRecordRowSet.has(err.row_index))
    );
  }, [errors, selectedBatchId, scopedRecordIdSet, scopedRecordRowSet]);

  // Category counts (all 9 codes + Total) — dynamically calculated from actual error occurrences
  const codeCounts: Record<ValidationErrorCode | string, number> = {
    MISSING_FIELD: 0,
    NEGATIVE_QTY: 0,
    INVALID_TARGET: 0,
    DUPLICATE_RECORD: 0,
    INCONSISTENT_WASTAGE: 0,
    INVALID_DATE: 0,
    INVALID_TYPE: 0,
    INVALID_CATEGORY: 0,
    OUT_OF_RANGE: 0
  };
  scopedErrors.forEach((err) => {
    if (codeCounts[err.code] !== undefined) {
      codeCounts[err.code]++;
    } else {
      codeCounts[err.code] = 1;
    }
  });

  const criticalErrors = scopedErrors.filter((e) => e.severity === 'critical');
  const warningErrors = scopedErrors.filter((e) => e.severity === 'warning');
  const deletedRowsCount = activeBatchId
    ? activeBatchMeta?.deleted_rows ?? batchDeletedRecords.length
    : 0;

  // Dataset health metrics and strict KPI-release gate (zero critical errors and zero quarantined rows)
  const totalRecordsCount = scopedRecords.length;
  const validRecordsCount = scopedRecords.filter((r) => r.is_valid).length;
  const quarantinedRecordsCount = scopedRecords.filter((r) => !r.is_valid).length;
  const totalErrorsCount = scopedErrors.length;
  const dataHealthPercentage =
    totalRecordsCount > 0 ? Math.round((validRecordsCount / totalRecordsCount) * 10000) / 100 : 0;
  const errorPercentage =
    totalRecordsCount > 0 ? Math.round((quarantinedRecordsCount / totalRecordsCount) * 10000) / 100 : 0;

  const isBatchValidated =
    totalRecordsCount > 0 &&
    criticalErrors.length === 0 &&
    quarantinedRecordsCount === 0;

  // Batch Status:
  // - If unresolved errors exist -> Partially Validated
  // - If all records pass validation -> Fully Validated
  const computedBatchStatus = useMemo((): {
    key: 'validated' | 'partially_validated' | 'failed' | 'superseded';
    label: string;
    badgeClass: string;
  } => {
    if (activeBatchMeta?.status === 'superseded') {
      return {
        key: 'superseded',
        label: 'Superseded',
        badgeClass: 'bg-slate-100 text-slate-600 border-slate-200'
      };
    }
    if (activeBatchMeta?.status === 'failed' || (totalRecordsCount === 0 && deletedRowsCount > 0)) {
      return {
        key: 'failed',
        label: 'Failed',
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200'
      };
    }
    if (isBatchValidated) {
      return {
        key: 'validated',
        label: 'Fully Validated',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
      };
    }
    return {
      key: 'partially_validated',
      label: 'Partially Validated',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200'
    };
  }, [
    activeBatchMeta?.status,
    totalRecordsCount,
    deletedRowsCount,
    isBatchValidated
  ]);

  // Distinct Stages & Shifts present in scoped errors/records for filters
  const filterStageOptions = useMemo(() => {
    const ordered: string[] = [...SPINNING_STAGES];
    scopedRecords.forEach((r) => {
      const s = (r.stage_name || '').trim();
      if (s && !ordered.includes(s)) ordered.push(s);
    });
    scopedErrors.forEach((err) => {
      const s = (err.stage_name || '').trim();
      if (s && !ordered.includes(s)) ordered.push(s);
    });
    return ordered;
  }, [scopedRecords, scopedErrors]);

  useEffect(() => {
    if (!hasManualStageSelection) {
      setSelectedStages(new Set(filterStageOptions));
    }
  }, [filterStageOptions, hasManualStageSelection]);

  const stageErrorCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    filterStageOptions.forEach((s) => {
      counts[s] = 0;
    });
    scopedErrors.forEach((err) => {
      const rec = findRecordForError(err);
      const effectiveStage = (rec?.stage_name || err.stage_name || '').trim();
      if (effectiveStage) {
        counts[effectiveStage] = (counts[effectiveStage] || 0) + 1;
      }
    });
    return counts;
  }, [scopedErrors, findRecordForError, filterStageOptions]);

  const isAllStagesSelected = useMemo(
    () => filterStageOptions.length > 0 && filterStageOptions.every((s) => selectedStages.has(s)),
    [filterStageOptions, selectedStages]
  );

  const handleStageFilterChange = (next: Set<string>) => {
    setHasManualStageSelection(!(filterStageOptions.length > 0 && filterStageOptions.every((s) => next.has(s))));
    setSelectedStages(next);
  };

  const filterShiftOptions = useMemo(() => {
    const set = new Set<string>(['Shift A', 'Shift B', 'Shift C']);
    scopedRecords.forEach((r) => {
      if (r.shift_name) set.add(r.shift_name);
    });
    return Array.from(set);
  }, [scopedRecords]);

  // Filters quarantined errors by category, severity, calendar date (bypassed for malformed dates), stage, shift, and search query.
  const filteredErrors = useMemo(() => {
    return scopedErrors.filter((err) => {
      if (selectedCategory !== 'all' && err.code !== selectedCategory) return false;
      if (selectedSeverity !== 'all' && err.severity !== selectedSeverity) return false;
      const rec = findRecordForError(err);
      const effectiveDate = rec?.log_date || err.log_date || '';
      const hasValidCalendarDate =
        Boolean(effectiveDate) &&
        effectiveDate !== '1970-01-01' &&
        /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) &&
        err.code !== 'INVALID_DATE' &&
        err.field !== 'log_date';
      if (hasValidCalendarDate && !isInDateRange(effectiveDate, dateRange)) return false;
      const effectiveStage = (rec?.stage_name || err.stage_name || '').trim();
      const effectiveShift = rec?.shift_name || err.shift_name || '';
      if (!selectedStages.has(effectiveStage)) return false;
      if (selectedShift !== 'all' && effectiveShift !== selectedShift) return false;

      if (searchQuery.trim() !== '') {
        const q = searchQuery.trim().toLowerCase();
        const orig = resolveRawFieldValue(rec, err.field, err).toLowerCase();
        return (
          err.message.toLowerCase().includes(q) ||
          err.field.toLowerCase().includes(q) ||
          err.code.toLowerCase().includes(q) ||
          (err.rule_name || '').toLowerCase().includes(q) ||
          String(err.row_index).includes(q) ||
          String(err.row_number ?? err.row_index + 2).includes(q) ||
          orig.includes(q) ||
          (rec?.id || err.record_id || '').toLowerCase().includes(q) ||
          (rec?.production_order_id || err.production_order_id || '').toLowerCase().includes(q) ||
          (rec?.machine_id || err.machine_id || '').toLowerCase().includes(q) ||
          effectiveStage.toLowerCase().includes(q) ||
          effectiveDate.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [
    scopedErrors,
    selectedCategory,
    selectedSeverity,
    selectedStages,
    selectedShift,
    searchQuery,
    scopedRecords,
    dateRange
  ]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedCategory, selectedSeverity, selectedStages, selectedShift, searchQuery, selectedBatchId, dateRange]);

  const totalPages = Math.max(1, Math.ceil(filteredErrors.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedErrors = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredErrors.slice(start, start + PAGE_SIZE);
  }, [filteredErrors, safePage]);

  const hasActiveFilters =
    selectedCategory !== 'all' ||
    selectedSeverity !== 'all' ||
    !isAllStagesSelected ||
    selectedShift !== 'all' ||
    searchQuery.trim() !== '';

  // Resets all quarantine table filters and restores pagination to page 1.
  const handleClearFilters = () => {
    setSelectedCategory('all');
    setSelectedSeverity('all');
    setHasManualStageSelection(false);
    setSelectedStages(new Set(filterStageOptions));
    setSelectedShift('all');
    setSearchQuery('');
    setCurrentPage(1);
  };

  // Extracts remediation, revalidation, export, and KPI release audit events scoped to the selected batch.
  const correctionHistoryEntries = useMemo(() => {
    const relevantActions = new Set([
      'RECORD_FIX_PRESET',
      'RECORD_EDIT_CORRECTION',
      'RECORD_DELETION',
      'RECORD_EXCLUSION',
      'BATCH_REVALIDATION',
      'CORRECTED_FILE_EXPORT',
      'BATCH_RELEASED_TO_KPI',
      'LINKED_BATCH_REUPLOAD'
    ]);

    const sourceList: BatchAuditItem[] =
      batchAuditHistory.length > 0
        ? batchAuditHistory
        : auditEvents
            .filter(
              (ev) =>
                !activeBatchId ||
                ev.related_batch_id === activeBatchId ||
                ev.related_batch_id === activeBatchMeta?.parent_batch_id
            )
            .map((ev) => ({
              id: ev.id,
              timestamp: ev.timestamp,
              userName: ev.userName,
              userRole: ev.userRole,
              action: ev.action,
              details: ev.details,
              status: ev.status,
              previous_value: ev.previous_value != null ? String(ev.previous_value) : null,
              new_value: ev.new_value != null ? String(ev.new_value) : null,
              action_result: ev.action_result || null,
              related_batch_id: ev.related_batch_id || null,
              metadata: ev.metadata || {}
            }));

    return sourceList.filter((ev) => relevantActions.has(ev.action));
  }, [batchAuditHistory, auditEvents, activeBatchId, activeBatchMeta?.parent_batch_id]);

  // 6-Stage Production Data Workflow Indicator
  const workflowStages = useMemo(() => {
    type StageStatus = 'completed' | 'active' | 'pending';
    return [
      { key: 'erp_export', label: 'ERP Export File', status: 'completed' as StageStatus, icon: Database },
      {
        key: 'data_import',
        label: 'Data Import',
        status: 'completed' as StageStatus,
        icon: UploadCloud,
        onClick: () => onNavigateTab('import')
      },
      {
        key: 'structural_validation',
        label: 'Structural Validation',
        status: 'completed' as StageStatus,
        icon: CheckCircle2
      },
      {
        key: 'validation_lab',
        label: 'Validation Lab',
        sublabel: '(Correct Invalid Records)',
        status: (isBatchValidated ? 'completed' : 'active') as StageStatus,
        icon: FlaskConical
      },
      {
        key: 'validated_batch',
        label: 'Validated Batch',
        status: (isBatchValidated ? 'completed' : 'pending') as StageStatus,
        icon: ShieldCheck
      },
      {
        key: 'kpi_analysis',
        label: 'KPI Calculation & Analysis',
        status: (isBatchValidated ? 'active' : 'pending') as StageStatus,
        icon: BarChart3
      }
    ];
  }, [isBatchValidated, onNavigateTab]);

  // Opens the Full Field Editor modal populated exclusively with the target record's raw values.
  const handleOpenEditModal = (
    rowIndex: number,
    recordId?: string | null,
    focusedError?: ValidationError | null
  ) => {
    if (!canEditRecords) {
      showToast('error', 'Your account cannot edit production records.');
      return;
    }
    const rec =
      (recordId
        ? scopedRecords.find((r) => r.id === recordId) || records.find((r) => r.id === recordId)
        : undefined) ||
      scopedRecords.find((r) => r.row_index === rowIndex) ||
      records.find((r) => r.row_index === rowIndex);

    setEditingRowIndex(rec?.row_index ?? rowIndex);
    setEditingRecordId(rec?.id || recordId || null);
    setEditingBatchId(rec?.import_batch_id || focusedError?.import_batch_id || activeBatchId || null);
    setEditingFocusedError(focusedError || null);
    setModalFeedback(null);
    setEditAuditNote('');

    if (rec) {
      const snapshot = buildRawEditSnapshot(rec);
      setEditFormData(snapshot);
      setEditInitialData(snapshot);
    }
  };

  // Opens the Guided Remediation modal for deterministic sign/date/swap fixes on a single error.
  const handleOpenQuickFixModal = (err: ValidationError) => {
    if (!canEditRecords) {
      showToast('error', 'Your account cannot apply record fixes.');
      return;
    }
    setQuickFixError(err);
    setQuickFixVerifiedValue('');
    setQuickFixJustification('');
    setQuickFixFeedback(null);
  };

  // Applies a surgical deterministic field patch (e.g., sign flip, ISO date conversion, swapped I/O) with audit justification.
  const handleApplyQuickFixPatch = async (
    fieldPatch: Partial<RawProductionRecord>,
    justification: string,
    summaryLabel: string
  ) => {
    if (!quickFixError || !onEditRecord) return;
    if (!justification.trim()) {
      setQuickFixFeedback('A correction justification is required for the audit log.');
      return;
    }

    const rowIndex = quickFixError.row_index;
    const targetRec = findRecordForError(quickFixError);
    setIsApplyingQuickFix(true);
    setQuickFixFeedback(null);

    try {
      const res = await onEditRecord(
        rowIndex,
        fieldPatch,
        justification.trim(),
        'Fix',
        targetRec?.id || quickFixError.record_id,
        targetRec?.import_batch_id || quickFixError.import_batch_id || activeBatchId
      );
      if (res.success) {
        setRevalidationSummary(null);
        setQuickFixError(null);
        await loadBatchDetails(activeBatchId);
        showToast(
          res.is_valid ? 'success' : 'warning',
          res.is_valid
            ? `Record #${rowIndex} corrected (${summaryLabel}) and cleared from quarantine.`
            : `Record #${rowIndex} updated (${summaryLabel}), but remaining validation errors still require correction.`
        );
      } else {
        setQuickFixFeedback(res.message || 'Correction failed.');
      }
    } catch (err: any) {
      setQuickFixFeedback(err?.message || 'Network error while saving fix.');
    } finally {
      setIsApplyingQuickFix(false);
    }
  };

  // Diffs edited form inputs against initial raw values and submits only changed fields for backend revalidation.
  const handleSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingRowIndex === null || !onEditRecord) return;

    if (!editAuditNote.trim()) {
      setModalFeedback({
        error: 'Correction justification is mandatory for Audit Tracker compliance.'
      });
      return;
    }

    const changedFields: Partial<RawProductionRecord> = {};
    for (const key of EDITABLE_RAW_FIELDS) {
      const nextVal = String(editFormData[key] ?? '').trim();
      const prevVal = String(editInitialData[key] ?? '').trim();
      if (nextVal !== prevVal) {
        if (['output_qty_kg', 'target_qty_kg', 'input_qty_kg', 'downtime_mins'].includes(key)) {
          if (nextVal === '') {
            (changedFields as any)[key] = '';
          } else {
            const num = Number(nextVal);
            if (Number.isNaN(num)) {
              setModalFeedback({ error: `Field "${key}" must be a valid numeric value.` });
              return;
            }
            (changedFields as any)[key] = num;
          }
        } else {
          (changedFields as any)[key] = nextVal;
        }
      }
    }

    if (Object.keys(changedFields).length === 0) {
      setModalFeedback({
        error: 'Modify at least one field value before saving and revalidating this record.'
      });
      return;
    }

    setIsSubmittingEdit(true);
    setModalFeedback(null);

    try {
      const res = await onEditRecord(
        editingRowIndex,
        changedFields,
        editAuditNote.trim(),
        'Edit',
        editingRecordId || undefined,
        editingBatchId || activeBatchId
      );
      if (res.success) {
        setRevalidationSummary(null);
        await loadBatchDetails(activeBatchId);

        if (res.record) {
          const updatedSnapshot = buildRawEditSnapshot(res.record);
          setEditFormData(updatedSnapshot);
          setEditInitialData(updatedSnapshot);
        }

        if (res.is_valid) {
          showToast(
            'success',
            `Record ${editingRecordId || `Row #${editingRowIndex}`} passed all validation rules and was logged to the Audit Tracker.`
          );
          setEditingRowIndex(null);
          setEditingRecordId(null);
          setEditingBatchId(null);
          setEditingFocusedError(null);
        } else {
          const remainingCnt = res.record?.validation_errors?.length ?? 1;
          setModalFeedback({
            warning: `Saved! Resolved errors cleared, and ${remainingCnt} unresolved validation error(s) still remain on this record. All other records remain unchanged.`
          });
          showToast(
            'warning',
            `Record #${editingRowIndex} saved — ${remainingCnt} remaining error(s) on this record still require correction.`
          );
        }
      } else {
        setModalFeedback({ error: res.message || 'Failed to save record changes.' });
      }
    } catch (err: any) {
      setModalFeedback({ error: err.message || 'Network error updating record.' });
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  // Soft-deletes an invalid or duplicate record with a mandatory audit reason so KPIs and exports exclude it without losing traceability.
  const handleConfirmSoftDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deletingRowIndex === null || !onDeleteRecord) return;
    if (!canDeleteRecords) {
      showToast('error', 'Your account cannot delete production records.');
      setDeletingRowIndex(null);
      return;
    }
    if (!deletionReason.trim()) {
      setDeleteFeedback('A deletion reason is required to soft-delete and exclude this record.');
      return;
    }
    setIsSubmittingDelete(true);
    setDeleteFeedback(null);
    try {
      const res = await onDeleteRecord(
        deletingRowIndex,
        deletionReason.trim(),
        deletingRecordId || undefined,
        deletingBatchId || activeBatchId
      );
      if (res.success) {
        setRevalidationSummary(null);
        setQuickFixError(null);
        await loadBatchDetails(activeBatchId);
        showToast(
          'success',
          `Row #${deletingRowIndex} soft-deleted, excluded from KPIs & exports, and recorded in Audit Tracker.`
        );
        setDeletingRowIndex(null);
        setDeletingRecordId(null);
        setDeletingBatchId(null);
        setDeletionReason('');
      } else {
        setDeleteFeedback(res.message || 'Failed to soft-delete record.');
      }
    } catch (err: any) {
      setDeleteFeedback(err.message || 'Error deleting record.');
    } finally {
      setIsSubmittingDelete(false);
    }
  };

  // Triggers full-batch backend revalidation after manual corrections and summarizes resolved vs. remaining errors.
  const handleRevalidateBatch = async () => {
    if (!canEditRecords) {
      showToast('error', 'Your account cannot revalidate production batches.');
      return;
    }
    setIsRevalidating(true);
    try {
      const res = await apiFetch('/api/validation/revalidate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          batch_id: selectedBatchId || null,
          edited_by: currentUser?.name || 'Production Manager',
          edited_by_id: currentUser?.userId || 'USR-PM-01',
          user_role: currentUser?.roleTitle || 'Production Manager'
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `HTTP ${res.status}`);
      }
      setRevalidationSummary(data);
      if (onRefreshData) {
        await onRefreshData();
      }
      await loadBatchDetails(activeBatchId);
      showToast(
        data.eligible_for_kpi ? 'success' : 'warning',
        data.eligible_for_kpi
          ? `Revalidation complete: all ${data.valid_records} records valid! Batch is eligible for KPI Calculation & Analysis.`
          : `Revalidation complete: ${data.valid_records} valid, ${data.invalid_records} invalid (${data.remaining_errors} error(s) remaining).`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Unable to execute batch revalidation.');
    } finally {
      setIsRevalidating(false);
    }
  };

  // Requests backend verification to mark a single warning or corrected issue as resolved.
  const handleResolveIssue = async (err: ValidationError) => {
    if (!canEditRecords || !onResolveValidationIssue) {
      showToast('error', 'Your account cannot resolve validation issues.');
      return;
    }
    const issueKey = `${err.record_id || err.row_index}-${err.field}-${err.code}`;
    setResolvingIssueKey(issueKey);
    try {
      const note =
        err.severity === 'warning'
          ? `Verified warning on ${err.field} (${resolveRawFieldValue(findRecordForError(err), err.field, err)}) against shift log`
          : undefined;
      const res = await onResolveValidationIssue(err, note);
      if (res.success) {
        await loadBatchDetails(activeBatchId);
        showToast('success', res.message || `Resolved ${err.field} validation issue.`);
      } else {
        showToast('error', res.message || 'Cannot resolve: underlying validation rule still fails.');
      }
    } finally {
      setResolvingIssueKey(null);
    }
  };

  // Enforces server-side zero-blocking-error validation before releasing the batch to KPI Calculation & Analysis.
  const handleReleaseAndContinueToKpi = async () => {
    if (!isBatchValidated) {
      showToast('warning', 'Resolve and revalidate all blocking errors before KPI processing.');
      return;
    }
    setIsReleasingKpi(true);
    try {
      const res = await apiFetch('/api/validation/release-kpi', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          batch_id: activeBatchId || null,
          released_by: currentUser?.name || 'Production Manager',
          released_by_id: currentUser?.userId || 'USR-PM-01',
          user_role: currentUser?.roleTitle || 'Production Manager'
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `HTTP ${res.status}`);
      }
      if (onRefreshData) await onRefreshData();
      await loadBatchDetails(activeBatchId);
      if (onContinueToKpi) {
        onContinueToKpi(activeBatchId || undefined);
      } else {
        onNavigateTab('analysis');
      }
    } catch (err: any) {
      showToast('error', err?.message || 'KPI release blocked by backend validation rules.');
    } finally {
      setIsReleasingKpi(false);
    }
  };

  // Exports only validated, non-deleted records in the active scope to an Excel workbook and audits the download.
  const handleDownloadCorrectedExcel = async () => {
    if (!isBatchValidated || validRecordsCount === 0) {
      showToast(
        'warning',
        'Complete remediation & revalidation of blocking errors before exporting a clean dataset.'
      );
      return;
    }
    setIsExportingXlsx(true);
    try {
      const params = new URLSearchParams({
        exported_by: currentUser?.name || 'Production Manager',
        exported_by_id: currentUser?.userId || 'USR-PM-01',
        user_role: currentUser?.roleTitle || 'Production Manager'
      });
      if (selectedBatchId) params.set('batch_id', selectedBatchId);
      if (dateRange.fromDate) params.set('start_date', dateRange.fromDate);
      if (dateRange.toDate) params.set('end_date', dateRange.toDate);

      const res = await apiFetch(`/api/validation/export-xlsx?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const fname = `EuroBangla_Validated_Production_${selectedBatchId || new Date().toISOString().slice(0, 10)}.xlsx`;
      // Trigger Excel binary download via shared Blob download helper
      downloadBlobFile(await res.blob(), fname);
      if (onRefreshData) await onRefreshData();
      await loadBatchDetails(activeBatchId);
      showToast(
        'success',
        `Downloaded corrected Excel (${validRecordsCount} validated records) and logged export to Audit Tracker.`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to download corrected Excel file.');
    } finally {
      setIsExportingXlsx(false);
    }
  };

  // Exports only validated, non-deleted records in the active scope to a clean CSV file and audits the download.
  const handleDownloadCorrectedCSV = async () => {
    if (!isBatchValidated || validRecordsCount === 0) {
      showToast(
        'warning',
        'Complete remediation & revalidation of blocking errors before exporting a clean CSV.'
      );
      return;
    }
    setIsExportingCsv(true);
    try {
      const params = new URLSearchParams({
        exported_by: currentUser?.name || 'Production Manager',
        exported_by_id: currentUser?.userId || 'USR-PM-01',
        user_role: currentUser?.roleTitle || 'Production Manager'
      });
      if (selectedBatchId) params.set('batch_id', selectedBatchId);
      if (dateRange.fromDate) params.set('start_date', dateRange.fromDate);
      if (dateRange.toDate) params.set('end_date', dateRange.toDate);

      const res = await apiFetch(`/api/export-clean?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const fname = `EuroBangla_Clean_Production_${selectedBatchId || new Date().toISOString().slice(0, 10)}.csv`;
      // Trigger clean CSV download via shared text-to-Blob download helper
      downloadTextFile(text, fname, 'text/csv;charset=utf-8;');
      if (onRefreshData) await onRefreshData();
      await loadBatchDetails(activeBatchId);
      showToast(
        'success',
        `Downloaded clean CSV (${validRecordsCount} validated records) and logged export to Audit Tracker.`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to download clean CSV.');
    } finally {
      setIsExportingCsv(false);
    }
  };

  // Downloads protected binary files (original upload or ERP CSV template) using authenticated fetch headers.
  const handleAuthenticatedFileDownload = async (endpointPath: string, fallbackFilename: string) => {
    try {
      const res = await apiFetch(endpointPath);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.detail || `HTTP ${res.status}`);
      }
      // Stream protected server attachment using shared Blob download helper
      downloadBlobFile(await res.blob(), fallbackFilename);
    } catch (err: any) {
      showToast('error', err?.message || `Failed to download ${fallbackFilename}.`);
    }
  };

  // Generates a client-side UTF-8 BOM CSV export of all scoped quarantine validation errors for offline floor review.
  const handleDownloadQuarantineErrorsCSV = () => {
    if (scopedErrors.length === 0) {
      showToast('warning', 'No validation errors to export.');
      return;
    }
    const headers = [
      'Row ID',
      'Row Index',
      'Production Order ID',
      'Production Date',
      'Stage',
      'Machine ID',
      'Shift',
      'Error Category',
      'Field',
      'Observed Value',
      'Severity',
      'Suggested Correction',
      'Validation Message'
    ];

    const dataRows = scopedErrors.map((err) => {
      const rec = findRecordForError(err);
      return [
        escapeCsvCell(rec?.id || `REC-${err.row_index}`),
        err.row_index,
        escapeCsvCell(rec?.production_order_id || ''),
        escapeCsvCell(rec?.log_date || ''),
        escapeCsvCell(rec?.stage_name || ''),
        escapeCsvCell(rec?.machine_id || ''),
        escapeCsvCell(rec?.shift_name ? formatShiftLabel(rec.shift_name) : ''),
        escapeCsvCell(CATEGORY_LABELS[err.code] || err.code),
        escapeCsvCell(err.field),
        escapeCsvCell(resolveRawFieldValue(rec, err.field, err)),
        err.severity === 'critical' ? 'Blocking Error' : 'Warning',
        escapeCsvCell(getSuggestedCorrectionText(err, rec)),
        escapeCsvCell(err.message)
      ];
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...dataRows.map((r) => r.join(','))].join('\n');
    // Export UTF-8 BOM CSV of quarantine diagnostics via shared download helper
    downloadTextFile(
      csvContent,
      `EuroBangla_Quarantine_Errors_${selectedBatchId || new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8;'
    );
  };

  // Active errors for ONLY the single record currently being edited
  const currentEditingRecord =
    editingRowIndex !== null
      ? (editingRecordId
          ? scopedRecords.find((r) => r.id === editingRecordId) || records.find((r) => r.id === editingRecordId)
          : undefined) ||
        scopedRecords.find((r) => r.row_index === editingRowIndex) ||
        records.find((r) => r.row_index === editingRowIndex)
      : undefined;

  const currentEditingErrors =
    editingRowIndex !== null
      ? scopedErrors.filter((e) =>
          editingRecordId
            ? e.record_id === editingRecordId || (!e.record_id && e.row_index === editingRowIndex)
            : e.row_index === editingRowIndex
        )
      : [];

  // Helper checking whether a given raw field currently has an active validation error in the editor modal
  const hasFieldError = (field: string) => {
    return currentEditingErrors.find((e) => e.field === field || e.field.includes(field));
  };

  const quickFixRecord = quickFixError ? findRecordForError(quickFixError) : undefined;

  // Locate original conflicting record for DUPLICATE_RECORD comparison
  const duplicateConflictingRecord = useMemo(() => {
    if (!quickFixError || quickFixError.code !== 'DUPLICATE_RECORD' || !quickFixRecord) {
      return undefined;
    }
    return scopedRecords.find(
      (r) =>
        r.id !== quickFixRecord.id &&
        r.log_date === quickFixRecord.log_date &&
        r.machine_id === quickFixRecord.machine_id &&
        r.shift_name === quickFixRecord.shift_name &&
        r.stage_name === quickFixRecord.stage_name
    );
  }, [quickFixError, quickFixRecord, scopedRecords]);

  // Resolve the record targeted by the soft-delete confirmation modal
  const deletingRecord =
    deletingRowIndex !== null
      ? (deletingRecordId
          ? scopedRecords.find((r) => r.id === deletingRecordId) || records.find((r) => r.id === deletingRecordId)
          : undefined) ||
        scopedRecords.find((r) => r.row_index === deletingRowIndex) ||
        records.find((r) => r.row_index === deletingRowIndex)
      : undefined;

  return (
    <div className="space-y-5">
      {globalActiveBatchId === null && !selectedBatchId && !pendingStagedImport && (
        <div className="eb-section-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            <strong className="text-slate-900">No Active Dataset Selected.</strong> Choose a dataset from the Active Dataset bar above or upload a new file to inspect validation results.
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('import')}
            className="eb-btn-primary shrink-0"
          >
            Go to Data Import
          </button>
        </div>
      )}
      <div className="eb-toolbar-card"><DateRangeFilter value={dateRange} onChange={setDateRange} /></div>
      {/* Toast Feedback */}
      {toastMessage && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 shadow-xs ${
            toastMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : toastMessage.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {toastMessage.type === 'success' ? (
              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : toastMessage.type === 'warning' ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{toastMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SECTION 1: Page Header */}
      <div className="eb-page-header lg:flex-row lg:items-center">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="eb-page-title">
              Validation Lab
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded-md text-xs font-semibold border ${computedBatchStatus.badgeClass}`}
            >
              {computedBatchStatus.label}
            </span>
          </div>
          <p className="eb-page-subtitle">
            Review, correct, and revalidate invalid production records before KPI processing.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => onNavigateTab('import')}
            className="eb-btn-secondary"
          >
            <UploadCloud className="w-3.5 h-3.5 text-blue-600" />
            <span>Back to Data Import</span>
          </button>

          <button
            type="button"
            onClick={handleRevalidateBatch}
            disabled={isRevalidating || !canEditRecords || totalRecordsCount === 0}
            className="eb-btn-primary"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRevalidating ? 'animate-spin' : ''}`} />
            <span>{isRevalidating ? 'Revalidating...' : 'Revalidate Corrected Records'}</span>
          </button>
        </div>
      </div>

      {pendingStagedImport && (
        <section className="eb-section-card" aria-live="polite">
          <div className="eb-section-header flex-wrap">
            <div>
              <h2 className="eb-section-title">ERP Export Structure Check</h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {pendingStagedImport.filename} · {pendingStagedImport.total_rows.toLocaleString()} rows · Original upload preserved
              </p>
              <p className={`text-xs font-semibold mt-1 ${pendingStagedImport.format_report.is_erp_format_match ? 'text-emerald-700' : 'text-rose-700'}`}>
                Overall Validation Status: {pendingStagedImport.format_report.is_erp_format_match
                  ? 'ERP structure matched — record validation pending'
                  : 'Blocked — correct the ERP structure before record validation'}
              </p>
            </div>
            <span className={`px-2.5 py-1 rounded-md border text-xs font-bold ${
              pendingStagedImport.format_report.is_erp_format_match
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}>
              {pendingStagedImport.format_report.is_erp_format_match ? 'ERP Format Match' : 'ERP Format Mismatch'}
            </span>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
              {[
                ['Total Columns', pendingStagedImport.format_report.total_columns],
                ['Matched Columns', pendingStagedImport.format_report.matched_columns.length],
                ['Missing Columns', pendingStagedImport.format_report.missing_columns.length],
                ['Unexpected Columns', pendingStagedImport.format_report.unexpected_columns.length],
                ['Column Order', pendingStagedImport.format_report.column_order_matches ? 'Match' : 'Mismatch']
              ].map(([label, value]) => (
                <div key={String(label)} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 block">{label}</span>
                  <span className="font-mono font-bold text-slate-900 text-sm">{value}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70">
                <h3 className="font-bold text-slate-800 mb-1.5">Required ERP Columns</h3>
                <p className="text-slate-600 break-words">
                  Matched: {pendingStagedImport.format_report.matched_columns.join(', ') || 'None'}
                </p>
                <p className="text-slate-500 mt-1 break-words">
                  Template order: {pendingStagedImport.format_report.expected_columns.join(', ')}
                </p>
                <p className="text-rose-700 mt-1 break-words">
                  Missing: {pendingStagedImport.format_report.missing_columns.join(', ') || 'None'}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70">
                <h3 className="font-bold text-slate-800 mb-1.5">Unexpected or Duplicate Columns</h3>
                <p className="text-amber-800 break-words">
                  Unexpected: {pendingStagedImport.format_report.unexpected_columns.join(', ') || 'None'}
                </p>
                <p className="text-rose-700 mt-1 break-words">
                  Duplicates: {pendingStagedImport.format_report.duplicate_columns.join(', ') || 'None'}
                </p>
                {pendingStagedImport.format_report.column_name_mismatches.map((mismatch) => (
                  <p key={`${mismatch.provided}-${mismatch.expected}`} className="mt-1 text-slate-600">
                    “{mismatch.provided}” may be a mismatch for “{mismatch.expected}”. Correct the source header; it is not renamed automatically.
                  </p>
                ))}
              </div>
            </div>

            <div className={`p-3 rounded-lg border text-xs ${
              pendingStagedImport.format_report.sheet_structure.is_valid
                ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}>
              <strong>File structure:</strong>{' '}
              {pendingStagedImport.format_report.sheet_structure.kind === 'csv'
                ? 'CSV header row detected.'
                : `Excel workbook has ${pendingStagedImport.format_report.sheet_structure.sheet_count} sheet(s): ${pendingStagedImport.format_report.sheet_structure.sheet_names.join(', ') || 'none'}. ${pendingStagedImport.format_report.sheet_structure.data_sheet_name ? `ERP data sheet: ${pendingStagedImport.format_report.sheet_structure.data_sheet_name}.` : ''}`}
              {pendingStagedImport.format_report.structure_issues.map((issue) => (
                <div key={issue} className="mt-1">{issue}</div>
              ))}
            </div>

            <p className="text-xs text-slate-600">
              When the ERP structure matches, record-level dates, field formats, and data types are checked next. Rows with validation errors stay in this lab and remain blocked from KPI processing.
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleAuthenticatedFileDownload(
                    `/api/imports/${encodeURIComponent(pendingStagedImport.staged_batch_id)}/original-file`,
                    pendingStagedImport.filename || 'original-upload.xlsx'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download Original File
              </button>
              <button
                type="button"
                onClick={() =>
                  handleAuthenticatedFileDownload(
                    '/api/import/template',
                    'EuroBangla_ERP_Production_Template.csv'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download ERP Template
              </button>
              {pendingStagedImport.format_report.is_erp_format_match ? (
                <button
                  type="button"
                  onClick={handleProcessStagedImport}
                  disabled={isProcessingStagedImport || !onProcessStagedImport}
                  className="ml-auto eb-btn-primary"
                >
                  {isProcessingStagedImport ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  {isProcessingStagedImport ? 'Validating Records…' : 'Run Record Validation'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigateTab('import')}
                  className="ml-auto eb-btn-primary"
                >
                  <UploadCloud className="w-4 h-4" /> Correct File and Upload Again
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* SECTION 2: Production Workflow Indicator */}
      <div className="eb-section-card px-4 py-5 overflow-x-auto">
        <div className="min-w-[780px] flex items-start justify-between gap-1">
          {workflowStages.map((stage, index) => {
            const IconComponent = stage.icon;
            const isActive = stage.status === 'active';
            const isCompleted = stage.status === 'completed';

            return (
              <React.Fragment key={stage.key}>
                <div
                  onClick={stage.onClick}
                  className={`flex flex-col items-center text-center flex-1 min-w-[105px] ${
                    stage.onClick ? 'cursor-pointer group' : ''
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-all border ${
                      isActive
                        ? 'bg-blue-600 text-white border-blue-600 ring-4 ring-blue-100 shadow-sm'
                        : isCompleted
                        ? 'bg-emerald-500 text-white border-emerald-500 shadow-2xs'
                        : 'bg-[#eef4ff] text-blue-600 border-blue-200'
                    }`}
                  >
                    {isCompleted && stage.key !== 'erp_export' ? (
                      <Check className="w-5 h-5 stroke-[2.5]" />
                    ) : (
                      <IconComponent className="w-5 h-5" />
                    )}
                  </div>
                  <span
                    className={`mt-2 text-xs font-semibold leading-tight ${
                      isActive
                        ? 'text-blue-700 font-bold'
                        : isCompleted
                        ? 'text-slate-800'
                        : 'text-slate-500'
                    }`}
                  >
                    {stage.label}
                  </span>
                  {stage.sublabel && (
                    <span className="text-[11px] text-slate-500 leading-tight mt-0.5">
                      {stage.sublabel}
                    </span>
                  )}
                </div>

                {index < workflowStages.length - 1 && (
                  <div className="flex items-center pt-4 px-1 shrink-0">
                    <div
                      className={`w-6 sm:w-8 border-t-2 border-dashed ${
                        isCompleted ? 'border-emerald-400' : 'border-blue-300'
                      }`}
                    />
                    <ArrowRight
                      className={`w-4 h-4 -ml-1 ${
                        isCompleted ? 'text-emerald-500' : 'text-blue-500'
                      }`}
                    />
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* SECTION 3: Selected Batch Information */}
      <div className="eb-section-card">
        <div className="eb-section-header flex-col sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-sky-300 shrink-0" />
            <h2 className="eb-section-title">Selected Batch Information</h2>
          </div>
          {onSelectBatchId && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-300">Inspect Batch:</span>
              <select
                value={selectedBatchId || ''}
                onChange={(e) => {
                  setRevalidationSummary(null);
                  onSelectBatchId(e.target.value || null);
                }}
                className="eb-input font-mono font-semibold max-w-xs"
                aria-label="Select batch to inspect in Validation Lab"
              >
                <option value="">All Active Records ({records.length} rows)</option>
                {selectableBatches.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="p-4 space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Batch ID</span>
              <span className="font-mono font-bold text-slate-900 truncate block" title={activeBatchId || ''}>
                {activeBatchId || (availableActiveBatchIds.length > 1 ? 'Multi-Batch' : 'N/A')}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[11px] text-slate-500 block">File Name</span>
              <span
                className="font-semibold text-slate-900 truncate block"
                title={activeBatchMeta?.original_filename || activeBatchMeta?.filename || 'Active Dataset'}
              >
                {activeBatchMeta?.original_filename ||
                  activeBatchMeta?.filename ||
                  'Active Production Dataset'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Upload Date</span>
              <span className="font-mono text-slate-800 tabular-nums truncate block">
                {activeBatchMeta ? formatFactoryDateTime(activeBatchMeta.upload_date) : 'Live Session'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Uploaded By</span>
              <span className="text-slate-900 font-medium truncate block">
                {activeBatchMeta?.uploaded_by || currentUser?.name || 'Production Manager'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 font-medium">Total Records</span>
              <span className="font-mono font-bold text-slate-900 text-sm tabular-nums">
                {totalRecordsCount.toLocaleString()}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-2">
              <span className="text-[11px] text-emerald-700 font-medium">Valid Records</span>
              <span className="font-mono font-bold text-emerald-800 text-sm tabular-nums">
                {validRecordsCount.toLocaleString()}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-rose-50/70 border border-rose-200 flex items-center justify-between gap-2">
              <span className="text-[11px] text-rose-700 font-medium">Invalid Records</span>
              <span className="font-mono font-bold text-rose-800 text-sm tabular-nums">
                {quarantinedRecordsCount.toLocaleString()}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-2">
              <span className="text-[11px] text-emerald-700 font-medium">Valid Percentage</span>
              <span className="font-mono font-bold text-emerald-800 text-sm tabular-nums">
                {totalRecordsCount > 0 ? `${dataHealthPercentage}%` : 'N/A'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-rose-50/70 border border-rose-200 flex items-center justify-between gap-2">
              <span className="text-[11px] text-rose-700 font-medium">Error Percentage</span>
              <span className="font-mono font-bold text-rose-800 text-sm tabular-nums">
                {totalRecordsCount > 0 ? `${errorPercentage}%` : 'N/A'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200 flex items-center justify-between gap-2">
              <span className="text-[11px] text-amber-800 font-medium">Total Errors</span>
              <span className="font-mono font-bold text-amber-900 text-sm tabular-nums">
                {totalErrorsCount.toLocaleString()}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 font-medium">Batch Status</span>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold border ${computedBatchStatus.badgeClass}`}
              >
                {computedBatchStatus.label}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Validation Success Message (Shown ONLY when all records pass validation) */}
      {isBatchValidated && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 shadow-2xs space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle className="w-6 h-6" />
            </div>
            <div className="flex-1">
              <h3 className="text-base font-bold text-slate-900">
                All Records Validated Successfully!
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Zero unresolved blocking errors remain. All {validRecordsCount} active production
                record(s) pass mandatory Tier 1 and Tier 2 validation rules and are eligible for KPI
                processing.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-white border border-emerald-200/80">
              <span className="text-slate-500 block">Valid Records</span>
              <span className="font-mono font-bold text-emerald-700 text-sm tabular-nums">
                {validRecordsCount}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-white border border-emerald-200/80">
              <span className="text-slate-500 block">Blocking Errors</span>
              <span className="font-mono font-bold text-slate-900 text-sm tabular-nums">0</span>
            </div>
            <div className="p-2.5 rounded-lg bg-white border border-emerald-200/80">
              <span className="text-slate-500 block">Warnings</span>
              <span className="font-mono font-bold text-slate-900 text-sm tabular-nums">
                {warningErrors.length}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-white border border-emerald-200/80">
              <span className="text-slate-500 block">Soft-Deleted</span>
              <span className="font-mono font-bold text-slate-900 text-sm tabular-nums">
                {deletedRowsCount}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-white border border-emerald-200/80">
              <span className="text-slate-500 block">Batch Status</span>
              <span className="font-bold text-emerald-700 text-sm block">
                {computedBatchStatus.label}
              </span>
            </div>
          </div>

          {revalidationSummary && (
            <div className="p-2.5 rounded-lg bg-white border border-emerald-200/80 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-bold text-slate-900">Latest Revalidation Delta:</span>{' '}
                Resolved{' '}
                <strong className="font-mono text-emerald-700">
                  {revalidationSummary.resolved_errors}
                </strong>{' '}
                · Remaining{' '}
                <strong className="font-mono text-slate-900">
                  {revalidationSummary.remaining_errors}
                </strong>{' '}
                · Newly Detected{' '}
                <strong className="font-mono">{revalidationSummary.newly_detected_errors}</strong>
              </div>
              <span className="font-mono text-[11px] text-emerald-700 font-semibold">
                Eligible for KPI Processing
              </span>
            </div>
          )}
        </div>
      )}

      {!canEditRecords && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2.5">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            Signed in as <strong>{currentUser?.roleTitle}</strong>. Record correction, deletion,
            and revalidation actions are unavailable for this account.
          </span>
        </div>
      )}

      {/* 3. Dataset Health Score (Single Authoritative Display — Not Repeated Elsewhere) */}
      <div className="eb-section-card p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900">Dataset Health Score</h2>
            <p className="text-xs text-slate-500">
              Share of active production records passing all structural, type, and physical
              mass-balance checks.
            </p>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right">
              <div
                className={`text-2xl font-extrabold font-mono tabular-nums ${
                  totalRecordsCount === 0
                    ? 'text-slate-500'
                    : dataHealthPercentage === 100
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {totalRecordsCount > 0 ? `${dataHealthPercentage}%` : 'N/A'}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {validRecordsCount} Validated · {quarantinedRecordsCount} Quarantined
              </div>
            </div>
          </div>
        </div>

        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden mt-3.5">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              dataHealthPercentage === 100 && totalRecordsCount > 0
                ? 'bg-emerald-600'
                : 'bg-amber-500'
            }`}
            style={{ width: `${dataHealthPercentage}%` }}
          />
        </div>
      </div>

      {/* 4. Validation Summary (8 Metrics with Count & Short Description) */}
      <div className="eb-section-card p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Validation Summary</h2>
            <p className="text-xs text-slate-500">
              Breakdown of active Tier 1 and Tier 2 validation checks across the selected batch. Click
              any metric to filter the Quarantine Error Log.
            </p>
          </div>
          {selectedCategory !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer self-start sm:self-center"
            >
              Show All Categories
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          {(
            [
              {
                code: 'MISSING_FIELD',
                label: 'Missing Fields',
                desc: 'Required ERP cells left empty or null',
                tone: 'slate'
              },
              {
                code: 'NEGATIVE_QTY',
                label: 'Negative Quantities',
                desc: 'Output, input, or downtime below zero',
                tone: 'rose'
              },
              {
                code: 'INVALID_TARGET',
                label: 'Invalid Targets',
                desc: 'Target quantity must be greater than 0 kg',
                tone: 'slate'
              },
              {
                code: 'DUPLICATE_RECORD',
                label: 'Duplicate Records',
                desc: 'Repeated date, machine, shift & stage key',
                tone: 'slate'
              },
              {
                code: 'INCONSISTENT_WASTAGE',
                label: 'Negative Wastage',
                desc: 'Recorded output exceeds raw material input',
                tone: 'amber'
              },
              {
                code: 'INVALID_DATE',
                label: 'Invalid Dates',
                desc: 'Production date fails YYYY-MM-DD format',
                tone: 'slate'
              },
              {
                code: 'INVALID_TYPE',
                label: 'Invalid Data Types',
                desc: 'Non-numeric value inside a numeric field',
                tone: 'slate'
              },
              {
                code: 'INVALID_CATEGORY',
                label: 'Invalid Categories',
                desc: 'Unrecognized stage, shift, or yarn count spec',
                tone: 'amber'
              },
              {
                code: 'OUT_OF_RANGE',
                label: 'Out of Range',
                desc: 'Downtime > 480 mins or extreme achievement',
                tone: 'amber'
              }
            ] as const
          ).map((card) => {
            const isSelected = selectedCategory === card.code;
            const count = codeCounts[card.code] || 0;
            const valueColor =
              card.tone === 'rose' && count > 0
                ? 'text-rose-700'
                : card.tone === 'amber' && count > 0
                ? 'text-amber-700'
                : 'text-slate-900';
            return (
              <button
                key={card.code}
                type="button"
                onClick={() =>
                  setSelectedCategory((prev) => (prev === card.code ? 'all' : card.code))
                }
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600'
                    : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-semibold text-slate-700">{card.label}</div>
                <div className={`text-xl font-bold font-mono mt-1 tabular-nums ${valueColor}`}>
                  {count}
                </div>
                <div className="text-[11px] text-slate-500 mt-1 leading-snug">{card.desc}</div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
              selectedCategory === 'all'
                ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600'
                : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
            }`}
          >
            <div className="text-xs font-semibold text-slate-700">Total Errors</div>
            <div
              className={`text-xl font-bold font-mono mt-1 tabular-nums ${
                scopedErrors.length > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {scopedErrors.length}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 leading-snug">
              Across {quarantinedRecordsCount} quarantined record(s)
            </div>
          </button>
        </div>
      </div>

      {/* 5. Quarantine Error Log */}
      <div className="eb-section-card">
        <div className="eb-section-header flex-col sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />
            <h2 className="eb-section-title">
              Quarantine Error Log ({filteredErrors.length} error(s) across {quarantinedRecordsCount}{' '}
              quarantined record(s))
            </h2>
          </div>
          <span className="text-[11px] text-slate-300">
            Invalid records remain excluded from KPI calculations until corrected or soft-deleted
            &amp; revalidated.
          </span>
        </div>

        {/* Integrated Search & Filter Toolbar */}
        {scopedErrors.length > 0 && (
          <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3 text-xs">
            <div className="relative w-full xl:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search Order ID, Machine ID, Row, Value..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="eb-input w-full pl-8 pr-3"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap justify-start xl:justify-end">
              <div className="flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={selectedSeverity}
                  onChange={(e) => setSelectedSeverity(e.target.value)}
                  className="eb-input"
                  aria-label="Filter by severity"
                >
                  <option value="all">All Severities ({scopedErrors.length})</option>
                  <option value="critical">Blocking Error ({criticalErrors.length})</option>
                  <option value="warning">Warning ({warningErrors.length})</option>
                </select>
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="eb-input"
                aria-label="Filter by error category"
              >
                <option value="all">All Error Categories</option>
                <option value="MISSING_FIELD">Missing Fields</option>
                <option value="NEGATIVE_QTY">Negative Quantities</option>
                <option value="INVALID_TARGET">Invalid Targets</option>
                <option value="DUPLICATE_RECORD">Duplicate Records</option>
                <option value="INCONSISTENT_WASTAGE">Negative Wastage</option>
                <option value="INVALID_DATE">Invalid Dates</option>
                <option value="INVALID_TYPE">Invalid Data Types</option>
                <option value="INVALID_CATEGORY">Invalid Categories</option>
                <option value="OUT_OF_RANGE">Out of Range Values</option>
              </select>

              <MultiSelectStageFilter
                stages={filterStageOptions}
                selectedStages={selectedStages}
                onChange={handleStageFilterChange}
                stageCounts={stageErrorCounts}
                label="Production Stages"
                compact
              />

              <select
                value={selectedShift}
                onChange={(e) => setSelectedShift(e.target.value)}
                className="eb-input"
                aria-label="Filter by shift"
              >
                <option value="all">All Shifts</option>
                {filterShiftOptions.map((sh) => (
                  <option key={sh} value={sh}>
                    {formatShiftLabel(sh)}
                  </option>
                ))}
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Clear Filters</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleDownloadQuarantineErrorsCSV}
                className="eb-btn-secondary py-1.5"
                title="Download Quarantine Error Log (.csv)"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span>Error Log CSV</span>
              </button>
            </div>
          </div>
        )}

        {!isBatchValidated && revalidationSummary && (
          <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs flex flex-wrap items-center justify-between gap-2 text-amber-900">
            <div>
              <span className="font-bold">Latest Revalidation Delta:</span> Resolved{' '}
              <strong className="font-mono text-emerald-700">
                {revalidationSummary.resolved_errors}
              </strong>{' '}
              · Remaining{' '}
              <strong className="font-mono text-rose-700">
                {revalidationSummary.remaining_errors}
              </strong>{' '}
              · Newly Detected{' '}
              <strong className="font-mono">{revalidationSummary.newly_detected_errors}</strong>
            </div>
            <span className="font-mono text-[11px] font-semibold">
              Blocked Pending Remediation
            </span>
          </div>
        )}

        {totalRecordsCount === 0 && scopedErrors.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 space-y-3">
            <Database className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-bold text-slate-800">No Active Records in Selected Scope</div>
            <p className="max-w-md mx-auto">
              All records in this batch were either soft-deleted or no ERP production batch has been
              imported yet.
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab('import')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Go to Data Import</span>
            </button>
          </div>
        ) : scopedErrors.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle className="w-6 h-6" />
            </div>
            <div className="text-sm font-bold text-slate-900">
              No Validation Errors Detected in Quarantine
            </div>
            <p className="text-xs text-slate-600 max-w-lg mx-auto">
              All {validRecordsCount} active production record(s) are validated and cleared for KPI
              calculations and clean export below.
            </p>
          </div>
        ) : filteredErrors.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 space-y-2.5">
            <Search className="w-7 h-7 text-slate-300 mx-auto" />
            <div className="font-semibold text-slate-700">No Matching Quarantined Errors</div>
            <p>
              Adjust or clear your filters to view the {scopedErrors.length} remaining validation
              error(s).
            </p>
            <button
              type="button"
              onClick={handleClearFilters}
              className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg cursor-pointer"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="eb-table-head">
                  <tr>
                    <th className="py-2.5 px-3 whitespace-nowrap">Row ID</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Production Order ID</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Production Date</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Stage</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Machine ID</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Shift</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Error Category</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Field</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Observed Value</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Severity</th>
                    <th className="py-2.5 px-3 min-w-[200px]">Suggested Correction</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap min-w-[270px]">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedErrors.map((err, idx) => {
                    const rec = findRecordForError(err);
                    const isCritical = err.severity === 'critical';
                    const origVal = resolveRawFieldValue(rec, err.field, err);
                    const suggestion = getSuggestedCorrectionText(err, rec);
                    const issueKey = `${err.record_id || err.row_index}-${err.field}-${err.code}`;
                    const isResolvingThis = resolvingIssueKey === issueKey;

                    return (
                      <tr
                        key={`${issueKey}-${idx}`}
                        onClick={() => handleOpenEditModal(err.row_index, rec?.id || err.record_id, err)}
                        className="hover:bg-blue-50/40 transition-colors cursor-pointer"
                        title={`Click to inspect and correct only ${rec?.id || `Row #${err.row_index}`}`}
                      >
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          <div>{rec?.id || err.record_id || `REC-${err.row_index}`}</div>
                          <div className="text-[10px] text-slate-500">Excel row #{err.row_number ?? err.row_index + 2}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap">
                          {rec?.raw_record?.production_order_id || rec?.production_order_id || err.production_order_id || '(missing)'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap tabular-nums">
                          {rec?.raw_record?.log_date || rec?.log_date || err.log_date || '(missing)'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {rec?.raw_record?.stage_name || rec?.stage_name || err.stage_name || '(missing)'}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {rec?.raw_record?.machine_id || rec?.machine_id || err.machine_id || '(missing)'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {(() => {
                            const rawShift = rec?.raw_record?.shift_name || rec?.shift_name || err.shift_name;
                            return rawShift ? formatShiftLabel(rawShift) : '(missing)';
                          })()}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            {CATEGORY_LABELS[err.code] || err.code}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {err.rule_name || err.code}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">{err.code}</div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px]">
                            {err.field}
                          </code>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-mono text-[11px] font-semibold">
                            {origVal}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${
                              isCritical
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {isCritical ? 'Blocking Error' : 'Warning'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          <div className="font-medium text-[11px] text-slate-800">{suggestion}</div>
                          <div className="text-[10px] text-slate-500 leading-snug mt-0.5">
                            {err.message}
                          </div>
                        </td>
                        <td
                          className="py-2.5 px-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={!canEditRecords}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenQuickFixModal(err);
                              }}
                              className="px-2 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                              title={`Inspect & Fix Row #${err.row_index}`}
                            >
                              <Sparkles className="w-3 h-3 text-blue-600" />
                              <span>Fix</span>
                            </button>

                            <button
                              type="button"
                              disabled={!canEditRecords}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenEditModal(err.row_index, rec?.id || err.record_id, err);
                              }}
                              className="px-2 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                              title={`Edit Row #${err.row_index}`}
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>

                            {onResolveValidationIssue && (
                              <button
                                type="button"
                                disabled={!canEditRecords || isResolvingThis}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleResolveIssue(err);
                                }}
                                className="px-2 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition-colors inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                                title={
                                  isCritical
                                    ? 'Verify & resolve only after field passes validation'
                                    : 'Verify & mark warning resolved'
                                }
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>{isResolvingThis ? '...' : 'Resolve'}</span>
                              </button>
                            )}

                            {onDeleteRecord && (
                              <button
                                type="button"
                                disabled={!canDeleteRecords}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeletingRowIndex(err.row_index);
                                  setDeletingRecordId(rec?.id || err.record_id || null);
                                  setDeletingBatchId(rec?.import_batch_id || err.import_batch_id || activeBatchId || null);
                                  setDeletionReason('');
                                  setDeleteFeedback(null);
                                }}
                                className="px-2 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md transition-colors inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                                title={`Soft-delete Row #${err.row_index}`}
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
              <div>
                Showing{' '}
                <strong className="font-mono text-slate-900 tabular-nums">
                  {(safePage - 1) * PAGE_SIZE + 1}
                </strong>
                –
                <strong className="font-mono text-slate-900 tabular-nums">
                  {Math.min(safePage * PAGE_SIZE, filteredErrors.length)}
                </strong>{' '}
                of{' '}
                <strong className="font-mono text-slate-900 tabular-nums">
                  {filteredErrors.length}
                </strong>{' '}
                error(s)
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 border border-slate-200 bg-white rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <span className="px-2 font-mono tabular-nums text-slate-700">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 border border-slate-200 bg-white rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </>
        )}

        {/* Integrated Batch Correction History & Soft-Deleted Audit Footer */}
        {(correctionHistoryEntries.length > 0 || batchDeletedRecords.length > 0 || batchDetailsLoading) && (
          <div className="border-t border-slate-200 bg-slate-50/70">
            <div className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <History className="w-3.5 h-3.5 text-blue-600" />
                <span className="font-semibold">Batch Correction History &amp; Lineage</span>
                <span className="font-mono text-[11px] text-slate-500">
                  ({correctionHistoryEntries.length} event(s)
                  {batchDeletedRecords.length > 0
                    ? ` · ${batchDeletedRecords.length} soft-deleted`
                    : ''}
                  {activeBatchMeta ? ` · v${activeBatchMeta.version || 1}` : ''})
                </span>
                {batchDetailsLoading && (
                  <span className="text-[11px] text-slate-400 font-mono">Syncing...</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('audit')}
                className="text-blue-600 hover:text-blue-800 font-semibold hover:underline cursor-pointer text-[11px]"
              >
                View Full Audit Tracker &rarr;
              </button>
            </div>

            {correctionHistoryEntries.length > 0 && (
              <div className="px-5 pb-3 overflow-x-auto">
                <table className="w-full text-left text-[11px] bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <thead className="eb-table-head">
                    <tr>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Timestamp</th>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Action</th>
                      <th className="py-1.5 px-2.5 min-w-[180px]">Record &amp; Value Delta</th>
                      <th className="py-1.5 px-2.5 min-w-[160px]">Justification</th>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Reviewed By</th>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {correctionHistoryEntries.slice(0, 5).map((ev) => {
                      const meta = ev.metadata || {};
                      const prevDisplay = meta.previous_values
                        ? JSON.stringify(meta.previous_values)
                        : ev.previous_value || '—';
                      const nextDisplay = meta.corrected_values
                        ? JSON.stringify(meta.corrected_values)
                        : ev.new_value || '—';
                      const reasonText = meta.audit_note || meta.deletion_reason || ev.details;
                      return (
                        <tr key={ev.id} className="hover:bg-slate-50/70">
                          <td className="py-1.5 px-2.5 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                            {formatFactoryDateTime(ev.timestamp)}
                          </td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap">
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-mono text-[10px] font-semibold">
                              {meta.correction_method || ev.action}
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5">
                            <span className="font-mono font-semibold text-slate-900">
                              {meta.record_id || ev.action}
                              {meta.row_index !== undefined ? ` (Row #${meta.row_index})` : ''}
                            </span>
                            {(ev.previous_value || ev.new_value) && (
                              <div className="text-slate-600 break-all">
                                <span className="text-rose-700">{prevDisplay}</span> &rarr;{' '}
                                <span className="text-emerald-700 font-semibold">{nextDisplay}</span>
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-700 leading-snug">{reasonText}</td>
                          <td className="py-1.5 px-2.5 text-slate-800 whitespace-nowrap">
                            {ev.userName}
                          </td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                ev.status === 'SUCCESS'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {ev.action_result || ev.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {batchDeletedRecords.length > 0 && (
              <div className="px-5 pb-3 grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                {batchDeletedRecords.map((dr) => (
                  <div
                    key={dr.id}
                    className="px-3 py-1.5 rounded border border-slate-200 bg-white flex items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-mono font-bold text-slate-800">
                        {dr.id} (Row #{dr.row_index})
                      </span>{' '}
                      · {dr.production_order_id} · Soft-Deleted:{' '}
                      <span className="text-slate-500">{dr.deletion_reason || 'Excluded'}</span>
                    </div>
                    <span className="font-mono text-slate-400 shrink-0">{dr.deleted_by}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 6. Download Options */}
      <div className="eb-section-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-slate-900">Download Options</h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
              {isBatchValidated
                ? `${validRecordsCount} Validated Records Ready`
                : `Export Locked Until ${criticalErrors.length} Blocking Error(s) Resolved`}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Clean exports include only validated non-deleted records, preserve your untouched original
            ERP upload file, and log an export audit event.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {activeBatchMeta?.original_file_preserved && (
            <button
              type="button"
              onClick={() =>
                handleAuthenticatedFileDownload(
                  `/api/imports/${encodeURIComponent(activeBatchMeta.id)}/original-file`,
                  activeBatchMeta.original_filename || activeBatchMeta.filename || 'original-upload.xlsx'
                )
              }
              className="eb-btn-secondary"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>Original File</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadCorrectedExcel}
            disabled={isExportingXlsx || !isBatchValidated}
            className="px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span>{isExportingXlsx ? 'Exporting...' : 'Download Corrected Excel (.xlsx)'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadCorrectedCSV}
            disabled={isExportingCsv || !isBatchValidated}
            className="eb-btn-secondary disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>{isExportingCsv ? 'Exporting...' : 'Download Clean CSV (.csv)'}</span>
          </button>

          <button
            type="button"
            onClick={handleReleaseAndContinueToKpi}
            disabled={!isBatchValidated || isReleasingKpi}
            className="eb-btn-primary disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>
              {isReleasingKpi
                ? 'Releasing to KPI Engine...'
                : 'Continue to KPI Calculation & Analysis'}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* SAFE DETERMINISTIC FIX MODAL (Zero Fabricated Values) */}
      {quickFixError && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="eb-modal-card max-w-lg w-full">
            <div className="eb-modal-header">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-white/10 text-sky-300 flex items-center justify-center font-bold">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Guided Remediation · Row #{quickFixError.row_index}
                  </h3>
                  <p className="text-[11px] text-blue-200 font-mono">
                    {quickFixError.field} · {CATEGORY_LABELS[quickFixError.code] || quickFixError.code}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickFixError(null)}
                className="p-1.5 rounded-xl text-blue-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close Fix modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">

            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
              <div className="font-bold">Observed Fault:</div>
              <div>{quickFixError.message}</div>
              <div className="font-mono text-[11px] pt-1">
                Observed Value:{' '}
                <strong className="text-rose-700">
                  {resolveRawFieldValue(quickFixRecord, quickFixError.field, quickFixError)}
                </strong>
              </div>
            </div>

            {quickFixFeedback && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-900 font-medium">
                {quickFixFeedback}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Correction Justification (Required for Audit Log) *
                </label>
                <input
                  type="text"
                  value={quickFixJustification}
                  onChange={(e) => setQuickFixJustification(e.target.value)}
                  placeholder="e.g., Confirmed weighbridge tare sign inversion on shift ticket #412"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              {/* 1. Unambiguous Date Standardization */}
              {quickFixError.code === 'INVALID_DATE' && (() => {
                const rawDate = resolveRawFieldValue(quickFixRecord, 'log_date', quickFixError);
                const parsed = tryUnambiguousIsoDate(rawDate);
                return parsed ? (
                  <button
                    type="button"
                    disabled={isApplyingQuickFix}
                    onClick={() =>
                      handleApplyQuickFixPatch(
                        { log_date: parsed.iso },
                        quickFixJustification || parsed.note,
                        `${rawDate} -> ${parsed.iso}`
                      )
                    }
                    className="w-full text-left p-3 border border-slate-200 rounded-lg hover:border-blue-400 hover:bg-blue-50/40 cursor-pointer flex items-center justify-between"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        Convert Unambiguous Date ({rawDate} &rarr; {parsed.iso})
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{parsed.note}</div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-blue-600 shrink-0" />
                  </button>
                ) : (
                  <div className="p-3 border border-slate-200 rounded-lg bg-slate-50 space-y-2">
                    <div className="font-semibold text-slate-800">
                      Date format &quot;{rawDate}&quot; cannot be determined automatically. Enter
                      verified YYYY-MM-DD date:
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={quickFixVerifiedValue}
                        onChange={(e) => setQuickFixVerifiedValue(e.target.value)}
                        className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                      />
                      <button
                        type="button"
                        disabled={isApplyingQuickFix || !quickFixVerifiedValue}
                        onClick={() =>
                          handleApplyQuickFixPatch(
                            { log_date: quickFixVerifiedValue },
                            quickFixJustification,
                            `${rawDate} -> ${quickFixVerifiedValue}`
                          )
                        }
                        className="px-3 py-1.5 bg-blue-600 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-40"
                      >
                        Apply Date
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* 2. Negative Quantity Sign Correction (Only when non-zero real magnitude exists) */}
              {quickFixError.code === 'NEGATIVE_QTY' && (() => {
                const targetField =
                  quickFixError.field === 'input_qty_kg'
                    ? 'input_qty_kg'
                    : quickFixError.field === 'downtime_mins'
                    ? 'downtime_mins'
                    : 'output_qty_kg';
                const rawSrc: any = quickFixRecord?.raw_record || quickFixRecord || {};
                const currentNum = Number(rawSrc[targetField] ?? quickFixError.original_value ?? 0);
                const hasNonZeroMagnitude = !Number.isNaN(currentNum) && currentNum < 0;
                return (
                  <div className="space-y-2">
                    {hasNonZeroMagnitude && (
                      <button
                        type="button"
                        disabled={isApplyingQuickFix}
                        onClick={() =>
                          handleApplyQuickFixPatch(
                            { [targetField]: Math.abs(currentNum) },
                            quickFixJustification,
                            `${targetField}: ${currentNum} -> ${Math.abs(currentNum)}`
                          )
                        }
                        className="w-full text-left p-3 border border-slate-200 rounded-lg hover:border-blue-400 hover:bg-blue-50/40 cursor-pointer flex items-center justify-between"
                      >
                        <div>
                          <div className="font-semibold text-slate-900">
                            Remove Negative Sign ({currentNum} &rarr; {Math.abs(currentNum)})
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Preserves exact measured magnitude from ERP export while fixing sign
                            inversion.
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-blue-600 shrink-0" />
                      </button>
                    )}
                    <div className="p-3 border border-slate-200 rounded-lg bg-slate-50 space-y-2">
                      <div className="font-semibold text-slate-800">
                        Or enter verified non-negative value for {targetField}:
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={quickFixVerifiedValue}
                          onChange={(e) => setQuickFixVerifiedValue(e.target.value)}
                          placeholder="Verified measurement"
                          className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                        />
                        <button
                          type="button"
                          disabled={
                            isApplyingQuickFix ||
                            quickFixVerifiedValue === '' ||
                            Number(quickFixVerifiedValue) < 0
                          }
                          onClick={() =>
                            handleApplyQuickFixPatch(
                              { [targetField]: Number(quickFixVerifiedValue) },
                              quickFixJustification,
                              `${targetField}: ${currentNum} -> ${quickFixVerifiedValue}`
                            )
                          }
                          className="px-3 py-1.5 bg-blue-600 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-40"
                        >
                          Save Value
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* 3. Mass Balance Violation (Only deterministic swap if reviewer confirms swapped columns) */}
              {quickFixError.code === 'INCONSISTENT_WASTAGE' && (() => {
                const curOut = Number(quickFixRecord?.output_qty_kg || 0);
                const curInp = Number(quickFixRecord?.input_qty_kg || 0);
                return (
                  <div className="space-y-2">
                    {curInp > 0 && curOut > curInp && (
                      <button
                        type="button"
                        disabled={isApplyingQuickFix}
                        onClick={() =>
                          handleApplyQuickFixPatch(
                            { output_qty_kg: curInp, input_qty_kg: curOut },
                            quickFixJustification,
                            `Swapped Output (${curOut}) & Input (${curInp})`
                          )
                        }
                        className="w-full text-left p-3 border border-slate-200 rounded-lg hover:border-blue-400 hover:bg-blue-50/40 cursor-pointer flex items-center justify-between"
                      >
                        <div>
                          <div className="font-semibold text-slate-900">
                            Swap Transposed Output &amp; Input Columns (Out: {curInp} kg / In:{' '}
                            {curOut} kg)
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Use only when Input and Output weights were transposed in the ERP file
                            (preserves both original measurements).
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-blue-600 shrink-0" />
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* 4. Duplicate Record Comparison & Safe Resolution */}
              {quickFixError.code === 'DUPLICATE_RECORD' && (
                <div className="space-y-2.5">
                  {duplicateConflictingRecord && (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                      <div className="font-bold text-slate-800">
                        Conflicting Original Record Found: Row #{duplicateConflictingRecord.row_index}
                      </div>
                      <div className="font-mono text-slate-600">
                        {duplicateConflictingRecord.production_order_id} ·{' '}
                        {duplicateConflictingRecord.log_date} ·{' '}
                        {duplicateConflictingRecord.machine_id} ·{' '}
                        {formatShiftLabel(duplicateConflictingRecord.shift_name)} · Out{' '}
                        {duplicateConflictingRecord.output_qty_kg} kg
                      </div>
                    </div>
                  )}
                  {onDeleteRecord && (
                    <button
                      type="button"
                      onClick={() => {
                        const rIdx = quickFixError.row_index;
                        const targetRec = findRecordForError(quickFixError);
                        setQuickFixError(null);
                        setDeletingRowIndex(rIdx);
                        setDeletingRecordId(targetRec?.id || quickFixError.record_id || null);
                        setDeletingBatchId(targetRec?.import_batch_id || quickFixError.import_batch_id || activeBatchId || null);
                        setDeletionReason(
                          quickFixJustification ||
                            `Confirmed duplicate entry conflicting with Row #${duplicateConflictingRecord?.row_index ?? 'original'}`
                        );
                        setDeleteFeedback(null);
                      }}
                      className="w-full text-left p-3 border border-rose-200 bg-rose-50/60 hover:bg-rose-100/70 rounded-lg cursor-pointer flex items-center justify-between"
                    >
                      <div>
                        <div className="font-semibold text-rose-800">
                          Soft-Delete This Duplicate Record (Row #{quickFixError.row_index})
                        </div>
                        <div className="text-[11px] text-rose-700 mt-0.5">
                          Excludes duplicate from KPIs &amp; clean exports while preserving original file.
                        </div>
                      </div>
                      <Trash2 className="w-4 h-4 text-rose-600 shrink-0" />
                    </button>
                  )}
                </div>
              )}

              {/* 5. Invalid Target / Missing Field / Invalid Type / Category / Range -> Verified Manual Input or Full Editor */}
              {(quickFixError.code === 'INVALID_TARGET' ||
                quickFixError.code === 'MISSING_FIELD' ||
                quickFixError.code === 'INVALID_TYPE' ||
                quickFixError.code === 'INVALID_CATEGORY' ||
                quickFixError.code === 'OUT_OF_RANGE') && (
                <div className="p-3 border border-slate-200 rounded-lg bg-slate-50 space-y-2">
                  <div className="font-semibold text-slate-800">
                    Enter verified value for <code className="font-mono">{quickFixError.field}</code>{' '}
                    or use Full Field Editor:
                  </div>
                  <div className="flex gap-2">
                    {quickFixError.field === 'shift_name' ? (
                      <select
                        value={quickFixVerifiedValue}
                        onChange={(e) => setQuickFixVerifiedValue(e.target.value)}
                        className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Select verified shift...</option>
                        <option value="Shift A">{formatShiftLabel('Shift A')}</option>
                        <option value="Shift B">{formatShiftLabel('Shift B')}</option>
                        <option value="Shift C">{formatShiftLabel('Shift C')}</option>
                      </select>
                    ) : quickFixError.field === 'stage_name' ? (
                      <select
                        value={quickFixVerifiedValue}
                        onChange={(e) => setQuickFixVerifiedValue(e.target.value)}
                        className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Select verified stage...</option>
                        {SPINNING_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={
                          ['output_qty_kg', 'target_qty_kg', 'input_qty_kg', 'downtime_mins'].includes(
                            quickFixError.field
                          )
                            ? 'number'
                            : quickFixError.field === 'log_date'
                            ? 'date'
                            : 'text'
                        }
                        step="0.01"
                        value={quickFixVerifiedValue}
                        onChange={(e) => setQuickFixVerifiedValue(e.target.value)}
                        placeholder={`Verified ${quickFixError.field}`}
                        className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                      />
                    )}
                    <button
                      type="button"
                      disabled={isApplyingQuickFix || !quickFixVerifiedValue.trim()}
                      onClick={() => {
                        const isNumeric = [
                          'output_qty_kg',
                          'target_qty_kg',
                          'input_qty_kg',
                          'downtime_mins'
                        ].includes(quickFixError.field);
                        const val = isNumeric
                          ? Number(quickFixVerifiedValue)
                          : quickFixVerifiedValue.trim();
                        handleApplyQuickFixPatch(
                          { [quickFixError.field]: val },
                          quickFixJustification,
                          `${quickFixError.field} -> ${val}`
                        );
                      }}
                      className="px-3 py-1.5 bg-blue-600 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-40"
                    >
                      Save Fix
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  const errToFocus = quickFixError;
                  const rIdx = quickFixError.row_index;
                  const targetRec = findRecordForError(quickFixError);
                  setQuickFixError(null);
                  handleOpenEditModal(rIdx, targetRec?.id || errToFocus.record_id, errToFocus);
                }}
                className="w-full py-2.5 text-xs text-center font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                Open Manual Full Field Editor &rarr;
              </button>
            </div>
            </div>
          </div>
        </div>
      )}

      {/* SINGLE-RECORD CORRECTION & REVALIDATION MODAL */}
      {editingRowIndex !== null && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-end sm:p-4 overflow-y-auto">
          <div className="eb-modal-card max-w-xl w-full max-h-[95vh] flex flex-col">
            <div className="eb-modal-header">
              <div>
                <h3 className="text-base font-bold text-white">
                  Correct Single Record · {currentEditingRecord?.id || `REC-${editingRowIndex}`} (Row #
                  {editingRowIndex})
                </h3>
                <p className="text-xs text-blue-200 mt-0.5">
                  Editing and revalidating only this record. All other unresolved records remain untouched.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingRowIndex(null);
                  setEditingRecordId(null);
                  setEditingBatchId(null);
                  setEditingFocusedError(null);
                }}
                className="p-1.5 rounded-xl text-blue-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close editor"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {currentEditingErrors.length > 0 && (
              <div className="px-6 py-3 bg-rose-50 border-b border-rose-200 space-y-1.5">
                <div className="text-xs font-bold text-rose-900 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-rose-600" />
                    <span>
                      Unresolved Errors on {currentEditingRecord?.id || `Row #${editingRowIndex}`} (
                      {currentEditingErrors.length}):
                    </span>
                  </div>
                </div>
                <ul className="text-xs text-rose-800 space-y-1">
                  {currentEditingErrors.map((err, i) => {
                    const isFocused =
                      editingFocusedError &&
                      editingFocusedError.field === err.field &&
                      editingFocusedError.code === err.code;
                    return (
                      <li
                        key={i}
                        className={`px-2 py-1 rounded ${
                          isFocused ? 'bg-rose-100/90 border border-rose-300 font-semibold' : ''
                        }`}
                      >
                        <code className="font-mono font-bold">{err.field}</code> ({err.code}):{' '}
                        {err.message}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {modalFeedback?.error && (
              <div className="mx-6 mt-4 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-900 font-medium flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{modalFeedback.error}</span>
              </div>
            )}

            {modalFeedback?.warning && (
              <div className="mx-6 mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 font-medium flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{modalFeedback.warning}</span>
              </div>
            )}

            <form onSubmit={handleSubmitEdit} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Production Order ID
                    <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                      (Orig: {String(editInitialData.production_order_id || '(empty)')})
                    </span>
                  </label>
                  <input
                    type="text"
                    value={String(editFormData.production_order_id ?? '')}
                    onChange={(e) =>
                      setEditFormData({ ...editFormData, production_order_id: e.target.value })
                    }
                    className={`w-full px-3 py-1.5 border rounded-lg font-mono ${
                      hasFieldError('production_order_id')
                        ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-400'
                        : 'border-slate-300'
                    }`}
                  />
                  {hasFieldError('production_order_id') && (
                    <span className="text-[10px] text-rose-700 font-medium mt-0.5 block">
                      {hasFieldError('production_order_id')?.message}
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Log Date (YYYY-MM-DD)
                    <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                      (Orig: {String(editInitialData.log_date || '(empty)')})
                    </span>
                  </label>
                  <input
                    type="text"
                    placeholder="YYYY-MM-DD"
                    value={String(editFormData.log_date ?? '')}
                    onChange={(e) =>
                      setEditFormData({ ...editFormData, log_date: e.target.value })
                    }
                    className={`w-full px-3 py-1.5 border rounded-lg font-mono ${
                      hasFieldError('log_date')
                        ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-400'
                        : 'border-slate-300'
                    }`}
                  />
                  {hasFieldError('log_date') && (
                    <span className="text-[10px] text-rose-700 font-medium mt-0.5 block">
                      {hasFieldError('log_date')?.message}
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Spinning Stage
                    <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                      (Orig: {String(editInitialData.stage_name || '(empty)')})
                    </span>
                  </label>
                  <select
                    value={String(editFormData.stage_name ?? '')}
                    onChange={(e) =>
                      setEditFormData({ ...editFormData, stage_name: e.target.value as any })
                    }
                    className={`w-full px-3 py-1.5 border rounded-lg font-medium text-slate-800 ${
                      hasFieldError('stage_name')
                        ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-400'
                        : 'border-slate-300'
                    }`}
                  >
                    <option value="">-- Select Stage --</option>
                    {SPINNING_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  {hasFieldError('stage_name') && (
                    <span className="text-[10px] text-rose-700 font-medium mt-0.5 block">
                      {hasFieldError('stage_name')?.message}
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Machine ID
                    <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                      (Orig: {String(editInitialData.machine_id || '(empty)')})
                    </span>
                  </label>
                  <input
                    type="text"
                    value={String(editFormData.machine_id ?? '')}
                    onChange={(e) =>
                      setEditFormData({ ...editFormData, machine_id: e.target.value })
                    }
                    className={`w-full px-3 py-1.5 border rounded-lg font-mono font-medium ${
                      hasFieldError('machine_id')
                        ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-400'
                        : 'border-slate-300'
                    }`}
                  />
                  {hasFieldError('machine_id') && (
                    <span className="text-[10px] text-rose-700 font-medium mt-0.5 block">
                      {hasFieldError('machine_id')?.message}
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Shift Name
                    <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                      (Orig: {editInitialData.shift_name ? formatShiftLabel(String(editInitialData.shift_name)) : '(empty)'})
                    </span>
                  </label>
                  <select
                    value={String(editFormData.shift_name ?? '')}
                    onChange={(e) =>
                      setEditFormData({ ...editFormData, shift_name: e.target.value as any })
                    }
                    className={`w-full px-3 py-1.5 border rounded-lg font-medium text-slate-800 ${
                      hasFieldError('shift_name')
                        ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-400'
                        : 'border-slate-300'
                    }`}
                  >
                    <option value="">-- Select Shift --</option>
                    <option value="Shift A">{formatShiftLabel('Shift A')}</option>
                    <option value="Shift B">{formatShiftLabel('Shift B')}</option>
                    <option value="Shift C">{formatShiftLabel('Shift C')}</option>
                  </select>
                  {hasFieldError('shift_name') && (
                    <span className="text-[10px] text-rose-700 font-medium mt-0.5 block">
                      {hasFieldError('shift_name')?.message}
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Target Output Qty (kg)
                    <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                      (Orig: {String(editInitialData.target_qty_kg || '(empty)')})
                    </span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={String(editFormData.target_qty_kg ?? '')}
                    onChange={(e) =>
                      setEditFormData({
                        ...editFormData,
                        target_qty_kg: e.target.value
                      })
                    }
                    className={`w-full px-3 py-1.5 border rounded-lg font-mono font-bold ${
                      hasFieldError('target_qty_kg')
                        ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-500'
                        : 'border-slate-300'
                    }`}
                  />
                  {hasFieldError('target_qty_kg') && (
                    <span className="text-[10px] text-rose-700 font-medium mt-0.5 block">
                      {hasFieldError('target_qty_kg')?.message}
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Actual Output Qty (kg)
                    <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                      (Orig: {String(editInitialData.output_qty_kg || '(empty)')})
                    </span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={String(editFormData.output_qty_kg ?? '')}
                    onChange={(e) =>
                      setEditFormData({
                        ...editFormData,
                        output_qty_kg: e.target.value
                      })
                    }
                    className={`w-full px-3 py-1.5 border rounded-lg font-mono font-bold ${
                      hasFieldError('output_qty_kg')
                        ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-500'
                        : 'border-slate-300'
                    }`}
                  />
                  {hasFieldError('output_qty_kg') && (
                    <span className="text-[10px] text-rose-700 font-medium mt-0.5 block">
                      {hasFieldError('output_qty_kg')?.message}
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Input Material Qty (kg)
                    <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                      (Orig: {String(editInitialData.input_qty_kg || '(empty)')})
                    </span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={String(editFormData.input_qty_kg ?? '')}
                    onChange={(e) =>
                      setEditFormData({
                        ...editFormData,
                        input_qty_kg: e.target.value
                      })
                    }
                    className={`w-full px-3 py-1.5 border rounded-lg font-mono font-bold ${
                      hasFieldError('input_qty_kg')
                        ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-500'
                        : 'border-slate-300'
                    }`}
                  />
                  {hasFieldError('input_qty_kg') && (
                    <span className="text-[10px] text-rose-700 font-medium mt-0.5 block">
                      {hasFieldError('input_qty_kg')?.message}
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Downtime (mins)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={String(editFormData.downtime_mins ?? '')}
                    onChange={(e) =>
                      setEditFormData({
                        ...editFormData,
                        downtime_mins: e.target.value
                      })
                    }
                    className={`w-full px-3 py-1.5 border rounded-lg font-mono ${
                      hasFieldError('downtime_mins')
                        ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-500'
                        : 'border-slate-300'
                    }`}
                  />
                  {hasFieldError('downtime_mins') && (
                    <span className="text-[10px] text-rose-700 font-medium mt-0.5 block">
                      {hasFieldError('downtime_mins')?.message}
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Batch Number</label>
                  <input
                    type="text"
                    value={String(editFormData.batch_no ?? '')}
                    onChange={(e) =>
                      setEditFormData({ ...editFormData, batch_no: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Operator Name</label>
                  <input
                    type="text"
                    value={String(editFormData.operator_name ?? '')}
                    onChange={(e) =>
                      setEditFormData({ ...editFormData, operator_name: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Yarn Count</label>
                  <input
                    type="text"
                    value={String(editFormData.yarn_count ?? '')}
                    onChange={(e) =>
                      setEditFormData({ ...editFormData, yarn_count: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <label className="font-semibold text-slate-700 block text-xs mb-1">
                  Correction Justification / Audit Reason *
                </label>
                <input
                  type="text"
                  required
                  value={editAuditNote}
                  onChange={(e) => setEditAuditNote(e.target.value)}
                  placeholder="Enter verified physical log reference or correction justification..."
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Previous values, updated values, timestamp, user ({currentUser?.name || 'Production Manager'}
                  ), and validation outcome are permanently recorded in Audit Tracker.
                </span>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setEditingRowIndex(null);
                    setEditingRecordId(null);
                    setEditingBatchId(null);
                    setEditingFocusedError(null);
                  }}
                  className="eb-btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingEdit}
                  className="eb-btn-primary"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSubmittingEdit ? 'Saving & Revalidating...' : 'Save & Revalidate Record'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SOFT DELETE CONFIRMATION MODAL (With Mandatory Reason) */}
      {deletingRowIndex !== null && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmSoftDelete}
            className="eb-modal-card max-w-md w-full"
          >
            <div className="eb-modal-header">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0" />
                <h3 className="text-base font-bold text-white">
                  Soft-Delete Record Row #{deletingRowIndex}?
                </h3>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div className="eb-subcard text-xs space-y-1">
                <div className="font-mono font-bold text-slate-900">
                  {deletingRecord?.id || `REC-${deletingRowIndex}`} ·{' '}
                  {deletingRecord?.production_order_id || 'Unknown PO'}
                </div>
                <div className="text-slate-600">
                  {deletingRecord?.log_date} · {deletingRecord?.stage_name} ·{' '}
                  {deletingRecord?.machine_id} · {formatShiftLabel(deletingRecord?.shift_name)}
                </div>
              </div>

              <p className="text-xs text-slate-600">
                Soft-deleted records are excluded from KPI calculations and clean exports while
                preserving your original uploaded ERP file and permanent audit history.
              </p>

              {deleteFeedback && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900 font-medium">
                  {deleteFeedback}
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Required Deletion Reason *
                </label>
                <textarea
                  rows={2}
                  required
                  value={deletionReason}
                  onChange={(e) => setDeletionReason(e.target.value)}
                  placeholder="e.g., Confirmed duplicate ERP export row or unrecoverable corrupted weighbridge entry"
                  className="eb-input w-full py-2 focus:ring-rose-500 focus:border-rose-500"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setDeletingRowIndex(null);
                    setDeletingRecordId(null);
                    setDeletingBatchId(null);
                    setDeletionReason('');
                    setDeleteFeedback(null);
                  }}
                  className="eb-btn-secondary"
                >
                  Keep Record
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDelete}
                  className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingDelete ? 'Soft-Deleting...' : 'Confirm Soft-Delete'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
