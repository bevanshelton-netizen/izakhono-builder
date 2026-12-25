import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLiveEvidence,
  newProvisioningRecord,
  transition
} from './state-machine.mjs';

const accepted = { https: true, dns: true, content: true, mail: true };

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

test('LIVE transition rejects incomplete HTTPS, DNS, content or mail evidence', () => {
  const record = acceptancePending('p-2');
  for (const key of Object.keys(accepted)) {
    assert.throws(
      () => transition(record, 'LIVE', { evidence: { ...accepted, [key]: false } }),
      /LIVE requires verified/
    );
  }
});

test('complete evidence is accepted and recorded before LIVE is exposed', () => {
  const record = acceptancePending('p-3');
  assert.equal(assertLiveEvidence(accepted), true);
  const live = transition(record, 'LIVE', { evidence: accepted });
  assert.equal(live.state, 'LIVE');
  assert.equal(live.public_live, true);
  assert.deepEqual(live.audit.at(-1).metadata.evidence, accepted);
});

test('non-live lifecycle states remain non-public', () => {
  let record = newProvisioningRecord({ id: 'p-4', domain: 'example.com', idempotencyKey: 'p-4' });
  for (const state of [
    'PAYMENT_VERIFIED', 'DOMAIN_READY', 'DNS_READY', 'SITE_READY',
    'TLS_READY', 'MAIL_READY', 'INTEGRATIONS_READY', 'ACCEPTANCE_PENDING'
  ]) {
    record = transition(record, state);
    assert.equal(record.public_live, false);
  }
});
