import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';

const execFileDefault = promisify(execFileCallback);
const SAFE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const SHA256 = /^[a-f0-9]{64}$/i;\nconst IDEMPOTENCY = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,255}$/;

/**
 * Rootless Podman CLI engine bridge for HOST.
 *
 * This is a concrete engine transport, not a claim that a host is approved.
 * Host approval must come from verifyHostPolicy, which checks the real
 * runtime, cgroup, filesystem quota and network enforcement configuration.
 * The runner is injected for tests; production uses execFile (never a shell).
 */
export function createPodmanCliEngine({
  targetConnections,
  verifyHostPolicy,
  ensureQuotaVolume,
  backupProvider,
  execFile = execFileDefault,
  binary = 'podman'
} = {}) {
  if (!targetConnections || typeof targetConnections !== 'object' || !Object.keys(targetConnections).length) {
    throw new TypeError('PODMAN_TARGET_CONNECTIONS_REQUIRED');
  }
  if (typeof verifyHostPolicy !== 'function') throw new TypeError('PODMAN_HOST_POLICY_VERIFIER_REQUIRED');
  if (typeof ensureQuotaVolume !== 'function') throw new TypeError('PODMAN_QUOTA_VOLUME_PROVISIONER_REQUIRED');
  if (!backupProvider || typeof backupProvider.backupVolume !== 'function' || typeof backupProvider.restoreVolume !== 'function') throw new TypeError('PODMAN_EXTERNAL_BACKUP_PROVIDER_REQUIRED');
  if (typeof binary !== 'string' || !SAFE.test(binary)) throw new TypeError('PODMAN_BINARY_INVALID');

  const connections = new Map(Object.entries(targetConnections));
  for (const [targetRef, connection] of connections) {
    if (!SAFE.test(targetRef) || !connection || !SAFE.test(connection.connectionName) ||
        connection.approved !== true) throw new Error('PODMAN_TARGET_CONFIG_INVALID');
  }

  function connectionFor(targetRef) {
    if (typeof targetRef !== 'string' || !connections.has(targetRef)) throw new Error('PODMAN_TARGET_NOT_APPROVED');
    return connections.get(targetRef).connectionName;
  }

  async function run(targetRef, args, { json = false } = {}) {
    const connection = connectionFor(targetRef);
    const safeArgs = ['--connection', connection, ...args];
    const result = await execFile(binary, safeArgs, { timeout: 120000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
    const stdout = String(result?.stdout || '').trim();
    if (!json) return stdout;
    try { return JSON.parse(stdout); } catch { throw new Error('PODMAN_JSON_RESPONSE_INVALID'); }
  }

  return Object.freeze({
    async inspectHostCapabilities() {
      // This verifier must inspect the actual host and return evidence-backed
      // booleans; a static configuration object is not sufficient.
      const evidence = await verifyHostPolicy({ connections: [...connections.keys()] });
      if (!evidence || evidence.rootless !== true || evidence.cgroupV2 !== true ||
          evidence.diskQuota !== true || evidence.networkIsolation !== true ||
          evidence.noNewPrivileges !== true || evidence.verified !== true) {
        return { rootless: false, cgroupV2: false, diskQuota: false, networkIsolation: false, noNewPrivileges: false };
      }
      return {
        rootless: evidence.rootless,
        cgroupV2: evidence.cgroupV2,
        diskQuota: evidence.diskQuota,
        networkIsolation: evidence.networkIsolation,
        noNewPrivileges: evidence.noNewPrivileges
      };
    },

    async ensurePersistentVolume({ targetRef, name, labels = {}, quotaBytes, idempotencyKey }) {
      connectionFor(targetRef);
      if (!SAFE.test(name) || !Number.isSafeInteger(quotaBytes) || quotaBytes < 1 || !IDEMPOTENCY.test(idempotencyKey)) {
        throw new Error('PODMAN_VOLUME_ARGUMENT_INVALID');
      }
      const quota = await ensureQuotaVolume({ targetRef, name, labels, quotaBytes, idempotencyKey });
      if (quota?.name !== name || quota?.quotaBytes !== quotaBytes || quota?.enforced !== true) throw new Error('PODMAN_VOLUME_QUOTA_NOT_ENFORCED');
      const existing = await run(targetRef, ['volume', 'inspect', name], { json: true }).catch(error => {
        if (/no such volume|volume .* not found/i.test(String(error?.stderr || error?.message))) return null;
        throw error;
      });
      if (existing) {
        const volume = Array.isArray(existing) ? existing[0] : existing;
        const actualLabels = volume?.Labels || volume?.labels || {};
        if (actualLabels['io.izakhono.quota-bytes'] !== String(quotaBytes) ||
            actualLabels['io.izakhono.idempotency-key'] !== idempotencyKey) {
          throw new Error('PODMAN_VOLUME_CONFIGURATION_CONFLICT');
        }
        return { name };
      }
      // Create only after the trusted quota provisioner has configured and
      // verified the actual backing filesystem quota for this exact volume.
      await run(targetRef, ['volume', 'create', '--label', 'io.izakhono.quota-bytes=' + quotaBytes,
        '--label', 'io.izakhono.idempotency-key=' + idempotencyKey,
        ...Object.entries(labels).flatMap(([k, v]) => ['--label', k + '=' + String(v)]), name]);
      return { name, quotaBytes, enforced: true };
    },

    async createContainer(config) {
      const targetRef = config.targetRef;
      connectionFor(targetRef);
      if (!/^.+@sha256:[a-f0-9]{64}$/i.test(config.image)) throw new Error('PODMAN_IMAGE_DIGEST_REQUIRED');
      if (config.privileged !== false || config.readOnlyRootfs !== true || config.noNewPrivileges !== true ||
          config.hostNetwork !== false || config.hostPid !== false || config.hostIpc !== false ||
          config.publishPorts?.length !== 0 || config.capDrop?.join(',') !== 'ALL') {
        throw new Error('PODMAN_SECURITY_PROFILE_INVALID');
      }
      const volume = config.mounts?.[0];
      if (!volume || config.mounts.length !== 1 || volume.type !== 'volume' ||
          volume.target !== '/var/lib/izakhono/workload-data' || volume.readOnly !== false) {
        throw new Error('PODMAN_VOLUME_MOUNT_INVALID');
      }
      if (!SAFE.test(config.name) || !SAFE.test(config.networkName) || !SAFE.test(config.networkEgressPolicy) ||
          !SAFE.test(volume.source) || !Number.isSafeInteger(config.memoryBytes) || config.memoryBytes < 1 ||
          !Number.isSafeInteger(config.nanoCpus) || config.nanoCpus < 1 || !Number.isSafeInteger(config.pidsLimit) ||
          config.pidsLimit < 1 || !Number.isSafeInteger(config.healthCheck?.port) || config.healthCheck.port < 1 ||
          config.healthCheck.port > 65535 || typeof config.healthCheck.path !== 'string' ||
          !/^\/[A-Za-z0-9/_-]*$/.test(config.healthCheck.path) || config.healthCheck.path.includes('..')) {
        throw new Error('PODMAN_CONTAINER_ARGUMENT_INVALID');
      }
      const hostEvidence = await verifyHostPolicy({
        operation: 'container', targetRef, networkName: config.networkName,
        egressPolicy: config.networkEgressPolicy, volumeName: volume.source,
        quotaBytes: volume.quotaBytes, memoryBytes: config.memoryBytes,
        nanoCpus: config.nanoCpus, pidsLimit: config.pidsLimit
      });
      if (hostEvidence?.verified !== true || hostEvidence?.rootless !== true ||
          hostEvidence?.cgroupV2 !== true || hostEvidence?.diskQuota !== true ||
          hostEvidence?.networkIsolation !== true || hostEvidence?.noNewPrivileges !== true ||
          hostEvidence?.networkName !== config.networkName || hostEvidence?.egressPolicy !== config.networkEgressPolicy ||
          hostEvidence?.volumeName !== volume.source || hostEvidence?.quotaBytes !== volume.quotaBytes) {
        throw new Error('PODMAN_HOST_ENFORCEMENT_EVIDENCE_MISMATCH');
      }
      const args = ['create', '--name', config.name, '--label', 'io.izakhono.engine=host-podman-cli',
        '--user', config.user, '--read-only', '--cap-drop=all', '--security-opt=no-new-privileges',
        '--privileged=false', '--network', config.networkName, '--pids-limit', String(config.pidsLimit),
        '--cpus', String(config.nanoCpus / 1000000000), '--memory', String(config.memoryBytes),
        '--restart=no', '--health-cmd', 'curl --fail --silent http://127.0.0.1:' + config.healthCheck.port + config.healthCheck.path,
        '--health-interval=30s', '--health-timeout=5s', '--health-retries=3',
        '--tmpfs', '/tmp:rw,size=' + config.tmpfs['/tmp'].sizeBytes + ',noexec,nosuid,nodev',
        '--volume', volume.source + ':' + volume.target + ':rw',
        '--label', 'io.izakhono.workload=' + config.labels['io.izakhono.workload'],
        '--label', 'io.izakhono.image-digest=' + config.labels['io.izakhono.image-digest'],
        config.image];
      const id = await run(targetRef, args);
      if (!SAFE.test(id)) throw new Error('PODMAN_CONTAINER_ID_INVALID');
      return { id };
    },

    async startContainer({ targetRef, containerId }) {
      await run(targetRef, ['start', containerId]);
    },

    async inspectContainer({ targetRef, containerId }) {
      const values = await run(targetRef, ['inspect', containerId], { json: true });
      const item = Array.isArray(values) ? values[0] : values;
      const digest = item?.ImageDigest || (item?.ImageName?.match(/@sha256:([a-f0-9]{64})/i)?.[1] ? 'sha256:' + item.ImageName.match(/@sha256:([a-f0-9]{64})/i)[1] : '');
      return {
        running: item?.State?.Running === true,
        healthy: item?.State?.Health?.Status === 'healthy',
        imageDigest: typeof digest === 'string' && digest.startsWith('sha256:') ? digest : ''
      };
    },

    async stopContainer({ targetRef, containerId, timeoutSeconds }) {
      await run(targetRef, ['stop', '--time', String(timeoutSeconds), containerId]).catch(error => {
        if (!/not running|no such container/i.test(String(error?.stderr || error?.message))) throw error;
      });
    },

    async removeContainer({ targetRef, containerId, preserveVolumes }) {
      if (preserveVolumes !== true) throw new Error('PODMAN_VOLUME_PRESERVATION_REQUIRED');
      await run(targetRef, ['rm', containerId]).catch(error => {
        if (!/no such container/i.test(String(error?.stderr || error?.message))) throw error;
      });
    },

    async backupVolume({ targetRef, volumeName, idempotencyKey }) {
      connectionFor(targetRef);
      if (!SAFE.test(volumeName) || !SAFE.test(idempotencyKey)) throw new Error('PODMAN_BACKUP_ARGUMENT_INVALID');
      return backupProvider.backupVolume({ targetRef, volumeName, idempotencyKey });
    },

    async restoreVolume({ targetRef, volumeName, backupId, expectedSha256, expectedBytes, idempotencyKey }) {
      connectionFor(targetRef);
      if (!SAFE.test(volumeName) || !SAFE.test(idempotencyKey) || !SAFE.test(backupId) || !SHA256.test(expectedSha256) || !Number.isSafeInteger(expectedBytes) || expectedBytes < 1) {
        throw new Error('PODMAN_RESTORE_EVIDENCE_INVALID');
      }
      return backupProvider.restoreVolume({ targetRef, volumeName, backupId, expectedSha256, expectedBytes, idempotencyKey });
    }
  });
}
