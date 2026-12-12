import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createManifest, describeObject } from "./manifest.mjs";
import { createRecoveryCatalog } from "./recovery-catalog.mjs";

const { privateKey } = generateKeyPairSync("ed25519");
const bytes = Buffer.from("catalogue fixture");
const object = describeObject({ objectId: "asset/state.json", mediaType: "application/json", bytes });
const manifest = createManifest({
  assetId: "service-a",
  sourceRevision: "0123456789abcdef0123456789abcdef01234567",
  release: "release-1",
  objects: [object],
  retentionPolicy: "30-days",
  signerId: "test-signer",
  privateKey,
  capturedAt: "2026-12-12T00:00:00.000Z",
});
const records = new Map();
const repository = {
  async get(id) { return records.get(id) ?? null; },
  async put(id, record, options = {}) {
    const current = records.get(id);
    if (options.ifAbsent && current) throw new Error("already exists");
    if (options.ifMatch && current?.updatedAt !== options.ifMatch) throw new Error("concurrent update");
    records.set(id, structuredClone(record));
  },
  async list() { return [...records.values()].map((record) => structuredClone(record)); },
};
let tick = 0;
const catalog = createRecoveryCatalog({
  repository,
  clock: () => new Date(Date.UTC(2026, 11, 12, 0, 0, tick++)).toISOString(),
});

const created = await catalog.register({ manifest });
assert.equal(created.status, "captured");
assert.equal(created.verification, "pending");
assert.equal(created.objectIds[0], object.objectId);
const duplicate = await catalog.register({ manifest });
assert.equal(duplicate.duplicate, true);
assert.equal((await catalog.list({ assetId: "service-a" })).length, 1);

const verified = await catalog.transition(created.recoveryPointId, {
  status: "verified",
  verification: "passed",
  actor: "security-reviewer",
  reason: "manifest and stored objects independently verified",
});
assert.equal(verified.status, "verified");
assert.equal(verified.history.length, 2);
await assert.rejects(
  catalog.transition(created.recoveryPointId, {
    status: "captured", actor: "operator", reason: "invalid reverse transition",
  }),
  /invalid recovery-point transition/,
);
await assert.rejects(
  catalog.transition(created.recoveryPointId, {
    status: "quarantined", verification: "pending", actor: "operator", reason: "bad state",
  }),
  /quarantine requires a failed verification/,
);

const quarantined = await catalog.transition(created.recoveryPointId, {
  status: "quarantined",
  verification: "failed",
  actor: "security-reviewer",
  reason: "integrity check failed on scheduled revalidation",
});
assert.equal(quarantined.status, "quarantined");
assert.equal((await catalog.list({ status: "quarantined" })).length, 1);
await assert.rejects(
  catalog.transition(created.recoveryPointId, {
    status: "verified",
    verification: "passed",
    actor: "security-reviewer",
    reason: "same reviewer cannot clear their own quarantine",
  }),
  /independent reviewer/,
);
const reverified = await catalog.transition(created.recoveryPointId, {
  status: "verified",
  verification: "passed",
  actor: "independent-reviewer",
  reason: "independent revalidation cleared the prior integrity alert",
});
assert.equal(reverified.status, "verified");
const retired = await catalog.transition(created.recoveryPointId, {
  status: "retired",
  actor: "records-officer",
  reason: "recovery retention period closed",
});
assert.equal(retired.status, "retired");
await assert.rejects(
  catalog.transition(created.recoveryPointId, {
    status: "verified", verification: "passed", actor: "operator", reason: "cannot reopen retired point",
  }),
  /invalid recovery-point transition/,
);

console.log("recovery catalogue tests passed");
