import { createHash } from "node:crypto";
import { assertObjectStore } from "./object-store.mjs";

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function validateAttestation(value, label, now) {
  if (!value || value.independent !== true ||
      typeof value.providerId !== "string" || !value.providerId.trim() ||
      typeof value.failureDomainId !== "string" || !value.failureDomainId.trim() ||
      !Number.isFinite(Date.parse(value.attestedAt)) ||
      !Number.isFinite(Date.parse(value.expiresAt)) ||
      Date.parse(value.attestedAt) > now ||
      Date.parse(value.expiresAt) <= now) {
    throw new Error(label + " storage independence attestation is incomplete, expired or invalid");
  }
  return value;
}

/**
 * Fail-closed two-domain object replication.
 * Each underlying adapter must implement put/get/verify and attest().
 * Both writes must succeed before a put receipt is returned.
 */
export function createReplicatedObjectStore({ primary, replica, now = () => Date.now() }) {
  assertObjectStore(primary);
  assertObjectStore(replica);
  if (primary === replica) throw new TypeError("primary and replica must be distinct adapters");
  if (typeof primary.attest !== "function" || typeof replica.attest !== "function") {
    throw new TypeError("both storage adapters must implement independent attest()");
  }

  async function assertIndependentDomains() {
    const instant = now();
    const [a, b] = await Promise.all([primary.attest(), replica.attest()]);
    validateAttestation(a, "primary", instant);
    validateAttestation(b, "replica", instant);
    if (a.providerId === b.providerId || a.failureDomainId === b.failureDomainId) {
      throw new Error("primary and replica must attest distinct providers and failure domains");
    }
    return { primary: a, replica: b };
  }

  return Object.freeze({
    async attest() {
      const domains = await assertIndependentDomains();
      return Object.freeze({
        independent: true,
        replicaCount: 2,
        primary: Object.freeze({ providerId: domains.primary.providerId, failureDomainId: domains.primary.failureDomainId }),
        replica: Object.freeze({ providerId: domains.replica.providerId, failureDomainId: domains.replica.failureDomainId }),
      });
    },

    async put(objectId, bytes) {
      const data = Buffer.isBuffer(bytes) ? Buffer.from(bytes) : Buffer.from(bytes);
      const sha256 = digest(data);
      await assertIndependentDomains();

      async function ensureCopy(store, label) {
        let existing;
        try {
          existing = await store.verify(objectId, sha256);
        } catch {
          existing = { valid: false };
        }
        if (existing?.valid === true) return;
        const receipt = await store.put(objectId, data);
        if (!receipt || receipt.objectId !== objectId ||
            receipt.sizeBytes !== data.byteLength || receipt.sha256 !== sha256) {
          throw new Error(label + " storage receipt does not match object digest and size");
        }
        const verified = await store.verify(objectId, sha256);
        if (!verified || verified.valid !== true) {
          throw new Error(label + " copy failed post-write integrity verification");
        }
      }

      const results = await Promise.allSettled([
        ensureCopy(primary, "primary"),
        ensureCopy(replica, "replica"),
      ]);
      const failures = results.filter((x) => x.status === "rejected");
      if (failures.length) {
        throw new Error("replicated write failed closed: " + failures.map(x => x.reason?.message ?? "unknown storage error").join("; "));
      }
      return Object.freeze({
        objectId,
        sizeBytes: data.byteLength,
        sha256,
        replicas: 2,
        replicated: true,
      });
    },

    async get(objectId) {
      await assertIndependentDomains();
      let primaryError;
      try {
        const bytes = await primary.get(objectId);
        const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
        const result = await primary.verify(objectId, digest(data));
        if (result.valid !== true) throw new Error("primary object failed integrity verification");
        return data;
      } catch (error) {
        primaryError = error;
      }
      const bytes = await replica.get(objectId);
      const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
      const result = await replica.verify(objectId, digest(data));
      if (result.valid !== true) {
        throw new Error("replica object failed integrity verification after primary read failure", { cause: primaryError });
      }
      return data;
    },

    async verify(objectId, expectedSha256) {
      await assertIndependentDomains();
      const [a, b] = await Promise.all([
        primary.verify(objectId, expectedSha256),
        replica.verify(objectId, expectedSha256),
      ]);
      return Object.freeze({
        valid: a.valid === true && b.valid === true,
        primaryValid: a.valid === true,
        replicaValid: b.valid === true,
        replicated: a.valid === true && b.valid === true,
      });
    },
  });
}
