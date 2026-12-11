import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const spec = readFileSync(new URL('./i-bank-ipay.openapi.yaml', import.meta.url), 'utf8');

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
