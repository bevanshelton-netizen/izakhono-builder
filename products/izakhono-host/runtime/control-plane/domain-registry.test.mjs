import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistryEntry, normalizeIzDomain, transitionRegistryEntry, verifyRegistryEntry } from './domain-registry.mjs';

const now = new Date('2026-12-02T08:00:00.000Z');

test('normalizes a registry name directly beneath .iz', () => {
  assert.equal(normalizeIzDomain('Academy.IZ'), 'academy.iz');
  assert.throws(() => normalizeIzDomain('school.academy.iz'));
  assert.throws(() => normalizeIzDomain('www.iz'));
  assert.throws(() => normalizeIzDomain('example.com'));
});

test('creates a pending registration with a DNS TXT ownership challenge', () => {
  const entry = createRegistryEntry({ domain: 'academy.iz', registrantId: 'tenant-1' }, now);
  assert.equal(entry.status, 'pending_verification');
  assert.equal(entry.verification.method, 'DNS_TXT');
  assert.equal(entry.verification.recordName, '_iz-verification.academy.iz');
  assert.equal(entry.verification.expectedValue.length, 48);
  assert.equal(entry.registrantId, 'tenant-1');
});

test('activates only with matching, recent ownership evidence', () => {
  const entry = createRegistryEntry({ domain: 'academy.iz', registrantId: 'tenant-1' }, now);
  const active = verifyRegistryEntry(entry, {
    method: 'DNS_TXT',
    value: entry.verification.expectedValue,
    observedAt: now.toISOString()
  }, now);
  assert.equal(active.status, 'active');
  assert.equal(active.verification.verifiedAt, now.toISOString());
  assert.throws(() => verifyRegistryEntry(entry, { method: 'DNS_TXT', value: 'wrong', observedAt: now.toISOString() }, now));
});

test('prevents unauthorised lifecycle jumps', () => {
  const entry = createRegistryEntry({ domain: 'academy.iz', registrantId: 'tenant-1' }, now);
  assert.throws(() => transitionRegistryEntry(entry, 'active', now));
  assert.throws(() => transitionRegistryEntry({ ...entry, status: 'active' }, 'pending_verification', now));
  assert.equal(transitionRegistryEntry({ ...entry, status: 'active' }, 'suspended', now).status, 'suspended');
});
