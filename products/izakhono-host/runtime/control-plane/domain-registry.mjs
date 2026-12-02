import crypto from 'node:crypto';

const RESERVED = new Set([
  'www','mail','smtp','imap','pop','ftp','api','admin','administrator',
  'root','registry','registrar','iana','icann','iin​​na','ns1','ns2',
  'dns','status','support','help','security','abuse','postmaster'
]);
const STATUSES = new Set(['pending_verification','active','suspended','expired','transferred']);
const TRANSITIONS = {
  pending_verification: new Set(['active','suspended','expired']),
  active: new Set(['suspended','expired','transferred']),
  suspended: new Set(['active','expired','transferred']),
  expired: new Set(['pending_verification','transferred']),
  transferred: new Set()
};

function fail(message) { throw new Error(message); }

export function normalizeIzDomain(input) {
  if (typeof input !== 'string') fail('Domain must be a string');
  const domain = input.trim().toLowerCase().replace(/\\.$/, '');
  if (domain.length > 253 || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.iz$/.test(domain)) {
    fail('A registry name must be one valid label directly beneath .iz');
  }
  const label = domain.slice(0, -3);
  if (RESERVED.has(label) || label.startsWith('xn--')) fail('This .iz name is reserved or unavailable');
  return domain;
}

export function createRegistryEntry(input, now = new Date()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Registration input must be an object');
  const domain = normalizeIzDomain(input.domain);
  const registrantId = String(input.registrantId || '').trim();
  if (!registrantId || registrantId.length > 128) fail('A valid registrantId is required');
  const created = new Date(now);
  if (!Number.isFinite(created.getTime())) fail('Invalid creation time');
  const expires = new Date(created.getTime());
  expires.setUTCFullYear(expires.getUTCFullYear() + 1);
  const challenge = crypto.randomBytes(24).toString('hex');
  return {
    id: crypto.randomUUID(),
    domain,
    registrantId,
    status: 'pending_verification',
    createdAt: created.toISOString(),
    updatedAt: created.toISOString(),
    expiresAt: expires.toISOString(),
    verification: {
      method: 'DNS_TXT',
      recordName: `_iz-verification.${domain}`,
      expectedValue: challenge,
      verifiedAt: null
    },
    policyVersion: String(input.policyVersion || 'IINNA-DRAFT-1')
  };
}

export function verifyRegistryEntry(entry, evidence, now = new Date()) {
  if (!entry || entry.status !== 'pending_verification') fail('Only pending registrations can be verified');
  if (!evidence || evidence.method !== 'DNS_TXT' || evidence.value !== entry.verification?.expectedValue) {
    fail('Domain ownership verification evidence does not match');
  }
  const observed = Date.parse(evidence.observedAt || '');
  const current = new Date(now).getTime();
  if (!Number.isFinite(observed) || observed > current + 60_000 || current - observed > 24 * 60 * 60 * 1000) {
    fail('Verification evidence must be timestamped within the last 24 hours');
  }
  return {
    ...entry,
    status: 'active',
    updatedAt: new Date(now).toISOString(),
    verification: { ...entry.verification, verifiedAt: new Date(observed).toISOString() }
  };
}

export function transitionRegistryEntry(entry, nextStatus, now = new Date()) {
  if (!entry || !STATUSES.has(entry.status)) fail('Invalid registry entry');
  if (!TRANSITIONS[entry.status].has(nextStatus)) fail(`Invalid registry transition: ${entry.status} -> ${nextStatus}`);
  if (nextStatus === 'active' && entry.status !== 'suspended') {
    fail('Activation requires successful domain ownership verification');
  }
  return { ...entry, status: nextStatus, updatedAt: new Date(now).toISOString() };
}
