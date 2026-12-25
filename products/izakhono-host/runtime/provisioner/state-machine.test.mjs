import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLiveEvidence,
  authorizeLiveEvidence,
  newProvisioningRecord,
  transition
} from './state-machine.mjs';

const accepted = {
  https: { verified: true, evidenceRef: 'https-check-001', verifiedAt: '2026-12-26T10:00:00.000Z' },
  dns: { verified: true, evidenceRef: 'dns-check-001', verifiedAt: '2026-12-26T10:01:00.000Z' },
  content: { verified: true, evidenceRef: 'content-check-001', verifiedAt: '2026-12-26T10:02:00.000Z' },
  mail: { verified: true, evidenceRef: 'mail-check-001', verifiedAt: '2026-12-26T10:03:00.000Z' }
};

function acceptancePending(id) {
  let record = newProvisioningRecord({ id, domain: 'example.com', idempotencyKey: id });
  for (const state of [
    'PAYMENT_VERIFIED', 'DOMAIN_READY', 'DNS_READY', 'SITE_READY',
    'TLS_READY', 'MAIL_READY', 'INTEGRATIONS_READY', 'ACCEPTANCE_PENDING'
  ]) record = transition(record, state);
  return record;
}

test('LIVE transition is rejected when acceptance evidence is absent', () => {
  const record = acceptancePending('p-1');
  assert.equal(record.public_live, false);
  assert.throws(() => transition(record, 'LIVE'), /LIVE requires verified/);
});

test('LIVE transition rejects missing, incomplete or unverified evidence', () => {
  const record = acceptancePending('p-2');
  assert.throws(() => transition(record, 'LIVE', { evidence: { https: true, dns: true, content: true, mail: true } }), /LIVE requires verified/);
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
  assert.throws(() => transition(record, 'LIVE', { evidence: reused }), /LIVE requires verified/);
  const invalidTime = { ...accepted, dns: { ...accepted.dns, verifiedAt: 'not-a-date' } };
  assert.throws(() => transition(record, 'LIVE', { evidence: invalidTime }), /LIVE requires verified/);
});

test('complete evidence requires authoritative FORTRESS resolution scoped to this record', async () => {
  const record = acceptancePending('p-4');
  assert.equal(assertLiveEvidence(accepted), true);
  const resolver = async request => ({
    status: 'verified',
    evidenceRef: request.evidenceRef,
    channel: request.channel,
    provisioningId: request.provisioningId,
    domain: request.domain,
    verifiedAt: accepted[request.channel].verifiedAt
  });
  const authorization = await authorizeLiveEvidence(record, accepted, resolver);
  const live = transition(record, 'LIVE', { evidence: accepted, evidenceAuthorization: authorization });
  assert.equal(live.state, 'LIVE');
  assert.equal(live.public_live, true);
  assert.deepEqual(live.audit.at(-1).metadata.evidence, accepted);
});

test('authoritative evidence resolution fails closed on scope mismatch', async () => {
  const record = acceptancePending('p-6');
  const wrongScopeResolver = async request => ({
    status: 'verified',
    evidenceRef: request.evidenceRef,
    channel: request.channel,
    provisioningId: 'another-provisioning',
    domain: request.domain,
    verifiedAt: accepted[request.channel].verifiedAt
  });
  await assert.rejects(
    () => authorizeLiveEvidence(record, accepted, wrongScopeResolver),
    /scope mismatched/
  );
});

test('LIVE authorization cannot be replayed for another provisioning record', async () => {
  const first = acceptancePending('p-7');
  const second = acceptancePending('p-8');
  const resolver = async request => ({
    status: 'verified', evidenceRef: request.evidenceRef, channel: request.channel,
    provisioningId: request.provisioningId, domain: request.domain,
    verifiedAt: accepted[request.channel].verifiedAt
  });
  const authorization = await authorizeLiveEvidence(first, accepted, resolver);
  assert.throws(
    () => transition(second, 'LIVE', { evidence: accepted, evidenceAuthorization: authorization }),
    /authoritative FORTRESS evidence authorization/
  );
});

test('non-live lifecycle states remain non-public', () => {
  let record = newProvisioningRecord({ id: 'p-5', domain: 'example.com', idempotencyKey: 'p-5' });
  for (const state of [
    'PAYMENT_VERIFIED', 'DOMAIN_READY', 'DNS_READY', 'SITE_READY',
    'TLS_READY', 'MAIL_READY', 'INTEGRATIONS_READY', 'ACCEPTANCE_PENDING'
  ]) {
    record = transition(record, state);
    assert.equal(record.public_live, false);
  }
});
