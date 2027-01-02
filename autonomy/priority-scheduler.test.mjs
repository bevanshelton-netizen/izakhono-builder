import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planPrioritySchedule } from './priority-scheduler.mjs';

const pool = JSON.parse(fs.readFileSync(new URL('../infra/runtime-fabric/runtime-pool.target.json', import.meta.url), 'utf8'));
assert.equal(pool.target.initialLogicalSlots, 50);
assert.equal(pool.target.maximumLogicalSlots, null);
assert.equal(pool.reservations.ownerInteractiveSlots, 2);
assert.equal(pool.reservations.controlPlaneAndSecuritySlots, 2);
assert.equal(pool.expansion.allowAutomaticPurchase, false);
assert.equal(pool.expansion.allowUnapprovedExternalCapacity, false);
assert.equal(pool.externalFallback, 'disabled');
assert.equal(pool.status, 'design-target-not-provisioned');

const plan = (input) => planPrioritySchedule(input);

{
  const result = plan({
    capacity: { totalSlots: 50 },
    running: Array.from({ length: 46 }, (_, i) => ({
      taskId: `batch-${i}`, priority: 'P3_BACKGROUND', checkpointable: true,
    })),
    queued: [
      { taskId: 'owner-command', priority: 'P0_OWNER' },
      { taskId: 'control-plane-reconcile', priority: 'P1_CONTROL_PLANE' },
      { taskId: 'another-batch', priority: 'P4_BEST_EFFORT' },
    ],
  });
  assert.deepEqual(result.start.map(item => item.taskId), ['owner-command', 'control-plane-reconcile']);
  assert.deepEqual(result.defer, [{
    taskId: 'another-batch',
    reason: 'owner-and-control-plane-reservations-protected',
  }]);
}

{
  const result = plan({
    capacity: { totalSlots: 4 },
    reservations: { ownerSlots: 1, controlPlaneSlots: 1 },
    running: [
      { taskId: 'batch-1', priority: 'P4_BEST_EFFORT', checkpointable: true },
      { taskId: 'batch-2', priority: 'P3_BACKGROUND', checkpointable: false },
      { taskId: 'batch-3', priority: 'P2_PRODUCTION_CRITICAL', checkpointable: true },
      { taskId: 'control', priority: 'P1_CONTROL_PLANE', checkpointable: false },
    ],
    queued: [{ taskId: 'owner', priority: 'P0_OWNER' }],
  });
  assert.equal(result.preempt.length, 1);
  assert.equal(result.preempt[0].taskId, 'batch-1');
  assert.equal(result.preempt[0].action, 'checkpoint_then_release');
  assert.equal(result.start.length, 0, 'slot is not reusable until checkpoint is acknowledged');
}

{
  const result = plan({
    capacity: { totalSlots: 6 },
    reservations: { ownerSlots: 2, controlPlaneSlots: 2 },
    running: [
      { taskId: 'owner-1', priority: 'P0_OWNER' },
      { taskId: 'control-1', priority: 'P1_CONTROL_PLANE' },
    ],
    queued: [
      { taskId: 'background-1', priority: 'P3_BACKGROUND' },
      { taskId: 'owner-2', priority: 'P0_OWNER' },
      { taskId: 'control-2', priority: 'P1_CONTROL_PLANE' },
    ],
  });
  assert.deepEqual(result.start.map(item => item.taskId), ['owner-2', 'control-2', 'background-1']);
}

assert.throws(() => plan({ capacity: { totalSlots: 0 } }), /positive integer/);
assert.throws(() => plan({ capacity: { totalSlots: 3 } }), /reservations/);
assert.throws(() => plan({ capacity: { totalSlots: 2 }, reservations: { ownerSlots: 1, controlPlaneSlots: 1 }, running: [{ taskId: 'x', priority: 'unknown' }] }), /Unknown or missing/);

{
  const result = plan({
    capacity: { totalSlots: 6 },
    reservations: { ownerSlots: 2, controlPlaneSlots: 2 },
    queued: [
      { taskId: 'owner-a', priority: 'P0_OWNER' },
      { taskId: 'owner-b', priority: 'P0_OWNER' },
      { taskId: 'owner-c', priority: 'P0_OWNER' },
      { taskId: 'control-a', priority: 'P1_CONTROL_PLANE' },
      { taskId: 'control-b', priority: 'P1_CONTROL_PLANE' },
      { taskId: 'control-c', priority: 'P1_CONTROL_PLANE' },
      { taskId: 'background-a', priority: 'P3_BACKGROUND' },
      { taskId: 'background-b', priority: 'P3_BACKGROUND' },
    ],
  });
  assert.deepEqual(result.start.map(item => item.taskId), [
    'owner-a', 'owner-b', 'owner-c', 'control-a', 'control-b', 'control-c',
  ]);
  assert.deepEqual(result.defer.map(item => item.taskId), ['background-a', 'background-b']);
}

console.log('Runtime priority scheduling tests passed.');
