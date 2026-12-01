const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-agent-security-"));
const credentialFile = path.join(tempDir, "private", "node-credential");
process.env.IZ_NODE_CREDENTIAL_FILE = credentialFile;
process.env.IZ_CONTROL_URL = "http://127.0.0.1:8080";
process.env.IZ_ALLOWED_IMAGE_REGISTRIES = "registry.example.test,localhost:5000";
const agent = require("../engine/agent");
const credential = "a".repeat(64);

test("node agent persists credentials with restrictive permissions and reloads them", () => {
  try {
    agent.saveCredential(credential);
    assert.equal(agent.loadCredential(), credential);
    assert.equal(fs.readFileSync(credentialFile, "utf8").trim(), credential);
    assert.equal(fs.readdirSync(path.dirname(credentialFile)).some(name => name.endsWith(".tmp")), false, "temporary credential file should be renamed away");
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(path.dirname(credentialFile)).mode & 0o777, 0o700);
      assert.equal(fs.statSync(credentialFile).mode & 0o777, 0o600);
    }
    if (process.platform !== "win32") {
      const target = path.join(tempDir, "must-not-be-overwritten");
      fs.writeFileSync(target, "keep-this-content");
      fs.unlinkSync(credentialFile);
      fs.symlinkSync(target, credentialFile);
      agent.saveCredential("b".repeat(64));
      assert.equal(fs.readFileSync(target, "utf8"), "keep-this-content", "credential write must not follow a pre-existing symlink");
      assert.equal(fs.readFileSync(credentialFile, "utf8").trim(), "b".repeat(64));
      assert.equal(fs.lstatSync(credentialFile).isSymbolicLink(), false, "credential path should be replaced by a regular file");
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

test("container launch arguments enforce resource and privilege limits", () => {
  const { args, containerName } = agent.buildDockerArgs({
    id: "1234567890abcdef",
    image: "registry.example.test/team/node@sha256:" + "a".repeat(64),
    port: 3000
  });
  assert.equal(containerName, "iz-1234567890ab");
  for (const required of [
    "--memory", "512m", "--cpus", "1", "--pids-limit", "256",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges:true",
    "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m"
  ]) assert.ok(args.includes(required), `missing container restriction: ${required}`);
  assert.ok(args.includes("-p"));
  assert.equal(args.at(-1), "registry.example.test/team/node@sha256:" + "a".repeat(64));
});

test("container launch rejects unsafe, unpinned, and unapproved image references", () => {
  const id = "1234567890abcdef";
  assert.throws(() => agent.buildDockerArgs({ id: "short", image: "registry.example.test/team/app@sha256:" + "a".repeat(64) }), /invalid_workload_id/);
  assert.throws(() => agent.buildDockerArgs({ id, image: "--privileged" }), /image_must_be_fully_qualified_and_digest_pinned/);
  assert.throws(() => agent.buildDockerArgs({ id, image: "docker.io/library/node:22" }), /image_must_be_fully_qualified_and_digest_pinned/);
  assert.throws(() => agent.buildDockerArgs({ id, image: "untrusted.example.test/team/app@sha256:" + "a".repeat(64) }), /image_registry_not_allowed/);
  assert.throws(() => agent.buildDockerArgs({ id, image: "registry.example.test/team/app:latest" }), /image_must_be_fully_qualified_and_digest_pinned/);
  assert.throws(() => agent.buildDockerArgs({ id, image: "registry.example.test/team/../app@sha256:" + "a".repeat(64) }), /image_must_be_fully_qualified_and_digest_pinned/);
  assert.throws(() => agent.buildDockerArgs({ id, image: "registry.example.test/team/app@sha256:" + "a".repeat(64), port: 70000 }), /invalid_workload_port/);
  const previous = process.env.IZ_ALLOWED_IMAGE_REGISTRIES;
  delete process.env.IZ_ALLOWED_IMAGE_REGISTRIES;
  try {
    assert.throws(() => agent.buildDockerArgs({ id, image: "registry.example.test/team/app@sha256:" + "a".repeat(64) }), /image_registry_not_allowed/);
  } finally {
    process.env.IZ_ALLOWED_IMAGE_REGISTRIES = previous;
  }
});