import {
  createHash, createPublicKey, verify,
  constants as cryptoConstants
} from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('base64url');
const decodeBase64Url = value => Buffer.from(value, 'base64url');

/**
 * Build the device authenticator injected as auth.authenticateDevice.
 *
 * Required store methods:
 * - findDeviceCredentialByHash(credentialHash): credential + device status,
 *   organisationId, deviceId, publicKey, expiresAt, revokedAt.
 * - consumeDeviceNonce({ organisationId, deviceId, nonce, expiresAt }): atomic
 *   insert-if-absent; false on replay.
 *
 * Signed canonical request:
 * METHOD\nPATH_AND_QUERY\nTIMESTAMP_MS\nNONCE\nSHA256_BASE64URL_BODY
 */
export function createDeviceAuthenticator({
  store,
  now = () => Date.now(),
  maxClockSkewMs = 60_000,
  nonceTtlMs = 120_000
}) {
  if (!store?.findDeviceCredentialByHash || !store?.consumeDeviceNonce) {
    throw new TypeError('Device credential lookup and atomic nonce storage are required.');
  }

  return async function authenticateDevice(request) {
    const authorization = request.headers.get('authorization') || '';
    const match = authorization.match(/^Bearer ([A-Za-z0-9_-]{32,256})$/);
    const deviceId = request.headers.get('x-device-id') || '';
    const timestampText = request.headers.get('x-device-timestamp') || '';
    const nonce = request.headers.get('x-device-nonce') || '';
    const signatureText = request.headers.get('x-device-signature') || '';

    if (!match || !/^[A-Za-z0-9_-]{8,128}$/.test(deviceId) ||
        !/^\d{13}$/.test(timestampText) ||
        !/^[A-Za-z0-9_-]{16,128}$/.test(nonce) ||
        !/^[A-Za-z0-9_-]{80,1024}$/.test(signatureText)) {
      throw new Error('Invalid device authentication headers.');
    }

    const timestamp = Number(timestampText);
    const currentTime = now();
    if (!Number.isSafeInteger(timestamp) || Math.abs(currentTime - timestamp) > maxClockSkewMs) {
      throw new Error('Device request timestamp is outside the allowed window.');
    }

    const credentialHash = digest(match[1]);
    const credential = await store.findDeviceCredentialByHash(credentialHash);
    if (!credential || credential.deviceId !== deviceId ||
        credential.revokedAt || Date.parse(credential.expiresAt) <= currentTime ||
        credential.deviceStatus !== 'active') {
      throw new Error('Device credential is invalid, expired, revoked or inactive.');
    }

    const bodyBytes = Buffer.from(await request.clone().arrayBuffer());
    const bodyHash = digest(bodyBytes);
    const pathAndQuery = new URL(request.url).pathname + new URL(request.url).search;
    const canonical = [
      request.method.toUpperCase(), pathAndQuery, timestampText, nonce, bodyHash
    ].join('\n');

    let valid = false;
    try {
      const publicKey = createPublicKey({
        key: decodeBase64Url(credential.publicKey),
        format: 'der',
        type: 'spki'
      });
      valid = verify(
        'sha256',
        Buffer.from(canonical, 'utf8'),
        {
          key: publicKey,
          padding: cryptoConstants.RSA_PKCS1_PSS_PADDING,
          saltLength: 32
        },
        decodeBase64Url(signatureText)
      );
    } catch {
      valid = false;
    }
    if (!valid) throw new Error('Device request signature is invalid.');

    const consumed = await store.consumeDeviceNonce({
      organisationId: credential.organisationId,
      deviceId,
      nonce,
      expiresAt: new Date(currentTime + nonceTtlMs).toISOString()
    });
    if (!consumed) throw new Error('Device request nonce has already been used.');

    return { deviceId, organisationId: credential.organisationId };
  };
}

export { digest as hashDeviceCredential };
