const encoder = new TextEncoder();
const toBase64Url = bytes => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};
const fromBase64Url = value => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid base64url value.');
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
};

export async function hashPairingChallenge(challenge) {
  if (typeof challenge !== 'string' || challenge.length < 32 || challenge.length > 128) throw new Error('Invalid pairing challenge.');
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(challenge));
  return toBase64Url(new Uint8Array(digest));
}

export async function createPairingChallenge({ deviceId, organisationId, now = Date.now(), ttlMs = 5 * 60 * 1000 }) {
  if (!deviceId || !organisationId) throw new Error('Device and organisation are required.');
  if (!Number.isInteger(ttlMs) || ttlMs < 30_000 || ttlMs > 10 * 60 * 1000) throw new Error('Pairing lifetime must be between 30 seconds and 10 minutes.');
  const random = crypto.getRandomValues(new Uint8Array(32));
  const challenge = toBase64Url(random);
  return Object.freeze({
    deviceId, organisationId,
    challengeHash: await hashPairingChallenge(challenge),
    challenge,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMs).toISOString()
  });
}

/**
 * Verify proof of possession of a device-generated RSA private key.
 * The private key never leaves Android Keystore. The server receives only SPKI public key.
 */
export async function verifyPairingProof({ challenge, publicKeySpki, signature }) {
  if (typeof challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return false;
  const challengeBytes = encoder.encode(challenge);
  const publicKeyBytes = fromBase64Url(publicKeySpki);
  const signatureBytes = fromBase64Url(signature);
  if (publicKeyBytes.length < 384 || publicKeyBytes.length > 2048) return false;
  if (signatureBytes.length < 384 || signatureBytes.length > 1024) return false;
  try {
    const publicKey = await crypto.subtle.importKey(
      'spki', publicKeyBytes,
      { name: 'RSA-PSS', hash: 'SHA-256' }, false, ['verify']
    );
    const bits = publicKey.algorithm?.modulusLength;
    if (!Number.isInteger(bits) || bits < 3072 || bits > 4096) return false;
    return await crypto.subtle.verify(
      { name: 'RSA-PSS', saltLength: 32 }, publicKey, signatureBytes, challengeBytes
    );
  } catch {
    return false;
  }
}

export function isPairingChallengeLive(record, now = Date.now()) {
  if (!record?.expiresAt || record.consumedAt) return false;
  const expiry = Date.parse(record.expiresAt);
  return Number.isFinite(expiry) && expiry > now;
}
