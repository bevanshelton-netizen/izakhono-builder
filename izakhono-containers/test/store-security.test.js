const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function loadStore(file) {
  const previous = process.env.IZ_STATE_FILE;
  const modulePath = require.resolve("../lib/store");
  delete require.cache[modulePath];
  process.env.IZ_STATE_FILE = file;
  const store = require("../lib/store");
  return {
    ...store,
    restore() {
      if (previous === undefined) delete process.env.IZ_STATE_FILE;
      else process.env.IZ_STATE_FILE = previous;
      delete require.cache[modulePath];
      require("../lib/store");
    }
  };
}

test("state persists atomically with restrictive file permissions", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "iz-state-test-"));
  const file = path.join(root, "state", "state.json");
  const store = loadStore(file);
  try {
    const state = { nodes: [{ name: "node-a" }], builds: [] };
    store.saveState(state);
    assert.deepEqual(store.loadState({ nodes: [], builds: [], deployments: [] }), {
      nodes: [{ name: "node-a" }], builds: [], deployments: []
    });
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ["state.json"]);
  } finally {
    store.restore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("state load and save reject symlinked state files without touching targets", { skip: process.platform === "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-state-link-"));
  const target = path.join(dir, "target.json");
  const file = path.join(dir, "state.json");
  const store = loadStore(file);
  try {
    fs.writeFileSync(target, '{"protected":true}');
    fs.symlinkSync(target, file);
    assert.throws(() => store.loadState({}), /state_file_must_be_regular_file/);
    assert.throws(() => store.saveState({ changed: true }), /state_file_must_be_regular_file/);
    assert.equal(fs.readFileSync(target, "utf8"), '{"protected":true}');
    assert.equal(fs.lstatSync(file).isSymbolicLink(), true);
  } finally {
    store.restore();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("state directory path rejects symbolic links", { skip: process.platform === "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iz-state-dir-link-"));
  const real = path.join(dir, "real");
  const linked = path.join(dir, "linked");
  const file = path.join(linked, "state.json");
  try {
    fs.mkdirSync(real);
    fs.symlinkSync(real, linked, "dir");
    const store = loadStore(file);
    assert.throws(() => store.saveState({}), /state_directory_must_be_real_directory/);
    store.restore();
    assert.equal(fs.existsSync(path.join(real, "state.json")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
