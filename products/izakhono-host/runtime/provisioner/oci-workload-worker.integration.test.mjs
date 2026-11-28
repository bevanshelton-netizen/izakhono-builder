import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createWorkloadStore } from './workload-store.mjs';
import { createRuntimeAdapterRegistry } from './runtime-adapter-contract.mjs';
import { createWorkloadWorker } from './workload-worker.mjs';
import { createOciWorkloadPolicy } from './oci-workload-policy.mjs';
import { createOciRuntimeAdapter } from './oci-runtime-adapter.mjs';

test('HOST worker executes only an admitted OCI workload and durably records its runtime binding', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'host-oci-integration-'));
  try {
    const store = createWorkloadStore({ filePath: path.join(root, 'workloads.json') });
    const digest = 'a'.repeat(64);
    const imageDigest = 'sha256:' + digest;
    const { workload } = await store.create({
      workloadId: 'izakhono-nav',
      workloadClass: 'navigation-platform',
      logicalNodeId: 'NODE01',
      runtimeTargetId: 'host-nav-approved-target',
      releaseDigest: digest,
      healthPath: '/health',
      internalPort: 8080,
      idempotencyKey: 'host-oci-integration-release-001'
    }, { now: '2026-11-28T10:00:00.000Z' });

    const calls = [];
    const engine = {
      async inspectHostCapabilities() {
        return { rootless: true, cgroupV2: true, diskQuota: true, networkIsolation: true, noNewPrivileges: true };
      },
      async ensurePersistentVolume(input) { calls.push(['volume', input]); },
      async createContainer(input) { calls.push(['create', input]); return { id: 'oci-container-001' }; },
      async startContainer(input) { calls.push(['start', input]); },
      async inspectContainer() { return { running: true, healthy: true, imageDigest }; },
      async stopContainer(input) { calls.push(['stop', input]); },
      async removeContainer(input) { calls.push(['remove', input]); },
      async backupVolume() { return { backupId: 'backup-oci-001', sha256: 'b'.repeat(64), bytes: 4096 }; },
      async restoreVolume(input) { calls.push(['restore', input]); }
    };

    const policy = createOciWorkloadPolicy({
      approvedWorkloadClasses: ['izakhono-nav'],
      allowedImageDigests: [imageDigest],
      allowedNetworkProfiles: ['nav-private-egress'],
      limits: { maxCpuMillicores: 2000, maxMemoryMiB: 4096, maxDiskMiB: 20000 },
      verifyProvenance: async ({ digest: candidate, workloadClass }) => candidate === imageDigest && workloadClass === 'izakhono-nav'
    });
    const adapter = createOciRuntimeAdapter({
      policy,
      engine,
      runtimeTargets: { 'host-nav-approved-target': { enabled: true, providerTargetRef: 'nav-runtime-target-a' } },
      imageRefsByDigest: { [imageDigest]: 'registry.example/izakhono/nav' },
      networkProfiles: { 'nav-private-egress': { name: 'nav-egress-a', enforced: true, egressPolicy: 'nav-egress-v1' } },
      resolveAdmissionRequest: async ({ workload: record, runtimeTargetId }) => ({
        workloadClass: 'izakhono-nav',
        imageDigest: 'sha256:' + record.release_digest,
        provenance: { issuer: 'trusted-ci', attestationRef: 'server-side-release-record' },
        resources: { cpuMillicores: 1000, memoryMiB: 2048, diskMiB: 8192, networkProfile: 'nav-private-egress' },
        isolation: { rootless: true, privileged: false, hostNetwork: false, hostPid: false, hostIpc: false, hostPaths: [], dockerSocket: false },
        persistentVolume: { volumeId: 'nav-data-volume', mountPath: '/var/lib/izakhono/workload-data', retentionPolicy: 'retain' },
        binding: runtimeTargetId
      })
    });

    const registry = createRuntimeAdapterRegistry();
    registry.register('rootless-oci', adapter);
    const worker = createWorkloadWorker({
      store,
      adapterRegistry: registry,
      resolveBinding: async record => ({ adapterId: 'rootless-oci', runtimeTargetId: record.runtime_target_id }),
      workerId: 'host-oci-worker',
      now: () => new Date('2026-11-28T10:01:00.000Z')
    });

    const result = await worker.runOnce();
    assert.equal(result.processed, true);
    assert.equal(result.stage, 'runtime-deployed-awaiting-data-pipeline');
    assert.deepEqual(calls.map(([name]) => name), ['volume', 'create', 'start']);
    const create = calls.find(([name]) => name === 'create')[1];
    assert.equal(create.image, 'registry.example/izakhono/nav@' + imageDigest);
    assert.equal(create.healthCheck.path, '/health');
    assert.deepEqual(create.publishPorts, []);

    const saved = await store.get(workload.id);
    assert.equal(saved.logical_node_id, 'NODE01');
    assert.equal(saved.runtime_target_id, 'host-nav-approved-target');
    assert.equal(saved.state, 'PROVISIONING');
    assert.equal(saved.public_live, false);
    assert.equal(saved.execution_evidence[0].details.resourceId, 'oci-container-001');
    assert.match(saved.execution_evidence[0].details.volumeName, /^izakhono-[a-f0-9]{32}-data$/);
    assert.equal(saved.execution_evidence[0].details.imageDigest, imageDigest);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
