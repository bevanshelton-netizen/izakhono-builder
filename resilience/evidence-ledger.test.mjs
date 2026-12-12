import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createEvidenceLedger, verifyEvidenceLedger } from "./evidence-ledger.mjs";

const root = await mkdtemp(join(tmpdir(), "iro-ledger-"));
const path = join(root, "audit", "events.jsonl");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
try {
  const ledger = createEvidenceLedger({ path, signerId: "test-signer", privateKey });
  await Promise.all([
    ledger.append("backup.created", { asset: "synthetic-a" }),
    ledger.append("backup.verified", { asset: "synthetic-a" }),
    ledger.append("restore.tested", { result: "pass" }),
  ]);
  const valid = await ledger.verify({ publicKey });
  assert.equal(valid.valid, true);
  assert.equal(valid.recordCount, 3);
  const records = (await readFile(path, "utf8")).trim().split("\n").map(JSON.parse);
  assert.deepEqual(records.map((item) => item.sequence), [1, 2, 3]);

  const altered = records.map((item) => ({ ...item }));
  altered[1].details.asset = "tampered";
  assert.equal(verifyEvidenceLedger(altered, { publicKey }).valid, false);

  const truncated = records.slice(1);
  assert.equal(verifyEvidenceLedger(truncated, { publicKey }).valid, false);

  const reordered = [records[1], records[0], records[2]];
  assert.equal(verifyEvidenceLedger(reordered, { publicKey }).valid, false);

  const wrongKey = generateKeyPairSync("ed25519").publicKey;
  assert.equal(verifyEvidenceLedger(records, { publicKey: wrongKey }).valid, false);
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log("IRO evidence ledger tests PASS: ordered concurrent append, signatures, tamper and truncation detection");
