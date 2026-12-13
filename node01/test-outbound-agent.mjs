import assert from 'node:assert/strict';
import { createOutboundHeartbeatAgent } from './outbound-agent.js';

const calls = [];
const agent = createOutboundHeartbeatAgent({
  baseUrl: 'https://control.example.test/',
  nodeId: 'node01-sw-prod',
  token: 'test-agent-secret',
  revision: 'abc123',
  fetchImpl: async (url, options) => {
    calls.push({ url: String(url), options });
    return { ok: true, status: 200 };
  }
});
const result = await agent.heartbeat();
assert.equal(result.ok, true);
assert.equal(calls.length, 1);
assert.equal(calls[0].url, 'https://control.example.test/api/nodes/node01-sw-prod/heartbeat');
assert.equal(calls[0].options.method, 'POST');
assert.equal(calls[0].options.redirect, 'error');
assert.equal(calls[0].options.headers.authorization, 'Bearer test-agent-secret');
const body = JSON.parse(calls[0].options.body);
assert.equal(body.node_id, 'node01-sw-prod');
assert.equal(body.health, 'healthy');
assert.equal(body.revision, 'abc123');
assert.equal(body.runtime, 'NODE01-SW');
assert.equal(agent.getState().failures, 0);
await agent.stop();
assert.equal(agent.getState().running, false);
assert.throws(() => createOutboundHeartbeatAgent({}), /CONFIGURATION_INVALID/);
assert.throws(() => createOutboundHeartbeatAgent({
  baseUrl: 'http://control.example.test', nodeId: 'node01', token: 'secret'
}), /CONFIGURATION_INVALID/);
assert.throws(() => createOutboundHeartbeatAgent({
  baseUrl: 'https://user:password@control.example.test', nodeId: 'node01', token: 'secret'
}), /CONFIGURATION_INVALID/);
assert.throws(() => createOutboundHeartbeatAgent({
  baseUrl: 'https://control.example.test', nodeId: '../other-node', token: 'secret'
}), /CONFIGURATION_INVALID/);
console.log('NODE01_OUTBOUND_HEARTBEAT_TEST=PASS');
