import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import {
  assertLiveEvidence,
  createLiveEvidenceAuthorizer,
  newProvisioningRecord,
  transition
} from './state-machine.mjs';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const fixedNow = () => new Date('2026-12-26T12:00:00.000Z');
const authorizeLiveEvidence = createLiveEvidenceAuthorizer({ fortressPublicKey: publicKey, clock: fixedNow });

function signedProof(record, evidence = accepted, overrides = {}) {
  const payload = {
    version: 1,
    issuer: 'fortress-evidence-registry',
    tenantId: record.tenant_id,
    provisioningId: record.id,
    domain: record.domain,
    issuedAt: '2026-12-26T11:00:00.000Z',
    expiresAt: '2026-12-26T13:00:00.000Z',
    evidence: Object.fromEntries(Object.entries(evidence).map(([channel, item]) => [
      channel, { evidenceRef: item.evidenceRef, verifiedAt: item.verifiedAt }
    ])),
    ...overrides
  };
  return { payload, signature: sign(null, Buffer.from(JSON.stringify(payload)), privateKey).toString('base64') };
}

const accepted = {
  https: { verified: true, evidenceRef: 'https-check-001', verifiedAt: '2026-12-26T10:00:00.000Z' },
  dns: { verified: true, evidenceRef: 'dns-check-001', verifiedAt: '2026-12-26T10:01:00.000Z' },
  content: { verified: true, evidenceRef: 'content-check-001', verifiedAt: '2026-12-26T10:02:00.000Z' },
  mail: { verified: true, evidenceRef: 'mail-check-001', verifiedAt: '2026-12-26T10:03:00.000Z' }
};

function acceptancePending(id) {
  let record = newProvisioningRecord({ id, tenantId: 'tenant-1', domain: 'example.com', idempotencyKey: id });
  for (const state of [
    'PAYMENT_VERIFIED', 'DOMAIN_READY', 'DNS_READY', 'SITE_READY',
    'TLS_READY', 'MAIL_READY', 'INTEGRATIONS_READY', 'ACCEPTANCE_PENDING'
  ]) record = transition(record, state);
  return record;
}

test('LIVE transition is rejected when acceptance evidence is absent', () => {
  const record = acceptancePending('p-1');
  assert.equal(record.public_live, false);
  assert.throws(() => transition(record, 'LIVE'), /authoritative FORTRESS evidence authorization/);
});

test('LIVE transition rejects missing, incomplete or unverified evidence', () => {
  const record = acceptancePending('p-2');
  assert.throws(() => transition(record, 'LIVE', { evidence: { https: true, dns: true, content: true, mail: true } }), /authoritative FORTRESS evidence authorization/);
  for (const key of Object.keys(accepted)) {
    assert.throws(
      () => transition(record, 'LIVE', { evidence: { ...accepted, [key]: { ...accepted[key], verified: false } } }),
      /LIVE requires verified/
    );
  }
});

test('LIVE rejects reused evidence references and invalid timestamps', () => {
  const record = acceptancePending('p-3');
  const reused = { ...accepted, mail: { ...accepted.mail, evidenceRef: accepted.https.evidenceRef } };
  assert.throws(() => transition(record, 'LIVE', { evidence: reused }), /authoritative FORTRESS evidence authorization/);
  const invalidTime = { ...accepted, dns: { ...accepted.dns, verifiedAt: 'not-a-date' } };
  assert.throws(() => transition(record, 'LIVE', { evidence: invalidTime }), /LIVE requires verified/);
});

test('complete evidence requires a valid signed FORTRESS proof scoped to this record', async () => {
  const record = acceptancePending('p-4');
  assert.equal(assertLiveEvidence(accepted), true);
  const proof = signedProof(record);
  const authorization = await authorizeLiveEvidence(record, accepted, proof);
  const live = transition(record, 'LIVE', { evidence: accepted, evidenceAuthorization: authorization });
  assert.equal(live.state, 'LIVE');
  assert.equal(live.public_live, true);
  assert.deepEqual(live.audit.at(-1).metadata.evidence, accepted);
});

test('FORTRESS proof rejects invalid signatures, expired proof and wrong scope', async () => {
  const record = acceptancePending('p-6');
  const invalid = signedProof(record);
  invalid.signature = Buffer.from('not-a-signature').toString('base64');
  await assert.rejects(() => authorizeLiveEvidence(record, accepted, invalid), /signature is invalid/);
  const expired = signedProof(record, accepted, { expiresAt: '2026-12-26T11:59:59.000Z' });
  await assert.rejects(() => authorizeLiveEvidence(record, accepted, expired), /expired/);
  const wrongScope = signedProof(record, accepted, { provisioningId: 'another-provisioning' });
  await assert.rejects(() => authorizeLiveEvidence(record, accepted, wrongScope), /scope mismatched/);
});

test('FORTRESS proof cannot authorize another tenant or an untrusted issuer', async () => {
  const record = acceptancePending('p-10');
  const wrongTenant = signedProof(record, accepted, { tenantId: 'tenant-2' });
  await assert.rejects(() => authorizeLiveEvidence(record, accepted, wrongTenant), /scope mismatched/);
  const wrongIssuer = signedProof(record, accepted, { issuer: 'untrusted-issuer' });
  await assert.rejects(() => authorizeLiveEvidence(record, accepted, wrongIssuer), /scope mismatched/);
});

test('FORTRESS proof must bind every evidence reference and timestamp', async () => {
  const record = acceptancePending('p-9');
  const altered = { ...accepted, dns: { ...accepted.dns, evidenceRef: 'dns-other-001' } };
  const proof = signedProof(record, accepted);
  await assert.rejects(() => authorizeLiveEvidence(record, altered, proof), /does not bind/);
});

test('LIVE authorization cannot be replayed for another provisioning record', async () => {
  const first = acceptancePending('p-7');
  const second = acceptancePending('p-8');
  const authorization = await authorizeLiveEvidence(first, accepted, signedProof(first));
  assert.throws(
    () => transition(second, 'LIVE', { evidence: accepted, evidenceAuthorization: authorization }),
    /authoritative FORTRESS evidence authorization/
  );
});

test('non-live lifecycle states remain non-public', () => {
  let record = newProvisioningRecord({ id: 'p-5', tenantId: 'tenant-1', domain: 'example.com', idempotencyKey: 'p-5' });
  for (const state of [
    'PAYMENT_VERIFIED', 'DOMAIN_READY', 'DNS_READY', 'SITE_READY',
    'TLS_READY', 'MAIL_READY', 'INTEGRATIONS_READY', 'ACCEPTANCE_PENDING'
  ]) {
    record = transition(record, state);
    assert.equal(record.public_live, false);
  }
});
