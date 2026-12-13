import assert from "node:assert/strict";
import { runRecoveryDiagnostics } from "./recovery-diagnostics.mjs";

const goodStore = {
  async attest() {
    return {
      independent: true,
      replicaCount: 2,
      primary: { providerId: "p-a", failureDomainId: "zone-a" },
      replica: { providerId: "p-b", failureDomainId: "zone-b" },
    };
  },
  async verify() { return { valid: true, replicated: true, primaryValid: true, replicaValid: true }; },
};
const healthy = await runRecoveryDiagnostics({
  stores: [{ name: "owned-replicated", store: goodStore }],
  keyProvider: { async health() { return { ready: true, providerId: "owned-kms" }; } },
  evidenceLedger: { async verify() { return { valid: true, recordCount: 4, headHash: "a".repeat(64) }; } },
  evidencePublicKey: {},
  databaseAdapters: [{ name: "primary-db", adapter: { async health() { return { ready: true, consistencyMode: "snapshot" }; } } }],
  recoveryPoints: [{ name: "release-1", store: goodStore, objectId: "releases/one.bin", sha256: "b".repeat(64) }],
});
assert.equal(healthy.status, "ready");
assert.equal(healthy.summary.failed, 0);
assert.equal(healthy.checks.length, 5);

const degraded = await runRecoveryDiagnostics({
  stores: [{ name: "unattested", store: { async attest() { return { independent: false }; } } }],
  keyProvider: { async health() { return { ready: false }; } },
});
assert.equal(degraded.status, "degraded");
assert.equal(degraded.summary.failed, 5);
assert.ok(degraded.checks.some((check) => check.name === "required:evidence-ledger"));
assert.ok(degraded.checks.some((check) => check.name === "required:database-adapter"));
assert.ok(degraded.checks.some((check) => check.name === "required:recovery-point"));

const singleReplica = await runRecoveryDiagnostics({
  stores: [{ name: "single-copy", store: { async attest() { return { independent: true, replicaCount: 1 }; } } }],
});
assert.equal(singleReplica.status, "degraded");
assert.ok(singleReplica.checks.some((check) => check.name === "storage:single-copy" && check.status === "fail"));

const empty = await runRecoveryDiagnostics();
assert.equal(empty.status, "unconfigured");
console.log("Recovery diagnostics tests: PASS");
