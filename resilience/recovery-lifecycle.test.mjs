import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createRecoveryPoint, restoreRecoveryPoint } from "./recovery-lifecycle.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const source = new Map();
const sourceStore = {
  async put(id, bytes) {
    if (source.has(id)) throw new Error("immutable object already exists");
    const data = Buffer.from(bytes);
    source.set(id, data);
    const { createHash } = await import("node:crypto");
    return { sizeBytes: data.length, sha256: createHash("sha256").update(data).digest("hex") };
  },
  async get(id) {
    if (!source.has(id)) throw new Error("missing object");
    return Buffer.from(source.get(id));
  },
};
const created = await createRecoveryPoint({
  store: sourceStore,
  assetId: "iro-lifecycle-test",
  sourceRevision: "c".repeat(40),
  release: "recovery-test-1",
  objects: [
    { objectId: "app/config.json", mediaType: "application/json", bytes: Buffer.from('{"mode":"safe"}') },
    { objectId: "db/snapshot.bin", mediaType: "application/octet-stream", bytes: Buffer.from([1, 2, 3, 4]) },
  ],
  retentionPolicy: "test-only",
  signerId: "iro-ci-ed25519",
  privateKey,
  capturedAt: "2026-12-12T20:00:00.000Z",
});

let targetTouched = false;
const target = {
  async begin() { targetTouched = true; return {}; },
  async put() { targetTouched = true; },
  async commit() { targetTouched = true; },
  async abort() { targetTouched = true; },
};
await assert.rejects(
  () => restoreRecoveryPoint({ manifest: created.manifest, store: sourceStore, publicKey, target }),
  /direct restore is disabled/,
);
assert.equal(targetTouched, false);

console.log("IRO recovery lifecycle tests PASS: signed snapshot creation and legacy restore bypass blocked");
