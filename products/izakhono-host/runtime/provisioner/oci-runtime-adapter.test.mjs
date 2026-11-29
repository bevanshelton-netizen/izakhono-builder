import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createOciRuntimeAdapter } from './oci-runtime-adapter.mjs';

const digest = 'sha256:' + 'a'.repeat(64);
const admitted = {
  admitted: true,
  workloadClass: 'izakhono-nav',
  imageDigest: digest,
  resources: { cpuMillicores: 750, memoryMiB: 1536, diskMiB: 4096, networkProfile: 'nav-private-egress' },
  isolation: { rootless: true, privileged: false, hostNetwork: false, hostPid: false, hostIpc: false, dockerSocket: false },
  persistentVolume: { volumeId: 'nav-volume', mountPath: '/var/lib/izakhono/workload-data', retentionPolicy: 'retain' }
};

function harness(overrides = {}) {
  const calls = [];
  const engine = {
    inspectHostCapabilities: async () => ({ rootless: true, cgroupV2: true, diskQuota: true, networkIsolation: true, noNewPrivileges: true }),
    ensurePersistentVolume: async args => { calls.push(['volume', args]); return { name: args.name }; },
    createContainer: async args => { calls.push(['create', args]); return { id: 'container-001' }; },
    startContainer: async args => { calls.push(['start', args]); },
    inspectContainer: async () => ({ running: true, healthy: true, imageDigest: digest }),
    stopContainer: async args => { calls.push(['stop', args]); },
    removeContainer: async args => { calls.push(['remove', args]); },
    backupVolume: async args => ({ backupId: 'backup-001', sha256: 'b'.repeat(64), bytes: 2048 }),
    restoreVolume: async args => { calls.push(['restore', args]); return { sha256: 'b'.repeat(64), bytes: 2048 }; },
    ...overrides
  };
  const policy = { authorize: async request => { calls.push(['authorize', request]); return admitted; } };
  const adapter = createOciRuntimeAdapter({
    policy, engine,
    resolveAdmissionRequest: async ({ workload: candidate, runtimeTargetId }) => ({ workloadId: candidate.workload_id, runtimeTargetId, trusted: true }),
    runtimeTargets: { 'host-target-nav-a': { enabled: true, providerTargetRef: 'opaque-target-a' } },
    imageRefsByDigest: { [digest]: 'registry.example/izakhono/nav' },
    networkProfiles: { 'nav-private-egress': { name: 'nav-egress-a', enforced: true, egressPolicy: 'nav-private-egress-v1' } },
    maxPids: 192
  });
  return { adapter, calls, engine };
}

const workload = {
  workload_id: 'izakhono-nav',
  logical_node_id: 'NODE01',
  release_digest: 'a'.repeat(64),
  health_path: '/health',
  internal_port: 8080,
  // Deliberately untrusted: the adapter must obtain provenance elsewhere.
  oci_admission_request: { command: 'do-not-use', provenance: { signature: 'browser-data' } }
};

test('resolves only explicitly configured HOST runtime targets', async () => {
  const { adapter } = harness();
  assert.deepEqual(await adapter.resolveTarget({ runtimeTargetId: 'host-target-nav-a' }), {
    id: 'host-target-nav-a', providerTargetRef: 'opaque-target-a'
  });
  assert.equal(await adapter.resolveTarget({ runtimeTargetId: 'host-target-nav-b' }), null);
});

test('provisions a digest-pinned, rootless container with bounded resources and a persistent quota volume', async () => {
  const { adapter, calls } = harness();
  const target = await adapter.resolveTarget({ runtimeTargetId: 'host-target-nav-a' });
  const resource = await adapter.provision({ target, workload });
  const volume = calls.find(([name]) => name === 'volume')[1];
  const create = calls.find(([name]) => name === 'create')[1];
  assert.equal(resource.id, 'container-001');
  assert.equal(volume.quotaBytes, 4096 * 1024 * 1024);
  assert.equal(volume.targetRef, 'opaque-target-a');
  assert.equal(create.image, 'registry.example/izakhono/nav@' + digest);
  assert.equal(create.targetRef, 'opaque-target-a');
  assert.equal(create.name, 'izakhono-' + createHash('sha256').update('izakhono-nav:' + digest).digest('hex').slice(0, 32));
  assert.equal(create.labels['io.izakhono.logical-node-id'], 'NODE01');
  assert.equal(create.user, '65532:65532');
  assert.equal(create.readOnlyRootfs, true);
  assert.deepEqual(create.capDrop, ['ALL']);
  assert.equal(create.noNewPrivileges, true);
  assert.equal(create.privileged, false);
  assert.equal(create.hostNetwork, false);
  assert.equal(create.pidsLimit, 192);
  assert.equal(create.nanoCpus, 750000000);
  assert.equal(create.memoryBytes, 1536 * 1024 * 1024);
  assert.equal(create.networkName, 'nav-egress-a');
  assert.equal(create.networkEgressPolicy, 'nav-private-egress-v1');
  assert.deepEqual(create.healthCheck, { path: '/health', port: 8080 });
  assert.deepEqual(create.publishPorts, []);
  assert.equal(Object.hasOwn(create, 'command'), false);
  assert.equal(Object.hasOwn(create, 'entrypoint'), false);
  assert.deepEqual(create.mounts, [{
    type: 'volume', source: 'izakhono-' + createHash('sha256').update('izakhono-nav').digest('hex').slice(0, 32) + '-data',
    target: '/var/lib/izakhono/workload-data', readOnly: false, quotaBytes: 4096 * 1024 * 1024
  }]);
  assert.equal(calls[0][0], 'authorize');
});

test('refuses to create workloads when the engine cannot prove rootless isolation and quotas', async () => {
  const { adapter, calls } = harness({
    inspectHostCapabilities: async () => ({ rootless: false, cgroupV2: true, diskQuota: true, networkIsolation: true, noNewPrivileges: true })
  });
  const target = await adapter.resolveTarget({ runtimeTargetId: 'host-target-nav-a' });
  await assert.rejects(adapter.provision({ target, workload }), /SECURITY_CAPABILITIES_NOT_MET/);
  assert.equal(calls.some(([name]) => name === 'create'), false);
  assert.equal(calls.some(([name]) => name === 'volume'), false);
});

test('rejects unmapped digests and unapproved runtime bindings before container creation', async () => {
  const { adapter, calls } = harness();
  await assert.rejects(adapter.provision({ target: { id: 'host-target-nav-b', providerTargetRef: 'other' }, workload }), /TARGET_NOT_APPROVED/);
  assert.equal(calls.some(([name]) => name === 'create'), false);
});

test('starts, inspects and compares the exact immutable image digest', async () => {
  const { adapter } = harness();
  const resource = { id: 'container-001', workloadId: 'izakhono-nav', volumeName: 'izakhono-' + createHash('sha256').update('izakhono-nav').digest('hex').slice(0, 32) + '-data' };
  await adapter.deploy({ target: { id: 'host-target-nav-a', providerTargetRef: 'opaque-target-a' }, resource });
  assert.deepEqual(await adapter.inspect({ target: { id: 'host-target-nav-a', providerTargetRef: 'opaque-target-a' }, resource }), { healthy: true, releaseDigest: 'a'.repeat(64) });
});

test('destroy removes only the runtime container and preserves its persistent volume', async () => {
  const { adapter, calls } = harness();
  const resource = { id: 'container-001', workloadId: 'izakhono-nav', volumeName: 'izakhono-' + createHash('sha256').update('izakhono-nav').digest('hex').slice(0, 32) + '-data' };
  const result = await adapter.destroy({ target: { id: 'host-target-nav-a', providerTargetRef: 'opaque-target-a' }, resource });
  assert.deepEqual(result, { destroyed: true, persistentVolumePreserved: true });
  assert.equal(calls.some(([name, args]) => name === 'remove' && args.preserveVolumes === true), true);
});

test('backup and restore require durable integrity evidence and preserve volume identity', async () => {
  const { adapter, calls } = harness();
  const resource = { id: 'container-001', workloadId: 'izakhono-nav', volumeName: 'izakhono-' + createHash('sha256').update('izakhono-nav').digest('hex').slice(0, 32) + '-data' };
  const backup = await adapter.backup({ target: { id: 'host-target-nav-a', providerTargetRef: 'opaque-target-a' }, resource, idempotencyKey: 'backup-run-0001' });
  assert.deepEqual(backup, { backupId: 'backup-001', sha256: 'b'.repeat(64), bytes: 2048 });
  const restored = await adapter.restore({ target: { id: 'host-target-nav-a', providerTargetRef: 'opaque-target-a' }, resource, backupId: backup.backupId, expectedSha256: backup.sha256, expectedBytes: backup.bytes });
  assert.equal(restored.restored, true);
  assert.equal(calls.find(([name]) => name === 'restore')[1].volumeName, resource.volumeName);
  await assert.rejects(adapter.restore({ target: { id: 'host-target-nav-a', providerTargetRef: 'opaque-target-a' }, resource, backupId: backup.backupId }), /RESTORE_EXPECTED_EVIDENCE_REQUIRED/);
});

test('rejects invalid engine capabilities, backup evidence and unsafe configuration', async () => {
  const bad = harness({ backupVolume: async () => ({ backupId: 'backup-001', sha256: 'bad', bytes: 10 }) });
  await assert.rejects(bad.adapter.backup({ target: { id: 'host-target-nav-a', providerTargetRef: 'opaque-target-a' }, resource: { volumeName: 'vol', workloadId: 'izakhono-nav' }, idempotencyKey: 'backup-run-0001' }), /BACKUP_EVIDENCE_INVALID/);
  assert.throws(() => createOciRuntimeAdapter({
    policy: { authorize: async () => admitted }, engine: bad.adapter,
    resolveAdmissionRequest: async () => ({}),
    runtimeTargets: { 'host-target-nav-a': { enabled: true, providerTargetRef: 'opaque-target-a' } },
    imageRefsByDigest: { latest: 'registry.example/izakhono/nav' },
    networkProfiles: { 'nav-private-egress': { name: 'nav-egress-a', enforced: true } }
  }), /ENGINE_INTERFACE_INCOMPLETE/);
});

test('requires a trusted admission resolver and never consumes workload-supplied provenance', async () => {
  assert.throws(() => createOciRuntimeAdapter({
    policy: { authorize: async () => admitted },
    engine: harness().engine,
    runtimeTargets: { 'host-target-nav-a': { enabled: true, providerTargetRef: 'opaque-target-a' } },
    imageRefsByDigest: { [digest]: 'registry.example/izakhono/nav' },
    networkProfiles: { 'nav-private-egress': { name: 'nav-egress-a', enforced: true } }
  }), /TRUSTED_ADMISSION_RESOLVER_REQUIRED/);
});

test('rejects a restore whose engine-reported checksum or size differs from the approved backup', async () => {
  const { adapter } = harness({
    restoreVolume: async () => ({ sha256: 'c'.repeat(64), bytes: 2048 })
  });
  await assert.rejects(adapter.restore({
    target: { id: 'host-target-nav-a', providerTargetRef: 'opaque-target-a' },
    resource: { volumeName: 'nav-volume', workloadId: 'izakhono-nav' },
    backupId: 'backup-001', expectedSha256: 'b'.repeat(64), expectedBytes: 2048
  }), /RESTORE_EVIDENCE_MISMATCH/);
});

test('rejects a trusted admission response that is not bound to the requested workload release', async () => {
  const { adapter, calls } = harness();
  const target = await adapter.resolveTarget({ runtimeTargetId: 'host-target-nav-a' });
  await assert.rejects(adapter.provision({
    target,
    workload: { ...workload, release_digest: 'c'.repeat(64) }
  }), /RELEASE_DIGEST_MISMATCH/);
  assert.equal(calls.some(([name]) => name === 'volume'), false);
  assert.equal(calls.some(([name]) => name === 'create'), false);
});
