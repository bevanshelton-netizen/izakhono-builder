import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createEd25519ProvenanceVerifier } from './oci-provenance-verifier.mjs';

const digest = 'sha256:' + 'c'.repeat(64);
const now = 1_800_000_000_000;
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
function signed(statement = {}) {
  const payloadBytes = Buffer.from(JSON.stringify({
    subjectDigest: digest, workloadClass: 'izakhono-nav', issuer: 'izakhono-ci',
    issuedAt: Math.floor(now / 1000) - 30, expiresAt: Math.floor(now / 1000) + 300,
    ...statement
  }));
  return {
    keyId: 'release-key-01',
    payload: payloadBytes.toString('base64url'),
    signature: sign(null, payloadBytes, privateKey).toString('base64url')
  };
}
const verifier = () => createEd25519ProvenanceVerifier({
  trustedKeys: { 'release-key-01': publicPem },
  allowedIssuers: ['izakhono-ci'],
  maxAgeSeconds: 600,
  now: () => now
});

test('accepts a correctly signed, fresh statement bound to the exact digest and workload class', async () => {
  assert.equal(await verifier()({ digest, workloadClass: 'izakhono-nav', provenance: signed() }), true);
});

test('rejects tampering, unknown signing keys and wrong subject bindings', async () => {
  const verify = verifier();
  const valid = signed();
  await assert.equal(await verify({ digest, workloadClass: 'izakhono-nav', provenance: { ...valid, keyId: 'untrusted' } }), false);
  await assert.equal(await verify({ digest, workloadClass: 'izakhono-nav', provenance: { ...valid, signature: Buffer.alloc(64).toString('base64url') } }), false);
  await assert.equal(await verify({ digest: 'sha256:' + 'd'.repeat(64), workloadClass: 'izakhono-nav', provenance: valid }), false);
  await assert.equal(await verify({ digest, workloadClass: 'other-workload', provenance: valid }), false);
});

test('rejects expired, future-dated, overlong and untrusted-issuer statements', async () => {
  const verify = verifier();
  for (const statement of [
    { expiresAt: Math.floor(now / 1000) - 1 },
    { issuedAt: Math.floor(now / 1000) + 120 },
    { issuedAt: Math.floor(now / 1000) - 601, expiresAt: Math.floor(now / 1000) + 100 },
    { expiresAt: Math.floor(now / 1000) + 601 },
    { issuer: 'unknown-builder' }
  ]) {
    assert.equal(await verify({ digest, workloadClass: 'izakhono-nav', provenance: signed(statement) }), false);
  }
});

test('requires trusted Ed25519 keys, issuers and bounded statement age', () => {
  assert.throws(() => createEd25519ProvenanceVerifier({}), /TRUST_ANCHORS_REQUIRED/);
  assert.throws(() => createEd25519ProvenanceVerifier({
    trustedKeys: { 'release-key-01': publicPem }, allowedIssuers: ['izakhono-ci'], maxAgeSeconds: 0
  }), /MAX_AGE_INVALID/);
  assert.throws(() => createEd25519ProvenanceVerifier({
    trustedKeys: { 'release-key-01': 'not a key' }, allowedIssuers: ['izakhono-ci'], maxAgeSeconds: 600
  }));
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  assert.throws(() => createEd25519ProvenanceVerifier({
    trustedKeys: { 'release-key-01': privatePem }, allowedIssuers: ['izakhono-ci'], maxAgeSeconds: 600
  }), /TRUSTED_KEY_INVALID/);
});
