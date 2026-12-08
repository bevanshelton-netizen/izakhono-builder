#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const inventoryPath = path.join(root, 'service-endpoints.json');
const zonePath = path.join(root, 'coredns', 'izakhono.db');

export function validateInventory(inventory) {
  const failures = [];
  if (inventory?.schemaVersion !== 1) failures.push('inventory: schemaVersion must be 1');
  if (inventory?.zone !== 'izakhono') failures.push('inventory: zone must be izakhono');
  if (!Number.isInteger(inventory?.serial) || inventory.serial < 1) failures.push('inventory: serial must be a positive integer');
  if (inventory?.primaryNameserver !== 'ns1.izakhono.') failures.push('inventory: primaryNameserver must be ns1.izakhono.');
  if (!Array.isArray(inventory?.services)) failures.push('inventory: services must be an array');

  const seen = new Set();
  for (const service of inventory?.services ?? []) {
    const name = service?.name;
    if (typeof name !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) {
      failures.push('service: invalid DNS label');
      continue;
    }
    if (seen.has(name)) failures.push(`service ${name}: duplicate service name`);
    seen.add(name);

    if (service.allocationStatus === 'unallocated') {
      for (const field of ['ipv4', 'executionHostId', 'serviceId', 'evidenceRef', 'verifiedAt']) {
        if (service[field] !== null) failures.push(`service ${name}: unallocated endpoint must have null ${field}`);
      }
      continue;
    }

    if (service.allocationStatus !== 'verified') {
      failures.push(`service ${name}: allocationStatus must be unallocated or verified`);
      continue;
    }
    if (typeof service.ipv4 !== 'string' || net.isIP(service.ipv4) !== 4) failures.push(`service ${name}: verified allocation requires a valid IPv4 address`);
    for (const field of ['executionHostId', 'serviceId', 'evidenceRef']) {
      if (typeof service[field] !== 'string' || !service[field].trim()) failures.push(`service ${name}: verified allocation requires ${field}`);
    }
    if (typeof service.verifiedAt !== 'string' || !Number.isFinite(Date.parse(service.verifiedAt))) {
      failures.push(`service ${name}: verified allocation requires an ISO-compatible verifiedAt timestamp`);
    }
  }

  for (const required of ['ns1', 'mail', 'webmail', 'smtp', 'imap', 'identity', 'cloud', 'pay', 'nav', 'voice']) {
    if (!seen.has(required)) failures.push(`inventory: missing required service ${required}`);
  }
  return failures;
}

export function renderZone(inventory) {
  const failures = validateInventory(inventory);
  if (failures.length) throw new Error(failures.join('\n'));

  const lines = [
    '; Generated from service-endpoints.json. Do not edit by hand.',
    '$ORIGIN izakhono.',
    '$TTL 60',
    `@ IN SOA ns1.izakhono. admin.izakhono. (`,
    `  ${inventory.serial}`,
    '  60',
    '  60',
    '  604800',
    '  60',
    ')',
    '@ IN NS ns1.izakhono.'
  ];
  for (const service of inventory.services) {
    if (service.allocationStatus === 'verified') lines.push(`${service.name} IN A ${service.ipv4}`);
  }
  return lines.join('\n') + '\n';
}

function main() {
  const inventory = JSON.parse(fs.readFileSync(inventoryPath, 'utf8'));
  const expected = renderZone(inventory);
  if (process.argv.includes('--check')) {
    const actual = fs.readFileSync(zonePath, 'utf8');
    if (actual !== expected) {
      console.error('Private DNS zone is stale. Run: node products/izakhono-domain/build-private-zone.mjs');
      process.exitCode = 1;
      return;
    }
    console.log('Private DNS zone matches the HOST service allocation inventory.');
    return;
  }
  fs.writeFileSync(zonePath, expected);
  console.log(`Generated ${zonePath} from ${inventoryPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
