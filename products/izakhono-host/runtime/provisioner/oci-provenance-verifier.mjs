import { createPublicKey, verify as verifySignature } from 'node:crypto';

const DIGEST = /^sha256:[a-f0-9]{64}$/;
const KEY_ID = /^[A-Za-z0-9._-]{1,80}$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/**
 * Builds a deterministic Ed25519 verifier for signed workload provenance.
 * Trusted keys and accepted issuers are server-side configuration, never request data.
 * Signed payload bytes are verified exactly as received; no JSON re-serialization occurs.
 */
export function createEd25519ProvenanceVerifier(config) {
  if (!config || typeof config !== 'object') throw new TypeError('PROVENANCE_CONFIG_REQUIRED');
  const keys = new Map(Object.entries(config.trustedKeys || {}));
  const issuers = new Set(config.allowedIssuers || []);
  const maxAgeSeconds = config.maxAgeSeconds;
  const clock = config.now || (() => Date.now());
  if (!keys.size || !issuers.size) throw new Error('PROVENANCE_TRUST_ANCHORS_REQUIRED');
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 1 || maxAgeSeconds > 86400) throw new Error('PROVENANCE_MAX_AGE_INVALID');
  if (typeof clock !== 'function') throw new Error('PROVENANCE_CLOCK_INVALID');

  const publicKeys = new Map();
  for (const [keyId, pem] of keys) {
    if (!KEY_ID.test(keyId) || typeof pem !== 'string' || !pem.startsWith('-----BEGIN PUBLIC KEY-----')) throw new Error('PROVENANCE_TRUSTED_KEY_INVALID');
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('PROVENANCE_KEY_MUST_BE_ED25519');
    publicKeys.set(keyId, key);
  }

  return async function verifyProvenance({ digest, workloadClass, provenance }) {
    try {
      if (!DIGEST.test(digest) || typeof workloadClass !== 'string' || !workloadClass) return false;
      if (!provenance || typeof provenance !== 'object' || Array.isArray(provenance)) return false;
      const { keyId, payload, signature } = provenance;
      if (typeof keyId !== 'string' || !publicKeys.has(keyId)) return false;
      if (typeof payload !== 'string' || !BASE64URL.test(payload)) return false;
      if (typeof signature !== 'string' || !BASE64URL.test(signature)) return false;
      const payloadBytes = Buffer.from(payload, 'base64url');
      const signatureBytes = Buffer.from(signature, 'base64url');
      if (payloadBytes.length === 0 || signatureBytes.length !== 64 ||
          payloadBytes.toString('base64url') !== payload ||
          signatureBytes.toString('base64url') !== signature) return false;
      if (!verifySignature(null, payloadBytes, publicKeys.get(keyId), signatureBytes)) return false;
      const statement = JSON.parse(payloadBytes.toString('utf8'));
      if (!statement || statement.subjectDigest !== digest || statement.workloadClass !== workloadClass) return false;
      if (typeof statement.issuer !== 'string' || !issuers.has(statement.issuer)) return false;
      if (!Number.isSafeInteger(statement.issuedAt) || !Number.isSafeInteger(statement.expiresAt)) return false;
      const nowSeconds = Math.floor(clock() / 1000);
      if (statement.issuedAt > nowSeconds + 60 || statement.expiresAt <= nowSeconds) return false;
      if (nowSeconds - statement.issuedAt > maxAgeSeconds || statement.expiresAt - statement.issuedAt > maxAgeSeconds) return false;
      return true;
    } catch {
      return false;
    }
  };
}
