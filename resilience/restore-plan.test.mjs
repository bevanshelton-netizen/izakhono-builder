import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createManifest, describeObject } from "./manifest.mjs";
import { createRestorePlan } from "./restore-plan.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const bytes = Buffer.from("synthetic restore-plan fixture");
const object = describeObject({ objectId: "state/app.json", mediaType: "application/json", bytes });
const manifest = createManifest({
  assetId: "iro-restore-test",
  sourceRevision: "a".repeat(40),
  release: "test-release",
  capturedAt: "2026-12-12T20:00:00.000Z",
  objects: [object],
  retentionPolicy: "test-only",
  signerId: "test-signer",
  privateKey,
});
const valid = createRestorePlan({
  manifest, publicKey, objects: { [object.objectId]: bytes },
  targetId: "isolated-test-restore", requesterId: "test-requester",
});
assert.equal(valid.status, "ready-for-isolated-staging");
assert.equal(valid.executionMode, "plan-only");
assert.equal(valid.approvedForExecution, false);
assert.equal(valid.operations.length, 1);
assert.ok(valid.requiredGates.includes("separate-actor-approval"));

const corrupt = createRestorePlan({
  manifest, publicKey, objects: { [object.objectId]: Buffer.from("tampered") },
  targetId: "isolated-test-restore", requesterId: "test-requester",
});
assert.equal(corrupt.status, "blocked-integrity-failure");
assert.equal(corrupt.operations.length, 0);

const restricted = createManifest({
  assetId: "restricted-fixture",
  sourceRevision: "b".repeat(40),
  release: "restricted-test",
  capturedAt: "2026-12-12T20:00:00.000Z",
  objects: [object],
  classification: "restricted",
  retentionPolicy: "test-only",
  signerId: "test-signer",
  privateKey,
});
const blocked = createRestorePlan({
  manifest: restricted, publicKey, objects: { [object.objectId]: bytes },
  targetId: "isolated-test-restore", requesterId: "test-requester",
});
assert.equal(blocked.status, "blocked-classification-review");
assert.equal(blocked.operations.length, 0);
assert.throws(() => createRestorePlan({
  manifest, publicKey, objects: { [object.objectId]: bytes },
  targetId: "", requesterId: "test-requester",
}), /targetId is required/);

console.log("IRO restore-plan tests PASS: integrity gate, isolated staging plan, approval gates and classification block");
