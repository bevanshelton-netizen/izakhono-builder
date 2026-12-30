import test from 'node:test';
import assert from 'node:assert/strict';
import { RegistryFortressSessionVerifier } from '../src/registry-fortress.mjs';

const encoder = new TextEncoder();
const ISSUER = 'https://registry.internal.izakhono';
const AUDIENCE = 'edu-build-campus';
const NOW = new Date('2026-12-30T09:00:00.000Z');

function b64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}

async function signedToken(privateKey, claims, kid = 'registry-key-1') {
  const header = b64url(encoder.encode(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid })));
  const payload = b64url(encoder.encode(JSON.stringify(claims)));
  const data = encoder.encode(header + '.' + payload);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, data);
  return header + '.' + payload + '.' + b64url(new Uint8Array(signature));
}

async function fixture({ revoked = false, claims = {}, revocationError = null } = {}) {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  publicJwk.kid = 'registry-key-1';
  publicJwk.alg = 'ES256';
  const baseClaims = {
    iss: ISSUER,
    aud: AUDIENCE,
    sub: 'registry-subject-1',
    tenant_id: 'edu-build-institution',
    sid: 'session-1',
    iat: Math.floor(NOW.getTime() / 1000),
    exp: Math.floor(NOW.getTime() / 1000) + 600,
    ...claims,
  };
  const calls = [];
  const verifier = new RegistryFortressSessionVerifier({
    issuer: ISSUER,
    audience: AUDIENCE,
    getJwks: async () => [publicJwk],
    isSessionRevoked: async (input) => {
      calls.push(input);
      if (revocationError) throw revocationError;
      return revoked;
    },
    clock: () => NOW,
  });
  return { pair, publicJwk, claims: baseClaims, verifier, calls };
}

test('valid ES256 Registry session is verified and FORTRESS revocation is checked', async () => {
  const f = await fixture();
  const token = await signedToken(f.pair.privateKey, f.claims);
  const result = await f.verifier.verifySession(new Request('https://campus.invalid', {
    headers: { authorization: 'Bearer ' + token },
  }));
  assert.equal(result.active, true);
  assert.equal(result.subjectId, 'registry-subject-1');
  assert.equal(result.tenantId, 'edu-build-institution');
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].sessionId, 'session-1');
});

test('revoked sessions are rejected', async () => {
  const f = await fixture({ revoked: true });
  const token = await signedToken(f.pair.privateKey, f.claims);
  assert.equal(await f.verifier.verifySession(new Request('https://campus.invalid', {
    headers: { authorization: 'Bearer ' + token },
  })), null);
});

test('wrong issuer, audience, expiry and unsupported algorithms are rejected', async () => {
  for (const claims of [
    { iss: 'https://attacker.invalid' },
    { aud: 'other-service' },
    { exp: Math.floor(NOW.getTime() / 1000) - 120 },
  ]) {
    const f = await fixture({ claims });
    const token = await signedToken(f.pair.privateKey, f.claims);
    assert.equal(await f.verifier.verifySession(new Request('https://campus.invalid', {
      headers: { authorization: 'Bearer ' + token },
    })), null);
  }
  const f = await fixture();
  const token = await signedToken(f.pair.privateKey, f.claims);
  const [header, payload, signature] = token.split('.');
  const badHeader = b64url(encoder.encode(JSON.stringify({ alg: 'none', typ: 'JWT', kid: 'registry-key-1' })));
  assert.equal(await f.verifier.verifySession(new Request('https://campus.invalid', {
    headers: { authorization: 'Bearer ' + badHeader + '.' + payload + '.' + signature },
  })), null);
});

test('role claims are ignored and never returned by the Registry verifier', async () => {
  const f = await fixture({ claims: { role: 'administrator', roles: ['administrator'] } });
  const token = await signedToken(f.pair.privateKey, f.claims);
  const result = await f.verifier.verifySession(new Request('https://campus.invalid', {
    headers: { authorization: 'Bearer ' + token },
  }));
  assert.equal(Object.hasOwn(result, 'role'), false);
});

test('session cookie can carry the institution session token', async () => {
  const f = await fixture();
  const token = await signedToken(f.pair.privateKey, f.claims);
  const result = await f.verifier.verifySession(new Request('https://campus.invalid', {
    headers: { cookie: '__Host-edu_build_session=' + encodeURIComponent(token) },
  }));
  assert.equal(result.sessionId, 'session-1');
});

test('FORTRESS revocation outage is not treated as a valid session', async () => {
  const f = await fixture({ revocationError: new Error('revocation service unavailable') });
  const token = await signedToken(f.pair.privateKey, f.claims);
  await assert.rejects(f.verifier.verifySession(new Request('https://campus.invalid', {
    headers: { authorization: 'Bearer ' + token },
  })), /revocation service unavailable/);
});

test('missing token and malformed tokens fail closed', async () => {
  const f = await fixture();
  assert.equal(await f.verifier.verifySession(new Request('https://campus.invalid')), null);
  assert.equal(await f.verifier.verifySession(new Request('https://campus.invalid', {
    headers: { authorization: 'Bearer not-a-jwt' },
  })), null);
});
