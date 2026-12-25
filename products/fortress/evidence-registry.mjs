import { createHash } from 'node:crypto';

const CHANNELS = new Set(['https', 'dns', 'content', 'mail']);
const REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/;

function requiredString(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${field} is required`);
  return value.trim();
}

function normaliseDomain(value) {
  const domain = requiredString(value, 'domain').toLowerCase();
  if (domain.length > 253 || !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))+$/.test(domain)) {
    throw new TypeError('domain must be a valid fully-qualified DNS name');
  }
  return domain;
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/**
 * FORTRESS authoritative acceptance-evidence registry.
 *
 * Persistence and cryptographic trust are deliberately injected: callers must
 * supply a transactional, immutable repository and a verifier backed by the
 * institution's trusted issuer keys. This module does not treat client
 * booleans or self-asserted status fields as proof.
 */
export function createEvidenceRegistry({ repository, verifier, proofSigner, proofIssuer = 'fortress-evidence-registry', clock = () => new Date() } = {}) {
  if (!repository || typeof repository.transaction !== 'function'
    || typeof repository.getEvidenceByRef !== 'function') {
    throw new TypeError('A transactional FORTRESS evidence repository is required');
  }
  if (typeof verifier?.verifyAttestation !== 'function') {
    throw new TypeError('A trusted attestation signature verifier is required');
  }
  if (typeof proofSigner?.sign !== 'function') {
    throw new TypeError('A managed FORTRESS proof-signing adapter is required');
  }

  async function recordEvidence({ actor, attestation } = {}) {
    const actorId = requiredString(actor?.id, 'authenticated actor id');
    const tenantId = requiredString(actor?.tenantId, 'authenticated tenant id');
    if (!Array.isArray(actor?.scopes) || !actor.scopes.includes('fortress:evidence:write')) {
      throw new Error('FORTRESS evidence write scope required');
    }
    const evidenceRef = requiredString(attestation?.evidenceRef, 'evidenceRef');
    if (!REF_PATTERN.test(evidenceRef)) throw new TypeError('evidenceRef format is invalid');
    const provisioningId = requiredString(attestation?.provisioningId, 'provisioningId');
    const domain = normaliseDomain(attestation?.domain);
    const channel = requiredString(attestation?.channel, 'channel');
    if (!CHANNELS.has(channel)) throw new TypeError('unsupported acceptance channel');
    const verifiedAt = requiredString(attestation?.verifiedAt, 'verifiedAt');
    if (!Number.isFinite(Date.parse(verifiedAt)) || new Date(verifiedAt).toISOString() !== verifiedAt) {
      throw new TypeError('verifiedAt must be a canonical ISO timestamp');
    }
    const issuer = requiredString(attestation?.issuer, 'issuer');
    const signature = requiredString(attestation?.signature, 'signature');
    const payload = {
      tenantId, evidenceRef, provisioningId, domain, channel, verifiedAt, issuer,
      evidenceDigest: requiredString(attestation?.evidenceDigest, 'evidenceDigest')
    };
    if (!/^[a-f0-9]{64}$/i.test(payload.evidenceDigest)) throw new TypeError('evidenceDigest must be a SHA-256 hex digest');

    const signatureValid = await verifier.verifyAttestation({ payload, signature, issuer });
    if (signatureValid !== true) throw new Error('FORTRESS attestation signature is invalid or issuer is untrusted');

    const record = Object.freeze({
      ...payload,
      status: 'verified',
      signature,
      recordedBy: actorId,
      recordedAt: clock().toISOString(),
      recordDigest: digest(payload)
    });

    await repository.transaction(tenantId, async tx => {
      await tx.insertEvidenceImmutable(record);
      await tx.appendAuditImmutable({
        tenantId,
        event: 'ACCEPTANCE_EVIDENCE_RECORDED',
        actorId,
        evidenceRef,
        provisioningId,
        domain,
        channel,
        recordDigest: record.recordDigest,
        occurredAt: record.recordedAt
      });
    });
    return { evidenceRef, status: 'verified', recordDigest: record.recordDigest };
  }

  async function resolveEvidence({ tenantId, evidenceRef, channel, provisioningId, domain } = {}) {
    const expectedTenantId = requiredString(tenantId, 'tenantId');
    const ref = requiredString(evidenceRef, 'evidenceRef');
    const expectedChannel = requiredString(channel, 'channel');
    if (!CHANNELS.has(expectedChannel)) throw new TypeError('unsupported acceptance channel');
    const expectedProvisioningId = requiredString(provisioningId, 'provisioningId');
    const expectedDomain = normaliseDomain(domain);
    const record = await repository.getEvidenceByRef(expectedTenantId, ref);
    if (!record || record.status !== 'verified') throw new Error('authoritative evidence record not found or not verified');
    if (record.tenantId !== expectedTenantId || record.evidenceRef !== ref || record.channel !== expectedChannel
      || record.provisioningId !== expectedProvisioningId || record.domain !== expectedDomain) {
      throw new Error('authoritative evidence scope mismatch');
    }
    const { recordDigest, status, recordedBy, recordedAt, ...payload } = record;
    if (digest({
      tenantId: payload.tenantId,
      evidenceRef: payload.evidenceRef,
      provisioningId: payload.provisioningId,
      domain: payload.domain,
      channel: payload.channel,
      verifiedAt: payload.verifiedAt,
      issuer: payload.issuer,
      evidenceDigest: payload.evidenceDigest
    }) !== recordDigest) throw new Error('stored evidence integrity check failed');
    const signatureValid = await verifier.verifyAttestation({
      payload: {
        tenantId: payload.tenantId,
        evidenceRef: payload.evidenceRef,
        provisioningId: payload.provisioningId,
        domain: payload.domain,
        channel: payload.channel,
        verifiedAt: payload.verifiedAt,
        issuer: payload.issuer,
        evidenceDigest: payload.evidenceDigest
      },
      signature: payload.signature,
      issuer: payload.issuer
    });
    if (signatureValid !== true) throw new Error('stored evidence signature verification failed');
    return Object.freeze({
      status: 'verified',
      tenantId: expectedTenantId,
      evidenceRef: ref,
      channel: expectedChannel,
      provisioningId: expectedProvisioningId,
      domain: expectedDomain,
      verifiedAt: payload.verifiedAt,
      recordDigest
    });
  }

  async function createAcceptanceProof({ tenantId, provisioningId, domain, evidenceRefs, ttlMs = 300000 } = {}) {
    const expectedTenantId = requiredString(tenantId, 'tenantId');
    const id = requiredString(provisioningId, 'provisioningId');
    const fqdn = normaliseDomain(domain);
    if (!Number.isInteger(ttlMs) || ttlMs < 1000 || ttlMs > 900000) {
      throw new TypeError('ttlMs must be between 1 second and 15 minutes');
    }
    if (!evidenceRefs || typeof evidenceRefs !== 'object') throw new TypeError('evidenceRefs are required');
    const evidence = {};
    for (const channel of CHANNELS) {
      const evidenceRef = requiredString(evidenceRefs[channel], `${channel} evidenceRef`);
      evidence[channel] = await resolveEvidence({
        tenantId: expectedTenantId, evidenceRef, channel, provisioningId: id, domain: fqdn
      });
    }
    const issuedAt = clock().toISOString();
    const expiresAt = new Date(clock().getTime() + ttlMs).toISOString();
    const payload = {
      version: 1,
      issuer: proofIssuer,
      tenantId: expectedTenantId,
      provisioningId: id,
      domain: fqdn,
      issuedAt,
      expiresAt,
      evidence: Object.fromEntries([...CHANNELS].map(channel => [
        channel,
        { evidenceRef: evidence[channel].evidenceRef, verifiedAt: evidence[channel].verifiedAt }
      ]))
    };
    const signature = await proofSigner.sign(Buffer.from(JSON.stringify(payload)));
    if (typeof signature !== 'string' || !signature.trim()) {
      throw new Error('FORTRESS proof signer returned no signature');
    }
    return Object.freeze({ payload: Object.freeze(payload), signature });
  }

  return Object.freeze({ recordEvidence, resolveEvidence, createAcceptanceProof });
}
