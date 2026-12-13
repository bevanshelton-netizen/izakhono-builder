import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createNode01Server } from './server.js';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'node01-test-'));
const token = 'test-node01-token';
const app = await createNode01Server({ root, token, host: '127.0.0.1', port: 0 });
const base = 'http://127.0.0.1:' + app.address.port;
const auth = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
try {
  let response = await fetch(base + '/health');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).version, '0.2.0');
  const health = await (await fetch(base + '/health')).json();
  assert.equal(health.host, undefined);\n  response = await fetch(base + '/api/v1/tasks', { headers: auth });\n  assert.equal(response.status, 200);\n  assert.equal((await response.json()).tasks.length, 2);

  response = await fetch(base + '/api/v1/node');
  assert.equal(response.status, 401);

  response = await fetch(base + '/api/v1/jobs', { headers: auth });
  assert.equal(response.status, 200);

  response = await fetch(base + '/api/v1/jobs', { method: 'POST', headers: auth, body: JSON.stringify({ task: 'shell.exec', input: { command: 'whoami' } }) });
  assert.equal(response.status, 400);

  response = await fetch(base + '/api/v1/jobs', { method: 'POST', headers: { ...auth, 'idempotency-key': 'workspace-1' }, body: JSON.stringify({ task: 'workspace.create', name: 'test-project' }) });
  assert.equal(response.status, 202);
  const created = await response.json();
  await app.idle();
  response = await fetch(base + '/api/v1/jobs/' + created.job.id, { headers: auth });
  const completed = await response.json();
  assert.equal(completed.status, 'succeeded');
  assert.ok(completed.result.id);

  response = await fetch(base + '/api/v1/jobs', { method: 'POST', headers: { ...auth, 'idempotency-key': 'workspace-1' }, body: JSON.stringify({ task: 'workspace.create', name: 'duplicate' }) });
  const duplicate = await response.json();
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.job.id, created.job.id);

  const saved = JSON.parse(await fs.readFile(path.join(root, 'jobs.json'), 'utf8'));
  assert.equal(saved[0].status, 'succeeded');
  console.log('NODE01_DURABLE_JOBS_TEST=PASS');
} finally {
  await app.close();
  await fs.rm(root, { recursive: true, force: true });
}
