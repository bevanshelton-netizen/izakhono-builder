import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';

const execFileAsync = promisify(execFile);
const DIGEST_IMAGE = /^[a-z0-9][a-z0-9._:/-]{0,255}@sha256:[a-f0-9]{64}$/;

function assertWorkloadId(workloadId) {
  if (typeof workloadId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(workloadId)) {
    throw Object.assign(new Error('invalid_workload_id'), { publicCode: 'invalid_workload_id', statusCode: 400 });
  }
}

function assertDigestImage(image) {
  if (typeof image !== 'string' || !DIGEST_IMAGE.test(image)) {
    throw Object.assign(new Error('image_must_be_digest_pinned'), {
      publicCode: 'image_must_be_digest_pinned',
      code: 'INVALID_IMAGE_DIGEST',
      statusCode: 400
    });
  }
}

export function createOciRuntime({ runCommand = defaultRunCommand, containerPrefix = 'izk-node01-' } = {}) {
  async function docker(args, options = {}) {
    return runCommand('docker', args, { timeout: options.timeout || 120_000, maxBuffer: 1024 * 1024 });
  }

  function containerName(workloadId) {
    return containerPrefix + createHash('sha256').update(workloadId).digest('hex').slice(0, 20);
  }

  async function inspect(workloadId, image) {
    assertWorkloadId(workloadId);
    assertDigestImage(image);
    const name = containerName(workloadId);
    try {
      const [stateResult, idResult, imageResult] = await Promise.all([
        docker(['container', 'inspect', '--format', '{{.State.Status}}', name]),
        docker(['container', 'inspect', '--format', '{{.Id}}', name]),
        docker(['container', 'inspect', '--format', '{{.Config.Image}}', name])
      ]);
      if (imageResult.stdout.trim() !== image) {
        throw Object.assign(new Error('workload_id_conflict'), { publicCode: 'workload_id_conflict', statusCode: 409 });
      }
      return {
        workloadId, image, status: stateResult.stdout.trim(),
        containerId: idResult.stdout.trim(), containerName: name
      };
    } catch (error) {
      if (error.publicCode === 'workload_id_conflict') throw error;
      if (error.code === 1 || /No such (object|container)/i.test(error.stderr || error.message || '')) return null;
      throw Object.assign(new Error('runtime_inspection_failed'), { publicCode: 'runtime_inspection_failed' });
    }
  }

  async function ensureRunning({ workloadId, image }) {
    assertWorkloadId(workloadId);
    assertDigestImage(image);
    const name = containerName(workloadId);
    const current = await inspect(workloadId, image);
    if (current?.status === 'running') return { ...current, idempotent: true };

    if (current) {
      await docker(['container', 'start', name]);
      const refreshed = await inspect(workloadId, image);
      return { ...refreshed, idempotent: true };
    }

    await docker(['image', 'pull', image], { timeout: 300_000 });
    const labels = [
      '--label', 'org.izakhono.managed=true',
      '--label', `org.izakhono.node=NODE01`,
      '--label', `org.izakhono.workload-id=${workloadId}`
    ];
    await docker([
      'container', 'run', '--detach', '--name', name,
      ...labels,
      '--pull=never',
      '--restart', 'unless-stopped',
      '--read-only',
      '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=64m',
      '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges:true',
      '--pids-limit', '128',
      '--memory', '512m',
      '--cpus', '1.0',
      '--user', '10001:10001',
      '--network', 'bridge',
      image
    ], { timeout: 120_000 });

    const started = await inspect(workloadId, image);
    if (!started || started.status !== 'running') {
      throw Object.assign(new Error('container_did_not_reach_running_state'), { publicCode: 'container_start_unverified' });
    }
    return { ...started, idempotent: false };
  }

  async function stop(workloadId, image) {
    assertWorkloadId(workloadId);
    assertDigestImage(image);
    const current = await inspect(workloadId, image);
    if (!current || current.status === 'exited' || current.status === 'created') {
      return { ...(current || { workloadId, image, status: 'not-found', containerName: containerName(workloadId) }), idempotent: true };
    }
    if (current.status !== 'running') {
      throw Object.assign(new Error('workload_not_stoppable'), { publicCode: 'workload_not_stoppable', statusCode: 409 });
    }
    await docker(['container', 'stop', '--time', '10', current.containerName]);
    const stopped = await inspect(workloadId, image);
    if (!stopped || stopped.status !== 'exited') {
      throw Object.assign(new Error('container_stop_unverified'), { publicCode: 'container_stop_unverified' });
    }
    return { ...stopped, idempotent: false };
  }

  return { ensureRunning, inspect, stop, containerName };
}

async function defaultRunCommand(command, args, options) {
  return execFileAsync(command, args, {
    timeout: options.timeout,
    maxBuffer: options.maxBuffer,
    windowsHide: true,
    encoding: 'utf8'
  });
}
