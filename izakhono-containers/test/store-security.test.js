const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "iz-state-test-"));
process.env.IZ_STATE_FILE = path.join(root, "state", "state.json");
const { loadState, saveState, STATE_FILE } = require("../lib/store");

test("state persists atomically with restrictive file permissions", () => {
  try {
    const state = { nodes: [{ name: "node-a" }], builds: [] };
    saveState(state);
    assert.deepEqual(loadState({ nodes: [], builds: [], deployments: [] }), {
      nodes: [{ name: "node-a" }], builds: [], deployments: []
    });
    assert.equal(fs.statSync(STATE_FILE).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(STATE_FILE)).mode & 0o777, 0o700);
    assert.deepEqual(fs.readdirSync(path.dirname(STATE_FILE)), ["state.json"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("state load and save reject symlinked state files without touching targets", { skip: process.platform === "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-state-link-"));
  const target = path.join(dir, "target.json");
  const state = path.join(dir, "state.json");
  try {
    fs.writeFileSync(target, '{"protected":true}');
    fs.symlinkSync(target, state);
    assert.throws(() => loadState({}), /state_file_must_be_regular_file/);
    assert.throws(() => saveState({ changed: true }), /state_file_must_be_regular_file/);
    assert.equal(fs.readFileSync(target, "utf8"), '{"protected":true}');
    assert.equal(fs.lstatSync(state).isSymbolicLink(), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("state directory path rejects symbolic links", { skip: process.platform === "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-state-dir-link-"));
  const real = path.join(dir, "real");
  const linked = path.join(dir, "linked");
  try {
    fs.mkdirSync(real);
    fs.symlinkSync(real, linked, "dir");
    const child = path.join(linked, "state.json");
    const original = process.env.IZ_STATE_FILE;
    const modulePath = require.resolve("../lib/store");
    delete require.cache[modulePath];
    process.env.IZ_STATE_FILE = child;
    const isolated = require("../lib/store");
    assert.throws(() => isolated.saveState({}), /state_directory_must_be_real_directory/);
    process.env.IZ_STATE_FILE = original;
    delete require.cache[modulePath];
    require("../lib/store");
    assert.equal(fs.existsSync(path.join(real, "state.json")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
