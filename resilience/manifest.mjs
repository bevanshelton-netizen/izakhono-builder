import { createHash, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";

const SCHEMA = "izakhono.iro.recovery-manifest";
const VERSION = 1;

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  }
  return value;
}

export function canonicalJson(value) {
  return JSON.stringify(stable(value));
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function requireString(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(field + " must be a non-empty string");
  }
}

function requireSafeObjectId(value) {
  requireString(value, "objectId");
  if (value.startsWith("/") || value.includes("\\\\") || /[\\u0000-\\u001f\\u007f]/.test(value) ||
      value.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new TypeError("objectId must be a safe relative POSIX path");
  }
}

export function describeObject({ objectId, mediaType, bytes }) {
  requireSafeObjectId(objectId);
  requireString(mediaType, "mediaType");
  const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return { objectId, mediaType, sizeBytes: data.byteLength, sha256: sha256(data) };
}

export function createManifest({
  assetId,
  logicalNodeId = "NODE01",
  sourceRevision,
  release,
  capturedAt = new Date().toISOString(),
  consistency = "application-consistent",
  objects,
  dependencies = {},
  classification = "internal",
  retentionPolicy,
  signerId,
  privateKey,
}) {
  for (const [value, field] of [
    [assetId, "assetId"], [sourceRevision, "sourceRevision"], [release, "release"],
    [retentionPolicy, "retentionPolicy"], [signerId, "signerId"],
  ]) requireString(value, field);

  if (logicalNodeId !== "NODE01" && typeof logicalNodeId !== "string") {
    throw new TypeError("logicalNodeId must be a string");
  }
  if (!Array.isArray(objects) || objects.length === 0) {
    throw new TypeError("objects must contain at least one recovery object");
  }
  if (!Number.isFinite(Date.parse(capturedAt)) || !capturedAt.endsWith("Z")) {
    throw new TypeError("capturedAt must be a valid UTC ISO timestamp");
  }
  const ids = new Set();
  for (const object of objects) {
    requireSafeObjectId(object.objectId);
    requireString(object.mediaType, "mediaType");
    if (!Number.isSafeInteger(object.sizeBytes) || object.sizeBytes < 0) {
      throw new TypeError("object sizeBytes must be a non-negative safe integer");
    }
    if (!/^[a-f0-9]{64}$/.test(object.sha256)) throw new TypeError("object sha256 must be lowercase SHA-256 hex");
    if (ids.has(object.objectId)) throw new TypeError("duplicate objectId: " + object.objectId);
    ids.add(object.objectId);
  }
  if (!privateKey) throw new TypeError("privateKey is required to sign a recovery manifest");

  const payload = {
    schema: SCHEMA,
    version: VERSION,
    assetId,
    logicalNodeId,
    identityType: "software-runtime",
    sourceRevision,
    release,
    capturedAt,
    consistency,
    classification,
    retentionPolicy,
    dependencies: stable(dependencies),
    objects: objects.map((item) => ({ ...item })).sort((a, b) => a.objectId.localeCompare(b.objectId)),
    signerId,
  };
  const signature = cryptoSign(null, Buffer.from(canonicalJson(payload)), privateKey).toString("base64");
  return Object.freeze({ ...payload, signature });
}

export function verifyManifest(manifest, { publicKey, objects }) {
  const failures = [];
  if (!manifest || typeof manifest !== "object") {
    return { valid: false, failures: ["manifest must be an object"] };
  }
  const { signature, ...payload } = manifest;
  if (payload.schema !== SCHEMA || payload.version !== VERSION) failures.push("unsupported manifest schema or version");
  if (payload.identityType !== "software-runtime") failures.push("logical identity type is invalid");
  if (typeof payload.logicalNodeId !== "string" || payload.logicalNodeId.length === 0) failures.push("logicalNodeId is missing");
  if (!Array.isArray(payload.objects) || payload.objects.length === 0) failures.push("manifest has no objects");

  let signatureValid = false;
  try {
    signatureValid = typeof signature === "string" && Boolean(publicKey) &&
      cryptoVerify(null, Buffer.from(canonicalJson(payload)), publicKey, Buffer.from(signature, "base64"));
  } catch {
    signatureValid = false;
  }
  if (!signatureValid) failures.push("manifest signature is missing or invalid");

  const objectMap = objects instanceof Map ? objects : new Map(Object.entries(objects ?? {}));
  for (const descriptor of payload.objects ?? []) {
    try {
      requireSafeObjectId(descriptor.objectId);
    } catch {
      failures.push("unsafe object identifier");
      continue;
    }
    const bytes = objectMap.get(descriptor.objectId);
    if (bytes === undefined) {
      failures.push("missing object: " + descriptor.objectId);
      continue;
    }
    const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    if (data.byteLength !== descriptor.sizeBytes) failures.push("size mismatch: " + descriptor.objectId);
    if (sha256(data) !== descriptor.sha256) failures.push("checksum mismatch: " + descriptor.objectId);
  }
  return { valid: failures.length === 0, failures, verifiedObjects: (payload.objects ?? []).length - failures.filter((x) => x.startsWith("missing object:") || x.startsWith("size mismatch:") || x.startsWith("checksum mismatch:")).length };
}
