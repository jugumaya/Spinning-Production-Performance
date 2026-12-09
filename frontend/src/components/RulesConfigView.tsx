/**
 * Threshold Configuration console managing global and scoped stage/shift/machine tolerances,
 * data-integrity flags, and production-manager-to-admin approval request workflows.
 */
// React hooks for scoped threshold state management, async machine loading, and form validation
import React, { useEffect, useMemo, useRef, useState } from 'react';
// Domain types for configurable rules, per-machine/shift overrides, and RBAC permissions
import {
  ConfigurableRules,
  ProductionRecord,
  ScopedThresholdRule,
  SpinningStage,
  UserSession
} from '../types/index.ts';
// Canonical machine-to-stage mapping, factory default thresholds, and stage/shift catalogs
import {
  CANONICAL_MACHINE_STAGE_MAP,
  DEFAULT_RULES,
  DEFAULT_STAGE_MACHINES,
  SHIFT_OPTIONS,
  SPINNING_STAGES,
  formatShiftLabel
} from '../utils/spinningConstants.ts';
// Canonical composite key builder (stage||shift||machine) for scoped threshold overrides
import { buildScopeKey } from '../utils/engine.ts';
// Authenticated API client used to fetch plant and active-dataset machine rosters
import { apiFetch } from '../utils/api.ts';
// UI icons for stage/shift/machine selectors, validation banners, and save/revert controls
import {
  Sliders,
  RotateCcw,
  Check,
  Save,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  AlertTriangle,
  PieChart,
  Layers,
  Clock,
  Cpu,
  CheckSquare,
  Square,
  Loader2,
  Trash2
} from 'lucide-react';

// Props supplied by the app shell for threshold rules, active scope context, and approval modals
interface RulesConfigViewProps {
  rules: ConfigurableRules;
  onSaveRules: (updated: ConfigurableRules) => Promise<void>;
  onResetRules: () => Promise<void> | void;
  records?: ProductionRecord[];
  activeBatchId?: string | null;
  currentUser?: UserSession;
  onOpenThresholdApprovals?: () => void;
  pendingApprovalsCount?: number;
  onNavigateTab?: (tab: string) => void;
}

/**
 * Normalizes multi-stage or single-stage threshold selections into canonical spinning stage order.
 */
function normalizeSelectedStagesList(sourceRules: ConfigurableRules): SpinningStage[] {
  const fromArray = Array.isArray(sourceRules.selected_stages)
    ? sourceRules.selected_stages.filter((s): s is SpinningStage =>
        SPINNING_STAGES.includes(s as SpinningStage)
      )
    : [];
  if (fromArray.length > 0) {
    return SPINNING_STAGES.filter(s => fromArray.includes(s));
  }
  if (sourceRules.selected_stage && SPINNING_STAGES.includes(sourceRules.selected_stage as SpinningStage)) {
    return [sourceRules.selected_stage as SpinningStage];
  }
  return ['Ring Spinning'];
}

/**
 * Combines canonical plant catalog machines, production log machines, and persisted scoped rules
 * for the selected spinning stages, sorted in spinning sequence order.
 */
function getLocalStageMachinesMulti(
  stages: string[],
  records: ProductionRecord[] = [],
  scopedRules?: Record<string, ScopedThresholdRule>
): { machines: string[]; machineStages: Record<string, string> } {
  const stageSet = new Set(stages);
  const machineStages: Record<string, string> = {};
  const merged = new Set<string>();

  // 1. Always merge canonical plant catalog machines for every selected stage
  stages.forEach((st) => {
    const canonical = DEFAULT_STAGE_MACHINES[st as SpinningStage] || [];
    canonical.forEach((mId) => {
      merged.add(mId);
      machineStages[mId] = st;
    });
  });

  // 2. Merge machines present in production records for the selected stages
  for (const r of records) {
    if (stageSet.has(r.stage_name) && r.machine_id && !r.is_deleted) {
      const m = r.machine_id.trim();
      if (m && m.toUpperCase() !== 'UNKNOWN') {
        merged.add(m);
        machineStages[m] = r.stage_name;
      }
    }
  }

  // 3. Merge machines referenced in persisted scoped rules for the selected stages
  if (scopedRules) {
    Object.values(scopedRules).forEach((entry) => {
      if (stageSet.has(entry.stage_name) && entry.machine_id) {
        merged.add(entry.machine_id);
        if (!machineStages[entry.machine_id]) {
          machineStages[entry.machine_id] = entry.stage_name;
        }
      }
    });
  }

  const orderedMachines = Array.from(merged).sort((a, b) => {
    const idxA = SPINNING_STAGES.indexOf((machineStages[a] || '') as SpinningStage);
    const idxB = SPINNING_STAGES.indexOf((machineStages[b] || '') as SpinningStage);
    const orderA = idxA >= 0 ? idxA : 99;
    const orderB = idxB >= 0 ? idxB : 99;
    if (orderA !== orderB) return orderA - orderB;
    return a.localeCompare(b);
  });

  return { machines: orderedMachines, machineStages };
}

/**
 * Populates the editor draft thresholds from the first matching persisted Stage+Shift+Machine
 * override in the current scope, falling back to global defaults where no override exists.
 */
function resolveScopeDraftValues(
  sourceRules: ConfigurableRules,
  stages: SpinningStage[],
  shifts: string[],
  machines: string[],
  machineStages: Record<string, string> = {}
): ConfigurableRules {
  const scopedMap = sourceRules.scoped_rules || {};
  const matchedByStage: Record<string, ScopedThresholdRule> = {};
  let firstMatchedRule: ScopedThresholdRule | undefined;

  if (stages.length > 0 && shifts.length > 0 && machines.length > 0) {
    for (const st of stages) {
      for (const m of machines) {
        const mappedStage = machineStages[m] || CANONICAL_MACHINE_STAGE_MAP[m];
        if (mappedStage && mappedStage !== st) continue;
        for (const sh of shifts) {
          const entry = scopedMap[buildScopeKey(st, sh, m)];
          if (entry) {
            if (!firstMatchedRule) firstMatchedRule = entry;
            if (!matchedByStage[st]) matchedByStage[st] = entry;
          }
        }
      }
    }
  }

  const baseStageWastage = {
    ...DEFAULT_RULES.stage_wastage_thresholds,
    ...(sourceRules.stage_wastage_thresholds || {})
  };

  Object.entries(matchedByStage).forEach(([st, entry]) => {
    baseStageWastage[st] = {
      warning_pct: entry.wastage_warning_pct,
      critical_pct: entry.wastage_critical_pct
    };
  });

  if (firstMatchedRule) {
    return {
      ...sourceRules,
      min_target_achievement_warning: firstMatchedRule.min_target_achievement_warning,
      min_target_achievement_critical: firstMatchedRule.min_target_achievement_critical,
      max_downtime_warning_mins: firstMatchedRule.max_downtime_warning_mins,
      max_downtime_critical_mins: firstMatchedRule.max_downtime_critical_mins,
      stage_wastage_thresholds: baseStageWastage,
      selected_stage: stages[0] || 'Ring Spinning',
      selected_stages: stages,
      selected_shifts: shifts,
      selected_machines: machines
    };
  }

  return {
    ...sourceRules,
    stage_wastage_thresholds: baseStageWastage,
    selected_stage: stages[0] || 'Ring Spinning',
    selected_stages: stages,
    selected_shifts: shifts,
    selected_machines: machines
  };
}

/**
 * Renders the Configurable Exception & Threshold Rules console.
 * Allows authorized Admins to scope warning and critical limits by Production Stage,
 * Shift, and Machine ID, configure physical data-quality flags, and manage scoped overrides,
 * while providing read-only threshold monitoring for Production Managers.
 */
export const RulesConfigView: React.FC<RulesConfigViewProps> = ({
  rules,
  onSaveRules,
  onResetRules,
  records = [],
  activeBatchId,
  currentUser,
  onOpenThresholdApprovals,
  pendingApprovalsCount,
  onNavigateTab
}) => {
  // Initialize stage, shift, and machine scope selectors from persisted rules and local records
  const initialStages = normalizeSelectedStagesList(rules);
  const initialShifts =
    Array.isArray(rules.selected_shifts)
      ? rules.selected_shifts
      : SHIFT_OPTIONS.map(s => s.value);
  const initialLocal = getLocalStageMachinesMulti(initialStages, records, rules.scoped_rules);
  const initialSelectedMachines =
    rules.selected_machines && rules.selected_machines.length > 0
      ? rules.selected_machines.filter(m => initialLocal.machines.includes(m))
      : initialLocal.machines;

  // Multi-select target scope state, dynamic machine catalog, and RBAC editability flags
  const [selectedStages, setSelectedStages] = useState<SpinningStage[]>(initialStages);
  const [selectedShifts, setSelectedShifts] = useState<string[]>(initialShifts);
  const [availableMachines, setAvailableMachines] = useState<string[]>(initialLocal.machines);
  const [machineStageMap, setMachineStageMap] = useState<Record<string, string>>(initialLocal.machineStages);
  const [machineSource, setMachineSource] = useState<string>('stage_catalog');
  const [selectedMachines, setSelectedMachines] = useState<string[]>(
    initialSelectedMachines.length > 0 ? initialSelectedMachines : initialLocal.machines
  );
  const [isLoadingMachines, setIsLoadingMachines] = useState<boolean>(false);

  // Draft threshold form state, save status feedback, and async race-guard refs
  const [formData, setFormData] = useState<ConfigurableRules>(() =>
    resolveScopeDraftValues(rules, initialStages, initialShifts, initialSelectedMachines, initialLocal.machineStages)
  );
  const [hasEditedValues, setHasEditedValues] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const canConfigureThresholds = currentUser?.permissions.canConfigureThresholds ?? false;
  const stageInitializedRef = useRef<boolean>(false);
  const prevStagesRef = useRef<Set<string>>(new Set(initialStages));
  const machineFetchIdRef = useRef<number>(0);

  // Sync local scope & draft thresholds whenever authoritative server rules change
  useEffect(() => {
    const nextStages = normalizeSelectedStagesList(rules);
    const nextShifts = Array.isArray(rules.selected_shifts)
      ? rules.selected_shifts
      : SHIFT_OPTIONS.map(s => s.value);
    const localInfo = getLocalStageMachinesMulti(nextStages, records, rules.scoped_rules);
    const nextMachines =
      Array.isArray(rules.selected_machines) && rules.selected_machines.length > 0
        ? rules.selected_machines.filter(m => localInfo.machines.includes(m))
        : localInfo.machines;

    prevStagesRef.current = new Set(nextStages);
    setSelectedStages(nextStages);
    setSelectedShifts(nextShifts);
    setMachineStageMap(prev => ({ ...prev, ...localInfo.machineStages }));
    setSelectedMachines(nextMachines.length > 0 ? nextMachines : localInfo.machines);
    setFormData(resolveScopeDraftValues(rules, nextStages, nextShifts, nextMachines, localInfo.machineStages));
    setHasEditedValues(false);
  }, [rules]);

  // Dynamically load machines whenever selected Production Stages or Active Dataset changes
  useEffect(() => {
    const fetchId = ++machineFetchIdRef.current;
    let cancelled = false;

    if (selectedStages.length === 0) {
      setAvailableMachines([]);
      setSelectedMachines([]);
      setIsLoadingMachines(false);
      prevStagesRef.current = new Set();
      return () => {
        cancelled = true;
      };
    }

    const fallbackInfo = getLocalStageMachinesMulti(selectedStages, records, rules.scoped_rules);
    setAvailableMachines(fallbackInfo.machines);
    setMachineStageMap(prev => ({ ...prev, ...fallbackInfo.machineStages }));

    const applyFetchedMachines = (apiMachines: string[], mergedStageMap: Record<string, string>) => {
      const prevSet = prevStagesRef.current;
      const addedStages = new Set(selectedStages.filter(st => !prevSet.has(st)));
      prevStagesRef.current = new Set(selectedStages);

      setSelectedMachines(prev => {
        if (!stageInitializedRef.current) {
          stageInitializedRef.current = true;
          const serverStages = normalizeSelectedStagesList(rules);
          const sameStages =
            serverStages.length === selectedStages.length &&
            serverStages.every(s => selectedStages.includes(s));
          if (sameStages && Array.isArray(rules.selected_machines)) {
            const preserved = rules.selected_machines.filter(m => apiMachines.includes(m));
            if (preserved.length > 0) return preserved;
            if (rules.selected_machines.length === 0) return apiMachines;
          }
        }

        const retained = prev.filter(m => apiMachines.includes(m));
        if (addedStages.size > 0) {
          const retainedSet = new Set(retained);
          apiMachines.forEach(m => {
            const st = mergedStageMap[m] || CANONICAL_MACHINE_STAGE_MAP[m];
            if (st && addedStages.has(st as SpinningStage)) {
              retainedSet.add(m);
            }
          });
          return apiMachines.filter(m => retainedSet.has(m));
        }
        return retained;
      });
    };

    const loadMachinesForStages = async () => {
      setIsLoadingMachines(true);
      try {
        const params = new URLSearchParams();
        selectedStages.forEach(st => params.append('stage_names', st));
        if (selectedStages.length === 1) {
          params.set('stage_name', selectedStages[0]);
        }
        if (activeBatchId !== undefined && activeBatchId !== null && activeBatchId !== '') {
          params.set('batch_id', activeBatchId);
        } else if (activeBatchId === null) {
          params.set('batch_id', '__NONE__');
        }
        const res = await apiFetch(`/api/rules/machines?${params.toString()}`);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        if (cancelled || fetchId !== machineFetchIdRef.current) return;

        const apiMachines: string[] = Array.isArray(data?.machines)
          ? data.machines
          : fallbackInfo.machines;
        const apiMachineStages: Record<string, string> =
          data?.machine_stages && typeof data.machine_stages === 'object'
            ? { ...fallbackInfo.machineStages, ...data.machine_stages }
            : fallbackInfo.machineStages;

        setAvailableMachines(apiMachines);
        setMachineStageMap(prev => ({ ...prev, ...apiMachineStages }));
        setMachineSource(String(data?.source || 'stage_catalog'));
        applyFetchedMachines(apiMachines, apiMachineStages);
      } catch {
        if (cancelled || fetchId !== machineFetchIdRef.current) return;
        setAvailableMachines(fallbackInfo.machines);
        setMachineSource('stage_catalog');
        applyFetchedMachines(fallbackInfo.machines, fallbackInfo.machineStages);
      } finally {
        if (!cancelled && fetchId === machineFetchIdRef.current) {
          setIsLoadingMachines(false);
        }
      }
    };

    void loadMachinesForStages();
    return () => {
      cancelled = true;
    };
  }, [selectedStages, activeBatchId, records, rules.scoped_rules]);

  // Keep formData synchronized with currently selected stages/shifts/machines
  useEffect(() => {
    setFormData(prev => {
      const nextBase = hasEditedValues
        ? {
            ...prev,
            selected_stage: selectedStages[0] || 'Ring Spinning',
            selected_stages: selectedStages,
            selected_shifts: selectedShifts,
            selected_machines: selectedMachines
          }
        : resolveScopeDraftValues(rules, selectedStages, selectedShifts, selectedMachines, machineStageMap);
      return nextBase;
    });
  }, [selectedStages, selectedShifts, selectedMachines, hasEditedValues, rules, machineStageMap]);

  // Multi-select toggle and bulk selection helpers for Production Stages, Shifts, and Machines
  const toggleStage = (stage: SpinningStage) => {
    setErrorMessage(null);
    setSaveSuccess(null);
    setHasEditedValues(false);
    stageInitializedRef.current = true;
    setSelectedStages(prev =>
      prev.includes(stage)
        ? prev.filter(s => s !== stage)
        : SPINNING_STAGES.filter(s => s === stage || prev.includes(s))
    );
  };

  const handleSelectAllStages = () => {
    setErrorMessage(null);
    setSaveSuccess(null);
    setHasEditedValues(false);
    stageInitializedRef.current = true;
    setSelectedStages([...SPINNING_STAGES]);
  };

  const handleClearStages = () => {
    setErrorMessage(null);
    setSaveSuccess(null);
    setHasEditedValues(false);
    stageInitializedRef.current = true;
    setSelectedStages([]);
  };

  const toggleShift = (shiftValue: string) => {
    setErrorMessage(null);
    setSelectedShifts(prev =>
      prev.includes(shiftValue)
        ? prev.filter(s => s !== shiftValue)
        : SHIFT_OPTIONS.map(o => o.value).filter(s => s === shiftValue || prev.includes(s))
    );
  };

  const handleSelectAllShifts = () => {
    setErrorMessage(null);
    setSelectedShifts(SHIFT_OPTIONS.map(s => s.value));
  };

  const handleDeselectAllShifts = () => {
    setErrorMessage(null);
    setSelectedShifts([]);
  };

  const toggleMachine = (machineId: string) => {
    setErrorMessage(null);
    setSelectedMachines(prev =>
      prev.includes(machineId)
        ? prev.filter(m => m !== machineId)
        : availableMachines.filter(m => m === machineId || prev.includes(m))
    );
  };

  const handleSelectAllMachines = () => {
    setErrorMessage(null);
    setSelectedMachines([...availableMachines]);
  };

  const handleDeselectAllMachines = () => {
    setErrorMessage(null);
    setSelectedMachines([]);
  };

  // Updates warning or critical fiber wastage ceiling for a single spinning stage card
  const handleStageChange = (stage: string, field: 'warning_pct' | 'critical_pct', value: number) => {
    setHasEditedValues(true);
    setFormData(prev => ({
      ...prev,
      stage_wastage_thresholds: {
        ...prev.stage_wastage_thresholds,
        [stage]: {
          ...prev.stage_wastage_thresholds[stage],
          [field]: value
        }
      }
    }));
  };

  // Verifies scope selections, numeric bounds, and warning-vs-critical ordering before saving
  const validateBeforeSave = (): string | null => {
    if (!canConfigureThresholds) {
      return 'Your account cannot configure production thresholds.';
    }
    if (selectedStages.length === 0 || selectedStages.some(st => !SPINNING_STAGES.includes(st))) {
      return 'Please select at least one valid Production Stage.';
    }
    if (selectedShifts.length === 0) {
      return 'Please select at least one Shift (Shift A (Morning Shift), Shift B (Evening Shift), or Shift C (Night Shift)).';
    }
    if (selectedMachines.length === 0) {
      return `Please select at least one Machine for ${selectedStages.join(', ')}.`;
    }
    if (
      !Number.isFinite(formData.min_target_achievement_warning) ||
      !Number.isFinite(formData.min_target_achievement_critical) ||
      formData.min_target_achievement_critical < 0 ||
      formData.min_target_achievement_warning > 100
    ) {
      return 'Target Achievement thresholds must be between 0% and 100%.';
    }
    if (formData.min_target_achievement_critical > formData.min_target_achievement_warning) {
      return 'Critical Achievement threshold (%) cannot exceed Warning Achievement threshold (%).';
    }
    for (const st of selectedStages) {
      const activeWastage = formData.stage_wastage_thresholds?.[st];
      if (
        !activeWastage ||
        !Number.isFinite(activeWastage.warning_pct) ||
        !Number.isFinite(activeWastage.critical_pct) ||
        activeWastage.warning_pct < 0 ||
        activeWastage.critical_pct > 100
      ) {
        return `Wastage limits for ${st} must be between 0% and 100%.`;
      }
      if (activeWastage.warning_pct > activeWastage.critical_pct) {
        return `${st} Warning Wastage (%) cannot exceed Critical Wastage (%).`;
      }
    }
    if (
      !Number.isFinite(formData.max_downtime_warning_mins) ||
      !Number.isFinite(formData.max_downtime_critical_mins) ||
      formData.max_downtime_warning_mins < 0 ||
      formData.max_downtime_critical_mins > 480
    ) {
      return 'Downtime thresholds must be between 0 and 480 minutes per shift.';
    }
    if (formData.max_downtime_warning_mins > formData.max_downtime_critical_mins) {
      return 'Warning Downtime (mins) cannot exceed Critical Downtime (mins).';
    }
    return null;
  };

  // Saves scoped threshold changes (`apply_scope_only: true`) and re-evaluates exceptions server-side
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateBeforeSave();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSaving(true);
    setSaveSuccess(null);
    setErrorMessage(null);
    try {
      const payload: ConfigurableRules = {
        ...formData,
        selected_stage: selectedStages[0] || 'Ring Spinning',
        selected_stages: selectedStages,
        selected_shifts: selectedShifts,
        selected_machines: selectedMachines,
        apply_scope_only: true
      };
      await onSaveRules(payload);
      setHasEditedValues(false);
      setSaveSuccess(
        `Saved threshold configuration for ${selectedStages.join(' + ')} (${selectedShifts.length} shift(s), ${selectedMachines.length} machine(s)). Unselected configurations remain unaffected.`
      );
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: any) {
      setErrorMessage(
        err.message ||
          'Security Intercept: Only authorized Admins can configure production thresholds.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  // Restores factory default threshold boundaries across all stages, shifts, and machines
  const handleResetToDefault = async () => {
    if (!canConfigureThresholds) {
      setErrorMessage('Your account cannot configure production thresholds.');
      return;
    }
    setIsSaving(true);
    setSaveSuccess(null);
    setErrorMessage(null);
    try {
      setHasEditedValues(false);
      await onResetRules();
      setSaveSuccess('Restored factory default thresholds across all stages, shifts, and machines.');
      setTimeout(() => setSaveSuccess(null), 3500);
    } catch (err: any) {
      setErrorMessage(err.message || 'Unable to reset threshold configuration to defaults.');
    } finally {
      setIsSaving(false);
    }
  };

  // Loads a persisted Stage+Shift+Machine override row back into the editor selectors
  const handleLoadScopedRule = (entry: ScopedThresholdRule) => {
    setErrorMessage(null);
    setSaveSuccess(null);
    setHasEditedValues(false);
    stageInitializedRef.current = true;
    const stage = (SPINNING_STAGES.includes(entry.stage_name as SpinningStage)
      ? entry.stage_name
      : 'Ring Spinning') as SpinningStage;
    prevStagesRef.current = new Set([stage]);
    setSelectedStages([stage]);
    setSelectedShifts([entry.shift_name]);
    setSelectedMachines([entry.machine_id]);
    setFormData(
      resolveScopeDraftValues(
        rules,
        [stage],
        [entry.shift_name],
        [entry.machine_id],
        { ...machineStageMap, [entry.machine_id]: stage }
      )
    );
  };

  // Removes a single persisted scoped override so that combination falls back to factory defaults
  const handleRevertSingleScope = async (scopeKey: string) => {
    if (!canConfigureThresholds) return;
    setIsSaving(true);
    setErrorMessage(null);
    try {
      await onSaveRules({
        ...formData,
        selected_stage: selectedStages[0] || 'Ring Spinning',
        selected_stages: selectedStages,
        selected_shifts: selectedShifts,
        selected_machines: selectedMachines,
        remove_scope_keys: [scopeKey],
        remove_only: true
      });
      setHasEditedValues(false);
      setSaveSuccess(`Reverted override ${scopeKey.replace(/\|\|/g, ' · ')} back to factory defaults.`);
      setTimeout(() => setSaveSuccess(null), 3500);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to revert scoped threshold override.');
    } finally {
      setIsSaving(false);
    }
  };

  // Sorted list of all persisted scoped overrides for rendering in the overrides summary table
  const scopedRuleEntries = useMemo(() => {
    return Object.entries(rules.scoped_rules || {}).sort(([a], [b]) => a.localeCompare(b));
  }, [rules.scoped_rules]);

  // Counts how many currently selected Stage+Shift+Machine combinations already have custom overrides
  const activeScopeRuleCount = useMemo(() => {
    let count = 0;
    for (const st of selectedStages) {
      for (const m of selectedMachines) {
        const mappedStage = machineStageMap[m] || CANONICAL_MACHINE_STAGE_MAP[m];
        if (mappedStage && mappedStage !== st) continue;
        for (const sh of selectedShifts) {
          if (rules.scoped_rules?.[buildScopeKey(st, sh, m)]) {
            count++;
          }
        }
      }
    }
    return count;
  }, [rules.scoped_rules, selectedStages, selectedShifts, selectedMachines, machineStageMap]);

  // Formats compact summary text for the stage scope badges in headers
  const stageSummaryBadgeText = useMemo(() => {
    if (selectedStages.length === 0) return 'No Stage Selected';
    if (selectedStages.length === SPINNING_STAGES.length) return `All Stages (${SPINNING_STAGES.length})`;
    if (selectedStages.length <= 2) return selectedStages.join(' + ');
    return `${selectedStages.length} Stages`;
  }, [selectedStages]);

  return (
    <div className="space-y-6">
      <div className="eb-page-header">
        <div>
          <h1 className="eb-page-title">Configurable Exception &amp; Threshold Rules</h1>
          <p className="eb-page-subtitle">
            Define company-approved trigger boundaries for target achievement under-performance, stage-wise wastage limits, and stoppages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenThresholdApprovals && (
            <button
              type="button"
              onClick={onOpenThresholdApprovals}
              className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-xl hover:bg-blue-100 transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
            >
              <Sliders className="w-3.5 h-3.5 text-blue-600" />
              <span>Threshold Approval Requests &amp; Notifications</span>
              {pendingApprovalsCount !== undefined && pendingApprovalsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-200 text-amber-900">
                  {pendingApprovalsCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={isSaving || !canConfigureThresholds}
            onClick={handleResetToDefault}
            className="eb-btn-secondary"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Factory Defaults</span>
          </button>
        </div>
      </div>

      {/* Connected Workflow Navigation: KPI Analysis <-> Threshold Configuration <-> Exception Detection */}
      {onNavigateTab && (
        <div className="eb-toolbar-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-mono flex-wrap">
            <span>1. KPI Analysis</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold border border-blue-200">
              2. Threshold Configuration
            </span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span>3. Exception Detection</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateTab('analysis')}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all text-left cursor-pointer group flex items-center gap-2.5"
            >
              <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-blue-600 flex items-center justify-center shrink-0 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                <PieChart className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-slate-900 group-hover:text-blue-700 flex items-center gap-1">
                  <ArrowLeft className="w-3 h-3 shrink-0" />
                  <span>Back to KPI Analysis</span>
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  Return to KPI Calculation &amp; Analysis.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('exceptions')}
              className="px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-100/70 hover:border-blue-300 transition-all text-left cursor-pointer group flex items-center gap-2.5"
            >
              <div className="w-8 h-8 rounded-lg bg-white border border-blue-200 text-blue-600 flex items-center justify-center shrink-0 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-blue-900 flex items-center justify-between gap-1">
                  <span>Explore Exception Detection</span>
                  <ArrowRight className="w-3 h-3 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                </div>
                <div className="text-[11px] text-blue-700/80 truncate">
                  Review alerts based on configured thresholds.
                </div>
              </div>
            </button>
          </div>
        </div>
      )}

      {saveSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-medium flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{saveSuccess}</span>
        </div>
      )}

      {!canConfigureThresholds && (
        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-900 font-medium">
          {currentUser?.role === 'production_manager'
            ? 'Threshold Monitoring Mode: Production Managers have read-only access to active thresholds. Use Threshold Approval Requests to submit rule proposals for Admin review.'
            : 'Your account can view thresholds but cannot change them.'}
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 bg-red-50 border border-red-300 rounded-lg text-xs text-red-900 font-medium flex items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button type="button" onClick={() => setErrorMessage(null)} className="text-red-700 font-bold hover:underline cursor-pointer">
            ✕
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Scoped Target Selection: Production Stage, Multi-select Shifts, Dynamic Multi-select Machines */}
        <div className="eb-section-card p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                <span>Threshold Configuration Scope (Production Stage, Shifts &amp; Machines)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Select the Production Stage, Shifts, and Machines to configure. Saving updates applies strictly to the selected combinations without altering unselected configurations.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono shrink-0">
              <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
                {stageSummaryBadgeText}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-50 text-slate-700 border border-slate-200">
                {selectedShifts.length}/{SHIFT_OPTIONS.length} shifts
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-50 text-slate-700 border border-slate-200">
                {selectedMachines.length}/{availableMachines.length} machines
              </span>
              {activeScopeRuleCount > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                  {activeScopeRuleCount} custom override(s)
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
            {/* 1. Multi-Select Production Stage Selector */}
            <div className="eb-subcard">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-blue-600" />
                  <span>Production Stages ({selectedStages.length}/{SPINNING_STAGES.length})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!canConfigureThresholds}
                    onClick={handleSelectAllStages}
                    className="px-2 py-0.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer disabled:opacity-50"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    disabled={!canConfigureThresholds}
                    onClick={handleClearStages}
                    className="px-2 py-0.5 text-[11px] font-semibold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded cursor-pointer disabled:opacity-50"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {SPINNING_STAGES.map(stage => {
                  const isChecked = selectedStages.includes(stage);
                  return (
                    <label
                      key={stage}
                      className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-md border cursor-pointer transition-colors ${
                        isChecked
                          ? 'bg-blue-50/70 border-blue-300 text-blue-950 font-semibold'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!canConfigureThresholds}
                          onChange={() => toggleStage(stage)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="truncate">{stage}</span>
                      </div>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 mt-2.5 leading-relaxed">
                Select one or multiple stages to load all corresponding machines and enable their wastage limits below.
              </p>
              {selectedStages.length === 0 && (
                <p className="text-[11px] text-rose-600 font-medium mt-1.5">
                  Select at least one Production Stage to load machines.
                </p>
              )}
            </div>

            {/* 2. Multi-Select Shift Selector */}
            <div className="eb-subcard">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-600" />
                  <span>Shifts ({selectedShifts.length}/{SHIFT_OPTIONS.length})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!canConfigureThresholds}
                    onClick={handleSelectAllShifts}
                    className="px-2 py-0.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer disabled:opacity-50"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    disabled={!canConfigureThresholds}
                    onClick={handleDeselectAllShifts}
                    className="px-2 py-0.5 text-[11px] font-semibold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded cursor-pointer disabled:opacity-50"
                  >
                    Deselect All
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {SHIFT_OPTIONS.map(shift => {
                  const isChecked = selectedShifts.includes(shift.value);
                  return (
                    <label
                      key={shift.value}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-md border cursor-pointer transition-colors ${
                        isChecked
                          ? 'bg-blue-50/70 border-blue-300 text-blue-950 font-semibold'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!canConfigureThresholds}
                          onChange={() => toggleShift(shift.value)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>{shift.label}</span>
                      </div>
                      {isChecked ? (
                        <CheckSquare className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                      )}
                    </label>
                  );
                })}
              </div>
              {selectedShifts.length === 0 && (
                <p className="text-[11px] text-rose-600 font-medium mt-2">
                  Select at least one shift to save thresholds.
                </p>
              )}
            </div>

            {/* 3. Dynamic Multi-Select Machine Selector */}
            <div className="eb-subcard">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-blue-600" />
                  <span>
                    Machines ({selectedMachines.length}/{availableMachines.length})
                  </span>
                  {isLoadingMachines && (
                    <Loader2 className="w-3 h-3 text-blue-600 animate-spin" />
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!canConfigureThresholds || availableMachines.length === 0}
                    onClick={handleSelectAllMachines}
                    className="px-2 py-0.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer disabled:opacity-50"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    disabled={!canConfigureThresholds || availableMachines.length === 0}
                    onClick={handleDeselectAllMachines}
                    className="px-2 py-0.5 text-[11px] font-semibold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded cursor-pointer disabled:opacity-50"
                  >
                    Deselect All
                  </button>
                </div>
              </div>

              {availableMachines.length === 0 ? (
                <div className="p-3 rounded-md border border-dashed border-slate-300 bg-white text-[11px] text-slate-500 text-center">
                  {selectedStages.length === 0
                    ? 'Select at least one Production Stage to display machines.'
                    : `No machines registered for ${selectedStages.join(', ')}.`}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
                  {availableMachines.map(machineId => {
                    const isChecked = selectedMachines.includes(machineId);
                    const machineStage =
                      machineStageMap[machineId] || CANONICAL_MACHINE_STAGE_MAP[machineId] || '';
                    const matchingStages = machineStage
                      ? selectedStages.filter(st => st === machineStage)
                      : selectedStages;
                    const hasCustom = (matchingStages.length > 0 ? matchingStages : selectedStages).some(st =>
                      selectedShifts.some(sh =>
                        Boolean(rules.scoped_rules?.[buildScopeKey(st, sh, machineId)])
                      )
                    );
                    return (
                      <label
                        key={machineId}
                        className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-md border cursor-pointer transition-colors ${
                          isChecked
                            ? 'bg-blue-50/70 border-blue-300 text-blue-950 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            disabled={!canConfigureThresholds}
                            onChange={() => toggleMachine(machineId)}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                          />
                          <div className="min-w-0">
                            <span className="font-mono block truncate leading-tight">{machineId}</span>
                            {machineStage && (
                              <span className="text-[9px] text-slate-500 font-normal block truncate leading-tight">
                                {machineStage}
                              </span>
                            )}
                          </div>
                        </div>
                        {hasCustom && (
                          <span
                            title="Custom threshold override active"
                            className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                          />
                        )}
                      </label>
                    );
                  })}
                </div>
              )}

              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                <span className="truncate">
                  Loaded for <strong className="text-slate-700">{stageSummaryBadgeText}</strong>
                </span>
                <span className="font-mono shrink-0 ml-2">
                  {machineSource === 'active_dataset' || machineSource === 'merged_active_and_catalog'
                    ? 'Active + Plant Catalog'
                    : machineSource === 'all_records'
                    ? 'Production Logs'
                    : 'Plant Catalog'}
                </span>
              </div>
              {selectedMachines.length === 0 && availableMachines.length > 0 && (
                <p className="text-[11px] text-rose-600 font-medium mt-1">
                  Select at least one machine for {stageSummaryBadgeText}.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Target Achievement Rules */}
        <div className="eb-section-card p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1">
            <h2 className="text-sm font-bold text-slate-900">Target Achievement (%) Trigger Thresholds</h2>
            <span className="text-[11px] font-mono text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-lg">
              Applies to: {stageSummaryBadgeText} · {selectedShifts.length} shift(s) · {selectedMachines.length} machine(s)
            </span>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            Triggers when (Actual Output / Target Output) × 100 drops below specified limits.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/20">
              <label htmlFor="ach-warning-input" className="font-semibold text-slate-900 block mb-1">
                Warning Threshold (%)
              </label>
              <p className="text-slate-500 text-[11px] mb-2">Flags operational slowdown for production manager awareness</p>
              <div className="flex items-center gap-2">
                <input
                  id="ach-warning-input"
                  type="number"
                  step="0.5"
                  min="50"
                  max="100"
                  disabled={!canConfigureThresholds}
                  value={formData.min_target_achievement_warning}
                  onChange={(e) => {
                    setHasEditedValues(true);
                    setFormData({
                      ...formData,
                      min_target_achievement_warning: parseFloat(e.target.value) || 0
                    });
                  }}
                  className="eb-input w-28 px-3 py-1.5 font-mono font-bold text-slate-900"
                />
                <span className="font-medium text-slate-600">% achievement</span>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/20">
              <label htmlFor="ach-critical-input" className="font-semibold text-slate-900 block mb-1">
                Critical Exception Threshold (%)
              </label>
              <p className="text-slate-500 text-[11px] mb-2">Dispatches critical case requiring immediate production inspection</p>
              <div className="flex items-center gap-2">
                <input
                  id="ach-critical-input"
                  type="number"
                  step="0.5"
                  min="30"
                  max="95"
                  disabled={!canConfigureThresholds}
                  value={formData.min_target_achievement_critical}
                  onChange={(e) => {
                    setHasEditedValues(true);
                    setFormData({
                      ...formData,
                      min_target_achievement_critical: parseFloat(e.target.value) || 0
                    });
                  }}
                  className="eb-input w-28 px-3 py-1.5 font-mono font-bold text-slate-900"
                />
                <span className="font-medium text-slate-600">% achievement</span>
              </div>
            </div>
          </div>
        </div>

        {/* Stage-Wise Fiber Wastage Limits */}
        <div className="eb-section-card p-5">
          <div className="flex items-center justify-between mb-1">
            <h2 className="text-sm font-bold text-slate-900">Stage-Specific Fiber Wastage (%) Ceilings</h2>
            <span className="text-xs font-mono text-slate-500">Formula: ((Input - Output) / Input) × 100</span>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            Each spinning stage has unique physical fiber trash removal characteristics. Only the currently selected Production Stage(s) ({stageSummaryBadgeText}) will be updated on save; unselected stages stay untouched.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {SPINNING_STAGES.map((stage) => {
              const thresh = formData.stage_wastage_thresholds[stage] || { warning_pct: 3.0, critical_pct: 5.0 };
              const isSelectedStageCard = selectedStages.includes(stage);
              return (
                <div
                  key={stage}
                  className={`p-3.5 rounded-lg border text-xs transition-colors ${
                    isSelectedStageCard
                      ? 'border-blue-400 bg-blue-50/30 ring-1 ring-blue-200'
                      : 'border-slate-200 bg-slate-50/40 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-bold text-slate-900">{stage}</span>
                    {isSelectedStageCard ? (
                      <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-semibold">
                        Selected
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleStage(stage)}
                        className="text-[10px] font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        Include stage
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-amber-700 font-medium">Warning Limit:</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="20"
                          disabled={!isSelectedStageCard || !canConfigureThresholds}
                          value={thresh.warning_pct}
                          onChange={(e) => handleStageChange(stage, 'warning_pct', parseFloat(e.target.value) || 0)}
                          className="w-16 px-2 py-1 border border-slate-300 rounded font-mono text-right text-xs bg-white disabled:bg-slate-100 disabled:text-slate-500"
                        />
                        <span className="text-slate-500 font-mono">%</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-rose-700 font-semibold">Critical Limit:</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="25"
                          disabled={!isSelectedStageCard || !canConfigureThresholds}
                          value={thresh.critical_pct}
                          onChange={(e) => handleStageChange(stage, 'critical_pct', parseFloat(e.target.value) || 0)}
                          className="w-16 px-2 py-1 border border-slate-300 rounded font-mono font-bold text-right text-xs bg-white disabled:bg-slate-100 disabled:text-slate-500"
                        />
                        <span className="text-slate-500 font-mono">%</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Downtime & Operational Quality Controls */}
        <div className="eb-section-card p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1">
            <h2 className="text-sm font-bold text-slate-900">Machine Stoppage &amp; Data Quality Flags</h2>
            <span className="text-[11px] font-mono text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-lg">
              Scoped Downtime: {stageSummaryBadgeText} · {selectedShifts.length} shift(s) · {selectedMachines.length} machine(s)
            </span>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            Thresholds for downtime stoppages per 8-hour shift and physical validation checks.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs mb-4">
            <div className="eb-subcard">
              <label htmlFor="downtime-warning-input" className="font-semibold text-slate-900 block mb-1">
                Warning Downtime per Shift (Minutes)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="downtime-warning-input"
                  type="number"
                  min="10"
                  max="240"
                  disabled={!canConfigureThresholds}
                  value={formData.max_downtime_warning_mins}
                  onChange={(e) => {
                    setHasEditedValues(true);
                    setFormData({ ...formData, max_downtime_warning_mins: parseInt(e.target.value, 10) || 0 });
                  }}
                  className="eb-input w-24 px-3 py-1.5 font-mono"
                />
                <span className="text-slate-600 font-medium">minutes</span>
              </div>
            </div>

            <div className="eb-subcard">
              <label htmlFor="downtime-critical-input" className="font-semibold text-slate-900 block mb-1">
                Critical Downtime per Shift (Minutes)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="downtime-critical-input"
                  type="number"
                  min="20"
                  max="480"
                  disabled={!canConfigureThresholds}
                  value={formData.max_downtime_critical_mins}
                  onChange={(e) => {
                    setHasEditedValues(true);
                    setFormData({ ...formData, max_downtime_critical_mins: parseInt(e.target.value, 10) || 0 });
                  }}
                  className="eb-input w-24 px-3 py-1.5 font-mono font-bold"
                />
                <span className="text-slate-600 font-medium">minutes</span>
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
            <label className="flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={formData.flag_negative_wastage}
                disabled={!canConfigureThresholds}
                onChange={(e) => {
                  setHasEditedValues(true);
                  setFormData({ ...formData, flag_negative_wastage: e.target.checked });
                }}
                className="rounded border-slate-300"
              />
              <span className="font-medium">Flag Negative Wastage (Output &gt; Input) as calibration anomaly</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={formData.enforce_unique_shift_machine_stage}
                disabled={!canConfigureThresholds}
                onChange={(e) => {
                  setHasEditedValues(true);
                  setFormData({ ...formData, enforce_unique_shift_machine_stage: e.target.checked });
                }}
                className="rounded border-slate-300"
              />
              <span className="font-medium">Enforce Unique Key (prevent duplicate entries for machine + shift + stage on same date)</span>
            </label>
          </div>
        </div>

        {/* Persisted Scoped Threshold Overrides Summary */}
        {scopedRuleEntries.length > 0 && (
          <div className="eb-section-card">
            <div className="eb-section-header">
              <div className="flex items-center gap-2.5">
                <Sliders className="w-5 h-5 text-sky-300" />
                <div>
                  <h2 className="eb-section-title">
                    Persisted Stage / Shift / Machine Threshold Overrides ({scopedRuleEntries.length})
                  </h2>
                  <p className="text-xs text-sky-200 mt-0.5">
                    Customized limits apply strictly to the listed combinations; all others use factory defaults.
                  </p>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="eb-table-head">
                  <tr>
                    <th className="px-4 py-3">Production Stage</th>
                    <th className="px-3 py-3">Shift</th>
                    <th className="px-3 py-3">Machine</th>
                    <th className="px-3 py-3">Achievement (Warn / Crit)</th>
                    <th className="px-3 py-3">Wastage (Warn / Crit)</th>
                    <th className="px-3 py-3">Downtime (Warn / Crit)</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {scopedRuleEntries.map(([key, entry]) => (
                    <tr key={key} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 font-semibold text-slate-900">{entry.stage_name}</td>
                      <td className="px-3 py-3 text-slate-700">{formatShiftLabel(entry.shift_name)}</td>
                      <td className="px-3 py-3 font-mono font-semibold text-blue-700">{entry.machine_id}</td>
                      <td className="px-3 py-3 font-mono tabular-nums">
                        {entry.min_target_achievement_warning}% / {entry.min_target_achievement_critical}%
                      </td>
                      <td className="px-3 py-3 font-mono tabular-nums">
                        {entry.wastage_warning_pct}% / {entry.wastage_critical_pct}%
                      </td>
                      <td className="px-3 py-3 font-mono tabular-nums">
                        {entry.max_downtime_warning_mins}m / {entry.max_downtime_critical_mins}m
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleLoadScopedRule(entry)}
                          className="text-blue-600 hover:underline font-semibold cursor-pointer"
                        >
                          Load Scope
                        </button>
                        {canConfigureThresholds && (
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleRevertSingleScope(key)}
                            className="inline-flex items-center gap-1 text-rose-600 hover:underline font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Revert</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Save Bar */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={isSaving || !canConfigureThresholds}
            className="eb-btn-primary px-6 py-2.5"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? 'Applying & Re-evaluating...' : 'Save & Re-evaluate Exception Rules'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
