import { authorizeRequest } from './fortress.mjs';
import { normalizeNode } from './node-control.mjs';

function text(value) { return String(value || '').trim(); }
function now() { return new Date().toISOString(); }

function bearer(headers = {}) {
  const value = headers.authorization || headers.Authorization || '';
  const match = String(value).match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function tokenMap(raw) {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function createPersistentNodeControl({ store, controlToken = process.env.IZAKHONO_CONTROL_TOKEN, nodeTokens = process.env.IZAKHONO_NODE_TOKENS_JSON } = {}) {
  const configuredControlToken = text(controlToken);
  const configuredNodeTokens = tokenMap(nodeTokens);

  function controlPrincipal(headers = {}) {
    const supplied = bearer(headers);
    if (!configuredControlToken || supplied !== configuredControlToken) return null;
    return { id: 'izakhono-control', role: 'owner', type: 'control-plane', authenticated: true, verified: true };
  }

  function nodePrincipal(headers = {}, nodeId) {
    const supplied = bearer(headers);
    const expected = text(configuredNodeTokens[nodeId]);
    if (!expected || supplied !== expected) return null;
    return { id: nodeId, role: 'operator', type: 'owned-node' };
  }

  async function event(nodeId, eventType, payload = {}, correlationId = null) {
    try { const result = await store.appendEvent({ node_id: nodeId, event_type: eventType, payload, correlation_id: correlationId }); return result?.ok === true; } catch { return false; }
  }

  async function persistAndAudit(node, eventType, payload = {}, correlationId = null) {
    const eventRecord = { node_id: node.node_id, event_type: eventType, payload, correlation_id: correlationId };
    if (typeof store.commitStateAndEvent === 'function') {
      try {
        const committed = await store.commitStateAndEvent(node, eventRecord);
        if (!committed?.ok) return { ok: false, status: 503, reason: committed?.reason || 'node_state_and_audit_atomic_commit_failed', state_saved: false, audit_recorded: false };
        return { ok: true, atomic: true };
      } catch {
        return { ok: false, status: 503, reason: 'node_state_and_audit_atomic_commit_failed', state_saved: false, audit_recorded: false };
      }
    }
    const saved = await store.upsert(node);
    if (!saved?.ok) return { ok: false, status: 503, reason: saved?.reason || 'node_state_persistence_failed' };
    if (!await event(node.node_id, eventType, payload, correlationId)) return { ok: false, status: 503, reason: 'node_state_saved_audit_write_failed', state_saved: true, audit_recorded: false };
    return { ok: true, atomic: false };
  }

  async function register(headers, input = {}) {
    const principal = controlPrincipal(headers);
    if (!principal) return { ok: false, status: 401, reason: 'control_authentication_required' };
    const node = normalizeNode(input.node);
    if (!node.node_id) return { ok: false, status: 400, reason: 'node_id_required' };
    const gate = authorizeRequest({ principal, action: 'manage', resource: `service:node-control:${node.node_id}`, sensitive: true });
    if (gate.decision !== 'allow') return { ok: false, status: gate.decision === 'review' ? 202 : 403, reason: `fortress_${gate.decision}`, gate };
    const existingResult = await store.read(node.node_id);
    if (!existingResult?.ok) return { ok: false, status: 503, reason: existingResult?.reason || 'node_state_read_failed' };
    const existing = existingResult.node;
    const registered = normalizeNode({ ...existing, ...node, health: 'unknown', security_posture: 'unknown', health_evidence_verified: false, security_evidence_verified: false, revision: null, state: 'registered', registered_at: existing?.registered_at || now(), last_seen_at: now() });
    const committed = await persistAndAudit(registered, 'node.registered', { state: registered.state, environment: registered.environment });
    if (!committed.ok) return committed;
    return { ok: true, node: registered, gate };
  }

  async function heartbeat(headers, input = {}) {
    const nodeId = text(input.node_id);
    const principal = nodePrincipal(headers, nodeId);
    if (!principal) return { ok: false, status: 401, reason: 'node_authentication_required' };
    if (!nodeId) return { ok: false, status: 400, reason: 'node_id_required' };
    const current = await store.read(nodeId);
    if (!current.ok) return { ok: false, status: 503, reason: current.reason };
    if (!current.node) return { ok: false, status: 404, reason: 'node_not_registered' };
    // Node bearer authentication proves identity only; it does not attest workload health or release identity.
    const updated = normalizeNode({ ...current.node, health: 'unknown', security_posture: 'unknown', revision: null, state: current.node.state === 'draining' ? 'draining' : 'registered', last_seen_at: now() });
    const committed = await persistAndAudit(updated, 'node.heartbeat', { state: updated.state, evidence: 'identity_only_no_health_attestation' });
    if (!committed.ok) return committed;
    return { ok: true, node: updated, health_attested: false, deployment_ready: false };
  }

  async function authorizeWorkload(headers, input = {}) {
    const principal = controlPrincipal(headers);
    if (!principal) return { ok: false, status: 401, reason: 'control_authentication_required' };
    const nodeId = text(input.node_id);
    const revision = text(input.revision);
    if (!nodeId || !revision) return { ok: false, status: 400, reason: 'node_and_revision_required' };
    const current = await store.read(nodeId);
    if (!current.ok) return { ok: false, status: 503, reason: current.reason };
    if (!current.node) return { ok: false, status: 404, reason: 'node_not_registered' };
    const gate = authorizeRequest({ principal, action: 'execute', resource: `service:node-control:${nodeId}`, sensitive: true });
    if (gate.decision !== 'allow') return { ok: false, status: gate.decision === 'review' ? 202 : 403, reason: `fortress_${gate.decision}`, gate };
    const existing = current.node;
    if (existing.state === 'draining' || existing.state === 'offline') return { ok: false, status: 409, reason: 'node_not_deployable', node: existing, gate };
    if (existing.health !== 'healthy' || existing.health_evidence_verified !== true) return { ok: false, status: 409, reason: 'independent_health_attestation_required', node: existing, gate };
    if (existing.security_posture !== 'ready' || existing.security_evidence_verified !== true) return { ok: false, status: 409, reason: 'independent_security_attestation_required', node: existing, gate };
    const seenAt = Date.parse(existing.last_seen_at || '');
    if (!Number.isFinite(seenAt) || Date.now() - seenAt > 90000 || seenAt > Date.now() + 5000) return { ok: false, status: 409, reason: 'node_heartbeat_stale', node: existing, gate };
    const desired = normalizeNode({ ...existing, desired_workload: { revision, authorized_at: now() } });
    const committed = await persistAndAudit(desired, 'workload.authorized', { revision }, input.correlation_id || null);
    if (!committed.ok) return committed;
    return { ok: true, node: desired, gate };
  }

  async function recordDeployment(headers, input = {}) {
    const principal = controlPrincipal(headers);
    if (!principal) return { ok: false, status: 401, reason: 'control_authentication_required' };
    return { ok: false, status: 409, reason: 'independent_node_attestation_required', deployment_verified: false };
  }

  async function drain(headers, input = {}) {
    const principal = controlPrincipal(headers);
    if (!principal) return { ok: false, status: 401, reason: 'control_authentication_required' };
    const nodeId = text(input.node_id);
    if (!nodeId) return { ok: false, status: 400, reason: 'node_id_required' };
    const current = await store.read(nodeId);
    if (!current.ok) return { ok: false, status: 503, reason: current.reason };
    if (!current.node) return { ok: false, status: 404, reason: 'node_not_registered' };
    const gate = authorizeRequest({ principal, action: 'manage', resource: `service:node-control:${nodeId}`, sensitive: true });
    if (gate.decision !== 'allow') return { ok: false, status: gate.decision === 'review' ? 202 : 403, reason: `fortress_${gate.decision}`, gate };
    const drained = normalizeNode({ ...current.node, state: 'draining' });
    const committed = await persistAndAudit(drained, 'node.draining', {}, input.correlation_id || null);
    if (!committed.ok) return committed;
    return { ok: true, node: drained, gate };
  }

  return {
    contract: { persistence: store?.contract?.persistence || 'unknown', controlAuthConfigured: Boolean(configuredControlToken), nodeAuthConfigured: Object.keys(configuredNodeTokens).length > 0 },
    register,
    heartbeat,
    authorizeWorkload,
    recordDeployment,
    drain,
    async listReady() { return store.listReady(); }
  };
}
