import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ingestHeartbeat, deploymentTarget } from './node-control-plane.mjs';
import { scheduleWorkload } from './workload-scheduler.mjs';

const root = process.cwd();
const agent = path.join(root, 'autonomy', 'node-agent.mjs');
const heartbeat = path.join(root, 'autonomy', 'node-heartbeat.mjs');
const softwareNode = path.join(root, 'autonomy', 'software-node.mjs');
const koraExecutor = path.join(root, 'autonomy', 'kora-workload-executor.mjs');
const koraRouting = path.join(root, 'autonomy', 'kora-routing-acceptance.mjs');

function evidencePath() {
  const storagePath = process.env.IZAKHONO_NODE_STORAGE_PATH || path.join(root, '.izakhono-node');
  return process.env.IZAKHONO_HEARTBEAT_FILE || path.join(storagePath, 'node-heartbeat.json');
}

function runProcess(script, request = null, envOverrides = {}) {
  return new Promise((resolve) => {
    const args = request === null ? [script] : [script, typeof request === 'string' ? request : JSON.stringify(request)];
    const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...envOverrides } });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      resolve({ status: 'waiting', reason: 'software-node-agent-timeout' });
    }, Number(process.env.IZAKHONO_NODE_AGENT_TIMEOUT_MS || 30000));
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ status: 'waiting', reason: 'software-node-runtime-unavailable', error: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const result = JSON.parse(stdout.trim());
        resolve({ ...result, exitCode: code, stderr: stderr.trim() });
      } catch {
        resolve({ status: code === 0 ? 'failed' : 'waiting', reason: 'invalid-node-runtime-response', exitCode: code, stderr: stderr.trim(), stdout: stdout.trim() });
      }
    });
  });
}

export async function runNodeAdapter(action, input = {}) {
  if (action === 'node-discovery' || action === 'software-node-instantiation' || action === 'inspect') {
    return runProcess(softwareNode, { operation: 'instantiate', ...input });
  }

  if (action === 'node-heartbeat') {
    const storagePath = process.env.IZAKHONO_NODE_STORAGE_PATH || path.join(root, '.izakhono-node');
    const heartbeatFile = process.env.IZAKHONO_HEARTBEAT_FILE || path.join(storagePath, 'node-heartbeat.json');
    const result = await runProcess(heartbeat, null, {
      IZAKHONO_NODE_ID: input.nodeId || input.selectedNode || process.env.IZAKHONO_NODE_ID || 'NODE01',
      IZAKHONO_NODE_STORAGE_PATH: storagePath,
      IZAKHONO_HEARTBEAT_FILE: heartbeatFile,
    });
    if (result.status === 'waiting' || result.status === 'failed') return result;
    return registerAndSummarize(result, 'node-agent-heartbeat');
  }

  if (action === 'node-evidence') {
    const file = evidencePath();
    try {
      const persisted = JSON.parse(fs.readFileSync(file, 'utf8'));
      return registerAndSummarize(persisted, 'persisted');
    } catch (error) {
      return { status: 'waiting', reason: 'heartbeat-evidence-unavailable', error: error.message };
    }
  }

  if (action === 'node-target') {
    const target = deploymentTarget(input.requirements || {});
    if (target.status !== 'ready') return { status: 'waiting', reason: target.reason, target };
    return { status: 'completed', selectedNode: target.nodeId, target, evidence: [{ name: 'eligible-node-selected', status: 'passed' }] };
  }

  if (action === 'node-readiness' || action === 'promote') {
    const target = deploymentTarget(input.requirements || {});
    if (target.status !== 'ready') return { status: 'waiting', reason: target.reason, target };
    const storagePath = process.env.IZAKHONO_NODE_STORAGE_PATH || path.join(root, '.izakhono-node');
    const heartbeatFile = process.env.IZAKHONO_HEARTBEAT_FILE || path.join(storagePath, 'node-heartbeat.json');
    const result = await runProcess(agent, {
      operation: 'promote',
      requestId: input.requestId || `promotion-${Date.now()}`,
    }, {
      IZAKHONO_NODE_ID: input.selectedNode || target.nodeId,
      IZAKHONO_NODE_STORAGE_PATH: storagePath,
      IZAKHONO_NODE_DATA_DIR: process.env.IZAKHONO_NODE_DATA_DIR || storagePath,
      IZAKHONO_HEARTBEAT_FILE: heartbeatFile,
    });
    return { ...result, selectedNode: input.selectedNode || target.nodeId, target };
  }

  if (action === 'kora-workload-execute') {
    const result = await runProcess(koraExecutor, null, input.selectedNode ? { IZAKHONO_NODE_ID: input.selectedNode } : {});
    if (result.status === 'execution-plan-ready') return { status: 'waiting', reason: 'kora-runtime-executor-not-attached-to-selected-node', evidence: result.evidence, nodeId: result.nodeId, acceptance: 'not-verified' };
    if (result.status === 'running-awaiting-acceptance-evidence') return { status: 'waiting', reason: 'kora-runtime-awaiting-independent-acceptance', evidence: result.evidence, nodeId: result.nodeId, acceptance: 'pending' };
    return result;
  }

  if (action === 'kora-routing-acceptance') {
    const result = await runProcess(koraRouting);
    if (result.status === 'routing-candidate') return { status: 'completed', evidence: result.evidence, selectedNode: result.nodeId, acceptance: 'passed' };
    if (result.status === 'waiting' || result.status === 'awaiting-acceptance') return { status: 'waiting', reason: result.reason || 'kora-routing-awaiting-independent-acceptance', evidence: result.evidence, nodeId: result.nodeId, acceptance: 'pending' };
    return result;
  }

  if (action === 'workload-schedule') {
    return scheduleWorkload(input.workload || {
      workloadId: input.workloadId || 'anonymous-workload',
      workloadType: input.workloadType || 'application',
      requirements: input.requirements || {},
    });
  }

  return { status: 'failed', reason: `unsupported-node-action:${action}` };
}

function registerAndSummarize(result, source) {
  const { exitCode, stderr, ...payload } = result;
  const nodeId = payload.nodeId || payload.node?.id;
  const heartbeat = {
    ...payload,
    nodeId,
    node: result.node || { id: nodeId },
    status: result.health || result.status,
  };
  let registered = null;
  try {
    registered = ingestHeartbeat(heartbeat);
  } catch (error) {
    return { status: 'failed', reason: `${source}-heartbeat-registration-failed`, error: error.message };
  }
  const healthy = result.health === 'healthy';
  return {
    status: healthy ? 'completed' : 'waiting',
    reason: healthy ? undefined : 'node-health-degraded',
    source,
    evidence: [
      { name: 'heartbeat-emitted', status: 'passed' },
      { name: 'node-health-readable', status: healthy ? 'passed' : 'failed' },
      { name: 'capacity-reported', status: result.capacity ? 'passed' : 'not-required' },
      { name: 'heartbeat-persisted', status: result.evidence?.persisted === false ? 'failed' : 'passed' },
    ],
    heartbeat: result,
    registeredNode: registered?.nodeId ?? nodeId ?? null,
  };
}
