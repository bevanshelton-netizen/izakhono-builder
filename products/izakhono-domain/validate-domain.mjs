#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('.', import.meta.url).pathname);
const legacyZonePath = path.join(root, 'coredns', 'izakhono.db');
const izZonePath = path.join(root, 'coredns', 'iz.db');
const corefilePath = path.join(root, 'coredns', 'Corefile');
const requiredNames = [
  'ns1', 'mail', 'webmail', 'smtp', 'imap', 'identity',
  'cloud', 'pay', 'nav', 'voice'
];
const reservedIzNames = [
  'yhvhgospeltv', 'kora', 'command', 'studio',
  'bank', 'fortress', 'edubuild', 'nextradefinx'
];

const failures = [];

function read(file, label) {
  try { return fs.readFileSync(file, 'utf8'); }
  catch { failures.push(`${label}: file missing`); return ''; }
}

function requireText(value, text, label) {
  if (!value.includes(text)) failures.push(`${label}: missing ${text}`);
}

const legacyZone = read(legacyZonePath, 'legacy zone');
const izZone = read(izZonePath, '.iz zone');
const corefile = read(corefilePath, 'CoreDNS Corefile');

requireText(legacyZone, '$ORIGIN izakhono.', 'legacy zone');
requireText(corefile, 'izakhono:53', 'CoreDNS Corefile');
requireText(corefile, 'file /etc/coredns/izakhono.db', 'CoreDNS Corefile');
requireText(corefile, 'iz:53', 'CoreDNS Corefile');
requireText(corefile, 'file /etc/coredns/iz.db', 'CoreDNS Corefile');

for (const name of requiredNames) {
  const pattern = new RegExp(`^${name}\\s+IN\\s+A\\s+`, 'm');
  if (!pattern.test(legacyZone)) failures.push(`legacy zone: missing A record for ${name}.izakhono`);
}
if (!legacyZone.includes('@ IN NS ns1.izakhono.')) failures.push('legacy zone: missing authoritative NS record');
if (!legacyZone.includes('SOA ns1.izakhono.')) failures.push('legacy zone: missing SOA record');

requireText(izZone, '$ORIGIN iz.', '.iz zone');
requireText(izZone, '@ IN NS ns1.izakhono.', '.iz zone');
requireText(izZone, 'SOA ns1.izakhono.', '.iz zone');
for (const name of reservedIzNames) {
  const pattern = new RegExp(`^${name}\\s+IN\\s+TXT\\s+`, 'm');
  if (!pattern.test(izZone)) failures.push(`.iz zone: missing reservation TXT for ${name}.iz`);
}

const report = {
  namespaces: [
    { namespace: 'iz', mode: 'private-overlay', public: false, reserved_services: reservedIzNames.map((name) => `${name}.iz`) },
    { namespace: 'izakhono', mode: 'private-service-zone', public: false, required_services: requiredNames.map((name) => `${name}.izakhono`) }
  ],
  authoritative_configuration_valid: failures.length === 0,
  public_delegation_verified: false,
  failures
};

console.log(JSON.stringify(report, null, 2));
process.exitCode = failures.length ? 1 : 0;
