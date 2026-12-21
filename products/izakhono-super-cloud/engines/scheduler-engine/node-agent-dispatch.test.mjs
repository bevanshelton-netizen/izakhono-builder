import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeAgentDispatcher } from './node-agent-dispatch.mjs';

const image = 'registry.izakhono.local/apps/demo@sha256:' + 'a'.repeat(64);

test('dispatch sends an authenticated digest-pinned workload to the fixed internal agent', async () => {
  let request;
  const dispatcher = createNodeAgentDispatcher({
    token: 'internal-secret',
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return { ok: true, status: 202, json: async () => ({ ok: true, workload: { status: 'queued-for-dispatch' } }) };
    }
  });
  const result = await dispatcher.dispatch({ workloadId: 'tenant-a:build-01', image });
  assert.equal(request.url, 'http://node-agent:8193/v1/workloads');
  assert.equal(request.options.headers.authorization, 'Bearer internal-secret');
  assert.equal(JSON.parse(request.options.body).image, image);
  assert.equal(result.workload.status, 'queued-for-dispatch');
});

test('heartbeat is read through the authenticated fixed internal endpoint',async()=>{
  let request;
  const dispatcher=createNodeAgentDispatcher({
    token:'internal-secret',
    fetchImpl:async(url,options)=>{
      request={url:String(url),options};
      return {ok:true,status:200,json:async()=>({nodeId:'NODE01',status:'agent-responsive'})};
    }
  });
  const result=await dispatcher.heartbeat();
  assert.equal(request.url,'http://node-agent:8193/v1/heartbeat');
  assert.equal(request.options.headers.authorization,'Bearer internal-secret');
  assert.equal(result.nodeId,'NODE01');
});

test('rejects missing credentials, mutable images and invalid workload ids before network access', async () => {
  let calls = 0;
  const dispatcher = createNodeAgentDispatcher({ token: '', fetchImpl: async () => { calls++; } });
  await assert.rejects(dispatcher.dispatch({ workloadId: 'x', image }), { code: 'NODE_AGENT_AUTH_NOT_CONFIGURED' });
  await assert.rejects(dispatcher.heartbeat(), { code: 'NODE_AGENT_AUTH_NOT_CONFIGURED' });
  const authenticated = createNodeAgentDispatcher({ token: 'secret', fetchImpl: async () => { calls++; } });
  await assert.rejects(authenticated.dispatch({ workloadId: 'x', image: 'nginx:latest' }), { code: 'INVALID_IMAGE_DIGEST' });
  await assert.rejects(authenticated.dispatch({ workloadId: '../escape', image }), { code: 'INVALID_WORKLOAD_ID' });
  assert.equal(calls, 0);
});

test('rejects arbitrary URLs to prevent scheduler-side request forgery', () => {
  assert.throws(() => createNodeAgentDispatcher({ baseUrl: 'http://127.0.0.1:8193', token: 'secret' }), /not_allowed/);
  assert.throws(() => createNodeAgentDispatcher({ baseUrl: 'http://attacker.example:8193', token: 'secret' }), /not_allowed/);
});

test('surfaces an explicit safe error when the agent rejects dispatch', async () => {
  const dispatcher = createNodeAgentDispatcher({
    token: 'secret',
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({ error: 'admin_auth_not_configured' }) })
  });
  await assert.rejects(dispatcher.dispatch({ workloadId: 'job-1', image }), {
    code: 'NODE_AGENT_REJECTED', statusCode: 503, publicCode: 'admin_auth_not_configured'
  });
});
