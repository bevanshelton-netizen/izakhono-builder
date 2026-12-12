import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createManifest, describeObject, verifyManifest } from "./manifest.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const bytes = Buffer.from("IZAKHONO synthetic recovery fixture");
const object = describeObject({ objectId: "state/app.json", mediaType: "application/json", bytes });
const manifest = createManifest({
  assetId: "iro-test-asset",
  sourceRevision: "a".repeat(40),
  release: "test-release-1",
  capturedAt: "2026-12-12T20:00:00.000Z",
  objects: [object],
  retentionPolicy: "test-only-7-days",
  signerId: "iro-test-signer",
  privateKey,
});

const clean = verifyManifest(manifest, { publicKey, objects: new Map([[object.objectId, bytes]]) });
assert.equal(clean.valid, true);
assert.equal(clean.verifiedObjects, 1);

const tampered = Buffer.from("IZAKHONO altered recovery fixture");
const altered = verifyManifest(manifest, { publicKey, objects: { [object.objectId]: tampered } });
assert.equal(altered.valid, false);
assert.ok(altered.failures.some((item) => item.startsWith("checksum mismatch:")));

const missing = verifyManifest(manifest, { publicKey, objects: {} });
assert.equal(missing.valid, false);
assert.ok(missing.failures.some((item) => item.startsWith("missing object:")));

const changedPayload = { ...manifest, release: "unapproved-release" };
assert.equal(verifyManifest(changedPayload, { publicKey, objects: { [object.objectId]: bytes } }).valid, false);

const wrongKey = generateKeyPairSync("ed25519").publicKey;
assert.equal(verifyManifest(manifest, { publicKey: wrongKey, objects: { [object.objectId]: bytes } }).valid, false);

for (const objectId of ["../escape", "/absolute/path", "a//b", "a/./b", "a\\\\b", "bad" + String.fromCharCode(0) + "id"]) {
  assert.throws(() => describeObject({ objectId, mediaType: "application/octet-stream", bytes }), /safe relative POSIX path/);
}

assert.throws(() => createManifest({
  assetId: "duplicate",
  sourceRevision: "b".repeat(40),
  release: "test",
  objects: [object, object],
  retentionPolicy: "test",
  signerId: "test",
  privateKey,
}), /duplicate objectId/);

console.log("IRO manifest tests PASS: signature, canonical payload, object checksum, missing object and duplicate detection");
