import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createEd25519SessionResolver, parseJwks } from './session.mjs';

const now = 1_798_500_000;
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const jwks = parseJwks(JSON.stringify({ 'izakhono-2026-01': publicKey.export({ type: 'spki', format: 'pem' }) }));
const resolver = createEd25519SessionResolver({ jwks, issuer: 'https://identity.izakhono.africa', audience: 'fortress-api', clock: () => now * 1000 });
const revocationResolver = createEd25519SessionResolver({ jwks, issuer: 'https://identity.izakhono.africa', audience: 'fortress-api', clock: () => now * 1000, isRevoked: async jti => jti === 'session-revoked' });

function token(overrides = {}, key = privateKey) {
  const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid: 'izakhono-2026-01' })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({
    iss: 'https://identity.izakhono.africa', aud: 'fortress-api',
    sub: 'owner-1', tenant_id: 'izakhono-owner', role: 'OWNER', jti: 'session-001',
    active: true, iat: now, exp: now + 300, ...overrides,
  })).toString('base64url');
  const payload = header + '.' + claims;
  return payload + '.' + sign(null, Buffer.from(payload), key).toString('base64url');
}
async function resolve(value) {
  return resolver.resolve(new Request('https://fortress.izakhono.africa/api/fortress/cycle', {
    headers: { authorization: 'Bearer ' + value },
  }));
}

assert.deepEqual(await resolve(token()), { id: 'owner-1', tenantId: 'izakhono-owner', role: 'OWNER', active: true });
assert.equal(await resolve('malformed'), null);
assert.equal(await resolve(token({ exp: now - 1 })), null);
assert.equal(await resolve(token({ exp: now + 901 })), null);
assert.equal(await resolve(token({ aud: 'other-api' })), null);
assert.equal(await resolve(token({ active: false })), null);
assert.equal(await resolve(token({ role: 'SUPERUSER' })), null);
assert.equal(await resolve(token({ tenant_id: '' })), null);
assert.equal(await resolve(token({ jti: '' })), null);
const revokedToken = token({ jti: 'session-revoked' });
assert.equal(await revocationResolver.resolve(new Request('https://fortress.izakhono.africa', { headers: { authorization: 'Bearer ' + revokedToken } })), null);
const wrong = generateKeyPairSync('ed25519');
assert.equal(await resolve(token({}, wrong.privateKey)), null);
assert.equal(await resolver.resolve(new Request('https://fortress.izakhono.africa')), null);
console.log('FORTRESS Ed25519 session tests: PASS');
