import { createHash } from 'node:crypto';

const ID = /^[a-z0-9][a-z0-9._-]{1,62}$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const IMAGE = /^[a-z0-9][a-z0-9._:/-]{2,250}$/;

function requireId(value, label) {
  if (typeof value !== 'string' || !ID.test(value)) throw new Error(label + '_INVALID');
  return value;
}

function requireEngine(engine) {
  const methods = [
    'inspectHostCapabilities', 'ensurePersistentVolume', 'createContainer',
    'startContainer', 'inspectContainer', 'stopContainer', 'removeContainer',
    'backupVolume', 'restoreVolume'
  ];
  if (!engine || methods.some(name => typeof engine[name] !== 'function')) {
    throw new TypeError('OCI_ENGINE_INTERFACE_INCOMPLETE');
  }
  return engine;
}

/**
 * Trusted server-side OCI runtime adapter.
 *
 * This adapter constructs the complete container security/resource envelope
 * itself. The injected engine must be a rootless OCI implementation and must
 * enforce the supplied settings (including volume quotas and network policy).
 * It deliberately accepts no command, entrypoint, environment, mount or
 * provider settings from a workload request.
 */
export function createOciRuntimeAdapter({ policy, engine, runtimeTargets, imageRefsByDigest, networkProfiles, resolveAdmissionRequest, maxPids = 256 }) {
  if (!policy || typeof policy.authorize !== 'function') throw new TypeError('OCI_ADMISSION_POLICY_REQUIRED');
  if (typeof resolveAdmissionRequest !== 'function') throw new TypeError('OCI_TRUSTED_ADMISSION_RESOLVER_REQUIRED');
  requireEngine(engine);
  if (!runtimeTargets || typeof runtimeTargets !== 'object' || !Object.keys(runtimeTargets).length) throw new Error('OCI_RUNTIME_TARGETS_REQUIRED');
  if (!imageRefsByDigest || typeof imageRefsByDigest !== 'object' || !Object.keys(imageRefsByDigest).length) throw new Error('OCI_IMAGE_REGISTRY_ALLOWLIST_REQUIRED');
  if (!networkProfiles || typeof networkProfiles !== 'object' || !Object.keys(networkProfiles).length) throw new Error('OCI_NETWORK_PROFILE_CONFIG_REQUIRED');
  if (!Number.isSafeInteger(maxPids) || maxPids < 16 || maxPids > 4096) throw new Error('OCI_PIDS_LIMIT_INVALID');

  const targets = new Map(Object.entries(runtimeTargets));
  const images = new Map(Object.entries(imageRefsByDigest));
  const networks = new Map(Object.entries(networkProfiles));

  for (const [id, target] of targets) {
    requireId(id, 'RUNTIME_TARGET');
    if (!target || target.enabled !== true || typeof target.providerTargetRef !== 'string' || !ID.test(target.providerTargetRef)) {
      throw new Error('OCI_RUNTIME_TARGET_CONFIG_INVALID');
    }
  }
  for (const [digest, image] of images) {
    if (!DIGEST.test(digest) || typeof image !== 'string' || !IMAGE.test(image) || image.includes('@') || image.includes('..')) {
      throw new Error('OCI_IMAGE_REGISTRY_CONFIG_INVALID');
    }
  }
  for (const [profile, network] of networks) {
    requireId(profile, 'OCI_NETWORK_PROFILE');
    if (!network || typeof network.name !== 'string' || !ID.test(network.name) || network.enforced !== true || typeof network.egressPolicy !== 'string' || !ID.test(network.egressPolicy)) {
      throw new Error('OCI_NETWORK_PROFILE_CONFIG_INVALID');
    }
  }

  function approvedTargetRef(target) {
    const id = requireId(target?.id, 'RUNTIME_TARGET_ID');
    const configured = targets.get(id);
    if (!configured || target.providerTargetRef !== configured.providerTargetRef) throw new Error('OCI_RUNTIME_TARGET_NOT_APPROVED');
    return configured.providerTargetRef;
  }

  async function assertEngineBoundary() {
    const caps = await engine.inspectHostCapabilities();
    if (caps?.rootless !== true || caps?.cgroupV2 !== true ||
        caps?.diskQuota !== true || caps?.networkIsolation !== true ||
        caps?.noNewPrivileges !== true) {
      throw new Error('OCI_ENGINE_SECURITY_CAPABILITIES_NOT_MET');
    }
  }

  return Object.freeze({
    async resolveTarget({ runtimeTargetId }) {
      const id = requireId(runtimeTargetId, 'RUNTIME_TARGET_ID');
      const configured = targets.get(id);
      if (!configured) return null;
      return Object.freeze({ id, providerTargetRef: configured.providerTargetRef });
    },

    async provision({ target, workload }) {
      const targetId = requireId(target?.id, 'RUNTIME_TARGET_ID');
      const targetRef = approvedTargetRef(target);
      // Provenance and OCI policy inputs are resolved by trusted server-side
      // configuration. They are never read from a browser-supplied workload.
      const admissionRequest = await resolveAdmissionRequest({ workload, runtimeTargetId: targetId });
      const admitted = await policy.authorize(admissionRequest);
      if (admitted?.admitted !== true) throw new Error('OCI_WORKLOAD_NOT_ADMITTED');
      if (admitted.imageDigest !== 'sha256:' + String(workload.release_digest || '').toLowerCase()) {
        throw new Error('OCI_RELEASE_DIGEST_MISMATCH');
      }
      if (!/^NODE[0-9]{2}$/.test(String(workload.logical_node_id || ''))) throw new Error('OCI_LOGICAL_NODE_ID_INVALID');
      if (typeof workload.health_path !== 'string' || !/^\/[A-Za-z0-9/_-]*$/.test(workload.health_path) || workload.health_path.includes('..')) throw new Error('OCI_HEALTH_PATH_INVALID');
      if (!Number.isSafeInteger(workload.internal_port) || workload.internal_port < 1 || workload.internal_port > 65535) throw new Error('OCI_INTERNAL_PORT_INVALID');
      const imageBase = images.get(admitted.imageDigest);
      const network = networks.get(admitted.resources.networkProfile);
      if (!imageBase || !network) throw new Error('OCI_ADMITTED_CONFIGURATION_NOT_MAPPED');
      await assertEngineBoundary();

      const workloadId = requireId(workload.workload_id, 'WORKLOAD_ID');
      const resourceKey = createHash('sha256').update(workloadId).digest('hex').slice(0, 32);
      const volumeName = 'izakhono-' + resourceKey + '-data';
      const containerKey = createHash('sha256').update(workloadId + ':' + admitted.imageDigest).digest('hex').slice(0, 32);
      const containerName = 'izakhono-' + containerKey;
      const image = imageBase + '@' + admitted.imageDigest;
      const memoryBytes = admitted.resources.memoryMiB * 1024 * 1024;
      const nanoCpus = admitted.resources.cpuMillicores * 1000000;
      const diskBytes = admitted.resources.diskMiB * 1024 * 1024;

      await engine.ensurePersistentVolume({
        targetRef,
        name: volumeName,
        labels: { 'io.izakhono.workload': workloadId, 'io.izakhono.retention': admitted.persistentVolume.retentionPolicy },
        quotaBytes: diskBytes,
        idempotencyKey: workloadId + ':volume'
      });

      const container = await engine.createContainer({
        targetRef,
        name: containerName,
        image,
        labels: {
          'io.izakhono.workload': workloadId,
          'io.izakhono.workload-class': admitted.workloadClass,
          'io.izakhono.image-digest': admitted.imageDigest,
          'io.izakhono.logical-node-id': workload.logical_node_id
        },
        user: '65532:65532',
        readOnlyRootfs: true,
        capDrop: ['ALL'],
        noNewPrivileges: true,
        privileged: false,
        hostNetwork: false,
        hostPid: false,
        hostIpc: false,
        pidsLimit: maxPids,
        nanoCpus,
        memoryBytes,
        networkName: network.name,
        networkEgressPolicy: network.egressPolicy,
        tmpfs: { '/tmp': { sizeBytes: 64 * 1024 * 1024, noexec: true, nosuid: true, nodev: true } },
        mounts: [{
          type: 'volume', source: volumeName,
          target: admitted.persistentVolume.mountPath,
          readOnly: false, quotaBytes: diskBytes
        }],
        restartPolicy: 'no',
        healthCheck: { path: workload.health_path, port: workload.internal_port },
        publishPorts: [],
        idempotencyKey: workloadId + ':' + admitted.imageDigest + ':container'
      });
      if (!container || typeof container.id !== 'string' || !ID.test(container.id)) {
        throw new Error('OCI_CONTAINER_ID_INVALID');
      }
      return { id: container.id, volumeName, workloadId, imageDigest: admitted.imageDigest, runtimeTargetId: targetId };
    },

    async deploy({ target, resource }) {
      const targetRef = approvedTargetRef(target);
      const containerId = requireId(resource?.id, 'OCI_CONTAINER_ID');
      const workloadId = requireId(resource?.workloadId, 'WORKLOAD_ID');
      await engine.startContainer({ targetRef, containerId, idempotencyKey: workloadId + ':start' });
      return { started: true };
    },

    async inspect({ target, resource }) {
      const targetRef = approvedTargetRef(target);
      const containerId = requireId(resource?.id, 'OCI_CONTAINER_ID');
      const observed = await engine.inspectContainer({ targetRef, containerId });
      return {
        healthy: observed?.running === true && observed?.healthy === true,
        releaseDigest: typeof observed?.imageDigest === 'string' ? observed.imageDigest.replace(/^sha256:/, '').toLowerCase() : ''
      };
    },

    async stop({ target, resource }) {
      const targetRef = approvedTargetRef(target);
      const containerId = requireId(resource?.id, 'OCI_CONTAINER_ID');
      const workloadId = requireId(resource?.workloadId, 'WORKLOAD_ID');
      await engine.stopContainer({ targetRef, containerId, timeoutSeconds: 20, idempotencyKey: workloadId + ':stop' });
      return { stopped: true };
    },

    async destroy({ target, resource }) {
      const targetRef = approvedTargetRef(target);
      const containerId = requireId(resource?.id, 'OCI_CONTAINER_ID');
      const workloadId = requireId(resource?.workloadId, 'WORKLOAD_ID');
      await engine.stopContainer({ targetRef, containerId, timeoutSeconds: 20, idempotencyKey: workloadId + ':destroy-stop' });
      await engine.removeContainer({ targetRef, containerId, preserveVolumes: true, idempotencyKey: workloadId + ':remove' });
      return { destroyed: true, persistentVolumePreserved: true };
    },

    async backup({ target, resource, idempotencyKey }) {
      const targetRef = approvedTargetRef(target);
      const backupKey = requireId(idempotencyKey, 'BACKUP_IDEMPOTENCY_KEY');
      const volumeName = requireId(resource?.volumeName, 'OCI_VOLUME_NAME');
      const result = await engine.backupVolume({ targetRef, volumeName, idempotencyKey: backupKey });
      if (!result || typeof result.backupId !== 'string' || !ID.test(result.backupId) ||
          !/^[a-f0-9]{64}$/i.test(String(result.sha256 || '')) ||
          !Number.isSafeInteger(result.bytes) || result.bytes < 1) {
        throw new Error('OCI_VOLUME_BACKUP_EVIDENCE_INVALID');
      }
      return { backupId: result.backupId, sha256: result.sha256.toLowerCase(), bytes: result.bytes };
    },

    async restore({ target, resource, backupId, expectedSha256, expectedBytes }) {
      const targetRef = approvedTargetRef(target);
      const id = requireId(backupId, 'BACKUP_ID');
      const volumeName = requireId(resource?.volumeName, 'OCI_VOLUME_NAME');
      const workloadId = requireId(resource?.workloadId, 'WORKLOAD_ID');
      if (!/^[a-f0-9]{64}$/i.test(String(expectedSha256 || '')) || !Number.isSafeInteger(expectedBytes) || expectedBytes < 1) {
        throw new Error('OCI_RESTORE_EXPECTED_EVIDENCE_REQUIRED');
      }
      const expectedDigest = expectedSha256.toLowerCase();
      const result = await engine.restoreVolume({
        targetRef, volumeName, backupId: id,
        expectedSha256: expectedDigest, expectedBytes,
        idempotencyKey: workloadId + ':restore:' + id
      });
      if (String(result?.sha256 || '').toLowerCase() !== expectedDigest || result?.bytes !== expectedBytes) {
        throw new Error('OCI_VOLUME_RESTORE_EVIDENCE_MISMATCH');
      }
      return { restored: true, volumeName, sha256: expectedDigest, bytes: expectedBytes };
    }
  });
}
