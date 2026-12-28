import assert from 'node:assert/strict';
import {
  advanceOnionCycle,
  createOnionCycle,
  currentLayer,
  currentPhase,
  FORTRESS_LAYERS,
  LAYER_PHASES,
  reopenLayer,
} from './onion-cycle.js';

const at = '2026-12-28T16:00:00.000Z';
let state = createOnionCycle(at);
assert.equal(currentLayer(state), 'EXTERNAL_EXPOSURE');
assert.equal(currentPhase(state), 'DISCOVER');

for (const phase of ['DISCOVER', 'INSPECT'] as const) {
  state = advanceOnionCycle(state, {
    reference: phase, actor: 'guardian', occurredAt: at, result: 'OBSERVED',
  });
}
assert.equal(currentPhase(state), 'TEST');
assert.throws(() => advanceOnionCycle(state, {
  reference: 'test-1', actor: 'guardian', occurredAt: at, result: 'FAIL',
}), /must pass/);
state = createOnionCycle(at);

for (let layerIndex = 0; layerIndex < FORTRESS_LAYERS.length; layerIndex += 1) {
  for (let phaseIndex = 0; phaseIndex < LAYER_PHASES.length; phaseIndex += 1) {
    const phase = currentPhase(state);
    const input = {
      reference: `cycle-1-layer-${layerIndex}-phase-${phaseIndex}`,
      actor: 'FORTRESS_TEST',
      occurredAt: at,
      result: 'PASS' as const,
      ...(phase === 'HARDEN' ? { approvalReference: 'owner-approval-001' } : {}),
      ...(phase === 'VERIFY' ? { dependenciesVerified: true } : {}),
    };
    state = advanceOnionCycle(state, input);
  }
}
assert.equal(state.cycleNumber, 2);
assert.equal(state.layerIndex, 0);
assert.equal(state.phaseIndex, 0);
assert.equal(state.completedCycles.length, 1);
assert.equal(state.completedCycles[0].evidenceCount, FORTRESS_LAYERS.length * LAYER_PHASES.length);
assert.equal(currentLayer(state), 'EXTERNAL_EXPOSURE');
assert.equal(currentPhase(state), 'DISCOVER');

const evidenceBeforeReopen = state.evidence.length;
state = reopenLayer(state, 'DATA_PROTECTION', 'New database advisory requires reassessment');
assert.equal(currentLayer(state), 'DATA_PROTECTION');
assert.equal(currentPhase(state), 'DISCOVER');
assert.equal(state.reopenCount, 1);
assert.equal(state.evidence.length, evidenceBeforeReopen);
assert.throws(() => reopenLayer(state, 'DATA_PROTECTION', '  '), /reason is required/);

let hardened = createOnionCycle(at);
for (const phase of ['DISCOVER', 'INSPECT', 'TEST', 'VALIDATE'] as const) {
  hardened = advanceOnionCycle(hardened, {
    reference: phase, actor: 'test', occurredAt: at, result: 'PASS',
  });
}
assert.throws(() => advanceOnionCycle(hardened, {
  reference: 'change-1', actor: 'test', occurredAt: at, result: 'PASS',
}), /approval reference/);

console.log('FORTRESS recursive onion-cycle tests: PASS');
