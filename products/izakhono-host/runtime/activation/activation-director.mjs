#!/usr/bin/env node
import fs from 'node:fs/promises';

export const INPUT_SCHEMA = 'izakhono.host-activation-input/v1';
export const EVIDENCE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const PRODUCTION_CAPACITY = Object.freeze({ vcpu: 8, ram_gib: 16, storage_gib: 250 });

const EVIDENCE = Object.freeze([
  ['source_ci', 'Immutable source and release passed CI'],
  ['host_ownership', 'Execution-host ownership and administrative authority verified'],
  ['host_preflight', 'Execution-host capacity and OS preflight passed'],
  ['security_baseline', 'Host security baseline independently verified'],
  ['backup_restore', 'Encrypted backup restored successfully to an isolated target'],
  ['runtime_health', 'Owned HOST runtime and edge health verified'],
  ['public_dns', 'Public DNS resolves to the approved owned edge'],
  ['tls', 'Public HTTPS certificate and hostname verified'],
  ['content', 'Expected customer content verified over public HTTPS']
]);

const ACTIONS = Object.freeze([
  { id: 'RECONCILE_SOURCE', label: 'Reconcile immutable source, release and CI evidence', gate: 'source_ci', destructive: false },
  { id: 'IDENTIFY_EXECUTION_HOST', label: 'Identify a separate physical or virtual execution host', gate: 'host_ownership', destructive: false },
  { id: 'VERIFY_OWNER_AUTHORITY', label: 'Verify owner authorization through FORTRESS', gate: 'owner_approval', destructive: false },
  { id: 'VERIFY_CAPACITY', label: 'Verify production CPU, memory, storage and network capacity', gate: 'host_preflight', destructive: false },
  { id: 'HARDEN_EXECUTION_HOST', label: 'Apply and independently verify the host security baseline', gate: 'security_baseline', destructive: true },
  { id: 'DEPLOY_OWNED_HOST_RUNTIME', label: 'Deploy the owned HOST runtime using the approved immutable release', gate: 'runtime_health', destructive: true },
  { id: 'PROVE_BACKUP_RESTORE', label: 'Create encrypted backup and restore to an isolated target', gate: 'backup_restore', destructive: true },
  { id: 'VERIFY_PUBLIC_DNS', label: 'Verify public DNS against the approved edge address', gate: 'public_dns', destructive: false },
  { id: 'VERIFY_PUBLIC_TLS', label: 'Verify trusted HTTPS certificate and hostname', gate: 'tls', destructive: false },
  { id: 'VERIFY_CUSTOMER_CONTENT', label: 'Verify expected customer content from an independent network', gate: 'content', destructive: false }
]);

function validDigest(value) {
  return typeof value === 'string' && /^sha256:[a-f0-9]{64}$/i.test(value);
}

function validApproval(approval, scope, now) {
  if (!approval || approval.status !== 'approved' || approval.authority !== 'FORTRESS' || approval.verified !== true) return false;
  if (approval.scope !== scope || !approval.approval_ref) return false;
  const expiry = Date.parse(approval.expires_at || '');
  return Number.isFinite(expiry) && expiry > now;
}

function evidenceResult(item, { nodeId, hostId, digest, now }) {
  if (!item || item.verified !== true || item.independent !== true) return { ok: false, reason: 'missing_or_not_independently_verified' };
  if (!item.evidence_id || !item.source || item.source === 'operator-self-report') return { ok: false, reason: 'missing_independent_source_or_evidence_id' };
  const observed = Date.parse(item.observed_at || '');
  const age = now - observed;
  if (!Number.isFinite(observed) || age < -60_000 || age > EVIDENCE_MAX_AGE_MS) return { ok: false, reason: 'evidence_missing_or_stale' };
  const subject = item.subject || {};
  if (subject.node_id !== nodeId || subject.execution_host_id !== hostId || subject.release_digest !== digest) {
    return { ok: false, reason: 'evidence_subject_mismatch' };
  }
  return { ok: true, evidence_id: String(item.evidence_id).slice(0, 256), source: String(item.source).slice(0, 80), observed_at: new Date(observed).toISOString() };
}

function hostCapacityResult(host) {
  const c = host?.capacity || {};
  const missing = [];
  if (!Number.isFinite(c.vcpu) || c.vcpu < PRODUCTION_CAPACITY.vcpu) missing.push(`vcpu>=${PRODUCTION_CAPACITY.vcpu}`);
  if (!Number.isFinite(c.ram_gib) || c.ram_gib < PRODUCTION_CAPACITY.ram_gib) missing.push(`ram_gib>=${PRODUCTION_CAPACITY.ram_gib}`);
  if (!Number.isFinite(c.storage_gib) || c.storage_gib < PRODUCTION_CAPACITY.storage_gib) missing.push(`storage_gib>=${PRODUCTION_CAPACITY.storage_gib}`);
  for (const key of ['static_ipv4', 'docker_compose', 'persistent_storage', 'firewall_control']) {
    if (c[key] !== true) missing.push(key);
  }
  return { ok: missing.length === 0, missing };
}

export function evaluateActivation(input, options = {}) {
  const now = options.now ?? Date.now();
  const blockers = [];
  const evidence = {};
  if (!input || input.schema !== INPUT_SCHEMA) blockers.push({ gate: 'input', reason: 'unsupported_input_schema' });

  const nodeId = input?.node?.id;
  const host = input?.execution_host;
  const hostId = host?.id;
  const digest = input?.release?.digest;
  if (nodeId !== 'NODE01' || input?.node?.identity_type !== 'software-runtime') blockers.push({ gate: 'node_identity', reason: 'NODE01_must_be_a_logical_software_runtime_identity' });
  if (!hostId || !['physical', 'virtual', 'container-platform'].includes(host?.kind)) blockers.push({ gate: 'execution_host', reason: 'separate_execution_host_not_identified' });
  if (!validDigest(digest)) blockers.push({ gate: 'release', reason: 'immutable_sha256_release_digest_required' });

  const ownerScope = `host-activation:${hostId || 'unidentified'}`;
  if (!validApproval(input?.approvals?.owner, ownerScope, now)) {
    blockers.push({ gate: 'owner_approval', reason: 'FORTRESS_owner_approval_missing_invalid_or_expired' });
  }

  if (host?.ownership !== 'owned') {
    if (host?.ownership !== 'approved-external') blockers.push({ gate: 'capacity_policy', reason: 'owned_first_external_capacity_not_approved' });
    const externalScope = `external-capacity:${hostId || 'unidentified'}`;
    if (!validApproval(input?.approvals?.external_capacity, externalScope, now)) {
      blockers.push({ gate: 'external_capacity_approval', reason: 'FORTRESS_external_fallback_approval_required' });
    }
    const cost = host?.cost || {};
    if (cost.approved !== true || !Number.isSafeInteger(cost.monthly_minor) || cost.monthly_minor <= 0 || cost.currency !== 'ZAR') {
      blockers.push({ gate: 'cost_approval', reason: 'explicit_ZAR_monthly_cost_approval_required' });
    }
  }

  const capacity = hostCapacityResult(host);
  if (!capacity.ok) blockers.push({ gate: 'capacity', reason: 'production_capacity_below_profile', missing: capacity.missing });

  const context = { nodeId, hostId, digest, now };
  for (const [key] of EVIDENCE) {
    const result = evidenceResult(input?.evidence?.[key], context);
    evidence[key] = result;
    if (!result.ok) blockers.push({ gate: key, reason: result.reason });
  }

  const missingGates = new Set(blockers.map(b => b.gate));
  const nextActions = ACTIONS.filter(action => missingGates.has(action.gate)).map(({ id, label, destructive }) => ({ id, label, destructive }));
  const evidencePacketComplete = blockers.length === 0;
  if (evidencePacketComplete) {
    nextActions.push({
      id: 'FINALIZE_ACCEPTANCE_WITH_FORTRESS',
      label: 'Cryptographically verify evidence and authorize release in the trusted FORTRESS authority',
      destructive: false
    });
  }
  return {
    schema: 'izakhono.host-activation-decision/v1',
    evaluated_at: new Date(now).toISOString(),
    node: { id: nodeId || null, identity_type: 'software-runtime' },
    execution_host: { id: hostId || null, kind: host?.kind || null, ownership: host?.ownership || null },
    release_digest: validDigest(digest) ? digest : null,
    decision: evidencePacketComplete ? 'READY_FOR_TRUSTED_FINALIZATION' : 'BLOCKED',
    ready_for_final_review: evidencePacketComplete,
    public_live: false,
    promotion_authorized: false,
    blockers,
    evidence,
    next_actions: nextActions,
    safety: {
      no_infrastructure_was_provisioned: true,
      no_dns_or_traffic_was_changed: true,
      no_secrets_were_read_or_emitted: true,
      external_capacity_requires_explicit_approval: true,
      logical_node_is_not_a_physical_host: true,
      final_live_decision_requires_trusted_fortress_verification: true
    }
  };
}

export function buildActivationPlan(input, options = {}) {
  const decision = evaluateActivation(input, options);
  return {
    schema: 'izakhono.host-activation-plan/v1',
    generated_at: decision.evaluated_at,
    decision: decision.decision,
    target: { node_id: decision.node.id, execution_host_id: decision.execution_host.id, release_digest: decision.release_digest },
    actions: decision.next_actions,
    blockers: decision.blockers,
    execution_mode: 'PLAN_ONLY',
    requires_fortress_approval_for_privileged_actions: true,
    no_automatic_purchase: true,
    no_automatic_dns_cutover: true,
    no_live_claim_without_independent_evidence: true
  };
}

export async function readInput(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const [, , command, file] = process.argv;
  if (!['evaluate', 'plan'].includes(command) || !file) {
    process.stderr.write('Usage: node activation-director.mjs <evaluate|plan> <input.json>\\n');
    process.exit(2);
  }
  try {
    const input = await readInput(file);
    const result = command === 'plan' ? buildActivationPlan(input) : evaluateActivation(input);
    process.stdout.write(JSON.stringify(result, null, 2) + '\\n');
    if (command === 'evaluate' && !result.ready_for_final_review) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`Activation Director error: ${error.message}\\n`);
    process.exit(2);
  }
}
