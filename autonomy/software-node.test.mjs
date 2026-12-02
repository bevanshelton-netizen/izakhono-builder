import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'izakhono-node01-'));
const env = { ...process.env, IZAKHONO_NODE_STORAGE_PATH: root };
const script = path.join(process.cwd(), 'autonomy', 'software-node.mjs');

function run(operation) {
  return JSON.parse(execFileSync(process.execPath, [script, JSON.stringify({ operation })], { env, encoding: 'utf8' }));
}

const instantiated = run('instantiate');
assert.equal(instantiated.logicalNodeId, 'NODE01');
assert.equal(instantiated.identityType, 'software-runtime');
assert.equal(instantiated.status, 'instantiated');
assert.equal(instantiated.runtimeBinding, null);
assert.equal(typeof instantiated.executionEnvironment.locator.hostname, 'string');
assert.equal(Object.hasOwn(instantiated, 'hostname'), false);
assert.equal(Object.hasOwn(instantiated, 'nodeId'), false);

const heartbeat = run('heartbeat');
assert.equal(heartbeat.logicalNodeId, 'NODE01');
assert.equal(heartbeat.checks.softwareProcessReady, true);
assert.equal(heartbeat.checks.runtimeBindingEligible, false);
assert.ok(heartbeat.runtimeBindingErrors.includes('runtime-binding-not-configured'));

const promotion = run('promote');
assert.equal(promotion.status, 'waiting');
assert.equal(promotion.reason, 'verified-runtime-binding-required');

const persisted = JSON.parse(fs.readFileSync(path.join(root, 'software-node.json'), 'utf8'));
assert.equal(persisted.logicalNodeId, 'NODE01');
assert.equal(persisted.executionEnvironment.locator.hostname, instantiated.executionEnvironment.locator.hostname);
console.log('NODE01 software identity and runtime-binding tests passed');
