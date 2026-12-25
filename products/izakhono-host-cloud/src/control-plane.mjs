import { randomUUID } from "node:crypto";

const clone = (value) => structuredClone(value);
const now = () => new Date().toISOString();

export class HostCloudError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "HostCloudError";
    this.code = code;
  }
}

/**
 * Deterministic, in-memory provider used for local development and contract tests.
 * It cannot create external infrastructure or incur provider charges.
 */
export class MockComputeProvider {
  #instances = new Map();

  listRegions() {
    return [{ id: "mock-region-1", name: "Mock Region 1", country: "ZZ" }];
  }

  listSizes() {
    return [
      { id: "mock-small", vcpu: 1, ramMiB: 2048, diskGiB: 25, hourly: 0.01, monthly: 7.30, currency: "USD" },
      { id: "mock-medium", vcpu: 2, ramMiB: 4096, diskGiB: 60, hourly: 0.025, monthly: 18.25, currency: "USD" }
    ];
  }

  listImages() {
    return [{ id: "ubuntu-24.04", label: "Ubuntu 24.04 LTS", family: "linux" }];
  }

  listInstances() {
    return [...this.#instances.values()].map(clone);
  }

  getInstance(id) {
    const instance = this.#instances.get(id);
    if (!instance) throw new HostCloudError("resource_not_found", "Instance not found.");
    return clone(instance);
  }

  createInstance(input) {
    const size = this.listSizes().find((item) => item.id === input.sizeId);
    const region = this.listRegions().find((item) => item.id === input.regionId);
    const image = this.listImages().find((item) => item.id === input.imageId);
    if (!size || !region || !image) throw new HostCloudError("validation_error", "Unsupported mock region, size or image.");
    const instance = {
      providerId: `mock_${randomUUID()}`,
      name: input.name,
      sizeId: size.id,
      regionId: region.id,
      imageId: image.id,
      state: "running",
      createdAt: now()
    };
    this.#instances.set(instance.providerId, instance);
    return clone(instance);
  }

  setPower(id, state) {
    const instance = this.#instances.get(id);
    if (!instance) throw new HostCloudError("resource_not_found", "Instance not found.");
    instance.state = state;
    return clone(instance);
  }

  deleteInstance(id) {
    if (!this.#instances.delete(id)) throw new HostCloudError("resource_not_found", "Instance not found.");
  }
}

/**
 * IZAKHONO-owned domain/control-plane facade. Provider locators stay private.
 * Production persistence, OIDC/FORTRESS adapters and real providers are separate
 * integrations and are intentionally not simulated as complete here.
 */
export class HostCloudControlPlane {
  #provider;
  #resources = new Map();
  #idempotency = new Map();
  #audit = [];

  constructor({ provider = new MockComputeProvider(), clock = now } = {}) {
    this.#provider = provider;
    this.clock = clock;
  }

  clock;

  catalogue() {
    return {
      regions: this.#provider.listRegions(),
      sizes: this.#provider.listSizes(),
      images: this.#provider.listImages()
    };
  }

  previewInstance({ tenantId, projectId, sizeId }) {
    this.#requireScope(tenantId, projectId);
    const size = this.#provider.listSizes().find((item) => item.id === sizeId);
    if (!size) throw new HostCloudError("validation_error", "Unknown instance size.");
    return {
      provider: "mock",
      sizeId,
      hourly: size.hourly,
      monthly: size.monthly,
      currency: size.currency,
      billingPeriod: "monthly",
      billable: false,
      note: "Mock-provider estimate only; not a live quote."
    };
  }

  createInstance({ tenantId, projectId, name, sizeId, regionId, imageId, idempotencyKey, costApproval }) {
    this.#requireScope(tenantId, projectId);
    if (!idempotencyKey || typeof idempotencyKey !== "string") {
      throw new HostCloudError("validation_error", "Idempotency key is required.");
    }
    const key = `${tenantId}:${projectId}:${idempotencyKey}`;
    if (this.#idempotency.has(key)) return clone(this.#idempotency.get(key));

    if (!name || !/^[a-zA-Z0-9][a-zA-Z0-9-]{1,62}$/.test(name)) {
      throw new HostCloudError("validation_error", "Instance name must be 2–63 safe characters.");
    }
    const size = this.#provider.listSizes().find((item) => item.id === sizeId);
    if (!size) throw new HostCloudError("validation_error", "Unknown instance size.");
    if (!costApproval || costApproval.approved !== true ||
        costApproval.amount !== size.monthly ||
        costApproval.currency !== size.currency ||
        costApproval.billingPeriod !== "monthly") {
      throw new HostCloudError("cost_approval_required", "Exact monthly cost approval is required.");
    }

    const providerInstance = this.#provider.createInstance({ name, sizeId, regionId, imageId });
    const resource = {
      id: `ihc_${randomUUID()}`,
      tenantId,
      projectId,
      kind: "compute.instance",
      name,
      regionId,
      sizeId,
      imageId,
      state: providerInstance.state,
      provider: "mock",
      createdAt: this.clock(),
      updatedAt: this.clock(),
      labels: {}
    };
    // Provider IDs are deliberately held in a private map, never returned in resource objects.
    this.#resources.set(resource.id, { resource, providerId: providerInstance.providerId });
    this.#idempotency.set(key, resource);
    this.#record("instance.created", tenantId, projectId, resource.id);
    return clone(resource);
  }

  listInstances({ tenantId, projectId }) {
    this.#requireScope(tenantId, projectId);
    return [...this.#resources.values()]
      .map(({ resource }) => resource)
      .filter((resource) => resource.tenantId === tenantId && resource.projectId === projectId)
      .map(clone);
  }

  powerInstance({ tenantId, projectId, resourceId, action }) {
    const entry = this.#ownedResource({ tenantId, projectId, resourceId });
    if (!["power-on", "power-off", "reboot"].includes(action)) {
      throw new HostCloudError("validation_error", "Unsupported instance action.");
    }
    const state = action === "power-off" ? "stopped" : "running";
    const observed = this.#provider.setPower(entry.providerId, state);
    entry.resource.state = observed.state;
    entry.resource.updatedAt = this.clock();
    this.#record(`instance.${action}`, tenantId, projectId, resourceId);
    return clone(entry.resource);
  }

  deleteInstance({ tenantId, projectId, resourceId, confirm = false }) {
    if (confirm !== true) throw new HostCloudError("confirmation_required", "Explicit deletion confirmation is required.");
    const entry = this.#ownedResource({ tenantId, projectId, resourceId });
    this.#provider.deleteInstance(entry.providerId);
    entry.resource.state = "deleted";
    entry.resource.updatedAt = this.clock();
    this.#record("instance.deleted", tenantId, projectId, resourceId);
    return clone(entry.resource);
  }

  auditEvents({ tenantId, projectId }) {
    this.#requireScope(tenantId, projectId);
    return this.#audit
      .filter((event) => event.tenantId === tenantId && event.projectId === projectId)
      .map(clone);
  }

  #requireScope(tenantId, projectId) {
    if (typeof tenantId !== "string" || !tenantId || typeof projectId !== "string" || !projectId) {
      throw new HostCloudError("validation_error", "Tenant and project scope are required.");
    }
  }

  #ownedResource({ tenantId, projectId, resourceId }) {
    const entry = this.#resources.get(resourceId);
    if (!entry || entry.resource.tenantId !== tenantId || entry.resource.projectId !== projectId) {
      throw new HostCloudError("resource_not_found", "Resource not found.");
    }
    return entry;
  }

  #record(type, tenantId, projectId, resourceId) {
    this.#audit.push({ id: randomUUID(), type, tenantId, projectId, resourceId, at: this.clock() });
  }
}
