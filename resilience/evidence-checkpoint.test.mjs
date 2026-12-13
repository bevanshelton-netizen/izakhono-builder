import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createEvidenceCheckpointAdapter } from "./evidence-checkpoint.mjs";
import { canonicalJson } from "./manifest.mjs";
import { createEvidenceLedger } from "./evidence-ledger.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const ledgerRecords = [];
const now = () => new Date("2026-12-13T06:00:00.000Z");
const ledger = createEvidenceLedger({
  path: "/tmp/iro-checkpoint-test-" + process.pid + ".jsonl",
  signerId: "ledger-signer",
  privateKey,
});
await ledger.append("recovery-point-captured", { assetId: "synthetic-test" });
const fs = await import("node:fs/promises");
const ledgerPath = "/tmp/iro-checkpoint-test-" + process.pid + ".jsonl";
async function readRecords() {
  const raw = await fs.readFile(ledgerPath, "utf8");
  return raw.trim().split("\n").map(line => JSON.parse(line));
}
const witnessRecords = [];
const witness = {
  async attest() {
    return {
      independent: true,
      providerId: "witness-provider",
      failureDomainId: "security-domain-b",
      attestedAt: "2026-12-13T05:59:00.000Z",
      expiresAt: "2026-12-13T07:00:00.000Z",
    };
  },
  async append(checkpoint) { witnessRecords.push(checkpoint); },
  async latest() { return witnessRecords.at(-1) ?? null; },
};
const adapter = createEvidenceCheckpointAdapter({
  store: witness,
  signerId: "checkpoint-signer",
  privateKey,
  publicKey,
  readLedgerRecords: readRecords,
  ledgerFailureDomainId: "ledger-domain-a",
  clock: now,
});
try {
  const checkpoint = await adapter.publish();
  assert.equal(checkpoint.sequence, 1);
  assert.equal((await adapter.verify()).valid, true);
  assert.equal((await adapter.publish()).idempotent, true);

  await ledger.append("restore-validation-passed", { planId: "synthetic-plan" });
  const second = await adapter.publish();
  assert.equal(second.sequence, 2);
  assert.equal((await adapter.verify()).currentSequence, 2);

  const tampered = { ...witnessRecords[1], headHash: "f".repeat(64) };
  witnessRecords[1] = tampered;
  assert.equal((await adapter.verify()).valid, false);

  const sharedDomain = createEvidenceCheckpointAdapter({
    store: { ...witness, async attest() { return { ...await witness.attest(), failureDomainId: "ledger-domain-a" }; } },
    signerId: "checkpoint-signer", privateKey, publicKey,
    readLedgerRecords: readRecords, ledgerFailureDomainId: "ledger-domain-a", clock: now,
  });
  await assert.rejects(() => sharedDomain.publish(), /shares the ledger failure domain/);
} finally {
  await fs.rm(ledgerPath, { force: true });
}
console.log("IRO external evidence checkpoint tests PASS: signed heads, independent witness, idempotence and tamper detection");
