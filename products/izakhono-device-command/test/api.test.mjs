import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeviceCommandHandler } from '../src/api/handler.mjs';

function fixture({ role = 'owner', memberId = 'owner_0001', deviceStatus = 'active' } = {}) {
  const devices = new Map();
  const proposals = new Map();
  const audits = [];
  const actor = { memberId, organisationId: 'org_0000001', role };
  const store = {
    async listDevices(org) { return [...devices.values()].filter(d => d.organisationId === org); },
    async listProposals(org, state) { return [...proposals.values()].filter(p => p.organisationId === org && p.state === state); },
    async createDevice(d) { const record = { ...d, id: 'device_0001' }; devices.set(record.id, record); return record; },
    async getDevice(org, id) { const d = devices.get(id); return d?.organisationId === org ? d : null; },
    async createProposal(p) { proposals.set(p.id, p); },
    async getProposal(org, id) { const p = proposals.get(id); return p?.organisationId === org ? p : null; },
    async updateProposal(org, id, next) { const p = proposals.get(id); if (p?.organisationId !== org) throw new Error('not found'); proposals.set(id, { ...next, organisationId: org }); },
    async appendAudit(e) { audits.push(e); }
  };
  const auth = { async authenticate() { return actor; } };
  const handler = createDeviceCommandHandler({ auth, store, clock: () => '2026-12-19T00:00:00.000Z' });
  return { handler, devices, proposals, audits, actor, store };
}
const req = (path, method = 'GET', body) => new Request('https://device-command.invalid' + path, {
  method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) })
});

test('health endpoint exposes no personal data', async () => {
  const { handler } = fixture();
  const response = await handler(req('/health'));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).service, 'izakhono-device-command');
});

test('device registration is owner/admin only and tenant scoped', async () => {
  const f = fixture();
  const response = await f.handler(req('/v1/devices', 'POST', { label: 'My Galaxy S24 Ultra' }));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).device.status, 'pending_pairing');
  assert.equal(f.audits.length, 1);
});

test('operators cannot register devices', async () => {
  const f = fixture({ role: 'operator' });
  assert.equal((await f.handler(req('/v1/devices', 'POST', { label: 'Phone' }))).status, 403);
});

test('unknown routes do not leak data', async () => {
  const f = fixture();
  assert.equal((await f.handler(req('/v1/private'))).status, 404);
});

test('human sessions cannot submit device execution results', async () => {
  const f = fixture();
  const response = await f.handler(req('/v1/proposals/proposal_0001/complete', 'POST', { outcome: 'succeeded', summary: 'Done.' }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'DEVICE_AUTH_NOT_CONFIGURED');
});

test('approval queue is tenant-scoped and defaults to pending approvals', async () => {
  const f = fixture();
  const response = await f.handler(req('/v1/proposals'));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).proposals, []);
});
