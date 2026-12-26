import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";

const PURPOSE = "portfolio-release-evidence";
const DIGEST = /^[a-f0-9]{64}$/;
const REQUIRED = ["getActiveKey", "sign", "getPublicKey", "rotate", "revoke"];

function assertScope(scope) {
  if (!scope || typeof scope.tenantId !== "string" || !scope.tenantId.trim() ||
      typeof scope.platformId !== "string" || !scope.platformId.trim()) {
    throw new TypeError("tenantId and platformId are required");
  }
  return Object.freeze({
    tenantId: scope.tenantId,
    platformId: scope.platformId,
    purpose: PURPOSE,
  });
}

function assertKey(key, scope) {
  if (!key || typeof key.keyId !== "string" || !key.keyId ||
      key.algorithm !== "Ed25519" || key.purpose !== PURPOSE ||
      key.tenantId !== scope.tenantId || key.platformId !== scope.platformId ||
      key.status !== "active") {
    throw new Error("FORTRESS_SIGNING_KEY_SCOPE_OR_STATUS_INVALID");
  }
  return key;
}

function assertAudit(auditSink) {
  if (!auditSink || typeof auditSink.record !== "function") {
    throw new TypeError("durable auditSink.record is required");
  }
}

export function createFortressSigningKeyAdapter({ provider, auditSink, ownerAuthority }) {
  if (!provider || REQUIRED.some((method) => typeof provider[method] !== "function")) {
    throw new TypeError("signing provider must implement active-key, sign, public-key, rotate and revoke operations");
  }
  assertAudit(auditSink);
  if (!ownerAuthority || typeof ownerAuthority.verify !== "function") throw new TypeError("trusted ownerAuthority.verify is required for key lifecycle operations");
  async function assertOwner(scope, principalId, action, reason) {
    if (typeof principalId !== "string" || !principalId.trim()) throw new TypeError("authenticated owner principal is required");
    const identity = await ownerAuthority.verify({ scope, principalId, action, reason });
    if (!identity || identity.authenticated !== true || identity.active !== true || identity.role !== "OWNER" || identity.tenantId !== scope.tenantId || identity.platformId !== scope.platformId || identity.principalId !== principalId) throw new Error("FORTRESS_OWNER_AUTHORITY_REQUIRED");
  }

  async function record(event) {
    // The caller receives no successful result unless the durable audit write succeeds.
    await auditSink.record(Object.freeze({ service: "FORTRESS", ...event }));
  }

  return Object.freeze({
    async signReleaseDigest({ tenantId, platformId, releaseDigest, actor }) {
      const scope = assertScope({ tenantId, platformId });
      if (typeof releaseDigest !== "string" || !DIGEST.test(releaseDigest)) {
        throw new TypeError("releaseDigest must be a lowercase SHA-256 hex digest");
      }
      if (typeof actor !== "string" || !actor.trim()) throw new TypeError("authenticated actor is required");
      await assertOwner(scope, actor, "signing_key.sign", "sign immutable release evidence digest");
      const key = assertKey(await provider.getActiveKey(scope), scope);
      await record({ eventType: "signing_key.digest_sign_requested", tenantId, platformId, purpose: PURPOSE, keyId: key.keyId, releaseDigest, actor });
      const signingInput = Buffer.from(releaseDigest + ":" + key.keyId, "utf8");
      const signature = await provider.sign({ keyId: key.keyId, scope, message: signingInput });
      if (!Buffer.isBuffer(signature) || signature.length !== 64) {
        throw new Error("FORTRESS_ED25519_SIGNATURE_INVALID");
      }
      await record({
        eventType: "signing_key.digest_signed",
        tenantId, platformId, purpose: PURPOSE, keyId: key.keyId,
        releaseDigest, actor,
      });
      return Object.freeze({
        algorithm: "Ed25519",
        key_id: key.keyId,
        digest: releaseDigest,
        signature: signature.toString("base64url"),
      });
    },

    async verifyReleaseDigest({ tenantId, platformId, releaseDigest, envelope }) {
      const scope = assertScope({ tenantId, platformId });
      if (typeof releaseDigest !== "string" || !DIGEST.test(releaseDigest) ||
          !envelope || envelope.algorithm !== "Ed25519" || envelope.digest !== releaseDigest ||
          typeof envelope.key_id !== "string" || typeof envelope.signature !== "string") return false;
      const publicKey = await provider.getPublicKey({ keyId: envelope.key_id, scope });
      if (!publicKey || typeof publicKey !== "string") return false;
      try {
        const keyObject = createPublicKey(publicKey);
        const signature = Buffer.from(envelope.signature, "base64url");
        if (signature.length !== 64) return false;
        return verifySignature(null, Buffer.from(releaseDigest + ":" + envelope.key_id, "utf8"), keyObject, signature);
      } catch {
        return false;
      }
    },

    async rotate({ tenantId, platformId, actor, reason }) {
      const scope = assertScope({ tenantId, platformId });
      if (typeof actor !== "string" || !actor.trim() || typeof reason !== "string" || !reason.trim()) {
        throw new TypeError("authenticated actor and rotation reason are required");
      }
      await assertOwner(scope, actor, "signing_key.rotate", reason);
      await record({ eventType: "signing_key.rotation_requested", tenantId, platformId, purpose: PURPOSE, actor, reason });
      const result = await provider.rotate({ scope, actor, reason });
      if (!result || typeof result.keyId !== "string" || !result.keyId || result.status !== "active" || result.tenantId !== tenantId || result.platformId !== platformId || result.purpose !== PURPOSE) {
        throw new Error("FORTRESS_SIGNING_KEY_ROTATION_INVALID");
      }
      await record({ eventType: "signing_key.rotated", tenantId, platformId, purpose: PURPOSE,
        keyId: result.keyId, actor, reason });
      return Object.freeze({ keyId: result.keyId, status: "active" });
    },

    async revoke({ tenantId, platformId, keyId, actor, reason }) {
      const scope = assertScope({ tenantId, platformId });
      if (typeof keyId !== "string" || !keyId || typeof actor !== "string" || !actor.trim() ||
          typeof reason !== "string" || !reason.trim()) {
        throw new TypeError("keyId, authenticated actor and revocation reason are required");
      }
      await assertOwner(scope, actor, "signing_key.revoke", reason);
      await record({ eventType: "signing_key.revocation_requested", tenantId, platformId, purpose: PURPOSE, keyId, actor, reason });
      await provider.revoke({ keyId, scope, actor, reason });
      await record({ eventType: "signing_key.revoked", tenantId, platformId, purpose: PURPOSE,
        keyId, actor, reason });
      return Object.freeze({ keyId, status: "revoked" });
    },
  });
}

export const FORTRESS_SIGNING_KEY_PURPOSE = PURPOSE;
