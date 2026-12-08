import { HostCloudError } from "./control-plane.mjs";

const required = ["listRegions", "listSizes", "listImages", "listInstances", "createInstance", "getInstance", "setPower", "deleteInstance"];

export function assertComputeProvider(provider) {
  const missing = required.filter((method) => typeof provider?.[method] !== "function");
  if (missing.length) {
    throw new HostCloudError("invalid_provider_adapter", `Compute provider missing methods: ${missing.join(", ")}`);
  }
  return provider;
}

/**
 * Provider adapter boundary. Implementations must normalize provider responses,
 * keep credentials private, support idempotent reconciliation, and never return
 * secret material. The mock adapter is the only implementation enabled in v1.
 */
export class ComputeProviderAdapter {
  constructor({ key }) {
    if (!key || typeof key !== "string") throw new TypeError("Provider key is required.");
    this.key = key;
  }

  listRegions() { throw new Error("Not implemented"); }
  listSizes() { throw new Error("Not implemented"); }
  listImages() { throw new Error("Not implemented"); }
  listInstances() { throw new Error("Not implemented"); }
  createInstance() { throw new Error("Not implemented"); }
  getInstance() { throw new Error("Not implemented"); }
  setPower() { throw new Error("Not implemented"); }
  deleteInstance() { throw new Error("Not implemented"); }
}
