import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIsolatedFilesystemTarget } from "./isolated-filesystem-target.mjs";
import { sha256 } from "./manifest.mjs";

const root = await mkdtemp(join(tmpdir(), "iro-isolated-target-"));
const bytes = Buffer.from("synthetic isolated recovery payload");
const now = new Date();
const attestor = async () => ({
  isolated: true,
  separateFailureDomain: true,
  productionConnected: false,
  attestorId: "synthetic-independent-attestor",
  isolationDomainId: "synthetic-domain-b",
  attestedAt: new Date(now.getTime() - 1000).toISOString(),
  expiresAt: new Date(now.getTime() + 60_000).toISOString(),
});
try {
  const target = createIsolatedFilesystemTarget({
    root, targetId: "test-target", attestIsolation: attestor,
  });
  const attestation = await target.attest();
  assert.equal(attestation.isolated, true);
  assert.equal(attestation.separateFailureDomain, true);
  assert.equal(attestation.productionConnected, false);
  assert.equal(attestation.targetId, "test-target");

  const operation = {
    planId: "test-plan-1",
    objectId: "app/state.json",
    expectedSha256: sha256(bytes),
    expectedSizeBytes: bytes.byteLength,
  };
  const receipt = await target.stage(operation, bytes);
  assert.equal(receipt.sha256, sha256(bytes));
  assert.deepEqual(await readFile(join(root, "app/state.json")), bytes);
  assert.deepEqual(await target.verify(operation.objectId, operation.expectedSha256), {
    valid: true, sizeBytes: bytes.byteLength, sha256: sha256(bytes),
  });
  await assert.rejects(() => target.stage(operation, bytes));
  await assert.rejects(() => target.stage({
    ...operation, objectId: "../escape",
  }, bytes), /unsafe/);
  await assert.rejects(() => target.stage({
    ...operation, expectedSha256: "0".repeat(64),
  }, bytes), /does not match/);
  assert.deepEqual(await target.cleanup({
    planId: operation.planId, stagedObjectIds: [operation.objectId],
  }), { cleaned: true });
  await assert.rejects(() => readFile(join(root, "app/state.json")));

  const invalidTarget = createIsolatedFilesystemTarget({
    root: join(root, "other"),
    targetId: "other-target",
    attestIsolation: async () => ({ ...await attestor(), separateFailureDomain: false }),
  });
  await assert.rejects(() => invalidTarget.attest(), /incomplete, expired or invalid/);

  const expiredTarget = createIsolatedFilesystemTarget({
    root: join(root, "expired"),
    targetId: "expired-target",
    attestIsolation: async () => ({
      ...await attestor(),
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    }),
  });
  await assert.rejects(() => expiredTarget.attest(), /incomplete, expired or invalid/);
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log("IRO isolated filesystem target tests PASS: independent attestation contract, safe staging, digest verification and scoped cleanup");
