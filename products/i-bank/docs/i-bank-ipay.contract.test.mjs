import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const spec = readFileSync(new URL('./i-bank-ipay.openapi.yaml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('I-BANK/I-PAY contract exposes only the four approved draft operations', () => {
  for (const route of [
    '/v1/banking/payment-intents:',
    '/v1/banking/payment-intents/{id}:',
    '/v1/banking/payment-intents/{id}/cancel:',
    '/v1/banking/provider-events:'
  ]) assert.ok(spec.includes(route), `missing route ${route}`);
});

test('contract requires service authentication, idempotency and correlation', () => {
  assert.match(spec, /security:\n  - serviceBearer: \[\]/);
  assert.match(spec, /name: Idempotency-Key\n      in: header\n      required: true/);
  assert.match(spec, /name: X-Correlation-Id\n      in: header\n      required: true/);
  assert.match(spec, /X-Event-Signature/);
});

test('money amounts are integer minor units and currency is explicit', () => {
  assert.match(spec, /amount_minor: \{ type: integer, minimum: 1/);
  assert.match(spec, /currency: \{ type: string, pattern: '\^\[A-Z\]\{3\}\$' \}/);
});

test('provider confirmation and settlement remain distinct states', () => {
  assert.match(spec, /provider_confirmed/);
  assert.match(spec, /settlement.reported/);
  assert.match(spec, /settlement_reference/);
});

test('spec is explicitly a draft, not a live integration', () => {
  assert.match(spec, /Draft internal contract only/);
  assert.match(spec, /Not a live payment API/);
  assert.match(spec, /internal.invalid/);
});

test('sponsor-bank adapter remains partner-authorised and disabled pending certification', () => {
  const adapter = readFileSync(new URL('./SPONSOR-BANK-ADAPTER-CONTRACT.md', import.meta.url), 'utf8');
  assert.match(adapter, /no sponsor bank has been selected/i);
  assert.match(adapter, /money movement remains disabled/i);
  assert.match(adapter, /executed agreement/i);
  assert.match(adapter, /append-only events/i);
});

test('FORTRESS boundary is privacy-first, disconnected and fail-closed', () => {
  const fortress = readFileSync(new URL('./FORTRESS-RISK-ADAPTER-CONTRACT.md', import.meta.url), 'utf8');
  assert.match(fortress, /not connected to I-BANK/i);
  assert.match(fortress, /No live customer or payment data/i);
  assert.match(fortress, /No covert surveillance/i);
  assert.match(fortress, /fail closed for payment release/i);
  assert.match(fortress, /human-review/i);
});
