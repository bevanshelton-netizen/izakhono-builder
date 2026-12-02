#!/usr/bin/env node
/**
 * IZAKHONO SOFTWARE NODE v1
 *
 * NODE01 is a stable logical software identity. Execution environments are
 * separately identified, replaceable substrates. No physical-server
 * prerequisite exists for software-level instantiation or testing.
 */

import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { validateRuntimeBinding } from './node-runtime-adapter.mjs';

const ROOT = process.env.IZAKHONO_NODE_STORAGE_PATH || `${process.cwd()}/.izakhono-node`;
const STATE = `${ROOT}/software-node.json`;
const HEARTBEAT = `${ROOT}/node-heartbeat.json`;

function mkdir() { fs.mkdirSync(ROOT, { recursive: true }); }
function has(command) {
  try { execFileSync('sh', ['-lc', `command -v ${command}`], { stdio: 'ignore' }); return true; }
  catch { return false; }
}
function write(path, value) {
  const tmp = `${path}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, path);
}
function read(path) {
  try { return JSON.parse(fs.readFileSync(path, 'utf8')); } catch { return null; }
}

function instantiate(request = {}) {
  mkdir();
  const existing = read(STATE);
  const logicalNodeId = request.logicalNodeId || process.env.IZAKHONO_LOGICAL_NODE_ID || 'NODE01';
  const substrate = request.substrate || process.env.IZAKHONO_NODE_SUBSTRATE || 'local-software';
  const state = {
    contract: 'izakhono.software-node/v1',
    logicalNodeId,
    identityType: 'software-runtime',
    status: 'instantiated',
    runtimeBinding: existing?.runtimeBinding || null,
    executionEnvironment: {
      substrate,
      locator: { hostname: os.hostname() },
      runtime: { node: process.version, platform: process.platform, arch: process.arch },
      capabilities: {
        process: true,
        persistentStorage: true,
        containerRuntime: has('docker') || has('podman'),
        http: true,
        https: true
      }
    },
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  write(STATE, state);
  return state;
}

function heartbeat() {
  mkdir();
  const state = read(STATE) || instantiate();
  const bindingErrors = state.runtimeBinding ? validateRuntimeBinding(state.runtimeBinding) : ['runtime-binding-not-configured'];
  const payload = {
    contract: 'izakhono.node-heartbeat/v1',
    nodeId: state.logicalNodeId,
    logicalNodeId: state.logicalNodeId,
    identityType: state.identityType,
    timestamp: new Date().toISOString(),
    health: 'software-healthy',
    checks: {
      softwareProcessReady: true,
      persistentStorageReady: fs.existsSync(ROOT),
      containerRuntimeReady: state.executionEnvironment.capabilities.containerRuntime,
      runtimeBindingEligible: bindingErrors.length === 0
    },
    runtimeBindingErrors: bindingErrors
  };
  write(HEARTBEAT, payload);
  return payload;
}

function bindRuntime(request = {}) {
  const state = read(STATE) || instantiate();
  const binding = request.binding || null;
  const errors = validateRuntimeBinding(binding);
  state.runtimeBinding = binding;
  state.status = errors.length ? 'instantiated' : 'runtime-bound';
  state.updatedAt = new Date().toISOString();
  write(STATE, state);
  return { logicalNodeId: state.logicalNodeId, status: state.status, eligible: errors.length === 0, errors };
}

function promote(request = {}) {
  const state = read(STATE) || instantiate(request);
  const beat = heartbeat();
  const bindingErrors = validateRuntimeBinding(state.runtimeBinding);
  const required = [
    beat.checks.softwareProcessReady,
    beat.checks.persistentStorageReady,
    beat.checks.runtimeBindingEligible
  ];
  if (!required.every(Boolean) || bindingErrors.length) {
    return {
      status: 'waiting',
      reason: 'verified-runtime-binding-required',
      logicalNodeId: state.logicalNodeId,
      bindingErrors,
      heartbeat: beat
    };
  }
  state.status = 'eligible';
  state.updatedAt = new Date().toISOString();
  state.promotion = { status: 'eligible', requestId: request.requestId || null, evidence: beat };
  write(STATE, state);
  return { contract: 'izakhono.software-node/v1', status: 'eligible', logicalNodeId: state.logicalNodeId, runtimeBinding: state.runtimeBinding, heartbeat: beat };
}

function inspect() {
  const state = read(STATE);
  const beat = read(HEARTBEAT);
  return { contract: 'izakhono.software-node/v1', status: state?.status || 'not-instantiated', state, heartbeat: beat };
}

const input = process.argv[2] ? JSON.parse(process.argv[2]) : { operation: 'inspect' };
const result = input.operation === 'instantiate' ? instantiate(input)
  : input.operation === 'heartbeat' ? heartbeat()
  : input.operation === 'bind-runtime' ? bindRuntime(input)
  : input.operation === 'promote' ? promote(input)
  : input.operation === 'inspect' ? inspect()
  : { status: 'failed', reason: 'unsupported-operation', supported: ['instantiate', 'heartbeat', 'bind-runtime', 'promote', 'inspect'] };
console.log(JSON.stringify(result, null, 2));
