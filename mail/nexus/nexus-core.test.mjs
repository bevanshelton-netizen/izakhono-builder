import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateIdentityManifest, normalizeAddress, classifyRoute, createEnvelope, idempotencyKey, dispatchPlan } from './nexus-core.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(here, 'identities.json'), 'utf8'));

test('manifest validates NODE01 software identity and proposed/legacy addresses', () => {
  const result = validateIdentityManifest(manifest);
  assert.equal(result.ok, true, result.errors.join('; '));
  assert.equal(result.identityCount, 10);
});

test('address normalization is strict and canonical', () => {
  assert.equal(normalizeAddress(' Bevan@IZAKHONO.AFRICA '), 'bevan@izakhono.africa');
  assert.throws(() => normalizeAddress('not-an-address'));
});

test('internal route requires E2E encryption', () => {
  const route = classifyRoute({
    sender: 'bevan@izakhono.africa',
    recipient: 'ceo@izakhono.africa',
    internalDomains: ['izakhono.africa']
  });
  assert.equal(route.route, 'nexus-internal');
  assert.equal(route.endToEndEncryptionRequired, true);
});

test('external route is never mislabeled as E2E encrypted', () => {
  const route = classifyRoute({
    sender: 'bevan@izakhono.africa',
    recipient: 'partner@example.com',
    internalDomains: ['izakhono.africa']
  });
  assert.equal(route.route, 'external-email-adapter');
  assert.equal(route.endToEndEncryption, 'not-guaranteed');
  assert.equal(route.transportTlsRequired, true);
});

test('envelope rejects plaintext and creates stable idempotency key', () => {
  const input = {
    messageId: 'msg-001',
    sender: 'bevan@izakhono.africa',
    recipients: ['ceo@izakhono.africa', 'info@izakhono.africa'],
    createdAt: '2026-12-03T10:00:00.000Z',
    ciphertext: 'opaque-ciphertext-placeholder',
    cryptoProfile: 'profile-pending-reviewed-protocol'
  };
  const envelope = createEnvelope(input);
  assert.equal(envelope.payload.encoding, 'opaque-ciphertext');
  assert.equal(idempotencyKey(envelope), idempotencyKey(envelope));
  assert.throws(() => createEnvelope({ ...input, ciphertext: '' }));
});

test('external delivery fails closed until an adapter is explicitly configured', () => {
  const result = dispatchPlan({
    sender: 'bevan@izakhono.africa',
    recipient: 'bank@example.com',
    internalDomains: ['izakhono.africa']
  });
  assert.equal(result.status, 'blocked');
  assert.equal(result.reason, 'external-email-adapter-not-configured');
});
