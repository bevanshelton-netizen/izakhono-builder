#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname);
const zoneIz = fs.readFileSync(path.join(root, 'coredns', 'iz.db'), 'utf8');
const zoneServices = fs.readFileSync(path.join(root, 'coredns', 'izakhono.db'), 'utf8');
const corefile = fs.readFileSync(path.join(root, 'coredns', 'Corefile'), 'utf8');
const reservedIz = ['yhvhgospeltv', 'kora', 'command', 'studio', 'bank', 'fortress', 'edubuild', 'nextradefinx'];
const reservedServices = ['mail', 'webmail', 'smtp', 'imap', 'identity', 'cloud', 'pay', 'nav', 'voice'];
const failures = [];

function requireText(value, text, label) {
  if (!value.includes(text)) failures.push(label + ': missing ' + text);
}
function hasTxt(zone, name) {
  return new RegExp('^' + name + '\\s+IN\\s+TXT\\s+', 'm').test(zone);
}

requireText(zoneIz, '$ORIGIN iz.', '.iz zone');
requireText(zoneServices, '$ORIGIN izakhono.', '.izakhono zone');
requireText(corefile, 'iz:53', 'CoreDNS');
requireText(corefile, 'file /etc/coredns/iz.db', 'CoreDNS .iz');
requireText(corefile, 'izakhono:53', 'CoreDNS');
requireText(corefile, 'file /etc/coredns/izakhono.db', 'CoreDNS .izakhono');
requireText(zoneIz, '@ IN NS ns1.izakhono.', '.iz NS');
requireText(zoneServices, '@ IN NS ns1.izakhono.', '.izakhono NS');
requireText(zoneServices, 'ns1 IN A 10.77.0.1', '.izakhono resolver address');

for (const name of reservedIz) if (!hasTxt(zoneIz, name)) failures.push('.iz missing reservation TXT: ' + name);
for (const name of reservedServices) if (!hasTxt(zoneServices, name)) failures.push('.izakhono missing reservation TXT: ' + name);

const allowedA = /^ns1\s+IN\s+A\s+10\.77\.0\.1$/m;
const allA = [...zoneServices.matchAll(/^([a-z0-9-]+)\s+IN\s+A\s+([^\s]+)$/gm)];
for (const [, name, address] of allA) {
  if (!(name === 'ns1' && address === '10.77.0.1')) failures.push('Unapproved .izakhono A record: ' + name + ' ' + address);
}
if (!allowedA.test(zoneServices)) failures.push('The private resolver NS target must map to 10.77.0.1');

const report = {
  namespaces: [
    { name: 'iz', visibility: 'private-overlay', public_delegation_verified: false, reservations: reservedIz },
    { name: 'izakhono', visibility: 'private-overlay', public_delegation_verified: false, reservations: reservedServices }
  ],
  service_endpoints_published: allA.length === 1,
  configuration_valid: failures.length === 0,
  failures
};
console.log(JSON.stringify(report, null, 2));
process.exitCode = failures.length ? 1 : 0;
