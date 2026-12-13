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

const integrationCalls=[];
const jsonResponse=(value,status=200)=>({ok:status>=200&&status<300,status,json:async()=>value});
const executor=createOutboundHeartbeatAgent({
  baseUrl:'https://control.example.test',nodeId:'node01-sw-prod',token:'agent-secret',
  localToken:'local-runtime-secret',pollIntervalMs:0,
  fetchImpl:async(url,options={})=>{
    const parsed=new URL(url); integrationCalls.push({path:parsed.pathname,method:options.method||'GET'});
    if(parsed.pathname.endsWith('/heartbeat')) return jsonResponse({ok:true});
    if(parsed.pathname.endsWith('/jobs/claim')) return jsonResponse({ok:true,job:{id:'shared-job-1',task:'node.inspect',input:{}}});
    if(parsed.pathname==='/api/v1/jobs'&&options.method==='POST') return jsonResponse({ok:true,job:{id:'local-job-1'}},202);
    if(parsed.pathname==='/api/v1/jobs/local-job-1') return jsonResponse({id:'local-job-1',status:'succeeded',result:{cpu_count:4}});
    if(parsed.pathname.endsWith('/shared-job-1/complete')) return jsonResponse({ok:true});
    return jsonResponse({ok:false},404);
  }
});
const executed=await executor.heartbeat();
assert.equal(executed.ok,true);
assert.equal(executed.job.status,'succeeded');
assert.deepEqual(integrationCalls.map(x=>x.path),[
  '/api/nodes/node01-sw-prod/heartbeat',
  '/api/nodes/node01-sw-prod/jobs/claim',
  '/api/v1/jobs',
  '/api/v1/jobs/local-job-1',
  '/api/nodes/node01-sw-prod/jobs/shared-job-1/complete'
]);
await executor.stop();

console.log('NODE01_OUTBOUND_HEARTBEAT_TEST=PASS');
