import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const manifest = JSON.parse(readFileSync(new URL('./PRODUCT-MANIFEST.json', import.meta.url), 'utf8'));

test('I-BANK manifest cannot describe the prototype as a live bank or money-moving service', () => {
  assert.equal(manifest.category, 'partner-led-digital-banking-proposition');
  assert.equal(manifest.money_movement.enabled, false);
  assert.equal(manifest.money_movement.prototype_data, 'synthetic-only');
  assert.equal(manifest.money_movement.deposit_taking, false);
  assert.equal(manifest.money_movement.live_transfers, false);
  assert.equal(manifest.money_movement.live_card_issuance, false);
});

test('regulated banking remains behind an unconnected authorised sponsor bank', () => {
  assert.equal(manifest.integrations.sponsor_bank.status, 'not-connected');
  for (const gate of ['signed_agreement', 'approved_product_perimeter', 'credentials', 'security_review', 'regulatory_review', 'end_to_end_certification']) {
    assert.ok(manifest.integrations.sponsor_bank.required_before_live.includes(gate), `missing sponsor-bank gate: ${gate}`);
  }
});

test('I-PAY and FORTRESS are contract-only until separately approved and connected', () => {
  assert.equal(manifest.integrations.i_pay.mode, 'versioned-server-to-server-contract');
  assert.equal(manifest.integrations.fortress.status, 'contract-defined-not-connected');
});

test('owned-first, independent deployment and privacy principles remain explicit', () => {
  for (const principle of ['owned-first', 'independently-deployable', 'privacy-first', 'auditable', 'fail-closed']) {
    assert.ok(manifest.principles.includes(principle), `missing product principle: ${principle}`);
  }
});
