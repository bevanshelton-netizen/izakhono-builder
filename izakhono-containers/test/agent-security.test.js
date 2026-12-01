const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-agent-security-"));
const credentialFile = path.join(tempDir, "private", "node-credential");
process.env.IZ_NODE_CREDENTIAL_FILE = credentialFile;
process.env.IZ_CONTROL_URL = "http://127.0.0.1:8080";
const agent = require("../engine/agent");
const credential = "a".repeat(64);

test("node agent persists credentials with restrictive permissions and reloads them", () => {
  try {
    agent.saveCredential(credential);
    assert.equal(agent.loadCredential(), credential);
    assert.equal(fs.readFileSync(credentialFile, "utf8").trim(), credential);
    assert.equal(fs.existsSync(credentialFile + ".tmp"), false, "atomic temporary file should be renamed away");
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(path.dirname(credentialFile)).mode & 0o777, 0o700);
      assert.equal(fs.statSync(credentialFile).mode & 0o777, 0o600);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("node agent rejects malformed credentials instead of persisting them", () => {
  assert.throws(() => agent.saveCredential("not-a-valid-token"), /invalid_node_credential_received/);
});

test("node agent rejects remote plain HTTP before opening a request", async () => {
  const original = process.env.IZ_CONTROL_URL;
  process.env.IZ_CONTROL_URL = "http://control.example.test";
  // request() resolves its base URL at module load, so load an isolated copy with the remote URL.
  const modulePath = require.resolve("../engine/agent");
  delete require.cache[modulePath];
  const remoteAgent = require("../engine/agent");
  try {
    await assert.rejects(remoteAgent.request("POST", "/heartbeat", {}, credential), /https_required_for_remote_control_plane/);
  } finally {
    delete require.cache[modulePath];
    process.env.IZ_CONTROL_URL = original;
    require("../engine/agent");
  }
});
