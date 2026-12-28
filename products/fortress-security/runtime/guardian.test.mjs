import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { parseJwks } from './session.mjs';
import { createGuardianEventReceiver } from './guardian.mjs';

const now = 1_798_500_000;
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const jwks = parseJwks(JSON.stringify({ 'guardian-2026-01': publicKey.export({ type: 'spki', format: 'pem' }) }));
const consumed = new Set();
const pool = {
  async connect() {
    return {
      async query(sql, values = []) {
        if (sql.includes('INSERT INTO fortress_guardian_event_consumptions')) {
          const key = values[0] + ':' + values[1];
          if (consumed.has(key)) return { rows: [] };
          consumed.add(key);
          return { rows: [{ event_id: values[1] }] };
        }
        return { rows: [] };
      },
      release() {},
    };
  },
};
const reopened = [];
const cycles = {
  async status() { return { cycleNumber: 1 }; },
  async reopen(tenantId, layer, reason, actor, occurredAt) {
    reopened.push({ tenantId, layer, reason, actor, occurredAt });
    return { state: { cycleNumber: 1 }, journalSequence: reopened.length, journalHash: 'a'.repeat(64) };
  },
};
const receiver = createGuardianEventReceiver({
  pool, cycles, jwks, issuer: 'https://guardian.izakhono.africa',
  audience: 'fortress-guardian-events', clock: () => now * 1000,
});
function token(overrides = {}) {
  const claims = {
    iss: 'https://guardian.izakhono.africa', aud: 'fortress-guardian-events',
    typ: 'GUARDIAN_SECURITY_EVENT', action: 'FORTRESS_REOPEN_LAYER',
    event_id: 'event-001', tenant_id: 'tenant-a', asset_id: 'api-edge',
    finding_reference: 'finding-001', evidence_digest: 'a'.repeat(64),
    severity: 'CRITICAL', confidence: 0.98, occurred_at: new Date(now * 1000).toISOString(),
    affected_layer: 'APPLICATION_SECURITY', iat: now, exp: now + 120,
    ...overrides,
  };
  const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid: 'guardian-2026-01' })).toString('base64url');
  const payload = header + '.' + Buffer.from(JSON.stringify(claims)).toString('base64url');
  return payload + '.' + sign(null, Buffer.from(payload), privateKey).toString('base64url');
}
const result = await receiver.receive(token());
assert.equal(result.accepted, true);
assert.equal(reopened.length, 1);
assert.equal(reopened[0].tenantId, 'tenant-a');
assert.equal(reopened[0].layer, 'APPLICATION_SECURITY');
await assert.rejects(() => receiver.receive(token()), /signature verification failed/);
const low = await receiver.receive(token({ event_id: 'event-low', severity: 'MEDIUM' }));
assert.deepEqual(low, { accepted: false, reason: 'LOW_SEVERITY' });
const confidence = await receiver.receive(token({ event_id: 'event-confidence', confidence: 0.89 }));
assert.deepEqual(confidence, { accepted: false, reason: 'LOW_CONFIDENCE' });
await assert.rejects(() => receiver.receive(token({ event_id: 'event-wrong-layer', affected_layer: 'NOT_A_LAYER' })), /signature verification failed/);
console.log('FORTRESS GUARDIAN signed-event runtime tests: PASS');
