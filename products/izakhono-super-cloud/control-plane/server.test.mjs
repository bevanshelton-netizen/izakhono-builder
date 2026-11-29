import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = await mkdtemp(path.join(os.tmpdir(), 'izakhono-super-cloud-'));
const serverFile = fileURLToPath(new URL('./server.mjs', import.meta.url));
const child = spawn(process.execPath, [serverFile], {
  env: {
    ...process.env,
    PORT: '0',
    HOST: '127.0.0.1',
    DATA_DIR: directory,
    SUPER_CLOUD_ADMIN_TOKEN: 'test-only-token',
    NODE_ENV: 'production',
    CONTROL_PLANE_MUTATIONS_ENABLED: 'true'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});

let output = '';
let errors = '';
child.stdout.setEncoding('utf8');
child.stderr.setEncoding('utf8');
child.stdout.on('data', chunk => { output += chunk; });
child.stderr.on('data', chunk => { errors += chunk; });

async function waitForPort() {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const match = output.match(/listening on (\d+)/);
    if (match) return Number(match[1]);
    if (child.exitCode !== null) throw new Error(`Control plane exited early: ${errors}`);
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(`Control plane did not start: ${errors}`);
}

try {
  const port = await waitForPort();
  const base = `http://127.0.0.1:${port}`;

  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).service, 'IZAKHONO SUPER CLOUD');

  const unauthorized = await fetch(`${base}/v1/events`);
  assert.equal(unauthorized.status, 401);

  const authorizedRead = await fetch(`${base}/v1/events`, {
    headers: { authorization: 'Bearer test-only-token' }
  });
  assert.equal(authorizedRead.status, 200);
  assert.deepEqual((await authorizedRead.json()).events, []);

  const blockedWrite = await fetch(`${base}/v1/tenants`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer test-only-token',
      'content-type': 'application/json'
    },
    body: JSON.stringify({ name: 'must-not-be-created' })
  });
  assert.equal(blockedWrite.status, 503);
  assert.equal((await blockedWrite.json()).error, 'CONTROL_PLANE_MUTATIONS_DISABLED');

  await assert.rejects(access(path.join(directory, 'super-cloud-state.json')));
  console.log('SUPER CLOUD server read-only integration tests passed');
} finally {
  child.kill('SIGTERM');
  await new Promise(resolve => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', resolve);
    setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 1500).unref();
  });
  await rm(directory, { recursive: true, force: true });
}
