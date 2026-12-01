const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = process.env.IZ_DATA_DIR || path.join(__dirname, "..", "data");
const AUDIT_FILE = process.env.IZ_AUDIT_FILE || path.join(DATA_DIR, "audit.jsonl");
const ZERO_HASH = "0".repeat(64);

function canonical(value) {
  return JSON.stringify(value);
}

function verifyAuditFile(file = AUDIT_FILE) {
  if (!fs.existsSync(file)) return { ok: true, entries: 0, lastHash: ZERO_HASH };
  const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  let previous = ZERO_HASH;
  for (let index = 0; index < lines.length; index++) {
    let entry;
    try { entry = JSON.parse(lines[index]); }
    catch { return { ok: false, entries: index, reason: "invalid_json" }; }
    const { hash, ...payload } = entry;
    const expected = crypto.createHash("sha256").update(previous + canonical(payload)).digest("hex");
    if (typeof hash !== "string" || hash !== expected || entry.previousHash !== previous) {
      return { ok: false, entries: index, reason: "hash_chain_mismatch" };
    }
    previous = hash;
  }
  return { ok: true, entries: lines.length, lastHash: previous };
}

function appendAudit(event, file = AUDIT_FILE) {
  if (!event || typeof event !== "object" || Array.isArray(event)) throw new Error("audit_event_required");
  const safe = {
    timestamp: new Date().toISOString(),
    actor: String(event.actor || "system").slice(0, 100),
    action: String(event.action || "unspecified").slice(0, 120),
    target: String(event.target || "none").slice(0, 160),
    outcome: String(event.outcome || "success").slice(0, 40)
  };
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(dir, 0o700); } catch {}
  const verified = verifyAuditFile(file);
  if (!verified.ok) throw new Error("audit_integrity_check_failed:" + verified.reason);
  const payload = { ...safe, previousHash: verified.lastHash };
  const hash = crypto.createHash("sha256").update(verified.lastHash + canonical(payload)).digest("hex");
  const line = JSON.stringify({ ...payload, hash }) + "\n";
  const fd = fs.openSync(file, "a", 0o600);
  try {
    fs.writeSync(fd, line);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try { fs.chmodSync(file, 0o600); } catch {}
  return { ok: true, hash };
}

module.exports = { appendAudit, verifyAuditFile, AUDIT_FILE };
