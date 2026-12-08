import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderZone, validateInventory } from './build-private-zone.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const baseline = JSON.parse(fs.readFileSync(path.join(root, 'service-endpoints.json'), 'utf8'));

test('unallocated HOST services do not receive fabricated A records', () => {
  const zone = renderZone(baseline);
  assert.match(zone, /@ IN NS ns1\.izakhono\./);
  assert.doesNotMatch(zone, /^\s*(?:ns1|mail|webmail|smtp|imap|identity|cloud|pay|nav|voice)\s+IN\s+A\s+/m);
});

test('verified allocation emits an A record only with endpoint and evidence metadata', () => {
  const inventory = structuredClone(baseline);
  inventory.services[0] = {
    ...inventory.services[0],
    allocationStatus: 'verified',
    ipv4: '10.77.0.10',
    executionHostId: 'host-test-01',
    serviceId: 'dns-private-01',
    evidenceRef: 'acceptance://dns-private-01',
    verifiedAt: '2026-12-08T10:00:00Z'
  };
  assert.deepEqual(validateInventory(inventory), []);
  assert.match(renderZone(inventory), /^ns1 IN A 10\.77\.0\.10$/m);
});

test('rejects invalid or incomplete verified allocations', () => {
  const inventory = structuredClone(baseline);
  inventory.services[1] = {
    ...inventory.services[1],
    allocationStatus: 'verified',
    ipv4: '172.30.0.20',
    executionHostId: null,
    serviceId: 'mail-01',
    evidenceRef: null,
    verifiedAt: null
  };
  const failures = validateInventory(inventory);
  assert.ok(failures.some(value => value.includes('executionHostId')));
  assert.ok(failures.some(value => value.includes('evidenceRef')));
  assert.ok(failures.some(value => value.includes('verifiedAt')));
});

test('rejects placeholder strings and invalid IPv4 values', () => {
  const inventory = structuredClone(baseline);
  inventory.services[1] = {
    ...inventory.services[1],
    allocationStatus: 'verified',
    ipv4: '172.30.0.20/24',
    executionHostId: 'host-01',
    serviceId: 'mail-01',
    evidenceRef: 'acceptance://mail-01',
    verifiedAt: '2026-12-08T10:00:00Z'
  };
  assert.ok(validateInventory(inventory).some(value => value.includes('valid IPv4')));
});

test('rejects a non-null endpoint on an unallocated service', () => {
  const inventory = structuredClone(baseline);
  inventory.services[1].ipv4 = '172.30.0.20';
  assert.ok(validateInventory(inventory).some(value => value.includes('unallocated endpoint must have null ipv4')));
});
