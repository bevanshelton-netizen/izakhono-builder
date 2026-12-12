import { describeObject } from "./manifest.mjs";

function requireMethod(adapter, method) {
  if (!adapter || typeof adapter[method] !== "function") {
    throw new TypeError("database snapshot adapter must implement " + method + "()");
  }
}

function requireText(value, field) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(field + " must be a non-empty string");
  return value;
}

/**
 * Provider-neutral contract for exporting a database from one consistent snapshot.
 * The adapter is responsible for database-native snapshot isolation and secure export.
 */
export async function captureDatabaseSnapshot({ adapter, assetId }) {
  requireText(assetId, "assetId");
  for (const method of ["beginSnapshot", "exportSnapshot", "verifySnapshot", "endSnapshot"]) {
    requireMethod(adapter, method);
  }

  const session = await adapter.beginSnapshot({ assetId });
  let primaryError;

  try {
    if (!session || typeof session !== "object") throw new Error("database adapter did not return a snapshot session");
    requireText(session.snapshotId, "snapshotId");
    requireText(session.transactionId, "transactionId");
    const exported = await adapter.exportSnapshot(session);
    if (!exported || !Array.isArray(exported.objects) || exported.objects.length === 0) {
      throw new Error("database adapter returned no snapshot objects");
    }
    const objects = exported.objects.map((item) => {
      const descriptor = describeObject(item);
      return { ...item, descriptor };
    });
    const verification = await adapter.verifySnapshot(session, objects);
    if (!verification || verification.valid !== true) {
      throw new Error("database snapshot consistency verification failed");
    }
    if (verification.snapshotId !== session.snapshotId ||
        verification.transactionId !== session.transactionId) {
      throw new Error("database snapshot verification is bound to a different snapshot or transaction");
    }
    requireText(verification.schemaVersion, "schemaVersion");
    const capturedAt = verification.capturedAt;
    if (typeof capturedAt !== "string" || !Number.isFinite(Date.parse(capturedAt))) {
      throw new Error("database snapshot verification must provide a valid capturedAt timestamp");
    }

    return Object.freeze({
      assetId,
      consistency: "database-transaction-consistent",
      snapshotId: session.snapshotId,
      transactionId: session.transactionId,
      schemaVersion: verification.schemaVersion,
      capturedAt,
      objects: Object.freeze(objects.map((item) => Object.freeze({
        objectId: item.objectId,
        mediaType: item.mediaType,
        bytes: Buffer.isBuffer(item.bytes) ? Buffer.from(item.bytes) : Buffer.from(item.bytes),
        descriptor: Object.freeze(item.descriptor),
      }))),
    });
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    try {
      await adapter.endSnapshot(session);
    } catch (releaseError) {
      if (!primaryError) throw new Error("database snapshot could not be closed cleanly", { cause: releaseError });
    }
  }
}
