import test from 'node:test';
import assert from 'node:assert/strict';
import { createProxmoxAdapter } from '../providers/proxmox-ve.mjs';

function mockFetch() {
  const calls = [];
  const fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({ data: { task: 'UPID:mock' } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, calls };
}

const credentials = {
  IZCLOUD_PROXMOX_URL: 'https://proxmox.invalid:8006',
  IZCLOUD_PROXMOX_TOKEN_ID: 'izakhono@pve!cloud',
  IZCLOUD_PROXMOX_TOKEN_SECRET: 'test-token',
  IZCLOUD_ALLOWED_NODES: 'compute-a'
};

test('read-only inventory is available without enabling mutations', async () => {
  const mock = mockFetch();
  const adapter = createProxmoxAdapter(credentials, mock.fetch);
  const result = await adapter.listNodes();
  assert.equal(result.task, 'UPID:mock');
  assert.equal(mock.calls.length, 1);
  assert.equal(mock.calls[0].options.method, undefined);
});

test('compute mutation is denied by default', async () => {
  const mock = mockFetch();
  const adapter = createProxmoxAdapter(credentials, mock.fetch);
  await assert.rejects(adapter.createInstance({
    node: 'compute-a', templateVmid: 9000, vmid: 120, spec: { name: 'test', vcpu: 2, memory_mib: 4096, disk_gib: 40 },
    approvalToken: 'owner-secret', idempotencyKey: 'request-00000001'
  }), { message: 'CLOUD_MUTATIONS_DISABLED' });
  assert.equal(mock.calls.length, 0);
});

test('compute mutation requires allowlisted node and owner approval', async () => {
  const mock = mockFetch();
  const adapter = createProxmoxAdapter({
    ...credentials,
    IZCLOUD_MUTATIONS_ENABLED: 'true',
    IZCLOUD_OWNER_APPROVAL_TOKEN: 'owner-secret'
  }, mock.fetch);
  await assert.rejects(adapter.createInstance({
    node: 'unknown-node', vmid: 120, spec: { name: 'test', vcpu: 2, memory_mib: 4096, disk_gib: 40 },
    approvalToken: 'owner-secret', idempotencyKey: 'request-00000001'
  }), { message: 'TARGET_NOT_ALLOWLISTED' });
  await assert.rejects(adapter.createInstance({
    node: 'compute-a', vmid: 120, spec: { name: 'test', vcpu: 2, memory_mib: 4096, disk_gib: 40 },
    approvalToken: 'wrong', idempotencyKey: 'request-00000001'
  }), { message: 'OWNER_APPROVAL_REQUIRED' });
  assert.equal(mock.calls.length, 0);
});

test('approved mutation sends a request only after all gates pass', async () => {
  const mock = mockFetch();
  const adapter = createProxmoxAdapter({
    ...credentials,
    IZCLOUD_MUTATIONS_ENABLED: 'true',
    IZCLOUD_OWNER_APPROVAL_TOKEN: 'owner-secret'
  }, mock.fetch);
  await adapter.createInstance({
    node: 'compute-a', templateVmid: 9000, vmid: 120, spec: { name: 'test', vcpu: 2, memory_mib: 4096, disk_gib: 40 },
    approvalToken: 'owner-secret', idempotencyKey: 'request-00000001'
  });
  assert.equal(mock.calls.length, 1);
  assert.equal(mock.calls[0].options.method, 'POST');
  assert.equal(mock.calls[0].options.headers['Idempotency-Key'], 'request-00000001');
  assert.ok(mock.calls[0].url.endsWith('/9000/clone'));
  assert.match(mock.calls[0].options.body, /newid=120/);
  assert.equal(mock.calls[0].options.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(mock.calls[0].options.body.includes('full=1'), true);
  const task = await adapter.getTaskStatus('compute-a', 'UPID:mock');
  assert.equal(task.task, 'UPID:mock');
  await adapter.configureInstance({ node: 'compute-a', vmid: 120, spec: { vcpu: 2, memory_mib: 4096 }, approvalToken: 'owner-secret', idempotencyKey: 'request-00000002' });
  assert.equal(mock.calls[2].options.method, 'PUT');
});

test('refuses insecure Proxmox endpoints before network access', async () => {
  const mock = mockFetch();
  const adapter = createProxmoxAdapter({ ...credentials, IZCLOUD_PROXMOX_URL: 'http://proxmox.invalid' }, mock.fetch);
  await assert.rejects(adapter.listNodes(), { message: 'PROXMOX_HTTPS_REQUIRED' });
  assert.equal(mock.calls.length, 0);
});
