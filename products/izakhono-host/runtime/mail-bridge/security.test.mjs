import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  authenticateTenant, finishIdempotency, loadTenantConfig,
  requestFingerprint, reserveIdempotency, safeEqualSecret, validateSendPayload,
} from './security.mjs';

const token = '0123456789abcdef0123456789abcdef';
const tenants = loadTenantConfig(JSON.stringify({
  izakhono: { token, allowedFrom: ['info@example.org'] },
}));
assert.equal(authenticateTenant('Bearer ' + token, tenants)?.id, 'izakhono');
assert.equal(authenticateTenant('Bearer wrong', tenants), null);
assert.throws(() => loadTenantConfig(JSON.stringify({ first: { token, allowedFrom: ['info@example.org'] }, second: { token, allowedFrom: ['support@example.org'] } })), /tenant_tokens_must_be_unique/);
assert.equal(safeEqualSecret(token, token), true);
assert.equal(safeEqualSecret(token, token + 'x'), false);

const valid = {
  to: 'customer@example.net', from: 'info@example.org',
  subject: 'Test', body_text: 'Hello', idempotency_key: 'mail-test-0001',
};
const accepted = validateSendPayload(valid, tenants.get('izakhono').allowedFrom);
assert.ok(accepted.value);
assert.equal(validateSendPayload({ ...valid, from: 'ceo@example.org' }, tenants.get('izakhono').allowedFrom).error, 'sender_not_authorized');
assert.equal(validateSendPayload({ ...valid, subject: 'bad\r\nBcc: victim@example.net' }, tenants.get('izakhono').allowedFrom).error, 'invalid_subject');
assert.equal(validateSendPayload({ ...valid, idempotency_key: 'short' }, tenants.get('izakhono').allowedFrom).error, 'invalid_idempotency_key');

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'izakhono-mail-idem-'));
try {
  const fingerprint = requestFingerprint(accepted.value);
  const first = await reserveIdempotency(dir, 'izakhono', valid.idempotency_key, fingerprint);
  assert.equal(first.state, 'reserved');
  const duplicatePending = await reserveIdempotency(dir, 'izakhono', valid.idempotency_key, fingerprint);
  assert.equal(duplicatePending.state, 'in_progress_or_failed');
  const reused = await reserveIdempotency(dir, 'izakhono', valid.idempotency_key, 'different');
  assert.equal(reused.state, 'key_reused');
  await finishIdempotency(first.file, 'sent', '<message@example.org>', fingerprint);
  const duplicateSent = await reserveIdempotency(dir, 'izakhono', valid.idempotency_key, fingerprint);
  assert.equal(duplicateSent.state, 'sent');
  assert.equal(duplicateSent.messageId, '<message@example.org>');
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
console.log('[PASS] IZAKHONO MAIL bridge security and idempotency contracts');
