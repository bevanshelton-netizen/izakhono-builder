import { createManifest, describeObject } from "./manifest.mjs";

function requireMethod(value, method, label) {
  if (!value || typeof value[method] !== "function") {
    throw new TypeError(label + " must implement " + method + "()");
  }
}

export async function createRecoveryPoint({
  store,
  assetId,
  sourceRevision,
  release,
  objects,
  retentionPolicy,
  signerId,
  privateKey,
  logicalNodeId = "NODE01",
  dependencies = {},
  classification = "internal",
  consistency = "application-consistent",
  capturedAt,
}) {
  requireMethod(store, "put", "store");
  if (!Array.isArray(objects) || objects.length === 0) throw new TypeError("objects must not be empty");

  const descriptors = objects.map(({ objectId, mediaType, bytes }) =>
    describeObject({ objectId, mediaType, bytes })
  );

  // Refuse to overwrite an existing recovery object. Object IDs should be immutable/versioned.
  const stored = [];
  for (let index = 0; index < objects.length; index += 1) {
    const item = objects[index];
    const result = await store.put(item.objectId, item.bytes);
    if (!result || result.sha256 !== descriptors[index].sha256 || result.sizeBytes !== descriptors[index].sizeBytes) {
      throw new Error("storage adapter did not confirm the expected object digest: " + item.objectId);
    }
    stored.push(item.objectId);
  }

  const manifest = createManifest({
    assetId, logicalNodeId, sourceRevision, release, objects: descriptors,
    retentionPolicy, signerId, privateKey, dependencies, classification, consistency,
    ...(capturedAt ? { capturedAt } : {}),
  });
  return Object.freeze({ manifest, storedObjects: stored, recoveryPointId: manifest.signature.slice(0, 22) });
}

/**
 * Direct restore is deliberately disabled: it bypasses separate-actor approval,
 * target isolation attestation and mandatory post-restore validators.
 * Use executeIsolatedRestore from restore-executor.mjs for all restore execution.
 */
export async function restoreRecoveryPoint() {
  throw new Error("direct restore is disabled; use the approved isolated restore executor");
}
