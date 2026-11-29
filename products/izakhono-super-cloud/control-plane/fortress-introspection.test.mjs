import assert from 'node:assert/strict';
import { introspectFortressSession } from './fortress-introspection.mjs';

const nowMs = () => 1_800_000_000_000;
const validPayload = {
  valid: true,
  principal: { id: 'principal-1', tenantId: 'tenant-1', role: 'OWNER' },
  expiresAt: Math.floor(nowMs() / 1000) + 600
};
function response(payload, status = 200, contentType = 'application/json') {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': contentType }
  });
}
const base = {
  token: 'opaque-test-session-token',
  endpoint: 'https://fortress.example/api/fortress/session',
  issuer: 'https://fortress.example',
  audience: 'izakhono-cloud',
  expectedTenantId: 'tenant-1',
  nowMs
};

const accepted = await introspectFortressSession({
  ...base,
  fetchImpl: async (url, init) => {
    assert.equal(url.href, base.endpoint);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.authorization, `Bearer ${base.token}`);
    assert.equal(init.redirect, 'error');
    return response(validPayload);
  }
});
assert.equal(accepted?.subjectId, 'principal-1');
assert.equal(accepted?.tenantId, 'tenant-1');
assert.equal(accepted?.issuer, base.issuer);
assert.equal(accepted?.audience, base.audience);
assert.equal(accepted?.verifiedAt, new Date(nowMs()).toISOString());
assert.equal(Object.isFrozen(accepted), true);

assert.equal(await introspectFortressSession({
  ...base,
  expectedTenantId: 'different-tenant',
  fetchImpl: async () => response(validPayload)
}), null);

assert.equal(await introspectFortressSession({
  ...base,
  fetchImpl: async () => response({ ...validPayload, valid: false })
}), null);

assert.equal(await introspectFortressSession({
  ...base,
  fetchImpl: async () => response({ ...validPayload, expiresAt: Math.floor(nowMs() / 1000) })
}), null);

assert.equal(await introspectFortressSession({
  ...base,
  endpoint: 'http://fortress.example/api/fortress/session',
  fetchImpl: async () => { throw new Error('must not fetch HTTP'); }
}), null);

assert.equal(await introspectFortressSession({
  ...base,
  fetchImpl: async () => response(validPayload, 401)
}), null);

assert.equal(await introspectFortressSession({
  ...base,
  fetchImpl: async () => response(validPayload, 200, 'text/plain')
}), null);

assert.equal(await introspectFortressSession({
  ...base,
  fetchImpl: async () => { throw new Error('network unavailable'); }
}), null);

assert.equal(await introspectFortressSession({
  ...base,
  token: 'short',
  fetchImpl: async () => { throw new Error('must not fetch invalid token'); }
}), null);

console.log('CLOUD FORTRESS introspection adapter tests passed');
