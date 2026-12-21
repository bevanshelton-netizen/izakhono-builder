export type ResourceKind =
  | "compute.instance"
  | "compute.image"
  | "network.vpc"
  | "network.subnet"
  | "network.port"
  | "network.public_ip"
  | "network.firewall"
  | "storage.volume"
  | "storage.snapshot"
  | "storage.bucket";

export type ResourceState =
  | "requested" | "pending" | "provisioning" | "active"
  | "stopping" | "stopped" | "updating" | "deleting"
  | "deleted" | "error" | "unknown" | "drifted";

export interface CloudResource<TSpec = unknown, TStatus = unknown> {
  id: string;
  tenantId: string;
  projectId: string;
  kind: ResourceKind;
  name: string;
  regionId: string;
  desiredState: "present" | "absent";
  lifecycleState: ResourceState;
  spec: TSpec;
  status?: TStatus;
  providerBinding?: {
    adapterId: string;
    providerResourceId: string;
    providerRegion?: string;
    lastObservedAt?: string;
  };
  labels?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface InstanceSpec {
  imageId: string;
  flavorId: string;
  vcpus: number;
  memoryMiB: number;
  rootDiskGiB: number;
  networkIds: string[];
  sshKeyIds?: string[];
  userDataRef?: string;
  billingMode: "hourly" | "monthly";
}

export interface ValidationIssue {
  path: string;
  code: string;
  message: string;
}

const RESOURCE_KINDS = new Set<ResourceKind>([
  "compute.instance", "compute.image", "network.vpc", "network.subnet",
  "network.port", "network.public_ip", "network.firewall",
  "storage.volume", "storage.snapshot", "storage.bucket"
]);

const STATES = new Set<ResourceState>([
  "requested", "pending", "provisioning", "active", "stopping",
  "stopped", "updating", "deleting", "deleted", "error", "unknown", "drifted"
]);

const TRANSITIONS: Record<ResourceState, ReadonlySet<ResourceState>> = {
  requested: new Set(["pending", "error"]),
  pending: new Set(["provisioning", "active", "error", "unknown"]),
  provisioning: new Set(["active", "error", "unknown", "drifted"]),
  active: new Set(["stopping", "updating", "deleting", "error", "unknown", "drifted"]),
  stopping: new Set(["stopped", "active", "error", "unknown"]),
  stopped: new Set(["pending", "provisioning", "active", "updating", "deleting", "error", "unknown"]),
  updating: new Set(["active", "stopped", "error", "unknown", "drifted"]),
  deleting: new Set(["deleted", "error", "unknown"]),
  deleted: new Set(),
  error: new Set(["pending", "provisioning", "active", "deleting", "unknown"]),
  unknown: new Set(["pending", "provisioning", "active", "stopped", "deleting", "error", "drifted"]),
  drifted: new Set(["pending", "provisioning", "active", "stopped", "deleting", "error", "unknown"])
};

export function isResourceKind(value: unknown): value is ResourceKind {
  return typeof value === "string" && RESOURCE_KINDS.has(value as ResourceKind);
}

export function isResourceState(value: unknown): value is ResourceState {
  return typeof value === "string" && STATES.has(value as ResourceState);
}

export function validateInstanceSpec(value: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [{ path: "spec", code: "OBJECT_REQUIRED", message: "Instance spec must be an object." }];
  }
  const spec = value as Record<string, unknown>;
  for (const key of ["imageId", "flavorId"] as const) {
    if (typeof spec[key] !== "string" || !spec[key].trim()) {
      issues.push({ path: `spec.${key}`, code: "REQUIRED", message: `${key} is required.` });
    }
  }
  for (const [key, min] of [["vcpus", 1], ["memoryMiB", 256], ["rootDiskGiB", 1]] as const) {
    if (!Number.isSafeInteger(spec[key]) || Number(spec[key]) < min) {
      issues.push({ path: `spec.${key}`, code: "OUT_OF_RANGE", message: `${key} must be an integer of at least ${min}.` });
    }
  }
  if (!Array.isArray(spec.networkIds) || spec.networkIds.some(id => typeof id !== "string" || !id.trim())) {
    issues.push({ path: "spec.networkIds", code: "INVALID_LIST", message: "networkIds must be an array of non-empty IDs." });
  }
  if (spec.billingMode !== "hourly" && spec.billingMode !== "monthly") {
    issues.push({ path: "spec.billingMode", code: "INVALID_ENUM", message: "billingMode must be hourly or monthly." });
  }
  return issues;
}

export function validateCloudResource(value: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [{ path: "resource", code: "OBJECT_REQUIRED", message: "Cloud resource must be an object." }];
  }
  const resource = value as Record<string, unknown>;
  for (const key of ["id", "tenantId", "projectId", "name", "regionId"] as const) {
    if (typeof resource[key] !== "string" || !resource[key].trim()) {
      issues.push({ path: key, code: "REQUIRED", message: `${key} is required.` });
    }
  }
  if (!isResourceKind(resource.kind)) {
    issues.push({ path: "kind", code: "INVALID_ENUM", message: "kind is not a supported resource kind." });
  }
  if (resource.desiredState !== "present" && resource.desiredState !== "absent") {
    issues.push({ path: "desiredState", code: "INVALID_ENUM", message: "desiredState must be present or absent." });
  }
  if (!isResourceState(resource.lifecycleState)) {
    issues.push({ path: "lifecycleState", code: "INVALID_ENUM", message: "lifecycleState is not supported." });
  }
  for (const key of ["createdAt", "updatedAt"] as const) {
    if (typeof resource[key] !== "string" || !Number.isFinite(Date.parse(resource[key] as string))) {
      issues.push({ path: key, code: "INVALID_TIMESTAMP", message: `${key} must be a valid timestamp.` });
    }
  }
  if (!Number.isSafeInteger(resource.version) || Number(resource.version) < 1) {
    issues.push({ path: "version", code: "OUT_OF_RANGE", message: "version must be a positive safe integer." });
  }
  if (resource.providerBinding !== undefined) {
    const binding = resource.providerBinding;
    if (!binding || typeof binding !== "object" || Array.isArray(binding)) {
      issues.push({ path: "providerBinding", code: "OBJECT_REQUIRED", message: "providerBinding must be an object." });
    } else {
      const b = binding as Record<string, unknown>;
      for (const key of ["adapterId", "providerResourceId"] as const) {
        if (typeof b[key] !== "string" || !b[key].trim()) {
          issues.push({ path: `providerBinding.${key}`, code: "REQUIRED", message: `${key} is required.` });
        }
      }
    }
  }
  if (resource.labels !== undefined && (!resource.labels || typeof resource.labels !== "object" || Array.isArray(resource.labels))) {
    issues.push({ path: "labels", code: "INVALID_OBJECT", message: "labels must be a string map." });
  } else if (resource.labels && typeof resource.labels === "object") {
    for (const [key, label] of Object.entries(resource.labels as Record<string, unknown>)) {
      if (!key.trim() || typeof label !== "string") {
        issues.push({ path: `labels.${key}`, code: "INVALID_LABEL", message: "Label keys must be non-empty and values must be strings." });
      }
    }
  }
  return issues;
}

export function assertTransition(from: ResourceState, to: ResourceState): void {
  if (!isResourceState(from) || !isResourceState(to) || !TRANSITIONS[from].has(to)) {
    throw new Error(`Invalid resource state transition: ${from} -> ${to}`);
  }
}

export function transitionResource<TSpec, TStatus>(
  resource: CloudResource<TSpec, TStatus>,
  next: ResourceState,
  now = new Date().toISOString()
): CloudResource<TSpec, TStatus> {
  assertTransition(resource.lifecycleState, next);
  return { ...resource, lifecycleState: next, updatedAt: now, version: resource.version + 1 };
}
