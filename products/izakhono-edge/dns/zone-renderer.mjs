import { isIP } from 'node:net';

const TYPES = new Set(['A','AAAA','CNAME','MX','TXT','NS','CAA','SRV']);
function fail(message) { throw new Error(message); }
function fqdn(value) {
  if (typeof value !== 'string') return false;
  const name = value.replace(/\.$/, '').toLowerCase();
  return name.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name);
}
function absoluteName(value, zone) {
  if (value === '@') return zone + '.';
  const raw = String(value || '').trim().toLowerCase();
  if (!raw || raw.includes('..') || raw.includes(' ') || raw.includes('\\')) fail('invalid DNS owner name');
  let name;
  if (raw.endsWith('.')) name = raw.slice(0, -1);
  else if (raw === zone || raw.endsWith('.' + zone)) name = raw;
  else {
    const labels = raw.split('.');
    if (labels.some(label => !/^_[a-z0-9](?:[a-z0-9-]{0,60}[a-z0-9])?$|^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) fail('invalid relative DNS owner name');
    name = raw + '.' + zone;
  }
  if (!(name === zone || name.endsWith('.' + zone))) fail('DNS owner name is outside the zone');
  const relative = name === zone ? '' : name.slice(0, -(zone.length + 1));
  if (relative && relative.split('.').some(label => !/^_[a-z0-9](?:[a-z0-9-]{0,60}[a-z0-9])?$|^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) fail('invalid DNS owner label');
  return name + '.';
}
function publicIPv4(value) {
  if (isIP(value) !== 4) return false;
  const [a,b,c] = value.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
    (a === 192 && (b === 0 || (b === 2 && c === 0))) || (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113));
}
function escapeTxt(value) {
  const text = String(value);
  if (!text || Buffer.byteLength(text,'utf8') > 4096 || /[\r\n\0]/.test(text)) fail('invalid TXT value');
  const chunks = [];
  let current = '';
  for (const character of text) {
    if (Buffer.byteLength(current + character,'utf8') > 255) {
      chunks.push(current);
      current = '';
    }
    current += character;
  }
  if (current) chunks.push(current);
  return chunks.map(chunk => '"' + chunk.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(' ');
}
function publicIPv6(value) {
  if (isIP(value) !== 6) return false;
  try {
    const host = new URL('http://[' + value + ']/').hostname.slice(1,-1).toLowerCase();
    const first = Number.parseInt(host.split(':')[0] || '0',16);
    return first >= 0x2000 && first <= 0x3fff &&
      !host.startsWith('2001:db8:') && !host.startsWith('2002:') && !host.startsWith('2001:0:');
  } catch { return false; }
}
function renderRecord(record, zone) {
  if (!record || !TYPES.has(record.type)) fail('unsupported DNS record type');
  const owner = absoluteName(record.name, zone);
  const ttl = record.ttl ?? 300;
  if (!Number.isInteger(ttl) || ttl < 30 || ttl > 86400) fail('TTL must be 30..86400 seconds');
  const type = record.type;
  let value = '';
  if (type === 'A') {
    if (!publicIPv4(record.value)) fail('A record must contain a public IPv4 address');
    value = record.value;
  } else if (type === 'AAAA') {
    if (!publicIPv6(record.value)) fail('AAAA record must contain a public IPv6 address');
    value = record.value;
  } else if (type === 'CNAME' || type === 'NS') {
    const target = String(record.value || '').replace(/\.$/, '').toLowerCase();
    if (!fqdn(target)) fail(type + ' target must be a fully-qualified domain name');
    value = target + '.';
  } else if (type === 'MX') {
    if (!Number.isInteger(record.priority) || record.priority < 0 || record.priority > 65535) fail('MX priority must be 0..65535');
    const target = String(record.value || '').replace(/\.$/, '').toLowerCase();
    if (!fqdn(target)) fail('MX target must be a fully-qualified domain name');
    value = record.priority + ' ' + target + '.';
  } else if (type === 'TXT') {
    value = escapeTxt(record.value);
  } else if (type === 'CAA') {
    const flags = Number(record.flags ?? 0);
    const tag = String(record.tag || 'issue').toLowerCase();
    if (!Number.isInteger(flags) || flags < 0 || flags > 255 || !['issue','issuewild','iodef'].includes(tag)) fail('invalid CAA flags or tag');
    value = flags + ' ' + tag + ' ' + escapeTxt(record.value);
  } else if (type === 'SRV') {
    for (const field of ['priority','weight','port']) if (!Number.isInteger(record[field]) || record[field] < 0 || record[field] > 65535) fail('invalid SRV numeric field');
    const target = String(record.value || '').replace(/\.$/, '').toLowerCase();
    if (!fqdn(target)) fail('SRV target must be a fully-qualified domain name');
    value = record.priority + ' ' + record.weight + ' ' + record.port + ' ' + target + '.';
  }
  return owner + ' ' + ttl + ' IN ' + type + ' ' + value;
}

export function renderZone(input) {
  const zone = String(input?.zone || '').trim().toLowerCase().replace(/\.$/, '');
  if (!fqdn(zone)) fail('zone must be a fully-qualified domain name');
  if (!Number.isSafeInteger(input.serial) || input.serial < 1) fail('zone serial must be a positive safe integer');
  const ttl = input.ttl ?? 300;
  if (!Number.isInteger(ttl) || ttl < 30 || ttl > 86400) fail('zone TTL must be 30..86400 seconds');
  if (!Array.isArray(input.nameservers) || input.nameservers.length < 2) fail('at least two authoritative nameservers are required');
  const nameservers = input.nameservers.map(value => {
    const name = String(value || '').replace(/\.$/, '').toLowerCase();
    if (!fqdn(name)) fail('invalid authoritative nameserver');
    return name + '.';
  });
  if (new Set(nameservers).size !== nameservers.length) fail('authoritative nameservers must be unique');
  if (!Array.isArray(input.records)) fail('records must be an array');
  const lines = [
    '$ORIGIN ' + zone + '.',
    '$TTL ' + ttl,
    '@ IN SOA ' + nameservers[0] + ' hostmaster.' + zone + '. ' + input.serial + ' 3600 600 1209600 300',
    ...nameservers.map(name => '@ ' + ttl + ' IN NS ' + name),
    ...input.records.map(record => renderRecord(record, zone))
  ];
  return lines.join('\n') + '\n';
}
