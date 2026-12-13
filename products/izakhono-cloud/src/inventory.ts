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
  pagesRead: number;
  observations: InventoryObservation[];
  nextCursor?: string;
}

export interface InventoryOptions {
  /** Safety bound; inventory never follows a provider cursor indefinitely. */
  maxPages?: number;
}

export async function collectInventory(
  adapter: ReadOnlyProviderAdapter,
  context: ProviderContext,
  knownResources: CloudResource[],
  options: InventoryOptions = {}
): Promise<InventorySnapshot> {
  const maxPages = options.maxPages ?? 100;
  if (!Number.isSafeInteger(maxPages) || maxPages < 1 || maxPages > 1000) {
    throw new Error("maxPages must be an integer between 1 and 1000.");
  }

  // Only bind resources owned by the tenant/project represented by this context.
  // A matching provider ID alone is not sufficient to establish ownership.
  const byExternalId = new Map<string, CloudResource>();
  for (const resource of knownResources) {
    if (
      resource.tenantId === context.tenantRef &&
      resource.projectId === context.projectRef &&
      resource.providerBinding?.adapterId === adapter.id
    ) {
      byExternalId.set(resource.providerBinding.providerResourceId, resource);
    }
  }

  const observations: InventoryObservation[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let pagesRead = 0;
  let nextCursor: string | undefined;

  while (pagesRead < maxPages) {
    const page = await adapter.listResources(context, cursor);
    pagesRead += 1;
    for (const item of page.items) {
      const known = byExternalId.get(item.externalId);
      observations.push({
        adapterId: adapter.id,
        observedAt: item.observedAt,
        externalId: item.externalId,
        kind: item.kind,
        providerState: item.providerState,
        region: item.region,
        ...(known ? { mappedResourceId: known.id, classification: "managed" as const } : { classification: "unmanaged" as const })
      });
    }

    if (!page.nextCursor) {
      nextCursor = undefined;
      break;
    }
    if (seenCursors.has(page.nextCursor) || page.nextCursor === cursor) {
      throw new Error("Provider inventory returned a repeated pagination cursor.");
    }
    seenCursors.add(page.nextCursor);
    cursor = page.nextCursor;
    nextCursor = page.nextCursor;
  }

  return {
    mode: "read_only",
    adapterId: adapter.id,
    observedAt: new Date().toISOString(),
    pagesRead,
    observations,
    ...(nextCursor ? { nextCursor } : {})
  };
}

export interface DryRunInput {
  tenantId: string;
  projectId: string;
  regionId: string;
  kind: ResourceKind;
  requestedCapabilities: string[];
  inventoryObservedAt?: string;
  inventoryResourceKinds: ResourceKind[];
  inventoryFeatures: string[];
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
  if (!input.inventoryObservedAt || !Number.isFinite(Date.parse(input.inventoryObservedAt))) blockers.push("INVENTORY_NOT_OBSERVED");
  if (!input.priceAvailable) blockers.push("PRICE_UNAVAILABLE");
  if (!input.quotaAvailable) blockers.push("QUOTA_UNAVAILABLE");
  if (!input.inventoryResourceKinds.includes(input.kind)) blockers.push("RESOURCE_KIND_UNSUPPORTED");
  for (const capability of input.requestedCapabilities) {
    if (!input.inventoryFeatures.includes(capability)) blockers.push(`CAPABILITY_UNSUPPORTED:${capability}`);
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
