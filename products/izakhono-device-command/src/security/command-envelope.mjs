import { createSign, createVerify, createHash, randomUUID, constants } from 'node:crypto';
import { ACTIONS } from '../core.mjs';

const ID = /^[A-Za-z0-9_-]{8,128}$/;
const KEY_ID = /^[A-Za-z0-9._-]{1,80}$/;
const hash = value => createHash('sha256').update(value).digest('base64url');
const stableJson = value => {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
  return JSON.stringify(value);
};
const canonical = value => '{' +
  '"version":' + JSON.stringify(value.version) + ',' +
  '"commandId":' + JSON.stringify(value.commandId) + ',' +
  '"organisationId":' + JSON.stringify(value.organisationId) + ',' +
  '"deviceId":' + JSON.stringify(value.deviceId) + ',' +
  '"proposalId":' + JSON.stringify(value.proposalId) + ',' +
  '"actionType":' + JSON.stringify(value.actionType) + ',' +
  '"payload":' + stableJson(value.payload) + ',' +
  '"issuedAt":' + JSON.stringify(value.issuedAt) + ',' +
  '"expiresAt":' + JSON.stringify(value.expiresAt) + ',' +
  '"nonce":' + JSON.stringify(value.nonce) + ',' +
  '"keyId":' + JSON.stringify(value.keyId) + '}';

/**
 * FORTRESS signs a minimal, short-lived command envelope. The private key is
 * injected from the runtime secret/key manager and is never stored in source.
 * Only approved proposals (or explicitly queued read-only proposals) qualify.
 */
export function createSignedCommandEnvelope({
  proposal, organisationId, device, signingKey, keyId,
  now = Date.now(), ttlMs = 120_000
}) {
  if (!signingKey || !keyId || !KEY_ID.test(keyId)) throw new TypeError('A FORTRESS signing key and valid key ID are required.');
  if (!proposal || !device || !ID.test(String(proposal.id)) ||
      !ID.test(String(proposal.deviceId)) || proposal.deviceId !== device.id ||
      !ID.test(String(device.id)) || typeof organisationId !== 'string' || !organisationId) {
    throw new Error('A valid organisation, proposal and matching device are required.');
  }
  if (device.organisationId && device.organisationId !== organisationId) throw new Error('Device tenant mismatch.');
  if (device.status !== 'active') throw new Error('Only active devices may receive commands.');
  if (!Object.hasOwn(ACTIONS, proposal.actionType)) throw new Error('Action is not in the approved catalogue.');
  if (proposal.state !== 'dispatched') throw new Error('Only dispatched proposals may be signed for delivery.');
  if (proposal.approvalRequired && (!proposal.approvedBy || !proposal.approvedAt)) throw new Error('Owner approval evidence is required.');
  if (!Number.isSafeInteger(now) || !Number.isInteger(ttlMs) || ttlMs < 10_000 || ttlMs > 300_000) {
    throw new Error('Invalid command lifetime.');
  }

  const issuedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + ttlMs).toISOString();
  const body = {
    version: 1,
    commandId: randomUUID().replaceAll('-', '_'),
    organisationId,
    deviceId: device.id,
    proposalId: proposal.id,
    actionType: proposal.actionType,
    payload: structuredClone(proposal.payload || {}),
    issuedAt,
    expiresAt,
    nonce: randomUUID().replaceAll('-', '_'),
    keyId
  };
  const signer = createSign('sha256');
  signer.update(canonical(body));
  signer.end();
  const signature = signer.sign({
    key: signingKey,
    padding: constants.RSA_PKCS1_PSS_PADDING,
    saltLength: 32
  }, 'base64url');
  return Object.freeze({ ...body, payloadHash: hash(stableJson(body.payload)), signature });
}

/** Verify signature, tenant/device binding, expiry and action allowlist on receipt. */
export function verifySignedCommandEnvelope(envelope, {
  verificationKey, expectedOrganisationId, expectedDeviceId, now = Date.now()
}) {
  if (!envelope || !verificationKey || envelope.version !== 1 || !KEY_ID.test(envelope.keyId || '') ||
      !ID.test(envelope.commandId || '') || !ID.test(envelope.deviceId || '') ||
      !ID.test(envelope.proposalId || '') || !ID.test(envelope.nonce || '') ||
      typeof envelope.signature !== 'string' || typeof envelope.organisationId !== 'string' || !envelope.organisationId) return false;
  if (envelope.organisationId !== expectedOrganisationId || envelope.deviceId !== expectedDeviceId) return false;
  if (!Object.hasOwn(ACTIONS, envelope.actionType) || !envelope.payload || typeof envelope.payload !== 'object' || Array.isArray(envelope.payload)) return false;
  const issued = Date.parse(envelope.issuedAt);
  const expires = Date.parse(envelope.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expires) || issued > now + 30_000 ||
      expires <= now || expires <= issued || expires - issued > 300_000) return false;
  if (hash(stableJson(envelope.payload)) !== envelope.payloadHash) return false;
  try {
    const verifier = createVerify('sha256');
    verifier.update(canonical(envelope));
    verifier.end();
    return verifier.verify({
      key: verificationKey,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: 32
    }, envelope.signature, 'base64url');
  } catch {
    return false;
  }
}
