import type { CloudResource, ResourceKind } from "./resource-contract";
import type { ProviderObservedResource, ReadOnlyProviderAdapter, ProviderContext } from "./provider-adapter";

export interface InventoryObservation {
  adapterId: string;
  observedAt: string;
  externalId: string;
  kind: ResourceKind;
  providerState: string;
  region: string;
  mappedResourceId?: string;
  classification: "managed" | "unmanaged";
}

export interface InventorySnapshot {
  mode: "read_only";
  adapterId: string;
  observedAt: string;
  observations: InventoryObservation[];
  nextCursor?: string;
}

export async function collectInventory(
  adapter: ReadOnlyProviderAdapter,
  context: ProviderContext,
  knownResources: CloudResource[]
): Promise<InventorySnapshot> {
  const page = await adapter.listResources(context);
  const byExternalId = new Map<string, CloudResource>();
  for (const resource of knownResources) {
    if (resource.providerBinding?.adapterId === adapter.id) {
      byExternalId.set(resource.providerBinding.providerResourceId, resource);
    }
  }
  const observations = page.items.map((item: ProviderObservedResource): InventoryObservation => {
    const known = byExternalId.get(item.externalId);
    return {
      adapterId: adapter.id,
      observedAt: item.observedAt,
      externalId: item.externalId,
      kind: item.kind,
      providerState: item.providerState,
      region: item.region,
      ...(known ? { mappedResourceId: known.id, classification: "managed" as const } : { classification: "unmanaged" as const })
    };
  });
  return {
    mode: "read_only",
    adapterId: adapter.id,
    observedAt: new Date().toISOString(),
    observations,
    ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
  };
}

export interface DryRunInput {
  tenantId: string;
  projectId: string;
  regionId: string;
  kind: ResourceKind;
  requestedCapabilities: string[];
  inventoryObservedAt?: string;
  inventoryCapabilities: string[];
  priceAvailable: boolean;
  quotaAvailable: boolean;
}

export interface DryRunPlan {
  mode: "dry_run";
  permittedToProceed: boolean;
  blockers: string[];
  requested: Pick<DryRunInput, "tenantId" | "projectId" | "regionId" | "kind">;
  inventoryObservedAt?: string;
  providerMutationPerformed: false;
}

export function createDryRunPlan(input: DryRunInput): DryRunPlan {
  const blockers: string[] = [];
  if (!input.tenantId.trim() || !input.projectId.trim()) blockers.push("TENANT_OR_PROJECT_REQUIRED");
  if (!input.regionId.trim()) blockers.push("REGION_REQUIRED");
  if (!input.inventoryObservedAt) blockers.push("INVENTORY_NOT_OBSERVED");
  if (!input.priceAvailable) blockers.push("PRICE_UNAVAILABLE");
  if (!input.quotaAvailable) blockers.push("QUOTA_UNAVAILABLE");
  if (!input.inventoryCapabilities.includes(input.kind)) blockers.push("RESOURCE_KIND_UNSUPPORTED");
  for (const capability of input.requestedCapabilities) {
    if (!input.inventoryCapabilities.includes(capability)) blockers.push(`CAPABILITY_UNSUPPORTED:${capability}`);
  }
  return {
    mode: "dry_run",
    permittedToProceed: blockers.length === 0,
    blockers,
    requested: {
      tenantId: input.tenantId,
      projectId: input.projectId,
      regionId: input.regionId,
      kind: input.kind
    },
    ...(input.inventoryObservedAt ? { inventoryObservedAt: input.inventoryObservedAt } : {}),
    providerMutationPerformed: false
  };
}
