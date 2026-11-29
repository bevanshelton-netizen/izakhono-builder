import test from 'node:test';
import assert from 'node:assert/strict';
import { createOciRuntime } from './oci-runtime.mjs';

const digest = `registry.example/app@sha256:${'a'.repeat(64)}`;

function fakeDocker() {
  const calls = [];
  const containers = new Map();
  const runCommand = async (command, args) => {
    calls.push({ command, args });
    assert.equal(command, 'docker');
    if (args[0] === 'image' && args[1] === 'pull') return { stdout: '', stderr: '' };
    if (args[0] === 'container' && args[1] === 'run') {
      const name = args[args.indexOf('--name') + 1];
      const image = args.at(-1);
      containers.set(name, { image, status: 'running', id: 'container-test-id' });
      return { stdout: 'container-test-id', stderr: '' };
    }
    if (args[0] === 'container' && args[1] === 'inspect') {
      const name = args.at(-1);
      const entry = containers.get(name);
      if (!entry) throw Object.assign(new Error('No such container'), { code: 1, stderr: 'No such container' });
      const format = args[args.indexOf('--format') + 1];
      if (format === '{{.State.Status}}') return { stdout: entry.status, stderr: '' };
      if (format === '{{.Id}}') return { stdout: entry.id, stderr: '' };
      return { stdout: entry.image, stderr: '' };
    }
    if (args[0] === 'container' && args[1] === 'start') {
      const entry = containers.get(args.at(-1));
      if (entry) entry.status = 'running';
      return { stdout: '', stderr: '' };
    }
    if (args[0] === 'container' && args[1] === 'stop') {
      const entry = containers.get(args.at(-1));
      if (entry) entry.status = 'exited';
      return { stdout: '', stderr: '' };
    }
    throw new Error(`unexpected docker args: ${args.join(' ')}`);
  };
  return { calls, containers, runCommand };
}

test('rejects mutable tags and unpinned images before invoking runtime', async () => {
  const fake = fakeDocker();
  const runtime = createOciRuntime({ runCommand: fake.runCommand });
  await assert.rejects(runtime.ensureRunning({ workloadId: 'web-1', image: 'registry.example/app:latest' }), /image_must_be_digest_pinned/);
  assert.equal(fake.calls.length, 0);
});

test('starts a digest-pinned workload with constrained container settings', async () => {
  const fake = fakeDocker();
  const runtime = createOciRuntime({ runCommand: fake.runCommand });
  const result = await runtime.ensureRunning({ workloadId: 'web-1', image: digest });
  assert.equal(result.status, 'running');
  assert.equal(result.idempotent, false);
  const run = fake.calls.find(call => call.args[0] === 'container' && call.args[1] === 'run');
  assert.ok(run);
  for (const expected of ['--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', '--pids-limit', '128', '--memory', '512m', '--cpus', '1.0', '--user', '10001:10001']) {
    assert.ok(run.args.includes(expected), `missing ${expected}`);
  }
  assert.equal(run.args.includes('--privileged'), false);
  assert.equal(run.args.some(arg => arg.includes(';') || arg.includes('&&')), false);
});

test('repeated starts are idempotent and workload image changes conflict', async () => {
  const fake = fakeDocker();
  const runtime = createOciRuntime({ runCommand: fake.runCommand });
  await runtime.ensureRunning({ workloadId: 'web-1', image: digest });
  const repeated = await runtime.ensureRunning({ workloadId: 'web-1', image: digest });
  assert.equal(repeated.idempotent, true);
  await assert.rejects(
    runtime.ensureRunning({ workloadId: 'web-1', image: `registry.example/other@sha256:${'b'.repeat(64)}` }),
    error => error.publicCode === 'workload_id_conflict'
  );
});

test('workload identifiers cannot inject runtime arguments', async () => {
  const fake = fakeDocker();
  const runtime = createOciRuntime({ runCommand: fake.runCommand });
  await assert.rejects(runtime.ensureRunning({ workloadId: 'web;touch-/tmp/pwned', image: digest }), /invalid_workload_id/);
  assert.equal(fake.calls.length, 0);
});

test('stop verifies exited state and is idempotent after stopping', async () => {
  const fake = fakeDocker();
  const runtime = createOciRuntime({ runCommand: fake.runCommand });
  const started = await runtime.ensureRunning({ workloadId: 'web-stop', image: digest });
  assert.equal(started.status, 'running');
  const stopped = await runtime.stop('web-stop', digest);
  assert.equal(stopped.status, 'exited');
  const repeated = await runtime.stop('web-stop', digest);
  assert.equal(repeated.idempotent, true);
});


test('does not misclassify an unavailable Docker daemon as a missing container',async()=>{
  const runtime=createOciRuntime({
    runCommand:async()=>{throw Object.assign(new Error('permission denied'),{code:1,stderr:'Cannot connect to the Docker daemon: permission denied'});}
  });
  await assert.rejects(runtime.inspect('daemon-down',digest),error=>error.publicCode==='runtime_inspection_failed');
});
