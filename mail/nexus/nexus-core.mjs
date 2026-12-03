import crypto from 'node:crypto';

const ADDRESS_RE = /^[a-z0-9][a-z0-9._+-]*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

export function normalizeAddress(value) {
  if (typeof value !== 'string') throw new TypeError('Address must be a string');
  const address = value.trim().toLowerCase();
  if (!ADDRESS_RE.test(address)) throw new Error('Invalid email address');
  return address;
}

export function validateIdentityManifest(manifest) {
  const errors = [];
  if (manifest?.schema !== 'izakhono.nexus-mail.identities/v1') errors.push('Unsupported identity manifest schema');
  if (manifest?.logical_node_id !== 'NODE01' || manifest?.identity_type !== 'software-runtime') {
    errors.push('NODE01 must remain the software-runtime identity');
  }
  if (!Array.isArray(manifest?.domains)) errors.push('domains must be an array');
  const seen = new Set();
  for (const domain of manifest?.domains ?? []) {
    if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain.domain ?? '')) {
      errors.push('Invalid domain: ' + domain.domain);
    }
    for (const identity of domain.identities ?? []) {
      try {
        const address = normalizeAddress(identity.localPart + '@' + domain.domain);
        if (seen.has(address)) errors.push('Duplicate identity: ' + address);
        seen.add(address);
      } catch (error) {
        errors.push(error.message);
      }
    }
  }
  return { ok: errors.length === 0, errors, identityCount: seen.size };
}

export function classifyRoute({ sender, recipient, internalDomains = [] }) {
  const from = normalizeAddress(sender);
  const to = normalizeAddress(recipient);
  const internal = new Set(internalDomains.map(d => d.toLowerCase()));
  const recipientDomain = to.split('@')[1];
  const senderDomain = from.split('@')[1];
  if (internal.has(recipientDomain) && internal.has(senderDomain)) {
    return { route: 'nexus-internal', transport: 'node01-fabric', endToEndEncryptionRequired: true };
  }
  return {
    route: 'external-email-adapter',
    transport: 'adapter-required',
    endToEndEncryption: 'not-guaranteed',
    transportTlsRequired: true
  };
}

export function createEnvelope({ messageId, sender, recipients, createdAt, ciphertext, cryptoProfile }) {
  if (!messageId || typeof messageId !== 'string') throw new Error('messageId is required');
  const from = normalizeAddress(sender);
  if (!Array.isArray(recipients) || recipients.length === 0) throw new Error('At least one recipient is required');
  const to = [...new Set(recipients.map(normalizeAddress))];
  if (!createdAt || !Number.isFinite(Date.parse(createdAt))) throw new Error('createdAt must be an ISO-compatible timestamp');
  if (typeof ciphertext !== 'string' || ciphertext.length === 0) throw new Error('Opaque ciphertext is required; plaintext is not accepted by this envelope API');
  if (!cryptoProfile || typeof cryptoProfile !== 'string') throw new Error('cryptoProfile is required');
  return Object.freeze({
    schema: 'izakhono.nexus-mail.envelope/v1',
    messageId,
    sender: from,
    recipients: to,
    createdAt: new Date(createdAt).toISOString(),
    payload: { encoding: 'opaque-ciphertext', data: ciphertext },
    cryptoProfile
  });
}

export function idempotencyKey(envelope) {
  const canonical = JSON.stringify({
    schema: envelope.schema,
    messageId: envelope.messageId,
    sender: envelope.sender,
    recipients: [...envelope.recipients].sort(),
    createdAt: envelope.createdAt,
    payload: envelope.payload,
    cryptoProfile: envelope.cryptoProfile
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function dispatchPlan({ sender, recipient, internalDomains, externalAdapterConfigured = false }) {
  const route = classifyRoute({ sender, recipient, internalDomains });
  if (route.route === 'nexus-internal') return { status: 'route-ready-for-node01-integration', ...route };
  if (!externalAdapterConfigured) {
    return { status: 'blocked', reason: 'external-email-adapter-not-configured', ...route };
  }
  return { status: 'adapter-required-for-acceptance-test', ...route };
}
