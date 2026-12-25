import test from "node:test";
import assert from "node:assert/strict";
import { MockComputeProvider, HostCloudError } from "./control-plane.mjs";
import { assertComputeProvider, ComputeProviderAdapter } from "./provider-contract.mjs";

test("mock provider satisfies compute adapter contract", () => {
  assert.equal(assertComputeProvider(new MockComputeProvider()).listRegions().length, 1);
});

test("incomplete provider is rejected", () => {
  assert.throws(() => assertComputeProvider({ listRegions() {} }),
    (error) => error instanceof HostCloudError && error.code === "invalid_provider_adapter");
});

test("abstract adapter cannot silently pretend to provision", () => {
  const adapter = new ComputeProviderAdapter({ key: "future-provider" });
  assert.throws(() => adapter.createInstance(), /Not implemented/);
});
