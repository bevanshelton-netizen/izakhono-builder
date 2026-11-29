import test from 'node:test';
import assert from 'node:assert/strict';
import { createPodmanCliEngine } from './podman-cli-engine.mjs';

const digest = 'sha256:' + 'a'.repeat(64);
const id = 'a'.repeat(64);

function setup({ verifier = async request => ({
  verified: true, rootless: true, cgroupV2: true, diskQuota: true,
  networkIsolation: true, noNewPrivileges: true,
  networkName: request.networkName, egressPolicy: request.egressPolicy,
  volumeName: request.volumeName, quotaBytes: request.quotaBytes
}), runner } = {}) {
  const calls = [];
  const execFile = runner || (async (binary, args) => {
    calls.push({ binary, args });
    if (args.includes('inspect') && args.includes('volume')) {
      const error = new Error('no such volume');
      error.stderr = 'no such volume';
      throw error;
    }
    if (args.includes('create') && args[args.indexOf('create') + 1] === '--name') return { stdout: id };
    if (args.includes('volume') && args.includes('create')) return { stdout: 'vol-created' };
    if (args.includes('inspect')) return { stdout: JSON.stringify([{
      ImageDigest: digest, State: { Running: true, Health: { Status: 'healthy' } }
    }]) };
    return { stdout: 'ok' };
  });
  const engine = createPodmanCliEngine({
    targetConnections: { 'approved-target': { connectionName: 'host-a', approved: true } },
    verifyHostPolicy: verifier,
    ensureQuotaVolume: async ({ name, quotaBytes }) => ({ name, quotaBytes, enforced: true }),
    backupProvider: {
      backupVolume: async request => ({ backupId: 'backup-01', sha256: 'b'.repeat(64), bytes: 1024 }),
      restoreVolume: async request => ({ sha256: request.expectedSha256, bytes: request.expectedBytes })
    },
    execFile
  });
  return { engine, calls };
}

test('maps only server-approved opaque targets and invokes Podman without a shell', async () => {
  const { engine, calls } = setup();
  await assert.rejects(engine.startContainer({ targetRef: 'user;rm', containerId: id }), /PODMAN_TARGET_NOT_APPROVED/);
  await engine.startContainer({ targetRef: 'approved-target', containerId: id });
  assert.equal(calls[0].binary, 'podman');
  assert.deepEqual(calls[0].args.slice(0, 3), ['--connection', 'host-a', 'start']);
});

test('reports capabilities only when host verifier returns verified enforcement evidence', async () => {
  const good = setup();
  assert.deepEqual(await good.engine.inspectHostCapabilities(), {
    rootless: true, cgroupV2: true, diskQuota: true, networkIsolation: true, noNewPrivileges: true
  });
  const bad = setup({ verifier: async () => ({ verified: false, rootless: true, cgroupV2: true, diskQuota: true, networkIsolation: true, noNewPrivileges: true }) });
  assert.equal((await bad.engine.inspectHostCapabilities()).rootless, false);
});

test('requires actual quota provisioner before creating a persistent volume', async () => {
  const { engine, calls } = setup();
  const result = await engine.ensurePersistentVolume({
    targetRef: 'approved-target', name: 'nav-volume', quotaBytes: 4096,
    idempotencyKey: 'workload:volume'
  });
  assert.deepEqual(result, { name: 'nav-volume', quotaBytes: 4096, enforced: true });
  assert.equal(calls.some(call => call.args.includes('volume') && call.args.includes('create')), true);
});

test('refuses container creation unless host reports matching enforced network and volume policy', async () => {
  const { engine, calls } = setup({ verifier: async () => ({
    verified: true, rootless: true, cgroupV2: true, diskQuota: true,
    networkIsolation: true, noNewPrivileges: true,
    networkName: 'unexpected-network', egressPolicy: 'wrong-policy',
    volumeName: 'wrong-volume', quotaBytes: 12
  }) });
  await assert.rejects(engine.createContainer({
    targetRef: 'approved-target', image: 'registry.example/app@' + digest,
    privileged: false, readOnlyRootfs: true, noNewPrivileges: true,
    hostNetwork: false, hostPid: false, hostIpc: false, publishPorts: [], capDrop: ['ALL'],
    mounts: [{ type: 'volume', source: 'nav-volume', target: '/var/lib/izakhono/workload-data', readOnly: false, quotaBytes: 4096 }],
    name: 'workload-container', networkName: 'nav-net', networkEgressPolicy: 'nav-egress',
    user: '65532:65532', pidsLimit: 128, nanoCpus: 500000000, memoryBytes: 1024 * 1024,
    healthCheck: { path: '/health', port: 8080 }, tmpfs: { '/tmp': { sizeBytes: 65536 } },
    labels: { 'io.izakhono.workload': 'nav', 'io.izakhono.image-digest': digest }
  }), /PODMAN_HOST_ENFORCEMENT_EVIDENCE_MISMATCH/);
  assert.equal(calls.some(call => call.args.includes('create') && call.args.includes('--name')), false);
});

test('delegates external backup and restore with integrity expectations', async () => {
  const { engine } = setup();
  const backup = await engine.backupVolume({ targetRef: 'approved-target', volumeName: 'nav-volume', idempotencyKey: 'backup-01' });
  assert.equal(backup.sha256, 'b'.repeat(64));
  const restored = await engine.restoreVolume({
    targetRef: 'approved-target', volumeName: 'nav-volume', backupId: backup.backupId,
    expectedSha256: backup.sha256, expectedBytes: backup.bytes, idempotencyKey: 'restore-01'
  });
  assert.deepEqual(restored, { sha256: backup.sha256, bytes: backup.bytes });
});
