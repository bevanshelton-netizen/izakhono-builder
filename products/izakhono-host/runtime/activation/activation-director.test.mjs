import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateActivation, buildActivationPlan, INPUT_SCHEMA } from './activation-director.mjs';

const now = Date.parse('2026-12-07T12:00:00.000Z');
const digest = `sha256:${'a'.repeat(64)}`;
const hostId = 'owned-runtime-01';
const scope = `host-activation:${hostId}`;

function approval(scopeValue) {
  return { status: 'approved', authority: 'FORTRESS', verified: true, scope: scopeValue, approval_ref: 'fortress-approval-001', expires_at: '2026-12-08T12:00:00.000Z' };
}
function evidence(source, subject = {}) {
  return { verified: true, independent: true, evidence_id: `evidence-${source}`, source, observed_at: '2026-12-07T11:30:00.000Z', subject: { node_id: 'NODE01', execution_host_id: hostId, release_digest: digest, ...subject } };
}
function completeInput() {
  const items = Object.fromEntries(['source_ci','host_ownership','host_preflight','security_baseline','backup_restore','runtime_health','public_dns','tls','content'].map(key => [key, evidence(`independent-${key}`)]));
  return {
    schema: INPUT_SCHEMA,
    node: { id: 'NODE01', identity_type: 'software-runtime' },
    execution_host: { id: hostId, kind: 'virtual', ownership: 'owned', capacity: { vcpu: 8, ram_gib: 16, storage_gib: 250, static_ipv4: true, docker_compose: true, persistent_storage: true, firewall_control: true } },
    release: { digest },
    approvals: { owner: approval(scope) },
    evidence: items
  };
}

test('complete evidence packet becomes eligible for trusted final review, never self-declares LIVE', () => {
  const result = evaluateActivation(completeInput(), { now });
  assert.equal(result.decision, 'READY_FOR_TRUSTED_FINALIZATION');
  assert.equal(result.ready_for_final_review, true);
  assert.equal(result.public_live, false);
  assert.equal(result.promotion_authorized, false);
  assert.equal(result.blockers.length, 0);
  assert.equal(result.node.identity_type, 'software-runtime');
});

test('NODE01 rejects non-canonical identity types, including physical and legacy software labels', () => {
  for (const identityType of ['physical', 'software', 'server', 'vm']) {
    const input = completeInput();
    input.node.identity_type = identityType;
    const result = evaluateActivation(input, { now });
    assert.equal(result.public_live, false);
    assert.ok(result.blockers.some(item => item.gate === 'node_identity'));
  }
});

test('missing owner approval blocks all production acceptance', () => {
  const input = completeInput();
  delete input.approvals.owner;
  assert.equal(evaluateActivation(input, { now }).ready_for_final_review, false);
});

test('external compute requires FORTRESS approval and explicit ZAR cost approval', () => {
  const input = completeInput();
  input.execution_host.ownership = 'approved-external';
  input.execution_host.cost = { approved: true, monthly_minor: 250000, currency: 'ZAR' };
  input.approvals.external_capacity = approval(`external-capacity:${hostId}`);
  assert.equal(evaluateActivation(input, { now }).ready_for_final_review, true);
  delete input.approvals.external_capacity;
  assert.equal(evaluateActivation(input, { now }).ready_for_final_review, false);
});

test('stale evidence cannot pass final review', () => {
  const input = completeInput();
  input.evidence.tls.observed_at = '2026-12-05T00:00:00.000Z';
  const result = evaluateActivation(input, { now });
  assert.equal(result.ready_for_final_review, false);
  assert.ok(result.blockers.some(item => item.gate === 'tls' && item.reason === 'evidence_missing_or_stale'));
});

test('evidence for another host or release cannot be replayed', () => {
  const input = completeInput();
  input.evidence.runtime_health.subject.execution_host_id = 'other-host';
  const result = evaluateActivation(input, { now });
  assert.equal(result.ready_for_final_review, false);
  assert.ok(result.blockers.some(item => item.gate === 'runtime_health' && item.reason === 'evidence_subject_mismatch'));
});

test('operator self-report is not independent acceptance evidence', () => {
  const input = completeInput();
  input.evidence.public_dns.source = 'operator-self-report';
  const result = evaluateActivation(input, { now });
  assert.equal(result.ready_for_final_review, false);
  assert.ok(result.blockers.some(item => item.gate === 'public_dns'));
});

test('undersized host cannot pass production capacity', () => {
  const input = completeInput();
  input.execution_host.capacity.ram_gib = 8;
  const result = evaluateActivation(input, { now });
  assert.equal(result.ready_for_final_review, false);
  assert.ok(result.blockers.some(item => item.gate === 'capacity'));
});

test('external fallback without cost approval is blocked', () => {
  const input = completeInput();
  input.execution_host.ownership = 'approved-external';
  input.approvals.external_capacity = approval(`external-capacity:${hostId}`);
  input.execution_host.cost = { approved: false, monthly_minor: 0, currency: 'ZAR' };
  const result = evaluateActivation(input, { now });
  assert.equal(result.ready_for_final_review, false);
  assert.ok(result.blockers.some(item => item.gate === 'cost_approval'));
});

test('plan mode never authorizes provisioning, DNS changes or spending', () => {
  const plan = buildActivationPlan({ schema: INPUT_SCHEMA }, { now });
  assert.equal(plan.execution_mode, 'PLAN_ONLY');
  assert.equal(plan.no_automatic_purchase, true);
  assert.equal(plan.no_automatic_dns_cutover, true);
  assert.equal(plan.no_live_claim_without_independent_evidence, true);
});
