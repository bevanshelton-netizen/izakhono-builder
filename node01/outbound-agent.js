import os from 'node:os';
import crypto from 'node:crypto';

function clean(value, max = 200) { return String(value ?? '').trim().slice(0, max); }

export function createOutboundHeartbeatAgent({
  baseUrl,
  nodeId,
  token,
  revision = process.env.GIT_COMMIT_SHA || 'unknown',
  intervalMs = 30_000,
  fetchImpl = globalThis.fetch,
  onState = () => {}
} = {}) {
  const base = clean(baseUrl).replace(/\/+$/, '');
  const id = clean(nodeId, 120);
  const secret = String(token || '');
  if (!base || !id || !secret || typeof fetchImpl !== 'function') {
    throw new Error('NODE01_OUTBOUND_AGENT_CONFIGURATION_INVALID');
  }
  let controlPlane;
  try { controlPlane = new URL(base); } catch { throw new Error('NODE01_OUTBOUND_AGENT_CONFIGURATION_INVALID'); }
  if (controlPlane.protocol !== 'https:' || controlPlane.username || controlPlane.password ||
      controlPlane.search || controlPlane.hash || !/^[a-zA-Z0-9._-]{1,120}$/.test(id)) {
    throw new Error('NODE01_OUTBOUND_AGENT_CONFIGURATION_INVALID');
  }
  const target = new URL(`/api/nodes/${encodeURIComponent(id)}/heartbeat`, controlPlane);
  let timer = null;
  let stopped = false;
  let running = false;
  let inFlight = false;
  let failures = 0;
  const agentInstance = crypto.randomUUID();

  async function heartbeat() {
    if (stopped || inFlight) return { ok: false, skipped: true };
    inFlight = true;
    try {
      const response = await fetchImpl(target, {
        method: 'POST',
        redirect: 'error',
        headers: {
          authorization: `Bearer ${secret}`,
          'content-type': 'application/json',
          'x-node-agent-instance': agentInstance
        },
        body: JSON.stringify({
          node_id: id,
          health: 'healthy',
          revision: clean(revision, 120),
          runtime: 'NODE01-SW',
          runtime_version: '0.2.0',
          platform: os.platform(),
          arch: os.arch(),
          capabilities: ['node.inspect', 'workspace.create', 'jobs.durable']
        }),
        signal: AbortSignal.timeout(8_000)
      });
      if (!response.ok) {
        failures += 1;
        const result = { ok: false, status: response.status, failures };
        onState(result);
        return result;
      }
      failures = 0;
      const result = { ok: true, status: response.status, failures: 0 };
      onState(result);
      return result;
    } catch {
      failures += 1;
      const result = { ok: false, reason: 'control_plane_unreachable', failures };
      onState(result);
      return result;
    } finally {
      inFlight = false;
    }
  }

  return {
    async start() {
      if (running) return;
      stopped = false;
      running = true;
      await heartbeat();
      timer = setInterval(() => { heartbeat().catch(() => {}); }, Math.max(10_000, intervalMs));
      timer.unref?.();
    },
    async stop() {
      stopped = true;
      running = false;
      if (timer) clearInterval(timer);
      timer = null;
      while (inFlight) await new Promise(resolve => setTimeout(resolve, 5));
    },
    heartbeat,
    getState() { return { running, failures, in_flight: inFlight }; }
  };
}

export function startOutboundAgentFromEnv(env = process.env) {
  const baseUrl = env.IZAKHONO_CONTROL_PLANE_URL;
  const nodeId = env.NODE01_NODE_ID;
  const token = env.NODE01_AGENT_TOKEN;
  if (!baseUrl && !nodeId && !token) return null;
  const agent = createOutboundHeartbeatAgent({
    baseUrl,
    nodeId,
    token,
    revision: env.GIT_COMMIT_SHA || 'unknown',
    intervalMs: Number(env.NODE01_HEARTBEAT_INTERVAL_MS || 30_000),
    onState: state => {
      // Deliberately omit tokens, payloads and host details from operational logs.
      console.log(`NODE01_HEARTBEAT=${state.ok ? 'ACKNOWLEDGED' : 'RETRY'}`);
    }
  });
  agent.start().catch(() => console.log('NODE01_HEARTBEAT=START_FAILED'));
  return agent;
}
