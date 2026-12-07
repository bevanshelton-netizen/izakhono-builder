import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const port = 18981;
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('.', import.meta.url),
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', IZAKHONO_CONTROL_TOKEN: 'test-control-token', IZAKHONO_NODE_TOKENS_JSON: JSON.stringify({ 'node-test-01': 'test-node-token' }), SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' },
  stdio: 'ignore'
});
const base = `http://127.0.0.1:${port}`;
async function waitForServer() {
  for (let attempt = 0; attempt < 40; attempt++) {
    try { const response = await fetch(base + '/health'); if (response.ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server_start_timeout');
}
try {
  await waitForServer();
  let response = await fetch(base + '/api/nodes');
  assert.equal(response.status, 401, 'ready-node listing requires owner control authentication');
  response = await fetch(base + '/api/nodes', { headers: { authorization: 'Bearer test-control-token' } });
  assert.equal(response.status, 503, 'node listing fails closed when durable storage is not configured');
  response = await fetch(base + '/api/nodes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ node: { node_id: 'node-test-01' } }) });
  assert.equal(response.status, 401, 'registration requires owner control authentication');
  response = await fetch(base + '/api/nodes/node-test-01/heartbeat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ health: 'healthy' }) });
  assert.equal(response.status, 401, 'heartbeat requires node-specific authentication');
  response = await fetch(base + '/api/nodes/node-test-01/deploy', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer test-control-token' }, body: JSON.stringify({ revision: 'abc123' }) });
  assert.equal(response.status, 409, 'deployment cannot be verified without independent node attestation');
  const deployment = await response.json();
  assert.equal(deployment.deployment_verified, false);
  assert.equal(deployment.error, 'independent_node_attestation_required');
  response = await fetch(base + '/api/nodes/node-test-01/attestation-keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ public_key_pem: 'invalid' }) });
  assert.equal(response.status, 401, 'attestation key enrollment requires owner authentication');
  response = await fetch(base + '/api/nodes/node-test-01/attestation-keys', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer test-control-token' }, body: JSON.stringify({ public_key_pem: 'invalid' }) });
  assert.equal(response.status, 401, 'shared control bearer is not an owner identity for attestation key enrollment');
  response = await fetch(base + '/api/nodes/node-test-01/attestation-challenges', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workload_id: 'one', environment: 'staging', release_digest: 'sha256:' + 'a'.repeat(64) }) });
  assert.equal(response.status, 401, 'attestation challenge issuance requires owner authentication');
  response = await fetch(base + '/api/nodes/node-test-01/attestation-challenges', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer test-control-token' }, body: JSON.stringify({ workload_id: 'one', environment: 'staging', release_digest: 'sha256:' + 'a'.repeat(64) }) });
  assert.equal(response.status, 401, 'challenge issuance requires a verified owner identity callback');
  response = await fetch(base + '/api/nodes/node-test-01/attestations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ challenge_id: '00000000-0000-4000-8000-000000000001', statement: { node_id: 'different-node' }, signature: 'x' }) });
  assert.equal(response.status, 400, 'attestation submission must match the node route');
  console.log('NODE_CONTROL_HTTP_INTEGRATION=PASS');
} finally {
  child.kill('SIGTERM');
}
