import { createHash } from "node:crypto";
import { canonicalJson } from "./manifest.mjs";

const STATES = new Set(["captured", "verified", "quarantined", "expired", "retired"]);
const TRANSITIONS = Object.freeze({
  captured: new Set(["verified", "quarantined", "retired"]),
  verified: new Set(["quarantined", "expired", "retired"]),
  quarantined: new Set(["verified", "retired"]),
  expired: new Set(["retired"]),
  retired: new Set(),
});

function required(value, field) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(field + " must be a non-empty string");
  return value;
}

function recoveryPointId(manifest) {
  if (!manifest || typeof manifest.signature !== "string" || !manifest.signature) {
    throw new TypeError("a signed recovery manifest is required");
  }
  return createHash("sha256").update(canonicalJson(manifest)).digest("hex");
}

function validateRecord(record) {
  if (!record || typeof record !== "object") throw new TypeError("catalogue record must be an object");
  required(record.recoveryPointId, "recoveryPointId");
  required(record.assetId, "assetId");
  required(record.release, "release");
  required(record.sourceRevision, "sourceRevision");
  required(record.capturedAt, "capturedAt");
  required(record.signerId, "signerId");
  if (!STATES.has(record.status)) throw new TypeError("invalid recovery-point status");
  if (!Number.isFinite(Date.parse(record.capturedAt))) throw new TypeError("capturedAt must be a valid timestamp");
  if (!Array.isArray(record.objectIds) || record.objectIds.length === 0 ||
      record.objectIds.some((id) => typeof id !== "string" || !id.trim())) {
    throw new TypeError("objectIds must contain at least one object identifier");
  }
  return record;
}

export function createRecoveryCatalog({ repository, clock = () => new Date().toISOString() }) {
  for (const method of ["get", "put", "list"]) {
    if (!repository || typeof repository[method] !== "function") {
      throw new TypeError("catalogue repository must implement " + method + "()");
    }
  }
  const now = () => {
    const value = clock();
    if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
      throw new TypeError("catalogue clock must return a valid timestamp");
    }
    return value;
  };

  return Object.freeze({
    async register({ manifest, verification = "pending", retentionExpiresAt = null, labels = {} }) {
      const id = recoveryPointId(manifest);
      const existing = await repository.get(id);
      if (existing) return Object.freeze({ ...existing, duplicate: true });
      if (!["pending", "passed", "failed"].includes(verification)) throw new TypeError("invalid verification state");
      if (retentionExpiresAt !== null && !Number.isFinite(Date.parse(retentionExpiresAt))) {
        throw new TypeError("retentionExpiresAt must be null or a valid timestamp");
      }
      const record = validateRecord({
        recoveryPointId: id,
        assetId: manifest.assetId,
        release: manifest.release,
        sourceRevision: manifest.sourceRevision,
        capturedAt: manifest.capturedAt,
        signerId: manifest.signerId,
        classification: manifest.classification ?? "internal",
        logicalNodeId: manifest.logicalNodeId,
        status: verification === "failed" ? "quarantined" : verification === "passed" ? "verified" : "captured",
        verification,
        retentionExpiresAt,
        objectIds: manifest.objects.map((item) => item.objectId),
        labels: { ...labels },
        createdAt: now(),
        updatedAt: now(),
        history: [{ status: verification === "failed" ? "quarantined" : verification === "passed" ? "verified" : "captured", at: now(), actor: "system", reason: "recovery point registered" }],
      });
      await repository.put(id, record, { ifAbsent: true });
      const stored = await repository.get(id);
      if (!stored) throw new Error("catalogue repository did not persist the recovery point");
      return Object.freeze({ ...stored, duplicate: false });
    },

    async transition(id, { status, actor, reason, verification }) {
      required(id, "recoveryPointId");
      required(actor, "actor");
      required(reason, "reason");
      if (!STATES.has(status)) throw new TypeError("invalid recovery-point status");
      const current = await repository.get(id);
      if (!current) throw new Error("recovery point not found: " + id);
      if (!TRANSITIONS[current.status]?.has(status)) {
        throw new Error("invalid recovery-point transition: " + current.status + " -> " + status);
      }
      if (current.status === "quarantined" && status === "verified" &&
          current.history.at(-1)?.actor === actor) {
        throw new Error("quarantine clearance requires an independent reviewer");
      }
      const nextVerification = verification ?? current.verification;
      if (!["pending", "passed", "failed"].includes(nextVerification)) throw new TypeError("invalid verification state");
      if (status === "verified" && nextVerification !== "passed") {
        throw new Error("a recovery point cannot be marked verified without a passed verification result");
      }
      if (status === "quarantined" && nextVerification !== "failed") {
        throw new Error("quarantine requires a failed verification result");
      }
      const updated = validateRecord({
        ...current,
        status,
        verification: nextVerification,
        updatedAt: now(),
        history: [...current.history, { status, at: now(), actor, reason }],
      });
      await repository.put(id, updated, { ifMatch: current.updatedAt });
      return Object.freeze({ ...updated });
    },

    async get(id) {
      const record = await repository.get(required(id, "recoveryPointId"));
      return record ? Object.freeze({ ...record }) : null;
    },

    async list({ assetId, status, limit = 100 } = {}) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new TypeError("limit must be an integer from 1 to 1000");
      if (status !== undefined && !STATES.has(status)) throw new TypeError("invalid recovery-point status");
      const records = await repository.list();
      return records
        .filter((record) => (!assetId || record.assetId === assetId) && (!status || record.status === status))
        .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt) || a.recoveryPointId.localeCompare(b.recoveryPointId))
        .slice(0, limit)
        .map((record) => Object.freeze({ ...record }));
    },
  });
}
