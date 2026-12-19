import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHash, generateKeyPairSync, sign, constants
} from 'node:crypto';
import { createDeviceAuthenticator } from '../src/security/device-auth.mjs';

const now = 1797688800000;
const digest = value => createHash('sha256').update(value).digest('base64url');
const b64url = value => Buffer.from(value).toString('base64url');

function signedRequest(privateKey, {
  method = 'POST', url = 'https://node01.izakhono.internal/v1/proposals/proposal_12345678/complete',
  body = '{"outcome":"succeeded"}', timestamp = String(now), nonce = 'nonce_value_1234567890'
} = {}) {
  const bodyHash = digest(Buffer.from(body));
  const parsed = new URL(url);
  const canonical = [method, parsed.pathname + parsed.search, timestamp, nonce, bodyHash].join('\n');
  const signature = sign('sha256', Buffer.from(canonical), {
    key: privateKey,
    padding: constants.RSA_PKCS1_PSS_PADDING,
    saltLength: 32
  });
  return new Request(url, {
    method,
    headers: {
      authorization: 'Bearer ' + 'credential_secret_value_12345678901234567890',
      'content-type': 'application/json',
      'x-device-id': 'device_12345678',
      'x-device-timestamp': timestamp,
      'x-device-nonce': nonce,
      'x-device-signature': b64url(signature)
    },
    body
  });
}

test('authenticates signed device request and consumes nonce exactly once', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const credential = 'credential_secret_value_12345678901234567890';
  const used = new Set();
  const store = {
    async findDeviceCredentialByHash(hash) {
      assert.equal(hash, digest(credential));
      return {
        organisationId: 'org_12345678', deviceId: 'device_12345678',
        publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
        expiresAt: new Date(now + 86400000).toISOString(),
        revokedAt: null, deviceStatus: 'active'
      };
    },
    async consumeDeviceNonce({ nonce }) {
      if (used.has(nonce)) return false;
      used.add(nonce);
      return true;
    }
  };
  const authenticateDevice = createDeviceAuthenticator({ store, now: () => now });
  const request = signedRequest(privateKey);
  const actor = await authenticateDevice(request);
  assert.deepEqual(actor, { deviceId: 'device_12345678', organisationId: 'org_12345678' });
  await assert.rejects(() => authenticateDevice(signedRequest(privateKey)), /already been used/);
});

test('rejects a stale signed request before accepting its nonce', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
  let nonceCalls = 0;
  const store = {
    async findDeviceCredentialByHash() {
      return {
        organisationId: 'org_12345678', deviceId: 'device_12345678',
        publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
        expiresAt: new Date(now + 86400000).toISOString(),
        revokedAt: null, deviceStatus: 'active'
      };
    },
    async consumeDeviceNonce() { nonceCalls++; return true; }
  };
  const authenticateDevice = createDeviceAuthenticator({ store, now: () => now });
  await assert.rejects(
    () => authenticateDevice(signedRequest(privateKey, { timestamp: String(now - 120000) })),
    /outside the allowed window/
  );
  assert.equal(nonceCalls, 0);
});
