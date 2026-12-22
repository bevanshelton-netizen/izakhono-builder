import test from 'node:test';
import assert from 'node:assert/strict';
import { createBusinessStudioVenturePlan, promoteBusinessStudioPlan } from './venture-factory-bridge.mjs';

const blueprint = {
  schemaVersion: '1.0',
  business: { name: 'Shelton Logistics', description: 'A customer portal for freight bookings and shipment visibility.' },
  workflow: ['IDEA', 'BRAND', 'WEBSITE', 'CRM'],
  outputs: ['Customer portal', 'Booking workflow'],
};

test('creates a customer-scoped Venture Factory plan without returning the bearer token', async () => {
  let captured;
  const result = await createBusinessStudioVenturePlan({
    baseUrl: 'https://venture.example',
    sessionToken: 'session-secret',
    blueprint,
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return new Response(JSON.stringify({
        id: 'vf_' + 'a'.repeat(32),
        access_mode: 'subscriber',
        plan: { plan_version: 'venture-factory-engine-1.0', venture: { name: 'Shelton Logistics AI' } },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  assert.equal(captured.url, 'https://venture.example/api/plan');
  assert.equal(captured.options.headers.authorization, 'Bearer session-secret');
  assert.equal(result.planId, 'vf_' + 'a'.repeat(32));
  assert.equal(result.publicLive, false);
  assert.equal(JSON.stringify(result).includes('session-secret'), false);
});

test('rejects insecure non-local Venture Factory URLs', async () => {
  await assert.rejects(() => createBusinessStudioVenturePlan({
    baseUrl: 'http://venture.example', sessionToken: 'session', blueprint,
  }), /venture_factory_https_required/);
});

test('does not promote without an explicit owner key', async () => {
  await assert.rejects(() => promoteBusinessStudioPlan({
    baseUrl: 'https://venture.example', planId: 'vf_' + 'a'.repeat(32), ownerKey: '',
  }), /venture_factory_owner_key_required/);
});

test('promotes only the validated Venture Factory plan identifier', async () => {
  let captured;
  const result = await promoteBusinessStudioPlan({
    baseUrl: 'https://venture.example',
    planId: 'vf_' + 'b'.repeat(32),
    ownerKey: 'owner-secret',
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return new Response(JSON.stringify({
        ok: true,
        build: { id: 'vfb_123', project: { id: 'project-1', status: 'validated' }, next_gate: 'deployment-verification' },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  assert.match(captured.url, /\/api\/plans\/vf_[a-f0-9]{32}\/build$/);
  assert.equal(captured.options.headers['x-venture-factory-key'], 'owner-secret');
  assert.equal(result.publicLive, false);
  assert.equal(result.buildId, 'vfb_123');
});
