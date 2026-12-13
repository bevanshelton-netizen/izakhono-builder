import test from "node:test";
import assert from "node:assert/strict";
import {
  createRuntimeAdapter,
  DisabledRuntimeAdapter,
  RuntimeUnavailableError
} from "../runtime-adapter.mjs";

test("default runtime adapter is disabled and disconnected", () => {
  const adapter = createRuntimeAdapter({ provider: "none" });
  assert.ok(adapter instanceof DisabledRuntimeAdapter);
  assert.deepEqual(adapter.status(), {
    provider: "none",
    enabled: false,
    connected: false,
    state: "disabled",
    reason: "runtime-adapter-disabled"
  });
});

test("Incus selection remains disabled even when a caller requests it", () => {
  const adapter = createRuntimeAdapter({ provider: "incus" });
  assert.equal(adapter.status().provider, "incus");
  assert.equal(adapter.status().enabled, false);
  assert.equal(adapter.status().connected, false);
});

test("all runtime operations fail closed without side effects", async () => {
  const adapter = createRuntimeAdapter({ provider: "incus" });
  for (const operation of ["inspect", "listInstances", "createInstance", "deleteInstance"]) {
    await assert.rejects(adapter[operation](), error => {
      assert.ok(error instanceof RuntimeUnavailableError);
      assert.equal(error.code, "runtime-adapter-disabled");
      return true;
    });
  }
});

test("unknown providers are rejected rather than silently selected", () => {
  assert.throws(() => createRuntimeAdapter({ provider: "unknown-cloud" }), {
    name: "TypeError",
    message: "unsupported-runtime-provider"
  });
});
