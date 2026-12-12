import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createManifest, describeObject } from "./manifest.mjs";
import { createRestoreApproval } from "./restore-executor.mjs";
import { createBuilderRecoveryAdapter } from "./builder-recovery-adapter.mjs";

const manifestKeys = generateKeyPairSync("ed25519");
const approvalKeys = generateKeyPairSync("ed25519");
const bytes = Buffer.from("known-good application release");
const descriptor = describeObject({ objectId: "release/app.bin", mediaType: "application/octet-stream", bytes });
const manifest = createManifest({
  assetId: "builder-project-01",
  sourceRevision: "0123456789abcdef0123456789abcdef01234567",
  release: "release-42",
  objects: [descriptor],
  retentionPolicy: "90-days",
  signerId: "iro-recovery-signer",
  privateKey: manifestKeys.privateKey,
  capturedAt: "2026-12-12T00:00:00.000Z",
});
const objects = new Map([[descriptor.objectId, bytes]]);
const calls = [];
const fortressGate = {
  async authorize(input) {
    calls.push(input);
    if (input.action !== "execute") throw new Error("unexpected FORTRESS action");
    return { authorized: true };
  },
};
const adapter = createBuilderRecoveryAdapter({ fortressGate });
const plan = adapter.planRollback({
  manifest,
  publicKey: manifestKeys.publicKey,
  objects,
  targetId: "isolated-builder-stage-01",
  requesterId: "builder-operator",
});
assert.equal(plan.origin, "izakhono-native-builder");
assert.equal(plan.operation, "rollback-to-verified-recovery-point");
assert.equal(plan.builderProjectId, "builder-project-01");
const approval = createRestoreApproval({
  plan,
  approvedBy: "independent-security-admin",
  approvedAt: "2026-12-12T00:00:00.000Z",
  expiresAt: "2026-12-12T01:00:00.000Z",
  privateKey: approvalKeys.privateKey,
});
let staged = 0;
const target = {
  async attest() { return {
    isolated: true,
    targetId: plan.targetId,
    separateFailureDomain: true,
    productionConnected: false,
    attestorId: "independent-test-attestor",
    isolationDomainId: "builder-test-domain",
    attestedAt: "2026-12-12T00:00:00.000Z",
    expiresAt: "2026-12-12T01:00:00.000Z",
  }; },
  async stage(operation) {
    staged += 1;
    return { objectId: operation.objectId, sha256: operation.expectedSha256, sizeBytes: operation.expectedSizeBytes };
  },
  async verify() { return { valid: true, sizeBytes: bytes.byteLength }; },
  async cleanup() { return { cleaned: true }; },
};
const validators = ["schema", "application-health", "agent-identity-policy"].map((name) => ({
  name,
  async run() { return { valid: true, evidence: name + "-passed" }; },
}));
const sourceStore = { async get(objectId) {
  assert.equal(objectId, descriptor.objectId);
  return Buffer.from(bytes);
} };
const evidence = { async append() {} };
await assert.rejects(
  adapter.executeRollback({
    plan, approval, approvalPublicKey: approvalKeys.publicKey, sourceStore, target, validators, evidence,
    principal: { id: "security-admin", tenantId: "tenant-a", role: "OWNER", active: true },
    tenantId: "tenant-a", requesterId: "builder-operator",
    approverId: "spoofed-approver", now: Date.parse("2026-12-12T00:30:00.000Z"),
  }),
  /must match the signed approval/,
);
assert.equal(calls.length, 0);

const result = await adapter.executeRollback({
  plan,
  approval,
  approvalPublicKey: approvalKeys.publicKey,
  sourceStore,
  target,
  validators,
  evidence,
  principal: { id: "security-admin", tenantId: "tenant-a", role: "OWNER", active: true },
  tenantId: "tenant-a",
  requesterId: "builder-operator",
  approverId: "independent-security-admin",
  now: Date.parse("2026-12-12T00:30:00.000Z"),
});
assert.equal(result.status, "isolated-restore-validated");
assert.equal(result.provider, "izakhono-native-builder");
assert.equal(result.productionPromoted, false);
assert.equal(staged, 1);
assert.equal(calls.length, 1);
assert.equal(calls[0].requesterId, "builder-operator");
assert.equal(calls[0].approverId, "independent-security-admin");

const deniedAdapter = createBuilderRecoveryAdapter({
  fortressGate: { async authorize() { throw new Error("FORTRESS denied"); } },
});
await assert.rejects(
  deniedAdapter.executeRollback({
    plan, approval, approvalPublicKey: approvalKeys.publicKey, target, validators, evidence,
    principal: { id: "viewer", tenantId: "tenant-a", role: "VIEWER", active: true },
    tenantId: "tenant-a", requesterId: "builder-operator",
    approverId: "independent-security-admin", now: Date.parse("2026-12-12T00:30:00.000Z"),
  }),
  /FORTRESS denied/,
);

const regulatedManifest = createManifest({
  assetId: "builder-project-01",
  sourceRevision: "0123456789abcdef0123456789abcdef01234567",
  release: "release-42",
  objects: [descriptor],
  retentionPolicy: "90-days",
  signerId: "iro-recovery-signer",
  privateKey: manifestKeys.privateKey,
  classification: "regulated",
  capturedAt: "2026-12-12T00:00:00.000Z",
});
const blocked = adapter.planRollback({
  manifest: regulatedManifest,
  publicKey: manifestKeys.publicKey,
  objects,
  targetId: "isolated-builder-stage-01",
  requesterId: "builder-operator",
});
assert.equal(blocked.status, "blocked-classification-review");

console.log("BUILDER IRO recovery adapter tests: PASS");
