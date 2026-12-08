import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderZone, validateInventory } from './build-private-zone.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const baseline = JSON.parse(fs.readFileSync(path.join(root, 'service-endpoints.json'), 'utf8'));

function verifiedNs1(overrides = {}) {
  const inventory = structuredClone(baseline);
  inventory.services[0] = {
    ...inventory.services[0],
    allocationStatus: 'verified',
    ipv4: '10.77.0.10',
    executionHostId: 'host-test-01',
    serviceId: 'dns-private-01',
    evidenceRef: 'acceptance://dns-private-01',
    verifiedAt: '2026-12-08T10:00:00Z',
    ...overrides
  };
  return inventory;
}

test('unallocated HOST services do not receive fabricated A records', () => {
  const zone = renderZone(baseline);
  assert.match(zone, /@ IN NS ns1\\.izakhono\\./);
  assert.doesNotMatch(zone, /^\\s*(?:ns1|mail|webmail|smtp|imap|identity|cloud|pay|nav|voice)\\s+IN\\s+A\\s+/m);
});

test('verified RFC1918 allocation emits an A record with complete evidence metadata', () => {
  const inventory = verifiedNs1();
  assert.deepEqual(validateInventory(inventory), []);
  assert.match(renderZone(inventory), /^ns1 IN A 10\\.77\\.0\\.10$/m);
});

test('rejects incomplete verified allocations', () => {
  const inventory = verifiedNs1({ executionHostId: null, evidenceRef: null, verifiedAt: null });
  const failures = validateInventory(inventory);
  assert.ok(failures.some(value => value.includes('executionHostId')));
  assert.ok(failures.some(value => value.includes('evidence reference')));
  assert.ok(failures.some(value => value.includes('RFC3339 timestamp')));
});

test('rejects public, loopback, link-local and malformed IPv4 endpoints', () => {
  for (const ipv4 of ['8.8.8.8', '127.0.0.1', '169.254.1.2', '172.30.0.20/24']) {
    assert.ok(validateInventory(verifiedNs1({ ipv4 })).some(value => value.includes('RFC1918 private IPv4')), ipv4);
  }
});

test('rejects malformed timestamps and non-acceptance evidence URLs', () => {
  assert.ok(validateInventory(verifiedNs1({ verifiedAt: 'December 8 2026' })).some(value => value.includes('RFC3339')));
  assert.ok(validateInventory(verifiedNs1({ evidenceRef: 'file:///tmp/evidence' })).some(value => value.includes('evidence reference')));
});

test('rejects a non-null endpoint on an unallocated service', () => {
  const inventory = structuredClone(baseline);
  inventory.services[1].ipv4 = '172.30.0.20';
  assert.ok(validateInventory(inventory).some(value => value.includes('unallocated endpoint must have null ipv4')));
});

test('rejects duplicate service names and missing required services', () => {
  const inventory = structuredClone(baseline);
  inventory.services[1].name = 'ns1';
  inventory.services = inventory.services.filter(service => service.name !== 'voice');
  const failures = validateInventory(inventory);
  assert.ok(failures.some(value => value.includes('duplicate service name')));
  assert.ok(failures.some(value => value.includes('missing required service voice')));
});
