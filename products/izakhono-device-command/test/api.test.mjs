import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto, generateKeyPairSync, createHash } from 'node:crypto';
import { hashPairingChallenge } from '../src/security/pairing.mjs';

import { createDeviceCommandHandler } from '../src/api/handler.mjs';

function fixture({ role = 'owner', memberId = 'owner_0001', deviceStatus = 'active', deviceAuth = false, commandQueue = null, fortressSigningKey = null, fortressKeyId = null } = {}) {
  const devices = new Map();
  const proposals = new Map();
  const audits = [];
  const pairingChallenges = new Map();
  const credentials = new Map();
  const actor = { memberId, organisationId: 'org_0000001', role };
  const store = {
    async listDevices(org) { return [...devices.values()].filter(d => d.organisationId === org); },
    async listProposals(org, state) { return [...proposals.values()].filter(p => p.organisationId === org && p.state === state); },
    async createDevice(d) { const record = { ...d, id: 'device_0001' }; devices.set(record.id, record); return record; },
    async getDevice(org, id) { const d = devices.get(id); return d?.organisationId === org ? d : null; },
    async createProposal(p) { proposals.set(p.id, p); },
    async getProposal(org, id) { const p = proposals.get(id); return p?.organisationId === org ? p : null; },
    async updateProposal(org, id, next) { const p = proposals.get(id); if (p?.organisationId !== org) throw new Error('not found'); proposals.set(id, { ...next, organisationId: org }); },
    async createPairingChallenge(record) { pairingChallenges.set(record.id, { ...record }); },
    async getPairingChallenge(id) { const record = pairingChallenges.get(id); return record ? { ...record } : null; },
    async consumePairingChallenge({ id, deviceId, challengeHash, now }) {
      const record = pairingChallenges.get(id);
      if (!record || record.deviceId !== deviceId || record.challengeHash !== challengeHash ||
          record.consumedAt || Date.parse(record.expiresAt) <= Date.parse(now)) return null;
      record.consumedAt = now;
      return { ...record };
    },
    async createDeviceCredential(record) { credentials.set(record.id, record); },
    async completePairing({ challengeId, deviceId, challengeHash, publicKey, credential, now, auditEvent }) {
      const challenge = pairingChallenges.get(challengeId);
      const device = devices.get(deviceId);
      if (!challenge || challenge.deviceId !== deviceId || challenge.challengeHash !== challengeHash ||
          challenge.consumedAt || Date.parse(challenge.expiresAt) <= Date.parse(now) ||
          !device || device.status !== 'pending_pairing' || challenge.organisationId !== device.organisationId) return null;
      challenge.consumedAt = now;
      credentials.set(credential.id, { ...credential, organisationId: device.organisationId, deviceId, publicKey });
      const paired = { ...device, status: 'paired_pending_activation', pairedAt: now };
      devices.set(deviceId, paired);
      audits.push({ ...auditEvent, organisationId: device.organisationId, deviceId });
      return paired;
    },
    async updateDevice(org, id, next) { const old = devices.get(id); if (old?.organisationId !== org) return null; devices.set(id, next); return next; },
    async revokeDevice(org, id, actorId, now) { const old = devices.get(id); if (old?.organisationId !== org || old.status === 'revoked') return null; const next = { ...old, status: 'revoked', revokedAt: now }; devices.set(id, next); audits.push({ organisationId: org, actorId, deviceId: id, eventType: 'device.revoked', createdAt: now }); return next; },
    async appendAudit(e) { audits.push(e); }
  };
  const auth = { async authenticate() { return actor; } };
  if (deviceAuth) auth.authenticateDevice = async () => ({ deviceId: 'device_0001', organisationId: actor.organisationId });
  const handler = createDeviceCommandHandler({ auth, store, commandQueue, fortressSigningKey, fortressKeyId, clock: () => '2026-12-19T00:00:00.000Z' });
  return { handler, devices, proposals, audits, actor, store, pairingChallenges, credentials };
}
const req = (path, method = 'GET', body) => new Request('https://device-command.invalid' + path, {
  method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) })
});


test('FORTRESS public-key handoff is owner/admin-only and exposes no private key', async () => {
  const pair = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const privatePem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
  const publicDer = pair.publicKey.export({ type: 'spki', format: 'der' });
  const f = fixture({ fortressSigningKey: privatePem, fortressKeyId: 'fortress-prod-01' });
  const response = await f.handler(req('/v1/security/fortress/public-key'));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.keyId, 'fortress-prod-01');
  assert.equal(result.algorithm, 'RSA-PSS-SHA256');
  assert.equal(Buffer.from(result.publicKeySpki, 'base64url').equals(publicDer), true);
  assert.equal(result.fingerprint, createHash('sha256').update(publicDer).digest('base64url'));
  assert.equal(JSON.stringify(result).includes('PRIVATE KEY'), false);

  const viewer = fixture({ role: 'viewer', fortressSigningKey: privatePem, fortressKeyId: 'fortress-prod-01' });
  assert.equal((await viewer.handler(req('/v1/security/fortress/public-key')).then(r => r.status)), 403);
});

test('FORTRESS public-key handoff fails closed without runtime key configuration', async () => {
  const f = fixture();
  const response = await f.handler(req('/v1/security/fortress/public-key'));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'FORTRESS_SIGNING_KEY_NOT_CONFIGURED');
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


test('pairing requires proof of possession and leaves device awaiting owner activation', async () => {
  const f = fixture();
  const registered = await f.handler(req('/v1/devices', 'POST', { label: 'Test Android' }));
  const deviceId = (await registered.json()).device.id;
  const issuedResponse = await f.handler(req('/v1/devices/pairing-challenge', 'POST', { deviceId }));
  assert.equal(issuedResponse.status, 201);
  const issued = await issuedResponse.json();
  assert.equal(f.pairingChallenges.size, 1);
  assert.equal(JSON.stringify([...f.pairingChallenges.values()]).includes(issued.challenge), false);

  const pair = await webcrypto.subtle.generateKey({
    name: 'RSA-PSS', modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-256'
  }, true, ['sign','verify']);
  const publicKey = await webcrypto.subtle.exportKey('spki', pair.publicKey);
  const signature = await webcrypto.subtle.sign(
    { name: 'RSA-PSS', saltLength: 32 }, pair.privateKey,
    new TextEncoder().encode(issued.challenge)
  );
  const encode = value => Buffer.from(value).toString('base64url');
  const completed = await f.handler(req('/v1/pairing/complete', 'POST', {
    challengeId: issued.challengeId, challenge: issued.challenge,
    publicKeySpki: encode(publicKey), signature: encode(signature)
  }));
  assert.equal(completed.status, 201);
  const paired = await completed.json();
  assert.equal(paired.device.status, 'paired_pending_activation');
  assert.equal(typeof paired.deviceCredential, 'string');
  assert.equal([...f.credentials.values()][0].credentialHash.length > 20, true);

  const activated = await f.handler(req('/v1/devices/' + deviceId + '/activate', 'POST', {}));
  assert.equal(activated.status, 200);
  assert.equal((await activated.json()).device.status, 'active');
});

test('pairing challenge cannot be consumed twice', async () => {
  const f = fixture();
  await f.handler(req('/v1/devices', 'POST', { label: 'Replay Test' }));
  const deviceId = 'device_0001';
  const issued = await (await f.handler(req('/v1/devices/pairing-challenge', 'POST', { deviceId }))).json();
  const hash = await hashPairingChallenge(issued.challenge);
  const first = await f.store.consumePairingChallenge({ id: issued.challengeId, deviceId, challengeHash: hash, now: '2026-12-19T00:00:00.000Z' });
  const second = await f.store.consumePairingChallenge({ id: issued.challengeId, deviceId, challengeHash: hash, now: '2026-12-19T00:00:00.000Z' });
  assert.ok(first);
  assert.equal(second, null);
});

test('owner can revoke a device and invalidates its device state', async () => {
  const f = fixture();
  await f.handler(req('/v1/devices', 'POST', { label: 'Managed phone' }));
  const response = await f.handler(req('/v1/devices/device_0001/revoke', 'POST', {}));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).device.status, 'revoked');
  assert.equal(f.audits.at(-1).eventType, 'device.revoked');
});

test('operator cannot revoke a device', async () => {
  const f = fixture({ role: 'operator' });
  await f.handler(req('/v1/devices', 'POST', { label: 'Managed phone' }));
  const response = await f.handler(req('/v1/devices/device_0001/revoke', 'POST', {}));
  assert.equal(response.status, 403);
});

test('device command polling is authenticated and scoped to the enrolled device', async () => {
  const calls = [];
  const commandQueue = {
    async claimNext(input) {
      calls.push(input);
      return { id: 'command_0001', deviceId: input.deviceId, envelope: { commandId: 'command_0001' } };
    }
  };
  const f = fixture({ deviceAuth: true, commandQueue });
  const response = await f.handler(req('/v1/device/commands/next'));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).command.id, 'command_0001');
  assert.deepEqual(calls[0], {
    organisationId: 'org_0000001',
    deviceId: 'device_0001',
    now: '2026-12-19T00:00:00.000Z'
  });
});

test('device command acknowledgement is handled by device identity, not a member session', async () => {
  const calls = [];
  const commandQueue = {
    async acknowledge(input) {
      calls.push(input);
      return { id: input.commandId, status: 'acknowledged' };
    }
  };
  const f = fixture({ deviceAuth: true, commandQueue });
  const response = await f.handler(req('/v1/device/commands/command_0001/ack', 'POST', {
    outcome: 'user_declined', summary: 'Owner cancelled Android confirmation.'
  }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).acknowledgement.status, 'acknowledged');
  assert.equal(calls[0].deviceId, 'device_0001');
  assert.equal(calls[0].outcome, 'user_declined');
});

test('command polling fails closed when device authentication is absent', async () => {
  const f = fixture({ commandQueue: { async claimNext() { throw new Error('must not run'); } } });
  const response = await f.handler(req('/v1/device/commands/next'));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'DEVICE_AUTH_NOT_CONFIGURED');
});
