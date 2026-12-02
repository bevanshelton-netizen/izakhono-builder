import { isIP } from 'node:net';

const RECORD_TYPES = new Set(['A','AAAA','CNAME','MX','TXT','CAA','SRV','NS']);
const MIN_TTL = 60;
const MAX_TTL = 86400;

function fail(message) { throw new Error(message); }
function validHostname(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 253) return false;
  const name = value.toLowerCase().replace(/\.$/, '');
  return name.split('.').every(label =>
    label.length >= 1 && label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
  );
}
function isPublicIPv4(value) {
  if (isIP(value) !== 4) return false;
  const octets = value.split('.').map(Number);
  const [a,b] = octets;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51) return false;
  if (a === 203 && b === 0) return false;
  return true;
}
function isPublicIPv6(value) {
  if (isIP(value) !== 6) return false;
  const normalized = value.toLowerCase();
  if (normalized.startsWith('::ffff:')) return false;
  // Public IPv6 global-unicast allocation is within 2000::/3.
  const first = parseInt(normalized.split(':')[0] || '0', 16);
  return first >= 0x2000 && first <= 0x3fff;
}
function normalizeTarget(value) {
  const target = String(value || '').trim().toLowerCase().replace(/\.$/, '');
  if (!validHostname(target)) fail('Invalid DNS target hostname');
  return target;
}

export function normalizeRecord(input, zone) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Record must be an object');
  const type = String(input.type || '').toUpperCase();
  if (!RECORD_TYPES.has(type)) fail('Unsupported DNS record type');
  const name = String(input.name ?? '@').trim().toLowerCase();
  if (name !== '@' && name !== '*' && !name.split('.').every(label =>
    label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
  )) fail('Invalid record owner name');
  if (name.length > 253) fail('Record owner name is too long');
  const ttl = input.ttl === undefined ? 3600 : Number(input.ttl);
  if (!Number.isInteger(ttl) || ttl < MIN_TTL || ttl > MAX_TTL) fail('TTL must be an integer from 60 to 86400');
  const record = { name, type, ttl };

  if (type === 'A') {
    const value = String(input.value || '').trim();
    if (!isPublicIPv4(value)) fail('A record must contain a public IPv4 address');
    record.value = value;
  } else if (type === 'AAAA') {
    const value = String(input.value || '').trim();
    if (!isPublicIPv6(value)) fail('AAAA record must contain a public global-unicast IPv6 address');
    record.value = value;
  } else if (type === 'CNAME' || type === 'NS') {
    record.value = normalizeTarget(input.value);
    if (type === 'CNAME' && name === '@') fail('CNAME is not permitted at the zone apex');
  } else if (type === 'MX') {
    record.value = normalizeTarget(input.value);
    record.priority = Number(input.priority ?? 10);
    if (!Number.isInteger(record.priority) || record.priority < 0 || record.priority > 65535) fail('MX priority must be 0-65535');
  } else if (type === 'TXT') {
    record.value = String(input.value ?? '');
    if (!record.value.length || Buffer.byteLength(record.value, 'utf8') > 1024) fail('TXT value must contain 1-1024 UTF-8 bytes');
  } else if (type === 'CAA') {
    record.flags = Number(input.flags ?? 0);
    record.tag = String(input.tag || '').toLowerCase();
    record.value = String(input.value || '').trim();
    if (!Number.isInteger(record.flags) || record.flags < 0 || record.flags > 255) fail('CAA flags must be 0-255');
    if (!['issue','issuewild','iodef'].includes(record.tag)) fail('Invalid CAA tag');
    if (!record.value || Buffer.byteLength(record.value, 'utf8') > 255) fail('Invalid CAA value');
  } else if (type === 'SRV') {
    record.priority = Number(input.priority ?? 0);
    record.weight = Number(input.weight ?? 0);
    record.port = Number(input.port);
    record.value = normalizeTarget(input.value);
    for (const [key, value] of [['priority',record.priority],['weight',record.weight],['port',record.port]]) {
      if (!Number.isInteger(value) || value < 0 || value > 65535) fail(`SRV ${key} must be 0-65535`);
    }
  }
  record.id = String(input.id || '');
  return record;
}

export function validateZoneName(zone) {
  const value = String(zone || '').trim().toLowerCase().replace(/\.$/, '');
  if (!validHostname(value) || !value.endsWith('.iz') || value === 'iz') {
    fail('Zone must be a valid name beneath the private .iz namespace (for example, company.iz)');
  }
  return value;
}

export function normalizeZoneRecords(records, zone) {
  if (!Array.isArray(records) || records.length > 500) fail('records must be an array containing at most 500 entries');
  const normalized = records.map(record => normalizeRecord(record, zone));
  const owners = new Map();
  for (const record of normalized) {
    const owner = record.name;
    const types = owners.get(owner) || new Set();
    if (types.has('CNAME') || (record.type === 'CNAME' && types.size > 0)) {
      fail(`CNAME cannot coexist with other records at owner ${owner}`);
    }
    types.add(record.type);
    owners.set(owner, types);
  }
  const identities = new Set();
  for (const record of normalized) {
    const identity = JSON.stringify([record.name,record.type,record.value,record.priority,record.weight,record.port,record.flags,record.tag]);
    if (identities.has(identity)) fail('Duplicate DNS record');
    identities.add(identity);
  }
  return normalized;
}
