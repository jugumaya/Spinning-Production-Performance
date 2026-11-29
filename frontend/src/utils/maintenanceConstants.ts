/**
 * Standard machine stoppage reason codes and client-side MTTR / downtime aggregation helpers.
 */
import { DowntimeReasonCode, MaintenanceIncident, MaintenanceSummary, SpinningStage } from '../types/index.ts';

// Standardized stoppage reason codes used in incident logging and root-cause pareto summaries
export const STANDARD_REASON_CODES: DowntimeReasonCode[] = [
  // Electrical
  {
    code: 'ELEC-INV',
    category: 'Electrical',
    name: 'VFD Inverter Frequency Trip',
    description: 'Variable frequency drive controller faulted due to thermal overload or voltage spike.',
    default_type: 'unscheduled'
  },
  {
    code: 'ELEC-MTR',
    category: 'Electrical',
    name: 'Main Spindle Motor Overheat',
    description: 'Motor winding temperature sensor exceeded safety cutoff limits.',
    default_type: 'unscheduled'
  },
  {
    code: 'ELEC-SEN',
    category: 'Electrical',
    name: 'Optical Sliver / End-Break Sensor Fault',
    description: 'Photoelectric stop-motion sensor misaligned or lens blinded by cotton fly.',
    default_type: 'unscheduled'
  },
  {
    code: 'ELEC-PWR',
    category: 'Electrical',
    name: 'Transformer Phase Fluctuation',
    description: 'Grid supply phase drop or power generator switchover delay.',
    default_type: 'unscheduled'
  },

  // Mechanical
  {
    code: 'MECH-BRG',
    category: 'Mechanical',
    name: 'Roller Bearing Failure / Seizure',
    description: 'High-speed drafting or spindle bolster bearing excessive vibration/noise.',
    default_type: 'unscheduled'
  },
  {
    code: 'MECH-BLT',
    category: 'Mechanical',
    name: 'Spindle Tape / Flat Drive Belt Snap',
    description: 'Transmission belt snapped or tensioner pulley jumped groove.',
    default_type: 'unscheduled'
  },
  {
    code: 'MECH-TRV',
    category: 'Mechanical',
    name: 'Ring Traveler Distortion / Track Jam',
    description: 'Worn traveler caught on ring flange resulting in repeated yarn breaks.',
    default_type: 'unscheduled'
  },
  {
    code: 'MECH-GEAR',
    category: 'Mechanical',
    name: 'Draft Gearbox Mesh Disengagement',
    description: 'Change gear teeth worn or pinion lock loosened during run.',
    default_type: 'unscheduled'
  },
  {
    code: 'MECH-DOFF',
    category: 'Mechanical',
    name: 'Auto-Doffer Gripper Bar Stoppage',
    description: 'Pneumatic cylinder gripper arm failed to seat empty bobbins.',
    default_type: 'unscheduled'
  },

  // Pneumatic
  {
    code: 'PNEU-PRS',
    category: 'Pneumatic',
    name: 'Pneumatic Header Pressure Drop',
    description: 'Central compressor line dropped below required 6.0 Bar threshold.',
    default_type: 'unscheduled'
  },
  {
    code: 'PNEU-SUC',
    category: 'Pneumatic',
    name: 'Flute Suction Vacuum Drop',
    description: 'Broken-end collector duct clogged with micro-dust and lint fibers.',
    default_type: 'unscheduled'
  },

  // Preventive / Routine (Scheduled)
  {
    code: 'PREV-LUB',
    category: 'Preventive / Routine',
    name: 'Scheduled Spindle & Bearing Lubrication',
    description: 'Weekly ISO VG 10 high-speed synthetic oil flushing and bolster greasing.',
    default_type: 'scheduled'
  },
  {
    code: 'PREV-CLOTH',
    category: 'Preventive / Routine',
    name: 'Card Cylinder Wire Dressing & Grinding',
    description: 'Planned grinding stone pass to resharpen carding metallic wire teeth.',
    default_type: 'scheduled'
  },
  {
    code: 'PREV-COT',
    category: 'Preventive / Routine',
    name: 'Drafting Top Roller Cot Buffing',
    description: 'Precision centerless grinding to restore synthetic rubber cot roundness.',
    default_type: 'scheduled'
  },
  {
    code: 'PREV-CAL',
    category: 'Preventive / Routine',
    name: 'Tension Gauge & Draft Ratio Calibration',
    description: 'Scheduled electronic alignment of drafting nip points and gauge settings.',
    default_type: 'scheduled'
  },

  // Operational / Cleaning
  {
    code: 'OPS-CLEAN',
    category: 'Operational / Cleaning',
    name: 'Shift-End Lint & Apron Scouring',
    description: 'High-pressure vacuuming and cleaning of waste under-casings.',
    default_type: 'scheduled'
  },
  {
    code: 'OPS-LOT',
    category: 'Operational / Cleaning',
    name: 'Yarn Count / Lot Changeover',
    description: 'Draining previous sliver/roving, resetting draft gears, and creeling new lot.',
    default_type: 'scheduled'
  },

  // Raw Material / Jam
  {
    code: 'RAW-JAM',
    category: 'Raw Material / Jam',
    name: 'Licker-in Chute Jam',
    description: 'Heavy cotton trash chunk or dense bale tuft jammed card opening roller.',
    default_type: 'unscheduled'
  },
  {
    code: 'RAW-WRAP',
    category: 'Raw Material / Jam',
    name: 'Drafting Roller Lap Wrapping',
    description: 'Static electricity or moisture caused roving sliver to wrap around steel roller.',
    default_type: 'unscheduled'
  }
];

// Default machine-to-stage assignment lookup used when logging manual maintenance incidents
export const MACHINE_STAGE_MAPPING: Record<string, SpinningStage> = {
  'BR-01': 'Blow Room',
  'BR-02': 'Blow Room',
  'CD-01': 'Carding',
  'CD-02': 'Carding',
  'CD-03': 'Carding',
  'DR-01': 'Drawing',
  'DR-02': 'Drawing',
  'SX-01': 'Simplex',
  'SX-02': 'Simplex',
  'RF-01': 'Ring Spinning',
  'RF-02': 'Ring Spinning',
  'RF-03': 'Ring Spinning',
  'RF-04': 'Ring Spinning',
  'RF-08': 'Ring Spinning',
  'WN-01': 'Winding',
  'WN-02': 'Winding'
};

export const PLANT_MACHINES = Object.keys(MACHINE_STAGE_MAPPING);

/**
 * Compute client-side downtime KPIs (scheduled vs unscheduled shares, unscheduled MTTR,
 * top stoppage reason code, and highest-downtime machine) for filtered maintenance views.
 */
export function computeMaintenanceSummary(incidents: MaintenanceIncident[]): MaintenanceSummary {
  const total = incidents.length;
  let totalDowntime = 0;
  let scheduledDowntime = 0;
  let unscheduledDowntime = 0;
  let inProgressCount = 0;
  let resolvedCount = 0;
  let scheduledCount = 0;

  const reasonCounts: Record<string, number> = {};
  const machineDowntimes: Record<string, number> = {};
  let unscheduledIncidentsCount = 0;

  incidents.forEach(inc => {
    totalDowntime += inc.duration_mins;
    machineDowntimes[inc.machine_id] = (machineDowntimes[inc.machine_id] || 0) + inc.duration_mins;
    reasonCounts[inc.reason_code] = (reasonCounts[inc.reason_code] || 0) + 1;

    if (inc.downtime_type === 'scheduled') {
      scheduledDowntime += inc.duration_mins;
    } else {
      unscheduledDowntime += inc.duration_mins;
      unscheduledIncidentsCount++;
    }

    if (inc.status === 'In Progress') inProgressCount++;
    else if (inc.status === 'Resolved') resolvedCount++;
    else if (inc.status === 'Scheduled') scheduledCount++;
  });

  const scheduledPct = totalDowntime > 0 ? Number(((scheduledDowntime / totalDowntime) * 100).toFixed(1)) : 0;
  const unscheduledPct = totalDowntime > 0 ? Number(((unscheduledDowntime / totalDowntime) * 100).toFixed(1)) : 0;

  const mttr = unscheduledIncidentsCount > 0
    ? Number((unscheduledDowntime / unscheduledIncidentsCount).toFixed(1))
    : 0;

  let mostFrequentReason = 'N/A';
  let maxReasonCount = 0;
  Object.entries(reasonCounts).forEach(([code, count]) => {
    if (count > maxReasonCount) {
      maxReasonCount = count;
      mostFrequentReason = code;
    }
  });

  let highestDowntimeMachine = 'N/A';
  let maxMachineDowntime = 0;
  Object.entries(machineDowntimes).forEach(([mId, dt]) => {
    if (dt > maxMachineDowntime) {
      maxMachineDowntime = dt;
      highestDowntimeMachine = mId;
    }
  });

  return {
    total_incidents: total,
    total_downtime_mins: totalDowntime,
    scheduled_downtime_mins: scheduledDowntime,
    unscheduled_downtime_mins: unscheduledDowntime,
    scheduled_percentage: scheduledPct,
    unscheduled_percentage: unscheduledPct,
    mttr_mins: mttr,
    in_progress_count: inProgressCount,
    resolved_count: resolvedCount,
    scheduled_count: scheduledCount,
    most_frequent_reason: mostFrequentReason,
    highest_downtime_machine: highestDowntimeMachine
  };
}
