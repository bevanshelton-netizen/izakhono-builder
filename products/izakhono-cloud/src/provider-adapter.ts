import type { ResourceKind } from "./resource-contract";

export interface ProviderCapabilities {
  adapterId: string;
  providerName: string;
  regions: string[];
  resourceKinds: ResourceKind[];
  operations: Record<string, string[]>;
  features: string[];
  observedAt: string;
}

export interface ProviderContext {
  requestId: string;
  tenantRef: string;
  projectRef: string;
  region: string;
  credentialRef: string;
}

export interface ProviderObservedResource {
  externalId: string;
  kind: ResourceKind;
  providerState: string;
  region: string;
  observedAt: string;
  capacity?: Record<string, number | string>;
  tags?: Record<string, string>;
}

export interface ProviderInventoryPage {
  items: ProviderObservedResource[];
  nextCursor?: string;
}

export interface ReadOnlyProviderAdapter {
  readonly id: string;
  discoverCapabilities(context: ProviderContext): Promise<ProviderCapabilities>;
  listResources(context: ProviderContext, cursor?: string): Promise<ProviderInventoryPage>;
  getResource(context: ProviderContext, externalId: string): Promise<ProviderObservedResource>;
  healthCheck(context: ProviderContext): Promise<{
    healthy: boolean;
    checkedAt: string;
    code?: string;
  }>;
}

/**
 * Deliberately read-only V1 boundary. No create/update/delete or arbitrary-command
 * method is exposed here. A mutating adapter must be introduced in a later,
 * separately approved implementation phase.
 */
