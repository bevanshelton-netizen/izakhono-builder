import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeviceCommandPostgresStore } from '../src/postgres-store.mjs';

const challenge = {
  id: 'challenge_001', organisationId: 'org_000001', deviceId: 'device_0001',
  challengeHash: 'A'.repeat(43), createdAt: '2026-12-19T10:00:00.000Z',
  expiresAt: '2026-12-19T10:05:00.000Z'
};
const input = {
  challengeId: challenge.id, deviceId: challenge.deviceId, challengeHash: challenge.challengeHash,
  publicKey: 'A'.repeat(500), now: '2026-12-19T10:01:00.000Z',
  credential: { id: 'credential_001', credentialHash: 'B'.repeat(43),
    createdAt: '2026-12-19T10:01:00.000Z', expiresAt: '2027-12-19T10:01:00.000Z' },
  auditEvent: { actorId: 'device:device_0001', eventType: 'device.pairing_proof_verified',
    subjectId: 'device_0001', details: { status: 'paired_pending_activation' },
    createdAt: '2026-12-19T10:01:00.000Z' }
};

function fixture({ consumed = true, deviceStatus = 'pending_pairing' } = {}) {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: normalized, params });
      if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK') return { rowCount: null, rows: [] };
      if (normalized.startsWith('SELECT id, organisation_id, device_id FROM izakhono_private.consume_pairing_challenge')) {
        return { rowCount: consumed ? 1 : 0, rows: consumed ? [{ id: challenge.id, organisation_id: challenge.organisationId, device_id: challenge.deviceId }] : [] };
      }
      if (normalized.startsWith('SELECT id, organisation_id, owner_member_id, label, platform, management_profile, status FROM devices')) {
        return { rowCount: 1, rows: [{ id: challenge.deviceId, organisation_id: challenge.organisationId,
          owner_member_id: 'member_001', label: 'Android phone', platform: 'android',
          management_profile: 'personal', status: deviceStatus }] };
      }
      if (normalized.startsWith('UPDATE devices SET status')) {
        return { rowCount: 1, rows: [{ id: challenge.deviceId, organisationId: challenge.organisationId,
          ownerMemberId: 'member_001', label: 'Android phone', platform: 'android',
          managementProfile: 'personal', status: 'paired_pending_activation', pairedAt: input.now }] };
      }
      if (normalized.startsWith('SELECT event_hash FROM audit_events')) return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [] };
    },
    release() { calls.push({ sql: 'RELEASE', params: [] }); }
  };
  const pool = { async connect() { return client; }, async query(sql, params) { return client.query(sql, params); } };
  return { store: createDeviceCommandPostgresStore({ pool }), calls };
}

test('pairing transaction consumes challenge, stores only credential hash, activates pending state and audits', async () => {
  const { store, calls } = fixture();
  const device = await store.completePairing(input);
  assert.equal(device.status, 'paired_pending_activation');
  assert.ok(calls.some(c => c.sql.startsWith('SELECT id, organisation_id, device_id FROM izakhono_private.consume_pairing_challenge')));
  const credentialInsert = calls.find(c => c.sql.startsWith('INSERT INTO device_credentials'));
  assert.ok(credentialInsert);
  assert.equal(credentialInsert.params[4], input.credential.credentialHash);
  assert.notEqual(credentialInsert.params[4], 'raw-device-secret');
  assert.ok(calls.some(c => c.sql.startsWith('INSERT INTO audit_events')));
  assert.equal(calls.at(-2).sql, 'COMMIT');
  assert.equal(calls.at(-1).sql, 'RELEASE');
});

test('replayed or expired challenge returns null and rolls back without credential or device changes', async () => {
  const { store, calls } = fixture({ consumed: false });
  assert.equal(await store.completePairing(input), null);
  assert.ok(calls.some(c => c.sql === 'ROLLBACK'));
  assert.equal(calls.some(c => c.sql.startsWith('INSERT INTO device_credentials')), false);
  assert.equal(calls.some(c => c.sql.startsWith('UPDATE devices SET status')), false);
});

test('device state mismatch rolls back pairing and credential insertion', async () => {
  const { store, calls } = fixture({ deviceStatus: 'revoked' });
  assert.equal(await store.completePairing(input), null);
  assert.ok(calls.some(c => c.sql === 'ROLLBACK'));
  assert.equal(calls.some(c => c.sql.startsWith('INSERT INTO device_credentials')), false);
  assert.equal(calls.some(c => c.sql.startsWith('INSERT INTO audit_events')), false);
});

test('challenge creation is tenant and pending-state bound', async () => {
  const { store, calls } = fixture();
  const result = await store.createPairingChallenge(challenge);
  assert.ok(result);
  const insert = calls.find(c => c.sql.startsWith('INSERT INTO pairing_challenges'));
  assert.match(insert.sql, /d\.organisation_id = \$2 AND d\.id = \$3 AND d\.status = 'pending_pairing'/);
});
