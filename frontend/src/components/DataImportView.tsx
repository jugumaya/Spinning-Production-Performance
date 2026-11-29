/**
 * ERP CSV/Excel ingestion workspace supporting multipart file staging, structural header
 * verification, Replace/Append dataset modes, template download, and batch management.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Table as TableIcon,
  Trash2,
  UploadCloud,
  X,
  XCircle
} from 'lucide-react';
import {
  ERPExportFieldSpec,
  ERPFormatReport,
  ImportBatch,
  RawProductionRecord,
  StagedImportPayload,
  UserSession
} from '../types/index.ts';
import {
  ERP_REQUIRED_FIELD_SPECS,
  EXPECTED_COLUMNS,
  OPTIONAL_COLUMNS
} from '../utils/spinningConstants.ts';
import { apiFetch, apiUrl, getAccessToken } from '../utils/api.ts';
import { DateRangeFilter, isTimestampInDateRange, useSharedDateRange } from './DateRangeFilter.tsx';
import { formatFactoryDateTime } from '../utils/dateRange.ts'; // Shared 24-hour factory timestamp formatter
import { downloadBlobFile, downloadTextFile } from '../utils/download.ts'; // Shared Blob download helper

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

interface DataImportViewProps {
  onIngestRecords: (
    filename: string,
    records: RawProductionRecord[],
    append: boolean,
    fileColumns?: string[],
    stagedBatchId?: string
  ) => Promise<any>;
  importHistory: ImportBatch[];
  activeBatchId?: string | null;
  isImportsLoading?: boolean;
  importHistoryError?: string | null;
  onRefreshData?: () => Promise<void> | void;
  onActivateDataset?: (batchId: string | null) => Promise<void> | void;
  onDeleteDataset?: (batchId: string) => Promise<void> | void;
  currentUser?: UserSession;
  onNavigateTab: (tab: string) => void;
  onSendToValidationLab?: (batchId?: string) => void;
  onStagedUpload?: (stagedUpload: StagedImportPayload) => void;
  onContinueToKpi?: (batchId?: string) => void;
}

// Client-side representation of a staged ERP upload awaiting structural confirmation or validation
interface StagedFileResult {
  stagedBatchId?: string;
  filename: string;
  fileSizeBytes: number;
  totalRows: number;
  foundColumns: string[];
  missingColumns: string[];
  previewRows: Record<string, any>[];
  records: RawProductionRecord[];
  formatReport: ERPFormatReport;
}

interface BatchDetailModalData {
  batch: ImportBatch;
  active_records_count: number;
  validation_errors: Array<{
    row_index: number;
    field: string;
    code: string;
    message: string;
    severity: string;
  }>;
  audit_events: Array<{
    id: string;
    timestamp: string;
    userName: string;
    userRole: string;
    action: string;
    details: string;
    status: string;
  }>;
}

// Converts raw byte count into a human-readable B / KB / MB label for upload metadata chips.
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Primary Data Import workspace managing ERP CSV/Excel upload, two-phase multipart staging,
 * structural column verification, optional QA sandbox operations, and batch history actions.
 */
export const DataImportView: React.FC<DataImportViewProps> = ({
  onIngestRecords,
  importHistory,
  activeBatchId,
  isImportsLoading = false,
  importHistoryError = null,
  onRefreshData,
  onActivateDataset,
  onDeleteDataset,
  currentUser,
  onNavigateTab,
  onSendToValidationLab,
  onStagedUpload,
  onContinueToKpi
}) => {
  const qaImportTestingEnabled = import.meta.env.VITE_ENABLE_QA_IMPORT_TESTS === 'true';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Upload & Staging State
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFileMeta, setSelectedFileMeta] = useState<{ name: string; size: number } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadPhase, setUploadPhase] = useState<'idle' | 'uploading' | 'staged' | 'error'>('idle');
  const [stagedData, setStagedData] = useState<StagedFileResult | null>(null);
  const [uploadFeedback, setUploadFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    title: string;
    message: string;
  } | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [appendMode, setAppendMode] = useState(false);
  const [batchDateRange, setBatchDateRange] = useSharedDateRange();

  // Structural Validation Execution State
  const [isValidating, setIsValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<{
    source: 'upload' | 'sample_run' | 'test_errors';
    batchId: string;
    filename: string;
    totalRows: number;
    validRecords: number;
    invalidRecords: number;
    validPercentage: number;
    errorPercentage: number;
    exceptionsCount: number;
    missingColumns: string[];
    totalOutputKg: number;
  } | null>(null);

  // Testing Options State
  const [activeTestAction, setActiveTestAction] = useState<'sample_run' | 'test_errors' | 'failed_upload' | null>(null);
  const [testActionFeedback, setTestActionFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    title: string;
    message: string;
  } | null>(null);

  // Backend-Synced ERP Export Specification
  const [requiredSpecs, setRequiredSpecs] = useState<ERPExportFieldSpec[]>(ERP_REQUIRED_FIELD_SPECS);
  const [optionalSpecs, setOptionalSpecs] = useState<ERPExportFieldSpec[]>(
    OPTIONAL_COLUMNS.map((col) => ({
      field: col,
      required: false,
      format: col === 'downtime_mins' ? 'Integer' : 'String',
      description: 'Optional ERP column'
    }))
  );
  const [specValidationRules, setSpecValidationRules] = useState<string[]>([]);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);

  // Batch History Table, Filters & Detail Modal State
  const [showAllBatches, setShowAllBatches] = useState(false);
  const [batchSearch, setBatchSearch] = useState('');
  const [batchStatusFilter, setBatchStatusFilter] = useState<string>('all');
  const [batchScopeFilter, setBatchScopeFilter] = useState<'all' | 'production' | 'sandbox'>('all');
  const [selectedBatchDetail, setSelectedBatchDetail] = useState<BatchDetailModalData | null>(null);
  const [isLoadingBatchDetail, setIsLoadingBatchDetail] = useState(false);
  const [isResumingStagedBatch, setIsResumingStagedBatch] = useState(false);
  const [batchDetailError, setBatchDetailError] = useState<string | null>(null);
  const [activatingBatchId, setActivatingBatchId] = useState<string | null>(null);
  const [confirmDeleteBatchId, setConfirmDeleteBatchId] = useState<string | null>(null);
  const [deletingBatchId, setDeletingBatchId] = useState<string | null>(null);
  const [batchActionError, setBatchActionError] = useState<string | null>(null);

  const canManageDatasets = currentUser?.role === 'admin' || currentUser?.role === 'production_manager';

  // Sync required/optional ERP column definitions and validation rules from backend on mount.
  useEffect(() => {
    let mounted = true;
    apiFetch('/api/import/specification')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!mounted || !data) return;
        if (Array.isArray(data.required_fields) && data.required_fields.length > 0) {
          setRequiredSpecs(data.required_fields);
        }
        if (Array.isArray(data.optional_fields) && data.optional_fields.length > 0) {
          setOptionalSpecs(data.optional_fields);
        }
        if (Array.isArray(data.validation_rules)) {
          setSpecValidationRules(data.validation_rules);
        }
      })
      .catch(() => {
        // Fallback already initialized with exact backend-required specs
      });
    return () => {
      mounted = false;
    };
  }, []);

  // File Selection & Multipart Staging: validates extension/size client-side, streams via XHR for progress UI,
  // and stores staged payload without mutating live KPIs until validated or released.
  const stageSelectedFile = async (fileObj: File) => {
    setValidationResult(null);
    setTestActionFeedback(null);
    setShowPreview(false);

    const lowerName = fileObj.name.toLowerCase();
    const isSupportedExt =
      lowerName.endsWith('.csv') || lowerName.endsWith('.xls') || lowerName.endsWith('.xlsx');

    setSelectedFileMeta({ name: fileObj.name, size: fileObj.size });

    if (!isSupportedExt) {
      setStagedData(null);
      setUploadPhase('error');
      setUploadProgress(0);
      setUploadFeedback({
        type: 'error',
        title: 'Unsupported File Format Rejected',
        message: `File "${fileObj.name}" cannot be uploaded. Only finalized ERP exports in .csv, .xls, or .xlsx format are permitted.`
      });
      return;
    }

    if (fileObj.size === 0) {
      setStagedData(null);
      setUploadPhase('error');
      setUploadProgress(0);
      setUploadFeedback({
        type: 'error',
        title: 'Empty File Rejected',
        message: `File "${fileObj.name}" is 0 bytes. Select a non-empty ERP export file.`
      });
      return;
    }

    if (fileObj.size > MAX_FILE_SIZE_BYTES) {
      setStagedData(null);
      setUploadPhase('error');
      setUploadProgress(0);
      setUploadFeedback({
        type: 'error',
        title: 'File Size Limit Exceeded (20 MB Max)',
        message: `"${fileObj.name}" is ${formatFileSize(fileObj.size)}, exceeding the 20 MB maximum upload threshold.`
      });
      return;
    }

    const buildStageFormData = () => {
      const fd = new FormData();
      fd.append('file', fileObj);
      fd.append('append', String(appendMode));
      return fd;
    };

    const executeStageXhr = (token: string | null): Promise<{ status: number; responseText: string }> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', apiUrl('/api/upload-file/stage'), true);
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        // Cap progress at 95% until the server finishes parsing the CSV/Excel workbook and responds
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            const pct = Math.min(95, Math.round((evt.loaded / evt.total) * 95));
            setUploadProgress(pct);
          }
        };
        xhr.onload = () => resolve({ status: xhr.status, responseText: xhr.responseText || '{}' });
        xhr.onerror = () => reject(new Error('Network upload error'));
        xhr.send(buildStageFormData());
      });

    setUploadPhase('uploading');
    setUploadProgress(10);
    setUploadFeedback(null);

    // Stream multipart upload via XMLHttpRequest so the UI can render real byte-level progress,
    // retrying once after silent JWT refresh if an expired access token returns HTTP 401.
    try {
      const initialToken = await getAccessToken();
      let result = await executeStageXhr(initialToken);
      if (result.status === 401 && initialToken) {
        const refreshedToken = await getAccessToken(true);
        if (refreshedToken && refreshedToken !== initialToken) {
          result = await executeStageXhr(refreshedToken);
        }
      }

      let parsedBody: any = null;
      try {
        parsedBody = JSON.parse(result.responseText);
      } catch {
        parsedBody = null;
      }

      if (result.status >= 200 && result.status < 300 && parsedBody?.staged) {
        setUploadProgress(100);
        setUploadPhase('staged');
        const formatReport = parsedBody.format_report as ERPFormatReport | undefined;
        if (!formatReport) {
          setUploadProgress(0);
          setUploadPhase('error');
          setUploadFeedback({
            type: 'error',
            title: 'ERP Format Check Unavailable',
            message: 'The server did not return its ERP structure report. Do not process this file; retry the upload or contact an administrator.'
          });
          return;
        }
        const stagedUpload: StagedImportPayload = {
          staged_batch_id: parsedBody.staged_batch_id,
          filename: parsedBody.filename || fileObj.name,
          file_size_bytes: parsedBody.file_size_bytes || fileObj.size,
          total_rows: parsedBody.total_rows || 0,
          found_columns: formatReport.found_columns || parsedBody.found_columns || [],
          preview_rows: parsedBody.preview_rows || [],
          records: parsedBody.records || [],
          format_report: formatReport,
          append: appendMode
        };
        // Persist the user's Replace vs. Keep-Active selection so Validation Lab preserves it on resume
        localStorage.setItem(
          `erp-import-mode:${parsedBody.staged_batch_id}`,
          appendMode ? 'append' : 'replace'
        );
        const missingCols: string[] = formatReport.missing_columns || [];
        setStagedData({
          stagedBatchId: parsedBody.staged_batch_id,
          filename: parsedBody.filename || fileObj.name,
          fileSizeBytes: parsedBody.file_size_bytes || fileObj.size,
          totalRows: parsedBody.total_rows || 0,
          foundColumns: stagedUpload.found_columns,
          missingColumns: missingCols,
          previewRows: parsedBody.preview_rows || [],
          records: parsedBody.records || [],
          formatReport
        });

        if (onRefreshData) {
          await onRefreshData();
        }

        // Route staged uploads straight to Validation Lab; mismatched headers stay blocked for inspection
        if (!formatReport.is_erp_format_match) {
          setUploadFeedback({
            type: 'warning',
            title: `File Staged (${parsedBody.staged_batch_id || 'Uploaded'}) - ERP Format Mismatch`,
            message: 'The original file is preserved. Validation Lab is opening to show the header and workbook structure differences.'
          });
        } else {
          setUploadFeedback({
            type: 'success',
            title: `File staged (${parsedBody.staged_batch_id || 'Ready'}). ERP format matched.`,
            message: `${parsedBody.total_rows} row(s) staged. Validation Lab is opening for record validation.`
          });
        }
        onStagedUpload?.(stagedUpload);
      } else {
        setUploadProgress(0);
        setUploadPhase('error');
        setStagedData(null);
        const detailMsg =
          typeof parsedBody?.detail === 'string'
            ? parsedBody.detail
            : parsedBody?.detail?.message;
        setUploadFeedback({
          type: 'error',
          title: 'File Staging Rejected by Server',
          message: detailMsg || `Server returned HTTP ${result.status} while staging "${fileObj.name}".`
        });
        if (onRefreshData) {
          await onRefreshData();
        }
      }
    } catch {
      setUploadProgress(0);
      setUploadPhase('error');
      setStagedData(null);
      setUploadFeedback({
        type: 'error',
        title: 'Network Upload Error',
        message: 'Could not reach the Data Ingestion backend to stage the file.'
      });
    }
  };

  // Handles manual file picker selection and resets input value so re-uploading the same file triggers change.
  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileObj = e.target.files?.[0];
    if (fileObj) {
      stageSelectedFile(fileObj);
    }
    e.target.value = '';
  };

  // Highlights the dropzone border while a dragged file hovers over it.
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  // Restores default dropzone styling when a dragged file exits the target area.
  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  // Captures the first dropped ERP export file and passes it into multipart staging.
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      stageSelectedFile(droppedFile);
    }
  };

  // Explicit Step 2: submits staged records to backend ingestion & validation and displays quarantine summary.
  const handleRunStructuralValidation = async () => {
    if (!stagedData || stagedData.records.length === 0) return;

    setIsValidating(true);
    setTestActionFeedback(null);

    try {
      const res = await onIngestRecords(
        stagedData.filename,
        stagedData.records,
        appendMode,
        stagedData.foundColumns,
        stagedData.stagedBatchId
      );

      const totalRows = res?.processedSummary?.totalRows ?? res?.batch?.total_rows ?? stagedData.totalRows;
      const validRecords = res?.processedSummary?.validRecords ?? res?.batch?.valid_rows ?? 0;
      const invalidRecords = res?.processedSummary?.invalidRecords ?? res?.batch?.invalid_rows ?? Math.max(0, totalRows - validRecords);
      const validPercentage = res?.processedSummary?.validPercentage ?? (totalRows ? Math.round((validRecords / totalRows) * 10000) / 100 : 0);
      const errorPercentage = res?.processedSummary?.errorPercentage ?? (totalRows ? Math.round((invalidRecords / totalRows) * 10000) / 100 : 0);
      const exceptionsCount = res?.processedSummary?.exceptionsCount ?? res?.batch?.exceptions_detected ?? 0;
      const missingCols: string[] = Array.isArray(res?.missing_columns) ? res.missing_columns : stagedData.missingColumns;

      setValidationResult({
        source: 'upload',
        batchId: res?.batch?.id || 'BATCH-LATEST',
        filename: res?.batch?.filename || stagedData.filename,
        totalRows,
        validRecords,
        invalidRecords,
        validPercentage,
        errorPercentage,
        exceptionsCount,
        missingColumns: missingCols,
        totalOutputKg: res?.aggregates?.total_output_kg ?? 0
      });
    } catch (err: any) {
      setUploadFeedback({
        type: 'error',
        title: 'Structural Validation Failed',
        message: err?.message || 'Unable to execute backend structural validation.'
      });
    } finally {
      setIsValidating(false);
    }
  };

  // Backend QA Sandbox Testing Options: triggers synthetic benchmark, quarantine error, or rejected-upload tests.
  const handleExecuteTestOption = async (action: 'sample_run' | 'test_errors' | 'failed_upload') => {
    setActiveTestAction(action);
    setTestActionFeedback(null);
    setUploadFeedback(null);

    try {
      const res = await apiFetch('/api/import/test-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          action,
          uploaded_by: currentUser?.name || 'Production Manager',
          uploaded_by_id: currentUser?.userId || 'USR-PM-01',
          user_role: currentUser?.role || 'production_manager'
        })
      });

      const data = await res.json().catch(() => ({}));

      if (action === 'failed_upload') {
        if (onRefreshData) {
          await onRefreshData();
        }
        setValidationResult(null);
        setStagedData(null);
        setUploadPhase('error');
        setUploadProgress(0);
        setSelectedFileMeta({ name: 'Corrupted_Spinning_Batch_Error.csv', size: 0 });
        setTestActionFeedback({
          type: 'warning',
          title: 'Failed Upload Test Verified (HTTP 400 Rejected)',
          message:
            data?.detail ||
            'Corrupted/empty payload was rejected by the FastAPI ingestion endpoint. A Failed batch and FAILED audit event were recorded.'
        });
        return;
      }

      if (!res.ok) {
        if (onRefreshData) {
          await onRefreshData();
        }
        setTestActionFeedback({
          type: 'error',
          title: 'Testing Action Rejected',
          message: data?.detail || `Backend returned HTTP ${res.status}.`
        });
        return;
      }

      if (onRefreshData) {
        await onRefreshData();
      }

      const totalRows = data?.processedSummary?.totalRows ?? data?.batch?.total_rows ?? 0;
      const validRecords = data?.processedSummary?.validRecords ?? data?.batch?.valid_rows ?? 0;
      const invalidRecords = data?.processedSummary?.invalidRecords ?? data?.batch?.invalid_rows ?? 0;
      const validPercentage = data?.processedSummary?.validPercentage ?? (totalRows ? Math.round((validRecords / totalRows) * 10000) / 100 : 0);
      const errorPercentage = data?.processedSummary?.errorPercentage ?? (totalRows ? Math.round((invalidRecords / totalRows) * 10000) / 100 : 0);
      const exceptionsCount = data?.processedSummary?.exceptionsCount ?? data?.batch?.exceptions_detected ?? 0;

      setStagedData(null);
      setUploadPhase('idle');
      setSelectedFileMeta(null);
      setUploadProgress(0);

      setValidationResult({
        source: action,
        batchId: data?.batch?.id || 'BATCH-TEST',
        filename: data?.batch?.filename || (action === 'sample_run' ? 'EuroBangla_Clean_Production_Benchmark.csv' : 'EuroBangla_Validation_Test_Sample.csv'),
        totalRows,
        validRecords,
        invalidRecords,
        validPercentage,
        errorPercentage,
        exceptionsCount,
        missingColumns: data?.missing_columns || [],
        totalOutputKg: data?.aggregates?.total_output_kg ?? 0
      });

      if (action === 'sample_run') {
        setTestActionFeedback({
          type: 'success',
          title: `Sample Run Executed (${data?.batch?.id || 'Benchmark'})`,
          message: `Loaded ${totalRows} benchmark rows through live backend validation (${validRecords} valid, ${invalidRecords} invalid, ${exceptionsCount} operational exception alerts).`
        });
      } else {
        setTestActionFeedback({
          type: 'warning',
          title: `Validation Error Test Executed (${data?.batch?.id || 'Test Errors'})`,
          message: `Processed ${totalRows} test rows: ${validRecords} valid and ${invalidRecords} quarantined with structural/mass-balance violations. Open Validation Lab to inspect & repair invalid records.`
        });
      }
    } catch (err: any) {
      setTestActionFeedback({
        type: 'error',
        title: 'Testing Action Error',
        message: err?.message || 'Unable to execute backend test action.'
      });
    } finally {
      setActiveTestAction(null);
    }
  };

  // Downloads the official blank ERP CSV header template directly from the backend.
  const handleDownloadTemplate = async () => {
    setIsDownloadingTemplate(true);
    try {
      const res = await apiFetch('/api/import/template');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const csvText = await res.text();
      // Trigger template CSV download and clean up temporary object URL via shared helper
      downloadTextFile(csvText, 'EuroBangla_ERP_Spinning_Template.csv', 'text/csv;charset=utf-8;');
    } catch (err: any) {
      setUploadFeedback({
        type: 'error',
        title: 'Template Download Failed',
        message: err?.message || 'Could not download template from backend.'
      });
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  // Opens the Batch Details inspection modal immediately with summary data, then hydrates errors and audit trail.
  const handleViewBatchDetails = async (batch: ImportBatch) => {
    setBatchDetailError(null);
    setIsLoadingBatchDetail(true);
    setSelectedBatchDetail({
      batch,
      active_records_count: batch.total_rows,
      validation_errors: [],
      audit_events: []
    });

    try {
      const res = await apiFetch(`/api/imports/${encodeURIComponent(batch.id)}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setSelectedBatchDetail(data);
    } catch (err: any) {
      setBatchDetailError(err?.message || 'Unable to fetch batch inspection details.');
    } finally {
      setIsLoadingBatchDetail(false);
    }
  };

  // Reloads a previously staged ('uploaded') batch payload from the backend and routes to Validation Lab.
  const handleResumeStagedBatch = async () => {
    if (!selectedBatchDetail) return;
    const batch = selectedBatchDetail.batch;
    setIsResumingStagedBatch(true);
    setBatchDetailError(null);
    try {
      const res = await apiFetch(`/api/imports/${encodeURIComponent(batch.id)}/staged-data`);
      const data = await res.json();
      if (!res.ok) {
        const detailMsg =
          typeof data?.detail === 'string' ? data.detail : data?.detail?.message;
        throw new Error(detailMsg || `HTTP ${res.status}`);
      }
      if (!data.format_report) {
        throw new Error('The server did not return the saved ERP structure report.');
      }
      const savedMode = localStorage.getItem(`erp-import-mode:${batch.id}`);
      const append = savedMode ? savedMode === 'append' : true;
      const stagedUpload: StagedImportPayload = {
        staged_batch_id: data.staged_batch_id,
        filename: data.filename || batch.filename,
        file_size_bytes: data.file_size_bytes || 0,
        total_rows: data.total_rows || 0,
        found_columns: data.found_columns || [],
        preview_rows: data.preview_rows || [],
        records: data.records || [],
        format_report: data.format_report,
        append
      };
      localStorage.setItem(`erp-import-mode:${batch.id}`, append ? 'append' : 'replace');
      setSelectedBatchDetail(null);
      if (onStagedUpload) {
        onStagedUpload(stagedUpload);
      } else {
        onNavigateTab('validation');
      }
    } catch (err: any) {
      setBatchDetailError(err?.message || 'Unable to resume the staged import.');
    } finally {
      setIsResumingStagedBatch(false);
    }
  };

  // Downloads the unmodified original uploaded CSV/Excel file preserved on the server for this batch.
  const handleDownloadOriginalFile = async () => {
    if (!selectedBatchDetail) return;

    try {
      const batch = selectedBatchDetail.batch;
      const res = await apiFetch(`/api/imports/${encodeURIComponent(batch.id)}/original-file`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      // Stream original stored ERP upload using shared Blob download utility
      downloadBlobFile(await res.blob(), batch.filename);
    } catch (err: any) {
      setBatchDetailError(err?.message || 'Unable to download the original file.');
    }
  };

  // Derives the 6-step ingestion-to-KPI progress stepper state from current staging/validation outcomes.
  type StageStatus = 'completed' | 'active' | 'pending' | 'attention';
  const workflowStages: Array<{
    key: string;
    label: string;
    sublabel?: string;
    status: StageStatus;
    icon: React.ComponentType<{ className?: string }>;
    onClick?: () => void;
  }> = (() => {
    const hasValidationResult = validationResult !== null;
    const hasInvalidRows =
      hasValidationResult &&
      (validationResult.invalidRecords > 0 || validationResult.missingColumns.length > 0);
    const isStaged = uploadPhase === 'staged' && stagedData !== null && !hasValidationResult;

    let s1: StageStatus = 'completed';
    let s2: StageStatus = 'active';
    let s3: StageStatus = 'pending';
    let s4: StageStatus = 'pending';
    let s5: StageStatus = 'pending';
    let s6: StageStatus = 'pending';

    if (isStaged) {
      s1 = 'completed';
      s2 = 'completed';
      s3 = 'active';
    } else if (hasValidationResult) {
      s1 = 'completed';
      s2 = 'completed';
      s3 = 'completed';
      if (hasInvalidRows) {
        s4 = 'attention';
        s5 = 'pending';
        s6 = 'pending';
      } else {
        s4 = 'completed';
        s5 = 'completed';
        s6 = 'active';
      }
    }

    return [
      {
        key: 'erp_export',
        label: 'ERP Export File',
        status: s1,
        icon: Database
      },
      {
        key: 'data_import',
        label: 'Data Import',
        status: s2,
        icon: UploadCloud
      },
      {
        key: 'structural_validation',
        label: 'Structural Validation',
        status: s3,
        icon: CheckCircle2
      },
      {
        key: 'validation_lab',
        label: 'Validation Lab',
        sublabel: '(Correct Invalid Records)',
        status: s4,
        icon: FlaskConical,
        onClick: () => onNavigateTab('validation')
      },
      {
        key: 'validated_batch',
        label: 'Validated Batch',
        status: s5,
        icon: ShieldCheck
      },
      {
        key: 'kpi_analysis',
        label: 'KPI Calculation & Analysis',
        status: s6,
        icon: BarChart3,
        onClick: () => onNavigateTab('analysis')
      }
    ];
  })();

  // Normalizes legacy and current backend batch statuses into unified UI workflow badges.
  const getNormalizedBatchStatus = (
    batch: ImportBatch
  ): 'uploaded' | 'validation_required' | 'partially_validated' | 'validated' | 'superseded' | 'failed' => {
    if (batch.status === 'failed') return 'failed';
    if (batch.status === 'uploaded') return 'uploaded';
    if (batch.status === 'superseded') return 'superseded';
    if (batch.status === 'partially_validated') return 'partially_validated';
    if (
      batch.status === 'validation_required' ||
      batch.status === 'completed_with_warnings' ||
      batch.invalid_rows > 0
    ) {
      return 'validation_required';
    }
    return 'validated';
  };

  // Applies date range, production/sandbox scope, status, and text search filters to batch history.
  const filteredBatches = importHistory.filter((batch) => {
    if (!isTimestampInDateRange(batch.upload_date, batchDateRange)) return false;
    const scope = batch.batch_scope || (batch.id.startsWith('BATCH-TEST-') ? 'sandbox' : 'production');
    if (batchScopeFilter !== 'all' && scope !== batchScopeFilter) return false;
    const norm = getNormalizedBatchStatus(batch);
    if (batchStatusFilter !== 'all' && norm !== batchStatusFilter) return false;
    if (batchSearch.trim() !== '') {
      const q = batchSearch.trim().toLowerCase();
      const match =
        batch.id.toLowerCase().includes(q) ||
        (batch.original_filename || batch.filename || '').toLowerCase().includes(q) ||
        (batch.uploaded_by || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  const hasBatchFiltersApplied =
    batchDateRange.preset !== 'all' ||
    Boolean(batchDateRange.fromDate || batchDateRange.toDate) ||
    batchScopeFilter !== 'all' ||
    batchStatusFilter !== 'all' ||
    batchSearch.trim() !== '';

  // Caps default history view to the 5 most recent batches unless expanded.
  const displayedBatches = showAllBatches ? filteredBatches : filteredBatches.slice(0, 5);

  // Maps normalized batch status into color-coded status badges for history rows and detail modal.
  const renderBatchStatusBadge = (batch: ImportBatch) => {
    const normalized = getNormalizedBatchStatus(batch);

    if (normalized === 'uploaded') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md">
          Uploaded
        </span>
      );
    }
    if (normalized === 'validated') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md">
          Validated
        </span>
      );
    }
    if (normalized === 'partially_validated') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-md">
          Partially Validated
        </span>
      );
    }
    if (normalized === 'superseded') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-md">
          Superseded
        </span>
      );
    }
    if (normalized === 'validation_required') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-md">
          Validation Required
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-0.5 rounded-md">
        Failed
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* 1. Page Header */}
      <div className="eb-page-header">
        <div>
          <h1 className="eb-page-title">
            Data Import
          </h1>
          <p className="eb-page-subtitle">
            Import finalized spinning production data exported from the ERP system.
          </p>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 self-start sm:self-center">
          <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
          <span>Read-Only ERP Export Gateway · CSV, XLS, and XLSX · Max 20 MB</span>
        </div>
      </div>

      {/* 2. Production Data Import Workflow Stepper */}
      <div className="eb-section-card px-4 py-5 overflow-x-auto">
        <div className="min-w-[780px] flex items-start justify-between gap-1">
          {workflowStages.map((stage, index) => {
            const IconComponent = stage.icon;
            const isActive = stage.status === 'active';
            const isCompleted = stage.status === 'completed';
            const isAttention = stage.status === 'attention';

            return (
              <React.Fragment key={stage.key}>
                <div
                  onClick={stage.onClick}
                  className={`flex flex-col items-center text-center flex-1 min-w-[105px] ${
                    stage.onClick ? 'cursor-pointer group' : ''
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-all border ${
                      isActive
                        ? 'bg-blue-600 text-white border-blue-600 ring-4 ring-blue-100 shadow-sm'
                        : isAttention
                        ? 'bg-amber-500 text-white border-amber-500 ring-4 ring-amber-100 shadow-sm'
                        : isCompleted
                        ? 'bg-emerald-500 text-white border-emerald-500 shadow-2xs'
                        : 'bg-[#eef4ff] text-blue-600 border-blue-200 group-hover:border-blue-400'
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
                        : isAttention
                        ? 'text-amber-700 font-bold'
                        : isCompleted
                        ? 'text-slate-800'
                        : 'text-slate-600 group-hover:text-blue-700'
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

      {/* 3. Main Two-Column Grid: ERP File Upload (Left) + Testing Options & Specification (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: ERP File Upload Card (6 cols) */}
        <div className="lg:col-span-6 eb-section-card">
          <div className="eb-section-header">
            <div className="flex items-center gap-2.5">
              <UploadCloud className="w-5 h-5 text-sky-300" />
              <h2 className="eb-section-title">ERP File Upload</h2>
            </div>
            <span className="text-[11px] font-mono font-semibold bg-white/10 border border-white/15 text-sky-100 px-2.5 py-0.5 rounded-lg">
              Production Upload
            </span>
          </div>

          <div className="p-5 space-y-4">
            <fieldset className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <legend className="px-1 text-xs font-bold text-slate-800">Dataset Activation Preference</legend>
              <div className="flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-6 text-xs">
                <label className="flex items-start gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="erpImportMode"
                    checked={!appendMode}
                    disabled={uploadPhase === 'uploading'}
                    onChange={() => setAppendMode(false)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-semibold">Store &amp; switch active view to this file</span>
                    <span className="block text-[11px] text-slate-500">
                      Preserves all previous datasets in history without overwriting or merging them.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="erpImportMode"
                    checked={appendMode}
                    disabled={uploadPhase === 'uploading'}
                    onChange={() => setAppendMode(true)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-semibold">Store &amp; keep current view active if valid</span>
                    <span className="block text-[11px] text-slate-500">
                      Creates an isolated dataset entry you can switch to anytime from the Active Dataset bar.
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>

            {/* Drag & Drop Box */}
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-xl p-6 sm:p-8 text-center transition-colors ${
                isDragging
                  ? 'border-blue-600 bg-blue-50/70'
                  : 'border-blue-300/80 bg-[#f8fbff] hover:border-blue-400'
              }`}
            >
              <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center mx-auto mb-3">
                <UploadCloud className="w-7 h-7" />
              </div>

              <div className="text-sm sm:text-base font-bold text-slate-900">
                Drag &amp; Drop your ERP export file here
              </div>
              <div className="text-xs text-slate-500 my-1.5">or</div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xls,.xlsx"
                onChange={handleFileInputChange}
                className="hidden"
                id="erp-file-upload-input"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadPhase === 'uploading' || isValidating}
                className="eb-btn-primary mt-1 px-5 py-2.5"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Choose File</span>
              </button>

              <p className="text-xs text-slate-500 mt-3.5 font-medium">
                Supported formats: CSV, XLS, XLSX <span className="mx-1.5 text-slate-300">|</span> Maximum file size: 20 MB
              </p>
            </div>

            {/* Selected File & Upload Progress Row (matches mockup layout) */}
            {selectedFileMeta && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50/80 min-w-0">
                  {uploadPhase === 'error' ? (
                    <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  ) : uploadPhase === 'uploading' ? (
                    <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  )}
                  <span className="text-xs font-semibold text-slate-800 truncate">
                    {selectedFileMeta.name}
                  </span>
                  <span className="text-xs text-slate-500 font-mono tabular-nums shrink-0 ml-auto">
                    ({formatFileSize(selectedFileMeta.size)})
                  </span>
                </div>

                <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50/80">
                  <div className="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 rounded-full ${
                        uploadPhase === 'error'
                          ? 'bg-rose-500'
                          : uploadProgress === 100
                          ? 'bg-emerald-500'
                          : 'bg-blue-600'
                      }`}
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                  <span className="text-xs font-mono font-bold text-slate-700 tabular-nums w-9 text-right">
                    {uploadProgress}%
                  </span>
                  {uploadPhase === 'error' ? (
                    <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  ) : uploadProgress === 100 ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                  )}
                </div>
              </div>
            )}

            {/* Upload / Staging Status Feedback Banner */}
            {uploadFeedback && (
              <div
                className={`p-3.5 rounded-lg border text-xs flex items-start justify-between gap-3 ${
                  uploadFeedback.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : uploadFeedback.type === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {uploadFeedback.type === 'error' ? (
                    <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  ) : uploadFeedback.type === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-bold">{uploadFeedback.title}</div>
                    <div className="mt-0.5 leading-relaxed opacity-90">{uploadFeedback.message}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setUploadFeedback(null)}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                  aria-label="Dismiss feedback"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Staged File Structural Audit & Explicit Validation Action */}
            {stagedData && (
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-700">
                    <span className="font-bold text-slate-900">Staged Dataset:</span>{' '}
                    <span className="font-mono font-semibold text-blue-700">{stagedData.totalRows} rows</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPreview((p) => !p)}
                      className="text-xs font-semibold text-blue-700 hover:text-blue-900 underline cursor-pointer"
                    >
                      {showPreview ? 'Hide Row Preview' : 'Preview First 5 Rows'}
                    </button>
                  </div>
                </div>

                {/* Required Column Presence Chips */}
                <div>
                  <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                    Required Column Header Check ({EXPECTED_COLUMNS.length - stagedData.missingColumns.length}/{EXPECTED_COLUMNS.length} matched):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {EXPECTED_COLUMNS.map((col) => {
                      const found = stagedData.formatReport.matched_columns.includes(col);
                      return (
                        <span
                          key={col}
                          className={`text-[11px] px-2 py-0.5 rounded font-mono border ${
                            found
                              ? 'bg-white text-emerald-800 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200 font-bold'
                          }`}
                        >
                          {col} {found ? '✓' : '✗'}
                        </span>
                      );
                    })}
                  </div>
                </div>

                {/* Optional 5-Row Staged Preview */}
                {showPreview && stagedData.previewRows.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                    <table className="w-full text-xs text-left">
                      <thead className="eb-table-head">
                        <tr>
                          {stagedData.foundColumns.slice(0, 8).map((col, columnIndex) => (
                            <th key={`${col}-${columnIndex}`} className="px-3 py-2 font-mono whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {stagedData.previewRows.map((row, idx) => (
                          <tr key={idx}>
                            {stagedData.foundColumns.slice(0, 8).map((col, columnIndex) => {
                              const recordField = stagedData.formatReport.canonical_columns?.[columnIndex] || col;
                              return (
                                <td key={`${col}-${columnIndex}`} className="px-2.5 py-1.5 whitespace-nowrap text-slate-700">
                                  {row[recordField] === null || row[recordField] === undefined || row[recordField] === ''
                                    ? '—'
                                    : String(row[recordField])}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Batch Ingestion Mode + Structural Validation Trigger */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={handleRunStructuralValidation}
                    disabled={isValidating}
                    className="eb-btn-primary px-4 py-2.5"
                  >
                    {isValidating ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Validating Batch...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Run Structural Validation ({stagedData.totalRows} rows)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Post-Validation Result Panel (only appears AFTER real backend structural validation) */}
            {validationResult && (
              <div
                className={`rounded-xl border p-4 space-y-3 ${
                  validationResult.invalidRecords > 0 || validationResult.missingColumns.length > 0
                    ? 'bg-amber-50/70 border-amber-200'
                    : 'bg-emerald-50/70 border-emerald-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    {validationResult.invalidRecords > 0 || validationResult.missingColumns.length > 0 ? (
                      <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        {validationResult.invalidRecords > 0 || validationResult.missingColumns.length > 0
                          ? `Validation Required — ${validationResult.invalidRecords} Record(s) Quarantined`
                          : 'Validated Batch — Ready for KPI Calculation'}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        Batch <span className="font-mono font-semibold">{validationResult.batchId}</span> ({validationResult.filename})
                        {validationResult.invalidRecords > 0 &&
                          ' · Quarantined rows are excluded from KPI totals until corrected in Validation Lab.'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setValidationResult(null)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Close validation result"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="bg-white rounded-lg border border-slate-200 p-2.5">
                    <span className="text-slate-500 block">Total Records</span>
                    <span className="font-mono font-bold text-slate-900 text-base tabular-nums">
                      {validationResult.totalRows.toLocaleString()}
                    </span>
                  </div>
                  <div className="bg-white rounded-lg border border-emerald-200 p-2.5">
                    <span className="text-slate-500 block">Valid Records</span>
                    <span className="font-mono font-bold text-emerald-700 text-base tabular-nums">
                      {validationResult.validRecords.toLocaleString()}
                    </span>
                  </div>
                  <div className="bg-white rounded-lg border border-rose-200 p-2.5">
                    <span className="text-slate-500 block">Invalid / Quarantined</span>
                    <span className="font-mono font-bold text-rose-700 text-base tabular-nums">
                      {validationResult.invalidRecords.toLocaleString()}
                    </span>
                  </div>
                  <div className="bg-white rounded-lg border border-emerald-200 p-2.5">
                    <span className="text-slate-500 block">Valid Percentage</span>
                    <span className="font-mono font-bold text-emerald-700 text-base tabular-nums">
                      {validationResult.validPercentage}%
                    </span>
                  </div>
                  <div className="bg-white rounded-lg border border-rose-200 p-2.5">
                    <span className="text-slate-500 block">Error Percentage</span>
                    <span className="font-mono font-bold text-rose-700 text-base tabular-nums">
                      {validationResult.errorPercentage}%
                    </span>
                  </div>
                  <div className="bg-white rounded-lg border border-slate-200 p-2.5">
                    <span className="text-slate-500 block">Exceptions</span>
                    <span className="font-mono font-bold text-slate-900 text-base tabular-nums">
                      {validationResult.exceptionsCount.toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {(validationResult.invalidRecords > 0 || validationResult.missingColumns.length > 0) ? (
                    <button
                      type="button"
                      onClick={() =>
                        onSendToValidationLab
                          ? onSendToValidationLab(validationResult.batchId)
                          : onNavigateTab('validation')
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg cursor-pointer transition-colors shadow-xs"
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      <span>Send Invalid Records to Validation Lab</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onContinueToKpi
                          ? onContinueToKpi(validationResult.batchId)
                          : onNavigateTab('analysis')
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg cursor-pointer transition-colors shadow-xs"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Continue to KPI Calculation &amp; Analysis</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onSendToValidationLab
                        ? onSendToValidationLab(validationResult.batchId)
                        : onNavigateTab('validation')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors"
                  >
                    <span>Inspect in Validation Lab</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Testing Options + ERP Export Specification (6 cols) */}
        <div className="lg:col-span-6 space-y-5">
          {/* Synthetic QA records are hidden unless explicitly enabled for an isolated database. */}
          {qaImportTestingEnabled && <div className="eb-section-card">
            <div className="eb-section-header">
              <div className="flex items-center gap-2.5">
                <FlaskConical className="w-5 h-5 text-amber-300" />
                <h2 className="eb-section-title">Testing Options</h2>
              </div>
              <span className="text-[11px] font-mono font-semibold bg-white/10 border border-white/15 text-sky-100 px-2.5 py-0.5 rounded-lg">
                QA Sandbox Operations
              </span>
            </div>

            <div className="p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* 1. Load Sample Run */}
                <button
                  type="button"
                  disabled={activeTestAction !== null}
                  onClick={() => handleExecuteTestOption('sample_run')}
                  className="group bg-[#f5f8fd] hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded-xl p-4 text-center transition-all cursor-pointer disabled:opacity-60 flex flex-col items-center justify-center"
                >
                  <div className="w-9 h-9 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mb-2 group-hover:scale-105 transition-transform">
                    {activeTestAction === 'sample_run' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4 fill-blue-600" />
                    )}
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-slate-900">Load Sample Run</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Test with sample data</div>
                </button>

                {/* 2. Load Test Errors */}
                <button
                  type="button"
                  disabled={activeTestAction !== null}
                  onClick={() => handleExecuteTestOption('test_errors')}
                  className="group bg-[#f5f8fd] hover:bg-amber-50/70 border border-slate-200 hover:border-amber-300 rounded-xl p-4 text-center transition-all cursor-pointer disabled:opacity-60 flex flex-col items-center justify-center"
                >
                  <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mb-2 group-hover:scale-105 transition-transform">
                    {activeTestAction === 'test_errors' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <AlertTriangle className="w-4 h-4" />
                    )}
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-slate-900">Load Test Errors</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">See validation errors</div>
                </button>

                {/* 3. Test Failed Upload */}
                <button
                  type="button"
                  disabled={activeTestAction !== null}
                  onClick={() => handleExecuteTestOption('failed_upload')}
                  className="group bg-[#f5f8fd] hover:bg-rose-50/70 border border-slate-200 hover:border-rose-300 rounded-xl p-4 text-center transition-all cursor-pointer disabled:opacity-60 flex flex-col items-center justify-center"
                >
                  <div className="w-9 h-9 rounded-full bg-blue-100 group-hover:bg-rose-100 text-blue-600 group-hover:text-rose-600 flex items-center justify-center mb-2 transition-colors">
                    {activeTestAction === 'failed_upload' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UploadCloud className="w-4 h-4" />
                    )}
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-slate-900">Test Failed Upload</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Try with invalid file</div>
                </button>
              </div>

              {testActionFeedback && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-start justify-between gap-2 ${
                    testActionFeedback.type === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : testActionFeedback.type === 'warning'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {testActionFeedback.type === 'error' ? (
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    ) : testActionFeedback.type === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span className="font-bold">{testActionFeedback.title}: </span>
                      <span>{testActionFeedback.message}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTestActionFeedback(null)}
                    className="text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                    aria-label="Dismiss test feedback"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <p className="text-[11px] text-slate-500">
                Testing operations execute live backend endpoints separately from manual ERP file uploads.
              </p>
            </div>
          </div>}

          {/* Card 2: ERP Export Specification */}
          <div className="eb-section-card">
            <div className="eb-section-header">
              <div className="flex items-center gap-2.5">
                <FileText className="w-5 h-5 text-sky-300" />
                <h2 className="eb-section-title">ERP Export Specification</h2>
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                disabled={isDownloadingTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 border border-white/20 rounded-xl text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-60"
              >
                {isDownloadingTemplate ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Download Template</span>
              </button>
            </div>

            <div className="p-4 space-y-3">
              <p className="text-xs font-medium text-slate-700">
                The following headers are required in your ERP export file:
              </p>

              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="eb-table-head">
                    <tr>
                      <th className="px-3 py-2.5">Field</th>
                      <th className="px-3 py-2.5 text-center">Required</th>
                      <th className="px-3 py-2.5">Format</th>
                      <th className="px-3 py-2.5">Description</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {requiredSpecs.map((spec) => (
                      <tr key={spec.field} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 whitespace-nowrap">
                          <code className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px] font-semibold">
                            {spec.field}
                          </code>
                        </td>
                        <td className="px-3 py-2 text-center whitespace-nowrap">
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                            Yes
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                          {spec.format}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{spec.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-slate-600">Optional backend-supported columns:</span>
                {optionalSpecs.map((opt) => (
                  <code
                    key={opt.field}
                    className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono"
                    title={opt.description}
                  >
                    {opt.field}
                  </code>
                ))}
              </div>

              {specValidationRules.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-bold text-slate-700 mb-1">
                    Structural Validation Rules Applied:
                  </div>
                  <ul className="space-y-0.5 text-[11px] text-slate-600 list-disc pl-4">
                    {specValidationRules.slice(0, 5).map((rule, idx) => (
                      <li key={idx}>{rule}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Bottom Full-Width Table: Recent Ingestion Batches */}
      <div className="eb-section-card">
        <div className="eb-section-header">
          <div className="flex items-center gap-2.5">
            <Calendar className="w-5 h-5 text-sky-300" />
            <h2 className="eb-section-title">Recent Ingestion Batches</h2>
            <span className="text-[11px] font-mono bg-white/10 border border-white/15 text-sky-100 px-2.5 py-0.5 rounded-lg">
              {filteredBatches.length} shown
            </span>
          </div>

          <div className="flex items-center gap-2">
            {onRefreshData && (
              <button
                type="button"
                onClick={() => onRefreshData()}
                title="Refresh Ingestion Batches"
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isImportsLoading ? 'animate-spin' : ''}`} />
              </button>
            )}
            {filteredBatches.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllBatches((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 border border-white/15 rounded-xl text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <span>{showAllBatches ? 'Show Latest 5' : `View All (${filteredBatches.length})`}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Batch Filter Toolbar */}
        {!importHistoryError && (
          <div className="px-5 py-2.5 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            {importHistory.length > 0 && (
              <input
                type="text"
                value={batchSearch}
                onChange={(e) => setBatchSearch(e.target.value)}
                placeholder="Search Batch ID, filename, or uploader..."
                className="eb-input w-full sm:w-64 px-3 py-1.5"
              />
            )}
            <div className="flex items-center gap-2 flex-wrap">
              {importHistory.length > 0 && (
                <>
                  <select
                    value={batchScopeFilter}
                    onChange={(e) => setBatchScopeFilter(e.target.value as any)}
                    className="eb-input cursor-pointer"
                    aria-label="Filter batches by scope"
                  >
                    <option value="all">All Scopes</option>
                    <option value="production">Production Uploads</option>
                    <option value="sandbox">QA Sandbox Tests</option>
                  </select>
                  <select
                    value={batchStatusFilter}
                    onChange={(e) => setBatchStatusFilter(e.target.value)}
                    className="eb-input cursor-pointer"
                    aria-label="Filter batches by status"
                  >
                    <option value="all">All Statuses</option>
                    <option value="uploaded">Uploaded</option>
                    <option value="validation_required">Validation Required</option>
                    <option value="partially_validated">Partially Validated</option>
                    <option value="validated">Validated</option>
                    <option value="superseded">Superseded</option>
                    <option value="failed">Failed</option>
                  </select>
                </>
              )}
              <DateRangeFilter value={batchDateRange} onChange={setBatchDateRange} />
            </div>
          </div>
        )}

        {batchActionError && (
          <div role="alert" className="mx-5 mt-3 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
            <span>{batchActionError}</span>
            <button
              type="button"
              onClick={() => setBatchActionError(null)}
              className="text-rose-700 font-semibold underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Loading, Error, Empty, or 10-Column Batch Table */}
        {importHistoryError ? (
          <div className="p-8 text-center space-y-2.5">
            <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
            <div className="text-sm font-bold text-slate-900">Unable to Load Ingestion Batches</div>
            <p className="text-xs text-slate-500">{importHistoryError}</p>
            {onRefreshData && (
              <button
                type="button"
                onClick={() => onRefreshData()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        ) : isImportsLoading && importHistory.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 space-y-2">
            <Loader2 className="w-6 h-6 text-blue-600 animate-spin mx-auto" />
            <div>Loading recorded ingestion batches...</div>
          </div>
        ) : displayedBatches.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <TableIcon className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-semibold text-slate-700">
              {importHistory.length === 0 && !hasBatchFiltersApplied
                ? 'No Ingestion Batches Recorded Yet'
                : 'No Matching Batches Found'}
            </div>
            <p className="text-xs text-slate-500">
              {importHistory.length === 0 && !hasBatchFiltersApplied
                ? 'Upload a finalized CSV, XLS, or XLSX ERP export file above, or run a sample batch to inspect ingestion logs.'
                : 'Adjust your search query, date range, scope, or status filter to view other recorded batches.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="eb-table-head">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">#</th>
                  <th className="px-4 py-3 whitespace-nowrap">Batch ID</th>
                  <th className="px-4 py-3 whitespace-nowrap">Original File Name</th>
                  <th className="px-4 py-3 whitespace-nowrap">Upload Date &amp; Time</th>
                  <th className="px-4 py-3 whitespace-nowrap">Uploaded By</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Total Records</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Valid Records</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Invalid Records</th>
                  <th className="px-4 py-3 whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 whitespace-nowrap text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {displayedBatches.map((batch, index) => {
                  const isSandbox = batch.batch_scope === 'sandbox' || batch.id.startsWith('BATCH-TEST-');
                  const isActiveDataset =
                    activeBatchId === batch.id || (activeBatchId === undefined && Boolean(batch.is_active_scope));
                  const canActivate =
                    Boolean(onActivateDataset) &&
                    !isSandbox &&
                    batch.status !== 'failed' &&
                    batch.status !== 'uploaded';
                  return (
                    <tr
                      key={batch.id}
                      className={`transition-colors ${
                        isActiveDataset ? 'bg-blue-50/50 hover:bg-blue-50/75' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-500 font-semibold">
                        {index + 1}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{batch.id}</span>
                          {isSandbox && (
                            <span className="text-[10px] font-sans font-semibold text-sky-700">
                              · Sandbox
                            </span>
                          )}
                          {isActiveDataset && (
                            <span className="text-[10px] font-sans font-bold text-blue-700">
                              · Active
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900 max-w-[240px] truncate" title={batch.original_filename || batch.filename}>
                        {batch.original_filename || batch.filename}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                        {formatFactoryDateTime(batch.upload_date)}
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                        {batch.uploaded_by}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold text-slate-900">
                        {batch.total_rows.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold text-emerald-700">
                        {batch.valid_rows.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold text-rose-700">
                        {batch.invalid_rows.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {renderBatchStatusBadge(batch)}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          {canActivate && (
                            isActiveDataset ? (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                                <Check className="w-3.5 h-3.5" />
                                <span>Active</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={activatingBatchId === batch.id}
                                onClick={async () => {
                                  if (!onActivateDataset) return;
                                  setBatchActionError(null);
                                  setActivatingBatchId(batch.id);
                                  try {
                                    await onActivateDataset(batch.id);
                                  } catch (err: any) {
                                    setBatchActionError(err?.message || 'Unable to switch active dataset.');
                                  } finally {
                                    setActivatingBatchId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-900 hover:underline cursor-pointer disabled:opacity-50"
                              >
                                {activatingBatchId === batch.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Play className="w-3 h-3" />
                                )}
                                <span>Set Active</span>
                              </button>
                            )
                          )}
                          <button
                            type="button"
                            onClick={() => handleViewBatchDetails(batch)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Details</span>
                          </button>
                          {canManageDatasets && onDeleteDataset && !isSandbox && (
                            confirmDeleteBatchId === batch.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingBatchId === batch.id}
                                  onClick={async () => {
                                    setBatchActionError(null);
                                    setDeletingBatchId(batch.id);
                                    try {
                                      await onDeleteDataset(batch.id);
                                      setConfirmDeleteBatchId(null);
                                    } catch (err: any) {
                                      setBatchActionError(err?.message || 'Unable to delete dataset.');
                                    } finally {
                                      setDeletingBatchId(null);
                                    }
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {deletingBatchId === batch.id ? 'Deleting…' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteBatchId(null)}
                                  className="px-1.5 py-0.5 rounded border border-slate-300 bg-white text-slate-700 text-[11px] font-medium cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteBatchId(batch.id)}
                                title="Delete this dataset"
                                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-800 hover:underline cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5. Batch Details Inspection Modal */}
      {selectedBatchDetail && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="eb-modal-card w-full max-w-2xl max-h-[88vh] flex flex-col">
            <div className="eb-modal-header">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileSpreadsheet className="w-5 h-5 text-sky-300 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    Batch Details · {selectedBatchDetail.batch.id}
                  </div>
                  <div className="text-[11px] text-sky-200 truncate">
                    {selectedBatchDetail.batch.original_filename || selectedBatchDetail.batch.filename}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBatchDetail(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {isLoadingBatchDetail && (
                <div className="flex items-center gap-2 text-blue-700 bg-blue-50 border border-blue-200 px-3 py-2 rounded-lg">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading full batch audit &amp; quarantine records...</span>
                </div>
              )}

              {batchDetailError && (
                <div className="text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
                  {batchDetailError}
                </div>
              )}

              {/* Metadata Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <span className="text-slate-500 block">Status</span>
                  <div className="mt-1">{renderBatchStatusBadge(selectedBatchDetail.batch)}</div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <span className="text-slate-500 block">Total Records</span>
                  <span className="font-mono font-bold text-slate-900 text-base tabular-nums">
                    {selectedBatchDetail.batch.total_rows.toLocaleString()}
                  </span>
                </div>
                <div className="p-3 bg-emerald-50/60 rounded-lg border border-emerald-200">
                  <span className="text-slate-500 block">Valid Records</span>
                  <span className="font-mono font-bold text-emerald-700 text-base tabular-nums">
                    {selectedBatchDetail.batch.valid_rows.toLocaleString()}
                  </span>
                </div>
                <div className="p-3 bg-rose-50/60 rounded-lg border border-rose-200">
                  <span className="text-slate-500 block">Invalid Records</span>
                  <span className="font-mono font-bold text-rose-700 text-base tabular-nums">
                    {selectedBatchDetail.batch.invalid_rows.toLocaleString()}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 rounded-lg border border-slate-200 p-3">
                <div>
                  <span className="text-slate-500">Uploaded By:</span>{' '}
                  <strong className="text-slate-900">{selectedBatchDetail.batch.uploaded_by}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Upload Timestamp:</span>{' '}
                  <strong className="font-mono text-slate-900">
                    {formatFactoryDateTime(selectedBatchDetail.batch.upload_date)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Exceptions Triggered:</span>{' '}
                  <strong className="font-mono text-slate-900">
                    {selectedBatchDetail.batch.exceptions_detected ?? 0}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Active DB Records Linked:</span>{' '}
                  <strong className="font-mono text-slate-900">
                    {selectedBatchDetail.active_records_count}
                  </strong>
                </div>
              </div>

              {/* Quarantined Validation Errors in Batch */}
              {selectedBatchDetail.validation_errors.length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-bold text-slate-900">
                    Quarantined Validation Errors ({selectedBatchDetail.validation_errors.length})
                  </h4>
                  <div className="border border-rose-200 rounded-lg overflow-hidden divide-y divide-rose-100">
                    {selectedBatchDetail.validation_errors.slice(0, 12).map((err, idx) => (
                      <div key={idx} className="px-3 py-2 bg-rose-50/40 flex items-start justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold text-rose-700">Row #{err.row_index + 1}</span>
                          <span className="mx-1.5 text-slate-400">·</span>
                          <code className="font-mono text-slate-800 font-semibold">{err.field}</code>
                          <p className="text-slate-700 mt-0.5">{err.message}</p>
                        </div>
                        <span className="font-mono text-[10px] px-2 py-0.5 bg-rose-100 text-rose-800 rounded font-bold shrink-0">
                          {err.code}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Batch Audit Trail */}
              {selectedBatchDetail.audit_events.length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-bold text-slate-900">Batch Audit Trail</h4>
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {selectedBatchDetail.audit_events.map((ev) => (
                      <div key={ev.id} className="px-3 py-2 bg-white space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-slate-800">{ev.action}</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {formatFactoryDateTime(ev.timestamp)}
                          </span>
                        </div>
                        <p className="text-slate-600">{ev.details}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                {selectedBatchDetail.batch.original_file_preserved && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadOriginalFile()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Original File</span>
                  </button>
                )}
                {canManageDatasets &&
                  onDeleteDataset &&
                  selectedBatchDetail.batch.batch_scope !== 'sandbox' &&
                  !selectedBatchDetail.batch.id.startsWith('BATCH-TEST-') && (
                  <button
                    type="button"
                    disabled={deletingBatchId === selectedBatchDetail.batch.id}
                    onClick={async () => {
                      const bId = selectedBatchDetail.batch.id;
                      setDeletingBatchId(bId);
                      try {
                        await onDeleteDataset(bId);
                        setSelectedBatchDetail(null);
                      } catch (err: any) {
                        setBatchDetailError(err?.message || 'Unable to delete dataset.');
                      } finally {
                        setDeletingBatchId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{deletingBatchId === selectedBatchDetail.batch.id ? 'Deleting…' : 'Delete Dataset'}</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {onActivateDataset &&
                  selectedBatchDetail.batch.batch_scope !== 'sandbox' &&
                  !selectedBatchDetail.batch.id.startsWith('BATCH-TEST-') &&
                  selectedBatchDetail.batch.status !== 'failed' &&
                  selectedBatchDetail.batch.status !== 'uploaded' &&
                  activeBatchId !== selectedBatchDetail.batch.id && (
                  <button
                    type="button"
                    disabled={activatingBatchId === selectedBatchDetail.batch.id}
                    onClick={async () => {
                      const bId = selectedBatchDetail.batch.id;
                      setActivatingBatchId(bId);
                      try {
                        await onActivateDataset(bId);
                        setSelectedBatchDetail(null);
                      } catch (err: any) {
                        setBatchDetailError(err?.message || 'Unable to switch active dataset.');
                      } finally {
                        setActivatingBatchId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Set Active Dataset</span>
                  </button>
                )}
                {selectedBatchDetail.batch.status === 'uploaded' && (
                  <button
                    type="button"
                    onClick={() => void handleResumeStagedBatch()}
                    disabled={isResumingStagedBatch}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {isResumingStagedBatch ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FlaskConical className="w-3.5 h-3.5" />
                    )}
                    <span>{isResumingStagedBatch ? 'Resuming…' : 'Resume Validation'}</span>
                  </button>
                )}
                {(selectedBatchDetail.batch.invalid_rows > 0 ||
                  selectedBatchDetail.validation_errors.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      const bId = selectedBatchDetail.batch.id;
                      setSelectedBatchDetail(null);
                      if (onSendToValidationLab) {
                        onSendToValidationLab(bId);
                      } else {
                        onNavigateTab('validation');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>Send to Validation Lab</span>
                  </button>
                )}
                {getNormalizedBatchStatus(selectedBatchDetail.batch) === 'validated' && (
                  <button
                    type="button"
                    onClick={() => {
                      const bId = selectedBatchDetail.batch.id;
                      setSelectedBatchDetail(null);
                      if (onContinueToKpi) {
                        onContinueToKpi(bId);
                      } else {
                        onNavigateTab('analysis');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>Analyze KPIs</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedBatchDetail(null)}
                  className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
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
