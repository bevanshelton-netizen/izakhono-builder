#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderZone, validateInventory } from './build-private-zone.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const inventory = JSON.parse(fs.readFileSync(path.join(root, 'service-endpoints.json'), 'utf8'));
const zonePath = path.join(root, 'coredns', 'izakhono.db');
const corefilePath = path.join(root, 'coredns', 'Corefile');
const zone = fs.readFileSync(zonePath, 'utf8');
const corefile = fs.readFileSync(corefilePath, 'utf8');
const failures = [...validateInventory(inventory)];

if (zone !== renderZone(inventory)) failures.push('zone: generated zone does not match the HOST service allocation inventory');
if (!corefile.includes('izakhono:53')) failures.push('CoreDNS Corefile: missing private izakhono authoritative zone');
if (!corefile.includes('file /etc/coredns/izakhono.db')) failures.push('CoreDNS Corefile: missing private zone file source');

const allocated = inventory.services.filter(service => service.allocationStatus === 'verified');
const pending = inventory.services.filter(service => service.allocationStatus === 'unallocated');
const nameserver = inventory.services.find(service => service.name === 'ns1');
const nameserverEndpointReady = nameserver?.allocationStatus === 'verified';
const report = {
  namespace: inventory.zone,
  private_namespace: true,
  public_delegation_verified: false,
  authoritative_configuration_valid: failures.length === 0,
  private_authority_endpoint_ready: nameserverEndpointReady,
  private_authority_endpoint_pending: !nameserverEndpointReady,
  service_endpoint_allocations_verified: allocated.length,
  service_endpoint_allocations_pending: pending.map(service => service.name),
  service_resolution_ready: failures.length === 0 && nameserverEndpointReady && pending.length === 0,
  failures
};

console.log(JSON.stringify(report, null, 2));
process.exitCode = failures.length ? 1 : 0;
