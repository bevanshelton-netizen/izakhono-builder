const PRIORITY = Object.freeze({
  OWNER: 0,
  CONTROL_PLANE: 1,
  PRODUCTION_CRITICAL: 2,
  BACKGROUND: 3,
  BEST_EFFORT: 4,
});

const PRIORITY_NAMES = new Map([
  [0, 'P0_OWNER'],
  [1, 'P1_CONTROL_PLANE'],
  [2, 'P2_PRODUCTION_CRITICAL'],
  [3, 'P3_BACKGROUND'],
  [4, 'P4_BEST_EFFORT'],
]);

function priorityOf(task) {
  const value = task.priority;
  if (Number.isInteger(value) && PRIORITY_NAMES.has(value)) return value;
  const match = [...PRIORITY_NAMES.entries()].find(([, name]) => name === value);
  if (match) return match[0];
  throw new Error(`Unknown or missing workload priority: ${String(value)}`);
}

function byPriorityThenAge(a, b) {
  const difference = priorityOf(a) - priorityOf(b);
  if (difference) return difference;
  return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
}

/**
 * Pure scheduling planner. It never starts/stops processes itself.
 * The runtime executor must acknowledge checkpoint/drain actions before
 * treating a pre-empted slot as free.
 */
export function planPrioritySchedule({
  capacity = {},
  reservations = {},
  running = [],
  queued = [],
} = {}) {
  const totalSlots = Number(capacity.totalSlots);
  if (!Number.isSafeInteger(totalSlots) || totalSlots < 1) {
    throw new Error('capacity.totalSlots must be a positive integer from verified capacity telemetry');
  }

  const ownerReservedSlots = reservations.ownerSlots ?? 2;
  const controlPlaneReservedSlots = reservations.controlPlaneSlots ?? 2;
  if (!Number.isSafeInteger(ownerReservedSlots) || ownerReservedSlots < 1 ||
      !Number.isSafeInteger(controlPlaneReservedSlots) || controlPlaneReservedSlots < 1 ||
      ownerReservedSlots + controlPlaneReservedSlots > totalSlots) {
    throw new Error('owner and control-plane reservations must be positive integers within total capacity');
  }
  if (running.length > totalSlots) throw new Error('running workload count exceeds verified total capacity');

  const active = running.map(task => ({ ...task, priorityValue: priorityOf(task) }));
  const waiting = queued.map(task => ({ ...task, priorityValue: priorityOf(task) })).sort(byPriorityThenAge);
  const sharedSlots = totalSlots - ownerReservedSlots - controlPlaneReservedSlots;

  const ownerActive = active.filter(task => task.priorityValue === PRIORITY.OWNER).length;
  const controlActive = active.filter(task => task.priorityValue === PRIORITY.CONTROL_PLANE).length;
  const nonReservedActive = active.filter(task => task.priorityValue >= PRIORITY.PRODUCTION_CRITICAL).length;
  let ownerReservedFree = Math.max(0, ownerReservedSlots - ownerActive);
  let controlReservedFree = Math.max(0, controlPlaneReservedSlots - controlActive);
  const sharedUsed = Math.max(0, active.length - Math.min(ownerActive, ownerReservedSlots) -
    Math.min(controlActive, controlPlaneReservedSlots));
  let totalFree = totalSlots - active.length;
  let sharedFree = Math.max(0, sharedSlots - sharedUsed);

  const start = [];
  const defer = [];
  const preempt = [];
  const preemptRequested = new Set();

  for (const task of waiting) {
    if (totalFree <= 0) {
      if (task.priorityValue <= PRIORITY.CONTROL_PLANE) {
        const candidate = active
          .filter(item => item.priorityValue > task.priorityValue && item.checkpointable === true && !preemptRequested.has(item.taskId))
          .sort((a, b) => b.priorityValue - a.priorityValue)[0];
        if (candidate) {
          preemptRequested.add(candidate.taskId);
          preempt.push({
            taskId: candidate.taskId,
            requestedBy: task.taskId,
            action: 'checkpoint_then_release',
            reason: task.priorityValue === PRIORITY.OWNER
              ? 'protect-owner-interactive-capacity'
              : 'protect-control-plane-capacity',
          });
        }
      }
      defer.push({ taskId: task.taskId, reason: 'capacity-reserved-or-awaiting-safe-checkpoint' });
      continue;
    }

    if (task.priorityValue >= PRIORITY.PRODUCTION_CRITICAL) {
      if (sharedFree <= 0) {
        defer.push({ taskId: task.taskId, reason: 'owner-and-control-plane-reservations-protected' });
        continue;
      }
      sharedFree -= 1;
    } else if (task.priorityValue === PRIORITY.OWNER) {
      if (ownerReservedFree > 0) {
        ownerReservedFree -= 1;
      } else if (sharedFree > 0) {
        sharedFree -= 1;
      } else {
        defer.push({ taskId: task.taskId, reason: 'owner-reservation-and-shared-capacity-exhausted' });
        continue;
      }
    } else if (task.priorityValue === PRIORITY.CONTROL_PLANE) {
      if (controlReservedFree > 0) {
        controlReservedFree -= 1;
      } else if (sharedFree > 0) {
        sharedFree -= 1;
      } else {
        defer.push({ taskId: task.taskId, reason: 'control-plane-reservation-and-shared-capacity-exhausted' });
        continue;
      }
    }

    start.push({ taskId: task.taskId, priority: PRIORITY_NAMES.get(task.priorityValue) });
    totalFree -= 1;
  }

  return {
    contract: 'izakhono.runtime-priority-plan/v1',
    mode: 'plan-only',
    totalSlots,
    reservations: {
      ownerSlots: ownerReservedSlots,
      controlPlaneSlots: controlPlaneReservedSlots,
      sharedSlots,
    },
    running: {
      total: active.length,
      owner: ownerActive,
      controlPlane: controlActive,
      other: nonReservedActive,
    },
    start,
    preempt,
    defer,
    guarantees: {
      backgroundCannotConsumeOwnerReservation: true,
      backgroundCannotConsumeControlPlaneReservation: true,
      preemptionRequiresCheckpointableWorkload: true,
      preemptionMustBeAcknowledgedBeforeSlotReuse: true,
      noAutomaticExternalProviderFallback: true,
    },
  };
}

export { PRIORITY };
