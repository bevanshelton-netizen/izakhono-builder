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

const restored = new Map();
let committed = false;
let aborted = false;
const target = {
  async begin() { return { staged: new Map() }; },
  async put(tx, id, bytes) { tx.staged.set(id, Buffer.from(bytes)); },
  async commit(tx) { for (const [id, bytes] of tx.staged) restored.set(id, bytes); committed = true; return { objectCount: tx.staged.size }; },
  async abort() { aborted = true; },
};
const result = await restoreRecoveryPoint({ manifest: created.manifest, store: sourceStore, publicKey, target });
assert.equal(result.restored, true);
assert.equal(result.verification.valid, true);
assert.equal(committed, true);
assert.equal(aborted, false);
assert.deepEqual(restored.get("db/snapshot.bin"), Buffer.from([1, 2, 3, 4]));

const tamperedManifest = { ...created.manifest, release: "tampered-release" };
const deniedTarget = {
  async begin() { throw new Error("must not begin before integrity verification"); },
  async put() {}, async commit() {}, async abort() {},
};
const denied = await restoreRecoveryPoint({ manifest: tamperedManifest, store: sourceStore, publicKey, target: deniedTarget });
assert.equal(denied.restored, false);
assert.equal(denied.verification.valid, false);

const failingTarget = {
  async begin() { return {}; },
  async put() { throw new Error("synthetic restore failure"); },
  async commit() { throw new Error("must not commit"); },
  async abort() { aborted = true; },
};
await assert.rejects(() => restoreRecoveryPoint({ manifest: created.manifest, store: sourceStore, publicKey, target: failingTarget }), /synthetic restore failure/);
assert.equal(aborted, true);
console.log("IRO recovery lifecycle tests PASS: signed snapshot, integrity gate, staged restore, commit and abort");
