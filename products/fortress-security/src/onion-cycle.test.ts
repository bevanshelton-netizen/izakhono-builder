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
state = advanceOnionCycle(state, {
  reference: 'test-1-failed', actor: 'guardian', occurredAt: at, result: 'FAIL',
});
assert.equal(state.status, 'BLOCKED');
assert.equal(currentPhase(state), 'TEST');
assert.equal(state.evidence.at(-1)?.result, 'FAIL');
state = advanceOnionCycle(state, {
  reference: 'test-1-retest', actor: 'guardian', occurredAt: at, result: 'PASS',
});
assert.equal(state.status, 'IN_PROGRESS');
assert.equal(currentPhase(state), 'VALIDATE');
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
const redacted = advanceOnionCycle(createOnionCycle(at), {
  reference: 'https://example.invalid/check?token=abc123', actor: 'test', occurredAt: at,
  result: 'OBSERVED', notes: 'Authorization: Bearer abc123 password=hunter2 api_key=key-value',
});
assert.doesNotMatch(redacted.evidence[0].reference, /abc123/);
assert.doesNotMatch(redacted.evidence[0].notes || '', /abc123|hunter2|key-value/);

let hardened = createOnionCycle(at);
for (const phase of ['DISCOVER', 'INSPECT', 'TEST', 'VALIDATE'] as const) {
  hardened = advanceOnionCycle(hardened, {
    reference: phase, actor: 'test', occurredAt: at, result: 'PASS',
  });
}
assert.throws(() => advanceOnionCycle(hardened, {
  reference: 'change-1', actor: 'test', occurredAt: at, result: 'PASS',
}), /approval reference/);
hardened = advanceOnionCycle(hardened, {
  reference: 'change-1-failed', actor: 'test', occurredAt: at, result: 'FAIL', approvalReference: 'owner-approval-001',
});
assert.equal(hardened.status, 'BLOCKED');
assert.equal(currentPhase(hardened), 'HARDEN');
hardened = advanceOnionCycle(hardened, {
  reference: 'change-1-applied', actor: 'test', occurredAt: at, result: 'PASS', approvalReference: 'owner-approval-002',
});
assert.equal(hardened.status, 'IN_PROGRESS');
assert.equal(currentPhase(hardened), 'RETEST');
for (const phase of ['RETEST', 'DOCUMENT'] as const) {
  hardened = advanceOnionCycle(hardened, { reference: phase, actor: 'test', occurredAt: at, result: 'PASS' });
}
assert.equal(currentPhase(hardened), 'VERIFY');
hardened = advanceOnionCycle(hardened, { reference: 'verify-dependencies-missing', actor: 'test', occurredAt: at, result: 'PASS', dependenciesVerified: false });
assert.equal(hardened.status, 'BLOCKED');
assert.equal(currentPhase(hardened), 'VERIFY');
assert.equal(hardened.evidence.at(-1)?.dependenciesVerified, false);
hardened = advanceOnionCycle(hardened, { reference: 'verify-dependencies-confirmed', actor: 'test', occurredAt: at, result: 'PASS', dependenciesVerified: true });
assert.equal(hardened.status, 'IN_PROGRESS');

console.log('FORTRESS recursive onion-cycle tests: PASS');
