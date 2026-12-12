import { createManifest, describeObject, verifyManifest } from "./manifest.mjs";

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

export async function restoreRecoveryPoint({
  manifest,
  store,
  publicKey,
  target,
}) {
  requireMethod(store, "get", "store");
  for (const method of ["begin", "put", "commit", "abort"]) requireMethod(target, method, "target");

  const recovered = new Map();
  for (const descriptor of manifest?.objects ?? []) {
    recovered.set(descriptor.objectId, await store.get(descriptor.objectId));
  }
  const verification = verifyManifest(manifest, { publicKey, objects: recovered });
  if (!verification.valid) {
    return { restored: false, verification, reason: "recovery point failed signature or integrity verification" };
  }

  const transaction = await target.begin({
    assetId: manifest.assetId,
    release: manifest.release,
    recoveryPointId: manifest.signature.slice(0, 22),
  });
  try {
    for (const descriptor of manifest.objects) {
      await target.put(transaction, descriptor.objectId, recovered.get(descriptor.objectId));
    }
    const committed = await target.commit(transaction);
    return { restored: true, verification, committed };
  } catch (error) {
    await target.abort(transaction).catch(() => {});
    throw error;
  }
}
