const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("control plane blocks mutations when audit storage is unavailable", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "iz-audit-unavailable-"));
  const dataDir = path.join(root, "data");
  const auditPath = path.join(root, "audit.jsonl");
  fs.mkdirSync(dataDir, { recursive: true });
  // A directory at the audit-file path reliably makes read/append fail on all CI hosts.
  fs.mkdirSync(auditPath);
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: { ...process.env, PORT: "0", IZ_DATA_DIR: dataDir, IZ_AUDIT_FILE: auditPath, IZ_ADMIN_TOKEN: "test-admin-token" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", chunk => { output += chunk; });
  try {
    const deadline = Date.now() + 8000;
    let port;
    while (Date.now() < deadline && !port) {
      const match = output.match(/listening on http:\/\/0\.0\.0\.0:(\d+)/);
      if (match) port = Number(match[1]);
      else await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(port, "server should announce its assigned test port; output: " + output);
    const base = `http://127.0.0.1:${port}`;
    const mutation = await fetch(`${base}/api/builds`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-iz-admin-token": "test-admin-token" },
      body: JSON.stringify({ project: "must-not-queue" })
    });
    assert.equal(mutation.status, 503, "audit storage failure must fail closed");
    assert.deepEqual(await fetch(`${base}/api/builds`, {
      headers: { "x-iz-admin-token": "test-admin-token" }
    }).then(response => response.json()), [], "failed audit write must not mutate build state");
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await new Promise(resolve => child.once("exit", resolve));
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});
