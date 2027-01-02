import type { CreatorAsset, CreatorProject, CreatorRender } from './project-store';

export type OwnershipResolution =
  | { ok: true; tenantId: string; projectId: string; resourceId: string }
  | { ok: false; reason: 'not-found' | 'missing-project' | 'missing-tenant' | 'ambiguous-job' | 'invalid-record' };

export interface CreatorOwnershipStore {
  getProject(id: string): Promise<CreatorProject | null>;
  getAsset(id: string): Promise<CreatorAsset | null>;
  getRender(id: string): Promise<CreatorRender | null>;
  listAssetsByExternalId(provider: string, externalId: string): Promise<CreatorAsset[]>;
}

/**
 * Tenant identity is read only from persisted project metadata, never from
 * request parameters, URL claims, or client-supplied tenant headers.
 * Legacy projects without a trusted tenant marker intentionally fail closed.
 */
export function storedProjectTenant(project: CreatorProject): string | null {
  if (!project || typeof project.id !== 'string' || !project.id) return null;
  const data = project.packageData as Record<string, unknown> | null;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const production = data.cinematicProduction as { metadata?: { tenantId?: unknown } } | undefined;
  const candidate = production?.metadata?.tenantId ?? data.tenantId;
  return typeof candidate === 'string' && candidate.trim().length > 0 && candidate.length <= 200
    ? candidate
    : null;
}

async function resolveProject(store: CreatorOwnershipStore, projectId: string, resourceId: string): Promise<OwnershipResolution> {
  if (!projectId || projectId.length > 200) return { ok: false, reason: 'invalid-record' };
  const project = await store.getProject(projectId);
  if (!project) return { ok: false, reason: 'missing-project' };
  const tenantId = storedProjectTenant(project);
  if (!tenantId) return { ok: false, reason: 'missing-tenant' };
  return { ok: true, tenantId, projectId, resourceId };
}

export async function resolveProjectOwnership(store: CreatorOwnershipStore, projectId: string): Promise<OwnershipResolution> {
  return resolveProject(store, projectId, projectId);
}

export async function resolveAssetOwnership(store: CreatorOwnershipStore, assetId: string): Promise<OwnershipResolution> {
  const asset: CreatorAsset | null = await store.getAsset(assetId);
  if (!asset) return { ok: false, reason: 'not-found' };
  return resolveProject(store, asset.projectId, asset.id);
}

export async function resolveRenderOwnership(store: CreatorOwnershipStore, renderId: string): Promise<OwnershipResolution> {
  const render: CreatorRender | null = await store.getRender(renderId);
  if (!render) return { ok: false, reason: 'not-found' };
  return resolveProject(store, render.projectId, render.id);
}

export async function resolveJobOwnership(store: CreatorOwnershipStore, provider: string, externalId: string): Promise<OwnershipResolution> {
  if (!provider || !externalId || provider.length > 100 || externalId.length > 300)
    return { ok: false, reason: 'invalid-record' };
  const matches = await store.listAssetsByExternalId(provider, externalId);
  if (matches.length === 0) return { ok: false, reason: 'not-found' };
  if (matches.length !== 1) return { ok: false, reason: 'ambiguous-job' };
  return resolveProject(store, matches[0].projectId, matches[0].id);
}
