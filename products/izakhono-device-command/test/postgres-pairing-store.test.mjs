import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresPairingStore } from '../src/storage/postgres-pairing-store.mjs';

const device = {
  id: 'device_12345678', organisation_id: 'org_12345678',
  owner_member_id: 'member_12345678', label: 'Test phone', platform: 'android',
  management_profile: 'personal', status: 'paired_pending_activation',
  paired_at: '2026-12-19T10:00:00.000Z', created_at: '2026-12-19T09:00:00.000Z'
};

function poolFixture({ challenge = true, pending = true } = {}) {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql: sql.replace(/\\s+/g, ' ').trim(), values });
      if (sql.includes('consume_pairing_challenge')) {
        return { rows: challenge ? [{
          id: 'challenge_12345678', organisation_id: 'org_12345678',
          device_id: device.id, challenge_hash: 'challenge-hash'
        }] : [] };
      }
      if (sql.includes('SELECT * FROM public.devices')) {
        return { rows: pending ? [{ ...device, status: 'pending_pairing' }] : [] };
      }
      if (sql.includes('UPDATE public.devices')) return { rows: pending ? [device] : [] };
      if (sql.includes('SELECT event_hash')) return { rows: [] };
      return { rows: [] };
    },
    release() { calls.push({ sql: 'RELEASE', values: [] }); }
  };
  return { calls, pool: { async connect() { return client; } } };
}

const input = {
  challengeId: 'challenge_12345678', deviceId: device.id,
  challengeHash: 'challenge-hash', publicKey: 'public-spki',
  credential: {
    id: 'credential_12345678', credentialHash: 'hashed-credential',
    createdAt: '2026-12-19T10:00:00.000Z',
    expiresAt: '2027-12-19T10:00:00.000Z'
  },
  now: '2026-12-19T10:00:00.000Z',
  auditEvent: {
    actorId: 'device:' + device.id, eventType: 'device.pairing_proof_verified',
    subjectId: device.id, details: { status: 'paired_pending_activation' },
    createdAt: '2026-12-19T10:00:00.000Z'
  }
};

test('pairing transaction consumes challenge, stores credential, updates device and commits audit', async () => {
  const fixture = poolFixture();
  const store = new PostgresPairingStore(fixture.pool);
  const result = await store.completePairing(input);

  assert.equal(result.id, device.id);
  assert.equal(result.status, 'paired_pending_activation');
  assert.ok(fixture.calls.some(call => call.sql === 'BEGIN'));
  assert.ok(fixture.calls.some(call => call.sql.includes('INSERT INTO public.device_credentials')));
  assert.ok(fixture.calls.some(call => call.sql.includes('INSERT INTO public.audit_events')));
  assert.ok(fixture.calls.some(call => call.sql === 'COMMIT'));
  assert.equal(fixture.calls.at(-1).sql, 'RELEASE');
  const credentialInsert = fixture.calls.find(call => call.sql.includes('INSERT INTO public.device_credentials'));
  assert.equal(credentialInsert.values[4], 'hashed-credential');
  assert.notEqual(credentialInsert.values[4], 'raw-device-secret');
});

test('invalid or replayed challenge rolls back without writing credentials', async () => {
  const fixture = poolFixture({ challenge: false });
  const store = new PostgresPairingStore(fixture.pool);
  const result = await store.completePairing(input);

  assert.equal(result, null);
  assert.ok(fixture.calls.some(call => call.sql === 'ROLLBACK'));
  assert.equal(fixture.calls.some(call => call.sql.includes('INSERT INTO public.device_credentials')), false);
});

test('device no longer pending rolls back the consumed challenge', async () => {
  const fixture = poolFixture({ pending: false });
  const store = new PostgresPairingStore(fixture.pool);
  const result = await store.completePairing(input);

  assert.equal(result, null);
  assert.ok(fixture.calls.some(call => call.sql === 'ROLLBACK'));
  assert.equal(fixture.calls.some(call => call.sql.includes('INSERT INTO public.device_credentials')), false);
});
