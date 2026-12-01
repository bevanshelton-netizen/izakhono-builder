const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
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

test("audit verification and append reject symlinked log files", { skip: process.platform === "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-audit-symlink-"));
  const target = path.join(dir, "target.jsonl");
  const link = path.join(dir, "audit.jsonl");
  try {
    fs.writeFileSync(target, "do-not-modify\\n");
    fs.symlinkSync(target, link);
    assert.throws(() => verifyAuditFile(link), /audit_file_must_be_regular_file/);
    assert.throws(() => appendAudit({ action: "must.not.write" }, link), /audit_file_must_be_regular_file/);
    assert.equal(fs.readFileSync(target, "utf8"), "do-not-modify\\n");
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("audit append rejects a symlink in the audit directory path", { skip: process.platform === "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-audit-dir-link-"));
  const real = path.join(dir, "real");
  const linked = path.join(dir, "linked");
  try {
    fs.mkdirSync(real);
    fs.symlinkSync(real, linked, "dir");
    assert.throws(() => appendAudit({ action: "must.not.write" }, path.join(linked, "audit.jsonl")), /audit_directory_must_be_real_directory/);
    assert.equal(fs.existsSync(path.join(real, "audit.jsonl")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("audit append fails closed while another writer holds the lock", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-audit-lock-"));
  const file = path.join(dir, "audit.jsonl");
  const lock = file + ".lock";
  try {
    appendAudit({ action: "before.lock" }, file);
    const before = fs.readFileSync(file, "utf8");
    fs.mkdirSync(lock, { mode: 0o700 });
    assert.throws(() => appendAudit({ action: "must.not.append" }, file), /audit_write_locked/);
    assert.equal(fs.readFileSync(file, "utf8"), before);
    fs.rmdirSync(lock);
    appendAudit({ action: "after.lock" }, file);
    assert.equal(verifyAuditFile(file).entries, 2);
    assert.equal(fs.existsSync(lock), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("audit append cleans up its writer lock after an integrity failure", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-audit-lock-cleanup-"));
  const file = path.join(dir, "audit.jsonl");
  const lock = file + ".lock";
  try {
    fs.writeFileSync(file, '{"tampered":true}\\n');
    assert.throws(() => appendAudit({ action: "must.not.append" }, file), /audit_integrity_check_failed/);
    assert.equal(fs.existsSync(lock), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("audit verification does not inspect a log during an active append", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-audit-verify-lock-"));
  const file = path.join(dir, "audit.jsonl");
  const lock = file + ".lock";
  try {
    appendAudit({ action: "stable.entry" }, file);
    fs.mkdirSync(lock, { mode: 0o700 });
    assert.throws(() => verifyAuditFile(file), /audit_write_locked/);
    fs.rmdirSync(lock);
    assert.equal(verifyAuditFile(file).entries, 1);
    assert.equal(fs.existsSync(lock), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("audit log rejects incomplete final records instead of appending after them", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-audit-incomplete-"));
  const file = path.join(dir, "audit.jsonl");
  try {
    appendAudit({ action: "valid.entry" }, file);
    fs.appendFileSync(file, '{"timestamp":"partial-but-valid-json"}');
    const result = verifyAuditFile(file);
    assert.deepEqual({ ok: result.ok, reason: result.reason }, { ok: false, reason: "incomplete_record" });
    assert.throws(() => appendAudit({ action: "must.not.append" }, file), /audit_integrity_check_failed:incomplete_record/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("audit log rejects blank records instead of silently skipping them", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-audit-blank-record-"));
  const file = path.join(dir, "audit.jsonl");
  try {
    appendAudit({ action: "valid.entry" }, file);
    fs.appendFileSync(file, "\\n");
    const result = verifyAuditFile(file);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "invalid_json");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("separate processes serialize audit appends without losing hash-chain entries", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-audit-multiprocess-"));
  const file = path.join(dir, "audit.jsonl");
  const modulePath = path.resolve(__dirname, "../lib/audit.js");
  const workerCount = 6;
  const script = [
    'const { appendAudit } = require(process.argv[1]);',
    'const file = process.argv[2];',
    'const target = process.argv[3];',
    'const waitCell = new Int32Array(new SharedArrayBuffer(4));',
    'let retries = 0;',
    'for (;;) {',
    '  try { appendAudit({ actor: "process-test", action: "parallel.append", target }, file); break; }',
    '  catch (error) {',
    '    if (error.message !== "audit_write_locked" || ++retries > 500) throw error;',
    '    Atomics.wait(waitCell, 0, 0, 5);',
    '  }',
    '}'
  ].join("\\n");
  try {
    const children = Array.from({ length: workerCount }, (_, index) =>
      spawn(process.execPath, ["-e", script, modulePath, file, "worker-" + index], { stdio: ["ignore", "ignore", "pipe"] })
    );
    await Promise.all(children.map(child => new Promise((resolve, reject) => {
      let stderr = "";
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", chunk => { stderr += chunk; });
      child.once("error", reject);
      child.once("close", code => {
        if (code === 0) resolve();
        else reject(new Error("audit child exited " + code + ": " + stderr));
      });
    })));
    const verified = verifyAuditFile(file);
    assert.equal(verified.ok, true);
    assert.equal(verified.entries, workerCount);
    const entries = fs.readFileSync(file, "utf8").trim().split("\\n").map(JSON.parse);
    assert.deepEqual(entries.map(entry => entry.target).sort(), Array.from({ length: workerCount }, (_, i) => "worker-" + i).sort());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
