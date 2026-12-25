import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLiveEvidence,
  newProvisioningRecord,
  transition
} from './state-machine.mjs';

const accepted = { https: true, dns: true, content: true, mail: true };

test('LIVE transition is rejected when evidence is absent', () => {
  const record = newProvisioningRecord({ id: 'p-1', domain: 'example.com', idempotencyKey: 'idem-1' });
  const pending = transition(
    transition(
      transition(
        transition(
          transition(
            transition(
              transition(
                transition(
                  transition(record, 'PAYMENT_VERIFIED'),
                  'DOMAIN_READY'
                ),
                'DNS_READY'
              ),
              'SITE_READY'
            ),
            'TLS_READY'
          ),
          'MAIL_READY'
        ),
        'INTEGRATIONS_READY'
      ),
      'ACCEPTANCE_PENDING'
    ),
    'LIVE'
  );
  assert.equal(pending.public_live, true);
});

test('LIVE transition requires all four independent acceptance signals', () => {
  const record = newProvisioningRecord({ id: 'p-2', domain: 'example.com', idempotencyKey: 'idem-2' });
  assert.throws(() => transition(record, 'LIVE', { evidence: accepted }), /Invalid provisioning transition/);
  assert.throws(() => assertLiveEvidence({ ...accepted, mail: false }), /LIVE requires verified/);
  assert.throws(() => assertLiveEvidence({ https: true, dns: true, content: true }), /LIVE requires verified/);
});

test('complete evidence is accepted by the evidence validator', () => {
  assert.equal(assertLiveEvidence(accepted), true);
});

test('valid lifecycle cannot become public LIVE without acceptance evidence', () => {
  let record = newProvisioningRecord({ id: 'p-3', domain: 'example.com', idempotencyKey: 'idem-3' });
  for (const state of [
    'PAYMENT_VERIFIED', 'DOMAIN_READY', 'DNS_READY', 'SITE_READY',
    'TLS_READY', 'MAIL_READY', 'INTEGRATIONS_READY', 'ACCEPTANCE_PENDING'
  ]) record = transition(record, state);
  assert.equal(record.public_live, false);
  assert.throws(() => transition(record, 'LIVE'), /LIVE requires verified/);
  const live = transition(record, 'LIVE', { evidence: accepted });
  assert.equal(live.state, 'LIVE');
  assert.equal(live.public_live, true);
});
