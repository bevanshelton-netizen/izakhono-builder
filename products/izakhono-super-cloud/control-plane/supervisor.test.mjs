import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';

const serverFile = new URL('./server.mjs', import.meta.url);

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function launch(dataDir, token) {
  const port = await freePort();
  const child = spawn(process.execPath, [serverFile.pathname], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SUPER_CLOUD_ADMIN_TOKEN: 'test-admin-token', ...(token ? { SUPER_CLOUD_SUPERVISOR_TOKEN: token } : {}) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const base = `http://127.0.0.1:${port}`;
  let output = '';
  child.stdout.on('data', chunk => { output += chunk.toString(); });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw new Error(`control plane exited: ${output}`);
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) return { child, base };
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  child.kill('SIGTERM');
  throw new Error(`control plane did not become healthy: ${output}`);
}

async function stop(child) {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([once(child, 'exit'), new Promise(resolve => setTimeout(resolve, 2000))]);
}

test('supervisor bridge enforces auth, accepts software heartbeats and persists node state', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'izakhono-super-cloud-'));
  let service;
  try {
    service = await launch(dataDir, undefined);
    let response = await fetch(`${service.base}/v1/supervisor/status`);
    assert.equal(response.status, 503, 'unconfigured bridge must fail closed');
    await stop(service.child);

    const token = 'test-supervisor-token-with-sufficient-randomness';
    service = await launch(dataDir, token);
    response = await fetch(`${service.base}/v1/supervisor/status`, { headers: { authorization: 'Bearer wrong-token' } });
    assert.equal(response.status, 401, 'invalid token must be rejected');

    response = await fetch(`${service.base}/v1/supervisor/heartbeat`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ node_id: 'node01', node_type: 'software', status: 'healthy', version: 'test-1', roles: ['chief-supervisor'] })
    });
    assert.equal(response.status, 202);
    const accepted = await response.json();
    assert.equal(accepted.node_id, 'node01');
    assert.equal(accepted.node_type, 'software');

    response = await fetch(`${service.base}/v1/supervisor/heartbeat`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ node_id: 'physical-node', node_type: 'hardware', status: 'healthy' })
    });
    assert.equal(response.status, 400, 'physical hardware registration must be rejected');

    response = await fetch(`${service.base}/v1/supervisor/status`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    let payload = await response.json();
    assert.equal(payload.nodes.length, 1);
    assert.equal(payload.nodes[0].observed_status, 'healthy');

    await stop(service.child);
    service = await launch(dataDir, token);
    response = await fetch(`${service.base}/v1/supervisor/status`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    payload = await response.json();
    assert.equal(payload.nodes[0].node_id, 'node01', 'node registration must survive control-plane restart');
    assert.equal(payload.nodes[0].observed_status, 'healthy');
  } finally {
    if (service?.child) await stop(service.child);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('corrupt persisted state fails closed without overwriting existing data', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'izakhono-super-cloud-corrupt-'));
  const stateFile = path.join(dataDir, 'super-cloud-state.json');
  const corrupt = '{not valid json; preserve this file';
  await writeFile(stateFile, corrupt, { mode: 0o600 });
  let service;
  try {
    const token = 'test-supervisor-token-with-sufficient-randomness';
    service = await launch(dataDir, token);
    const response = await fetch(`${service.base}/v1/supervisor/status`, {
      headers: { authorization: `Bearer ${token}` }
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'state_unavailable');
    assert.equal(await readFile(stateFile, 'utf8'), corrupt, 'corrupt state must not be replaced with empty state');
  } finally {
    if (service?.child) await stop(service.child);
    await rm(dataDir, { recursive: true, force: true });
  }
});
