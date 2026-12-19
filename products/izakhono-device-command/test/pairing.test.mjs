import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { createPairingChallenge, hashPairingChallenge, verifyPairingProof, isPairingChallengeLive } from '../src/security/pairing.mjs';

const encode = bytes => Buffer.from(bytes).toString('base64url');

test('pairing challenge is random, scoped, hashed and short-lived', async () => {
  const a = await createPairingChallenge({ deviceId: 'device_0001', organisationId: 'org_000001', now: 1000000 });
  const b = await createPairingChallenge({ deviceId: 'device_0001', organisationId: 'org_000001', now: 1000000 });
  assert.notEqual(a.challenge, b.challenge);
  assert.equal(a.challengeHash, await hashPairingChallenge(a.challenge));
  assert.equal(isPairingChallengeLive(a, 1000001), true);
  assert.equal(isPairingChallengeLive(a, Date.parse(a.expiresAt) + 1), false);
});

test('pairing proof requires possession of the matching private key', async () => {
  const challenge = await createPairingChallenge({ deviceId: 'device_0001', organisationId: 'org_000001' });
  const pair = await webcrypto.subtle.generateKey({
    name: 'RSA-PSS', modulusLength: 3072, publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-256'
  }, true, ['sign','verify']);
  const publicKey = await webcrypto.subtle.exportKey('spki', pair.publicKey);
  const signature = await webcrypto.subtle.sign({ name: 'RSA-PSS', saltLength: 32 }, pair.privateKey, new TextEncoder().encode(challenge.challenge));
  assert.equal(await verifyPairingProof({ challenge: challenge.challenge, publicKeySpki: encode(publicKey), signature: encode(signature) }), true);
  assert.equal(await verifyPairingProof({ challenge: challenge.challenge + 'x', publicKeySpki: encode(publicKey), signature: encode(signature) }), false);
});

test('expired and consumed challenges are not live', () => {
  assert.equal(isPairingChallengeLive({ expiresAt: new Date(0).toISOString() }, 1), false);
  assert.equal(isPairingChallengeLive({ expiresAt: new Date(999999).toISOString(), consumedAt: new Date(1).toISOString() }, 2), false);
});


test('pairing proof rejects keys below the Android companion RSA-3072 minimum', async () => {
  const challenge = await createPairingChallenge({ deviceId: 'device_0001', organisationId: 'org_000001' });
  const pair = await webcrypto.subtle.generateKey({
    name: 'RSA-PSS', modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-256'
  }, true, ['sign','verify']);
  const publicKey = await webcrypto.subtle.exportKey('spki', pair.publicKey);
  const signature = await webcrypto.subtle.sign({ name: 'RSA-PSS', saltLength: 32 }, pair.privateKey, new TextEncoder().encode(challenge.challenge));
  assert.equal(await verifyPairingProof({ challenge: challenge.challenge, publicKeySpki: encode(publicKey), signature: encode(signature) }), false);
});
