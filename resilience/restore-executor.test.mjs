import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createRestoreApproval, executeIsolatedRestore } from "./restore-executor.mjs";
import { sha256 } from "./manifest.mjs";

const now = Date.parse("2026-12-12T21:00:00.000Z");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const sourceBytes = Buffer.from("synthetic-recovery-data");
const sourceStore = { async get() { return Buffer.from(sourceBytes); } };
const plan = Object.freeze({
  planId: "asset:release:isolated-target",
  targetId: "isolated-target",
  requesterId: "operator-a",
  status: "ready-for-isolated-staging",
  executionMode: "plan-only",
  approvedForExecution: false,
  operations: [{ objectId: "state.json", expectedSha256: sha256(sourceBytes), expectedSizeBytes: sourceBytes.byteLength }],
});
const approval = createRestoreApproval({
  plan, approvedBy: "approver-b",
  approvedAt: "2026-12-12T20:59:00.000Z",
  expiresAt: "2026-12-12T22:00:00.000Z",
  privateKey,
});
const events = [];
const evidence = { async append(type, details) { events.push({ type, details }); } };
let cleaned = false;
const target = {
  async attest() { return {
    isolated: true, targetId: "isolated-target", separateFailureDomain: true,
    productionConnected: false, attestorId: "independent-test-attestor",
    isolationDomainId: "test-domain-a", attestedAt: "2026-12-12T20:59:00.000Z",
    expiresAt: "2026-12-12T22:00:00.000Z",
  }; },
  async stage(operation, bytes) {
    assert.deepEqual(bytes, sourceBytes);
    return { objectId: operation.objectId, sha256: operation.expectedSha256, sizeBytes: bytes.byteLength };
  },
  async verify() { return { valid: true, sizeBytes: sourceBytes.byteLength }; },
  async cleanup() { cleaned = true; return { cleaned: true }; },
};
const validators = [
  { name: "schema", async run() { return { valid: true, evidence: "schema-ok" }; } },
  { name: "application-health", async run() { return { valid: true, evidence: "health-ok" }; } },
  { name: "agent-identity-policy", async run() { return { valid: true, evidence: "identity-policy-ok" }; } },
];
const success = await executeIsolatedRestore({
  plan, approval, approvalPublicKey: publicKey, sourceStore, target, validators, evidence, now,
});
assert.equal(success.status, "isolated-restore-validated");
assert.equal(success.productionPromoted, false);
assert.equal(cleaned, false);
assert.equal(events.at(-1).type, "isolated-restore-validation-passed");

const tamperedSourceStore = { async get() { return Buffer.from("tampered"); } };
await assert.rejects(() => executeIsolatedRestore({
  plan, approval, approvalPublicKey: publicKey, sourceStore: tamperedSourceStore,
  target, validators, evidence, now,
}), /source recovery object failed integrity validation/);

await assert.rejects(() => executeIsolatedRestore({
  plan, approval, approvalPublicKey: publicKey, sourceStore, target,
  validators: [validators[0], validators[1]], evidence, now,
}), /mandatory post-restore validators are missing: agent-identity-policy/);

await assert.rejects(() => executeIsolatedRestore({
  plan, approval: { ...approval, targetId: "wrong-target" }, approvalPublicKey: publicKey,
  sourceStore, target, validators, evidence, now,
}), /does not match/);

await assert.rejects(() => executeIsolatedRestore({
  plan, approval, approvalPublicKey: publicKey, sourceStore,
  target: { ...target, async attest() { return {
    isolated: false, targetId: "isolated-target", separateFailureDomain: false,
    productionConnected: false, attestorId: "test", isolationDomainId: "test",
    attestedAt: "2026-12-12T20:59:00.000Z", expiresAt: "2026-12-12T22:00:00.000Z",
  }; } },
  validators, evidence, now,
}), /isolation attestation failed/);

let failedCleanup = false;
const badValidator = [
  validators[0],
  { name: "application-health", async run() { return { valid: false }; } },
  validators[2],
];
await assert.rejects(() => executeIsolatedRestore({
  plan, approval, approvalPublicKey: publicKey, sourceStore,
  target: { ...target, async cleanup() { failedCleanup = true; return { cleaned: true }; } },
  validators: badValidator, evidence, now,
}), /post-restore validation failed/);
assert.equal(failedCleanup, true);
assert.equal(events.at(-1).type, "isolated-restore-failed");

assert.throws(() => createRestoreApproval({
  plan, approvedBy: "operator-a",
  approvedAt: "2026-12-12T20:59:00.000Z",
  expiresAt: "2026-12-12T22:00:00.000Z",
  privateKey,
}), /separate actor/);

console.log("IRO restore-executor tests PASS: signed separate approval, isolation attestation, staged integrity, validators and cleanup");
