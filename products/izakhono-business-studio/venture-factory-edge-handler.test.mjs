import test from 'node:test';
import assert from 'node:assert/strict';
import { createBusinessStudioBridgeHandler } from '../../supabase/functions/business-studio-venture-bridge/handler.mjs';

const origin = 'https://business-studio.example.test';
const env = (extra = {}) => name => ({
  BUSINESS_STUDIO_ALLOWED_ORIGINS: origin,
  VENTURE_FACTORY_ORIGIN: 'https://venture-factory.example.test',
  BUSINESS_STUDIO_BRIDGE_ENABLED: 'true',
  ...extra,
}[name]);

function request({ method = 'POST', headers = {}, body = '{}' } = {}) {
  return new Request('https://edge.example/functions/v1/business-studio-venture-bridge', {
    method,
    headers: { origin, ...headers },
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
  });
}

test('rejects browser origins outside the configured allowlist', async () => {
  const handler = createBusinessStudioBridgeHandler({ env: env(), fetchImpl: async () => { throw new Error('must_not_fetch'); } });
  const req = new Request('https://edge.example/bridge', { method: 'POST', headers: { origin: 'https://attacker.example', authorization: 'Bearer id-session' }, body: '{}' });
  const response = await handler(req);
  assert.equal(response.status, 403);
});

test('is disabled unless an explicit server-side enable flag is true', async () => {
  const handler = createBusinessStudioBridgeHandler({ env: env({ BUSINESS_STUDIO_BRIDGE_ENABLED: 'false' }) });
  const response = await handler(request({ headers: { authorization: 'Bearer id-session' } }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'business_studio_bridge_disabled');
});

test('fails closed when Venture Factory origin is not configured', async () => {
  const handler = createBusinessStudioBridgeHandler({ env: env({ VENTURE_FACTORY_ORIGIN: '' }) });
  const response = await handler(request({ headers: { authorization: 'Bearer id-session' }, body: JSON.stringify({ blueprint: {} }) }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'venture_factory_origin_not_configured');
});

test('requires the IZAKHONO customer session bearer', async () => {
  const handler = createBusinessStudioBridgeHandler({ env: env() });
  const response = await handler(request({ body: JSON.stringify({ blueprint: {} }) }));
  assert.equal(response.status, 401);
});

test('forwards the customer session only to Venture Factory and returns a non-secret receipt', async () => {
  let seen;
  const handler = createBusinessStudioBridgeHandler({
    env: env(),
    fetchImpl: async (url, options) => {
      seen = { url, options };
      return new Response(JSON.stringify({
        ok: true, id: 'vf_0123456789abcdef0123456789abcdef',
        access_mode: 'subscriber',
        plan: { venture: { name: 'Test Venture' }, plan_version: '1.0' },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  const response = await handler(request({
    headers: { authorization: 'Bearer private-id-session' },
    body: JSON.stringify({ blueprint: { business: { name: 'Test Venture', description: 'A validated test business concept.' } } }),
  }));
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(seen.url, 'https://venture-factory.example.test/api/plan');
  assert.equal(seen.options.headers.authorization, 'Bearer private-id-session');
  assert.equal(JSON.stringify(data).includes('private-id-session'), false);
  assert.equal(data.receipt.planId, 'vf_0123456789abcdef0123456789abcdef');
  assert.equal(data.receipt.publicLive, false);
});

test('does not follow upstream redirects or hide upstream authorization failures', async () => {
  const handler = createBusinessStudioBridgeHandler({
    env: env(),
    fetchImpl: async (_url, options) => {
      assert.equal(options.redirect, 'error');
      return new Response(JSON.stringify({ error: 'subscription_required' }), { status: 402 });
    },
  });
  const response = await handler(request({
    headers: { authorization: 'Bearer valid-shape-session' },
    body: JSON.stringify({ blueprint: { business: { name: 'Test Venture', description: 'A validated test business concept.' } } }),
  }));
  assert.equal(response.status, 402);
  assert.equal((await response.json()).error, 'venture_factory_request_failed');
});
