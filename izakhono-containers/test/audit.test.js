const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { appendAudit, verifyAuditFile } = require("../lib/audit");

test("audit log appends verifiable hash-chained events without accepting arbitrary payloads", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-audit-test-"));
  const file = path.join(dir, "audit.jsonl");
  try {
    assert.deepEqual(verifyAuditFile(file), { ok: true, entries: 0, lastHash: "0".repeat(64) });
    appendAudit({ actor: "node-a", action: "workload.claim", target: "workload-1" }, file);
    appendAudit({ actor: "operator", action: "deployment.queued", target: "deployment-1" }, file);
    const verified = verifyAuditFile(file);
    assert.equal(verified.ok, true);
    assert.equal(verified.entries, 2);
    const lines = fs.readFileSync(file, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(lines[1].previousHash, lines[0].hash);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.throws(() => appendAudit(null, file), /audit_event_required/);
    fs.appendFileSync(file, '{"tampered":true}\n');
    const corrupted = verifyAuditFile(file);
    assert.equal(corrupted.ok, false);
    assert.equal(corrupted.reason, "hash_chain_mismatch");
    assert.throws(() => appendAudit({ action: "should.not.append" }, file), /audit_integrity_check_failed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
