import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function start(token) {
  const port = await freePort();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'node01-sw-auth-'));
  const env = { ...process.env, PORT: String(port), NODE01_DATA_DIR: dataDir };
  delete env.NODE01_TOKEN;
  if (token !== undefined) env.NODE01_TOKEN = token;
  const child = spawn(process.execPath, [new URL('./server.mjs', import.meta.url).pathname], {
    env, stdio: ['ignore', 'ignore', 'pipe']
  });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw new Error('NODE01 server exited before becoming ready');
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!ready) {
    child.kill('SIGTERM');
    await rm(dataDir, { recursive: true, force: true });
    throw new Error('NODE01 server did not become ready');
  }
  return { child, base, dataDir };
}

async function stop(instance) {
  instance.child.kill('SIGTERM');
  await new Promise(resolve => {
    if (instance.child.exitCode !== null) return resolve();
    instance.child.once('exit', resolve);
    setTimeout(resolve, 1000);
  });
  await rm(instance.dataDir, { recursive: true, force: true });
}

const unconfigured = await start(undefined);
try {
  const health = await fetch(`${unconfigured.base}/health`);
  assert.equal(health.status, 200, 'public health endpoint remains available');
  const healthBody = await health.json();
  assert.equal(healthBody.node_id, undefined, 'public health must not disclose node identity');
  const privateResponse = await fetch(`${unconfigured.base}/v1/node`);
  assert.equal(privateResponse.status, 401, 'private API must fail closed without a configured token');
} finally {
  await stop(unconfigured);
}

const configured = await start('test-control-token-01');
try {
  const denied = await fetch(`${configured.base}/v1/node`, {
    headers: { authorization: 'Bearer incorrect-token' }
  });
  assert.equal(denied.status, 401, 'incorrect token must be rejected');
  const accepted = await fetch(`${configured.base}/v1/node`, {
    headers: { authorization: 'Bearer test-control-token-01' }
  });
  assert.equal(accepted.status, 200, 'correct token must authorize private API');
  const oversized = await fetch(`${configured.base}/v1/workspaces`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-control-token-01', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'oversized', data: 'x'.repeat(1024 * 1024 + 10) })
  });
  assert.equal(oversized.status, 413, 'request bodies above one MiB must be rejected');
  const node = await accepted.json();
  assert.equal(node.node_id, 'NODE01-SW');
} finally {
  await stop(configured);
}

console.log('NODE01-SW authentication tests passed.');
