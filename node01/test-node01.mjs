import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createNode01Server } from './server.js';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'node01-test-'));
await assert.rejects(() => createNode01Server({ root: path.join(root, 'unsafe'), host: '0.0.0.0', port: 0 }), /NODE01_CONTROL_TOKEN_REQUIRED/);
await assert.rejects(() => createNode01Server({ root: path.join(root, 'weak'), host: '0.0.0.0', port: 0, token: 'too-short' }), /NODE01_CONTROL_TOKEN_MIN_32_BYTES_REQUIRED/);
const token = 'test-node01-token';
const app = await createNode01Server({ root, token, host: '127.0.0.1', port: 0 });
const base = 'http://127.0.0.1:' + app.address.port;
const auth = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
try {
  let response = await fetch(base + '/health');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).version, '0.2.0');
  const health = await (await fetch(base + '/health')).json();
  assert.equal(health.host, undefined);
  response = await fetch(base + '/api/v1/tasks', { headers: auth });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).tasks.length, 2);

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

  const corruptRoots = [
    { name:'invalid-json', content:'{"not":"an array"}' },
    { name:'invalid-record', content:JSON.stringify([{id:'bad',task:'node.inspect',status:'queued',input:{},created_at:new Date().toISOString(),logs:[]}]) },
    { name:'unknown-task', content:JSON.stringify([{id:'11111111-1111-4111-8111-111111111111',task:'shell.exec',status:'queued',input:{},created_at:new Date().toISOString(),logs:[]}]) },
    { name:'invalid-log', content:JSON.stringify([{id:'22222222-2222-4222-8222-222222222222',task:'node.inspect',status:'queued',input:{},created_at:new Date().toISOString(),logs:[{level:'debug',message:'unexpected'}]}]) },
    { name:'duplicate-idempotency-key', content:JSON.stringify([
      {id:'33333333-3333-4333-8333-333333333333',task:'node.inspect',status:'queued',input:{},created_at:new Date().toISOString(),idempotency_key:'duplicate-key',logs:[]},
      {id:'44444444-4444-4444-8444-444444444444',task:'node.inspect',status:'queued',input:{},created_at:new Date().toISOString(),idempotency_key:'duplicate-key',logs:[]}
    ]) }
  ];
  for (const fixture of corruptRoots) {
    const corruptRoot = path.join(root, fixture.name);
    await fs.mkdir(corruptRoot, { recursive:true });
    await fs.writeFile(path.join(corruptRoot,'jobs.json'),fixture.content);
    await assert.rejects(
      () => createNode01Server({ root:corruptRoot, token, host:'127.0.0.1', port:0 }),
      /NODE01_JOB_STORE_INVALID/
    );
  }
  console.log('NODE01_JOB_STORE_VALIDATION_TEST=PASS');

  const recoveryRoot = path.join(root, 'recovery');
  await fs.mkdir(recoveryRoot, { recursive: true });
  const interruptedId = '11111111-1111-4111-8111-111111111111';
  const initialRecoveryRuntime = await createNode01Server({ root: recoveryRoot, token, host: '127.0.0.1', port: 0 });
  let originalWorkspace;
  try {
    originalWorkspace = await initialRecoveryRuntime.executeRemoteTask(
      'workspace.create', { name: 'recovered-workspace' }, { jobId: interruptedId }
    );
  } finally { await initialRecoveryRuntime.close(); }
  await fs.writeFile(path.join(recoveryRoot, 'jobs.json'), JSON.stringify([{
    id: interruptedId, task: 'workspace.create', input: { name: 'recovered-workspace' },
    status: 'running', created_at: new Date().toISOString(), logs: []
  }]));
  const recovered = await createNode01Server({ root: recoveryRoot, token, host: '127.0.0.1', port: 0 });
  try {
    await recovered.idle();
    response = await fetch('http://127.0.0.1:' + recovered.address.port + '/api/v1/jobs/' + interruptedId, { headers: auth });
    const recoveredJob = await response.json();
    assert.equal(recoveredJob.status, 'succeeded');
    assert.ok(recoveredJob.recovered_at);
    assert.equal(recoveredJob.result.id, originalWorkspace.id, 'restart replay must reuse the workspace created before interruption');
    const remoteA = await recovered.executeRemoteTask('workspace.create',{name:'remote-workspace'},{jobId:'remote-job-idempotency-1'});
    const remoteB = await recovered.executeRemoteTask('workspace.create',{name:'remote-workspace'},{jobId:'remote-job-idempotency-1'});
    assert.equal(remoteA.id,remoteB.id,'replayed shared jobs must return the same workspace');
    console.log('NODE01_RESTART_RECOVERY_TEST=PASS');
  } finally { await recovered.close(); }
} finally {
  await app.close();
  await fs.rm(root, { recursive: true, force: true });
}
