import { createPublicKey, verify as verifySignature, type KeyObject } from "node:crypto";
import type { GuardianSignal, GuardianSignalVerifier } from "./assurance-service.js";

export interface GuardianPublicKeyProvider {
  /** Must return only an active, non-revoked public key authorized for this tenant. */
  getActivePublicKey(tenantId: string, keyId: string): Promise<string | Buffer | KeyObject>;
}
export function guardianSignalSigningPayload(input: {
  tenantId: string; cycleId: string; signal: GuardianSignal;
}): string {
  const {tenantId,cycleId,signal}=input;
  return JSON.stringify({
    schema:"izakhono.fortress.guardian-signal/v1",
    tenantId,cycleId,keyId:signal.keyId ?? "",
    id:signal.id,summary:signal.summary,
    affectedLayerIds:signal.affectedLayerIds,
    digest:signal.digest,now:signal.now ?? null,
  });
}

/** Ed25519 verifier with tenant-scoped active-key lookup supplied by FORTRESS key custody. */
export function createEd25519GuardianSignalVerifier(provider: GuardianPublicKeyProvider): GuardianSignalVerifier {
  if (!provider || typeof provider.getActivePublicKey !== "function") {
    throw new TypeError("Trusted FORTRESS GUARDIAN public-key provider is required.");
  }
  return async ({tenantId,cycleId,signal}) => {
    if (!tenantId.trim() || !cycleId.trim() || !signal.keyId?.trim() ||
        !/^[A-Za-z0-9_-]{86}$/.test(signal.signature)) return false;
    const signature=Buffer.from(signal.signature,"base64url");
    if(signature.length!==64) return false;
    try {
      const supplied=await provider.getActivePublicKey(tenantId,signal.keyId);
      const publicKey=createPublicKey(supplied);
      if(publicKey.asymmetricKeyType!=="ed25519") return false;
      return verifySignature(null,Buffer.from(guardianSignalSigningPayload({tenantId,cycleId,signal})),publicKey,signature);
    } catch { return false; }
  };
}
