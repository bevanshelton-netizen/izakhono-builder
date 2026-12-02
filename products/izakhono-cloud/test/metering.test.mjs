import test from 'node:test';
import assert from 'node:assert/strict';
import { createUsageEvent, priceUsageEvent } from '../runtime/metering.mjs';

const usage = {
  organization_id: 'org_demo',
  project_id: 'project_demo',
  resource_id: 'res_demo',
  meter: 'compute.vcpu_hour',
  quantity: 2.5,
  unit: 'vcpu_hour',
  source_event_id: 'provider-event-00001',
  occurred_at: '2026-12-02T12:00:00.000Z'
};

test('creates immutable, content-hashed usage events without charging', () => {
  const event = createUsageEvent(usage);
  assert.equal(event.immutable, true);
  assert.equal(event.billing_status, 'unrated');
  assert.match(event.event_hash, /^[a-f0-9]{64}$/);
});

test('rejects negative, non-finite and incomplete usage', () => {
  assert.throws(() => createUsageEvent({ ...usage, quantity: -1 }), { code: 'INVALID_USAGE_EVENT' });
  assert.throws(() => createUsageEvent({ ...usage, quantity: Number.NaN }), { code: 'INVALID_USAGE_EVENT' });
  assert.throws(() => createUsageEvent({ ...usage, source_event_id: '' }), { code: 'INVALID_USAGE_EVENT' });
});

test('pricing requires an approved versioned price book', () => {
  const event = createUsageEvent(usage);
  assert.throws(() => priceUsageEvent(event, { status: 'draft', version: 'v1', currency: 'ZAR', items: [] }), { message: 'APPROVED_PRICE_BOOK_REQUIRED' });
  const line = priceUsageEvent(event, { status: 'approved', version: 'v1', currency: 'ZAR', items: [{ meter: 'compute.vcpu_hour', unit: 'vcpu_hour', unit_price_minor: 120 }] });
  assert.equal(line.amount_minor, 300);
  assert.equal(line.invoice_ready, false);
  assert.equal(line.payment_requested, false);
});
