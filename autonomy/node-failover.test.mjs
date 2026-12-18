import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-failover-'));
process.env.IZAKHONO_NODE_REGISTRY_PATH = path.join(tempDir, 'registry.json');
process.env.IZAKHONO_NODE_STALE_MS = '60000';
process.env.IZAKHONO_NODE_MAX_FUTURE_SKEW_MS = '30000';
process.env.IZAKHONO_NODE_HEARTBEAT_SECRET = 'test-only-heartbeat-secret-32-characters-minimum';

const { recordHeartbeat } = await import('./node-registry.mjs');
const { selectFailoverTarget } = await import('./node-failover.mjs');

const readyChecks = {
  nodeReachable: true,
  persistentStorageReady: true,
  containerRuntimeReady: true,
  monitoringOnline: true,
};

function signed(payload) {
  const canonical = value => Array.isArray(value) ? value.map(canonical) :
    value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  const signature = crypto.createHmac('sha256', process.env.IZAKHONO_NODE_HEARTBEAT_SECRET)
    .update(JSON.stringify(canonical(payload))).digest('hex');
  return { ...payload, auth: { algorithm: 'HMAC-SHA256', signature } };
}

recordHeartbeat(signed({
  nodeId: 'NODE01',
  health: 'healthy',
  checks: readyChecks,
  capacity: { loadAverage: [2] },
}));
recordHeartbeat(signed({
  nodeId: 'NODE02',
  health: 'healthy',
  checks: readyChecks,
  capacity: { loadAverage: [1] },
}));

const replacement = selectFailoverTarget('NODE01', { requiredChecks: Object.keys(readyChecks) });
assert.equal(replacement.status, 'ready');
assert.equal(replacement.replacementNodeId, 'NODE02');
assert.equal(replacement.target.nodeId, 'NODE02');

const noReplacement = selectFailoverTarget('NODE01', {
  requiredChecks: Object.keys(readyChecks),
  excludeNodeIds: ['NODE02'],
});
assert.equal(noReplacement.status, 'waiting');
assert.equal(noReplacement.reason, 'no-fresh-healthy-node');

console.log('NODE failover tests passed');
