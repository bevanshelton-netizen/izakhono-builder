import { createHash, createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';

export type FortressSigningPurpose = 'izakhono-edge-dns-zone' | 'izakhono-edge-config';

export interface SignedEnvelope {
  algorithm: 'Ed25519';
  digest: string;
  signature: string;
}

export interface FortressSignedPayload {
  envelope: SignedEnvelope;
  signingKeyId: string;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const record = value as Record<string, unknown>;
  return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(record[key])).join(',') + '}';
}

function payloadDigest(payload: unknown): string {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('signing_payload_must_be_an_object');
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

export interface Ed25519SigningService {
  readonly keyId: string;
  signPayload(input: { payload: unknown; purpose: FortressSigningPurpose }): FortressSignedPayload;
  resolvePublicKey(input: { tenantId: string; keyId: string; purpose: FortressSigningPurpose }): KeyObject;
  exportPublicKeyPem(input: { keyId: string; purpose: FortressSigningPurpose }): string;
  verifyPayload(input: { payload: unknown; envelope: SignedEnvelope; purpose: FortressSigningPurpose }): { valid: boolean; reason: string | null };
}

/**
 * FORTRESS process-local Ed25519 signer.
 * The private key is supplied only by the FORTRESS secret-injection layer and
 * is never returned by this service. This is software key custody, not an HSM.
 */
export function createEd25519SigningService(input: {
  keyId: string;
  privateKeyPem: string;
  publicKeyPem: string;
  allowedPurposes?: FortressSigningPurpose[];
}): Ed25519SigningService {
  if (typeof input.keyId !== 'string' || !/^[A-Za-z0-9_-]{3,128}$/.test(input.keyId)) throw new Error('invalid_signing_key_id');
  if (typeof input.privateKeyPem !== 'string' || !input.privateKeyPem.includes('PRIVATE KEY')) throw new Error('private_key_not_configured');
  if (typeof input.publicKeyPem !== 'string' || !input.publicKeyPem.includes('PUBLIC KEY')) throw new Error('public_key_not_configured');
  const privateKey = createPrivateKey(input.privateKeyPem);
  const publicKey = createPublicKey(input.publicKeyPem);
  if (privateKey.asymmetricKeyType !== 'ed25519' || publicKey.asymmetricKeyType !== 'ed25519') throw new Error('ed25519_keys_required');
  const derivedPublic = createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  const configuredPublic = publicKey.export({ type: 'spki', format: 'der' });
  if (!derivedPublic.equals(configuredPublic)) throw new Error('signing_key_pair_mismatch');
  const allowed = new Set(input.allowedPurposes ?? ['izakhono-edge-dns-zone']);
  if (allowed.size === 0) throw new Error('signing_purpose_required');

  function requirePurpose(purpose: FortressSigningPurpose) {
    if (!allowed.has(purpose)) throw new Error('signing_purpose_not_allowed');
  }

  return Object.freeze({
    keyId: input.keyId,
    signPayload({ payload, purpose }) {
      requirePurpose(purpose);
      const digest = payloadDigest(payload);
      const signature = sign(null, Buffer.from(digest, 'hex'), privateKey).toString('base64url');
      return { signingKeyId: input.keyId, envelope: { algorithm: 'Ed25519' as const, digest, signature } };
    },
    resolvePublicKey({ tenantId, keyId, purpose }) {
      if (!tenantId || keyId !== input.keyId) throw new Error('signing_key_not_available');
      requirePurpose(purpose);
      return publicKey;
    },
    exportPublicKeyPem({ keyId, purpose }) {
      if (keyId !== input.keyId) throw new Error('signing_key_not_available');
      requirePurpose(purpose);
      return publicKey.export({ type: 'spki', format: 'pem' }).toString();
    },
    verifyPayload({ payload, envelope, purpose }) {
      try {
        requirePurpose(purpose);
        if (!envelope || envelope.algorithm !== 'Ed25519' || typeof envelope.digest !== 'string' || typeof envelope.signature !== 'string') {
          return { valid: false, reason: 'invalid_signature_envelope' };
        }
        const digest = payloadDigest(payload);
        if (digest !== envelope.digest) return { valid: false, reason: 'payload_digest_mismatch' };
        const valid = verify(null, Buffer.from(digest, 'hex'), publicKey, Buffer.from(envelope.signature, 'base64url'));
        return { valid, reason: valid ? null : 'signature_verification_failed' };
      } catch (error) {
        return { valid: false, reason: error instanceof Error ? error.message : 'verification_failed' };
      }
    }
  });
}

export function loadEd25519SigningService(env: Record<string, string | undefined> = process.env): Ed25519SigningService {
  const privateKeyPem = env.FORTRESS_EDGE_DNS_SIGNING_PRIVATE_KEY_B64
    ? Buffer.from(env.FORTRESS_EDGE_DNS_SIGNING_PRIVATE_KEY_B64, 'base64').toString('utf8') : '';
  const publicKeyPem = env.FORTRESS_EDGE_DNS_SIGNING_PUBLIC_KEY_B64
    ? Buffer.from(env.FORTRESS_EDGE_DNS_SIGNING_PUBLIC_KEY_B64, 'base64').toString('utf8') : '';
  const keyId = env.FORTRESS_EDGE_DNS_SIGNING_KEY_ID || '';
  return createEd25519SigningService({
    keyId, privateKeyPem, publicKeyPem,
    allowedPurposes: ['izakhono-edge-dns-zone', 'izakhono-edge-config']
  });
}

export function createEdgeDnsZoneSignerAdapter(service: Ed25519SigningService) {
  return Object.freeze({
    signBundle: ({ zone, purpose = 'izakhono-edge-dns-zone' }: { zone: unknown; purpose?: FortressSigningPurpose }) =>
      service.signPayload({ payload: zone, purpose }),
    resolvePublicKey: ({ tenantId, keyId, purpose = 'izakhono-edge-dns-zone' }: { tenantId: string; keyId: string; purpose?: FortressSigningPurpose }) =>
      service.resolvePublicKey({ tenantId, keyId, purpose })
  });
}
