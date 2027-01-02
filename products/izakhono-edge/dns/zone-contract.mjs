import { createHash, sign, verify } from 'node:crypto';
import { canonicalJson } from '../src/config-contract.mjs';
import { renderZone } from './zone-renderer.mjs';

const ID = /^[a-z0-9][a-z0-9_-]{2,63}$/;
export function validateZoneBundle(zone) {
  const errors = [];
  if (!zone || typeof zone !== 'object' || Array.isArray(zone)) return { valid:false, errors:['zone bundle must be an object'] };
  if (zone.schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (typeof zone.tenantId !== 'string' || !ID.test(zone.tenantId)) errors.push('tenantId is invalid');
  if (!Number.isSafeInteger(zone.revision) || zone.revision < 1) errors.push('revision must be a positive safe integer');
  if (!Number.isSafeInteger(zone.serial) || zone.serial < 1 || zone.serial > 0xffffffff) errors.push('serial must be a positive 32-bit SOA serial');
  if (typeof zone.createdAt !== 'string' || Number.isNaN(Date.parse(zone.createdAt))) errors.push('createdAt must be a valid timestamp');
  if (typeof zone.ownershipVerifiedAt !== 'string' || Number.isNaN(Date.parse(zone.ownershipVerifiedAt))) errors.push('ownershipVerifiedAt must be a verified timestamp');
  if (typeof zone.ownershipProofId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(zone.ownershipProofId)) errors.push('ownershipProofId must identify a verified ownership challenge');
  if (typeof zone.zone !== 'string' || zone.zone !== zone.zone.toLowerCase() || zone.zone.endsWith('.')) errors.push('zone must be a canonical lowercase domain');
  try { renderZone(zone); } catch (error) { errors.push(error instanceof Error ? error.message : 'zone rendering validation failed'); }
  return { valid: errors.length === 0, errors };
}
export function zoneDigest(zone) {
  const validation = validateZoneBundle(zone);
  if (!validation.valid) throw new Error('invalid zone bundle: ' + validation.errors.join('; '));
  return createHash('sha256').update(canonicalJson(zone)).digest('hex');
}
export function signZoneBundle(zone, privateKey) {
  const digest = zoneDigest(zone);
  return { algorithm:'Ed25519', digest, signature:sign(null,Buffer.from(digest,'hex'),privateKey).toString('base64url') };
}
export function verifyZoneBundle(zone, envelope, publicKey) {
  try {
    if (!envelope || envelope.algorithm !== 'Ed25519' || typeof envelope.digest !== 'string' || typeof envelope.signature !== 'string') return {valid:false,reason:'signature envelope is invalid'};
    const digest = zoneDigest(zone);
    if (digest !== envelope.digest) return {valid:false,reason:'zone digest mismatch'};
    const valid = verify(null,Buffer.from(digest,'hex'),publicKey,Buffer.from(envelope.signature,'base64url'));
    return {valid,reason:valid?null:'signature verification failed'};
  } catch(error) { return {valid:false,reason:error instanceof Error?error.message:'verification failed'}; }
}
