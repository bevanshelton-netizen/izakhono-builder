import { authorize, type FortressPrincipal } from '../../fortress-security/src/access-control';
import type { CreatorPermission, CreatorResourceScope } from './fortress-route-policy';
import {
  resolveAssetOwnership,
  resolveJobOwnership,
  resolveProjectOwnership,
  resolveRenderOwnership,
  type CreatorOwnershipStore,
  type OwnershipResolution,
} from './resource-ownership';

export type CreatorResourceAuthorization =
  | { ok: true; tenantId: string; projectId: string; resourceId: string }
  | { ok: false; reason: string };

/**
 * Shared authorization primitive for resource-scoped Creator handlers.
 * Call only after the route has been classified and the FORTRESS session
 * has been cryptographically verified and introspected.
 */
export async function authorizeCreatorResource(
  store: CreatorOwnershipStore,
  principal: FortressPrincipal,
  permission: CreatorPermission,
  scope: CreatorResourceScope,
  resourceId: string,
  job?: { provider: string; externalId: string },
): Promise<CreatorResourceAuthorization> {
  let ownership: OwnershipResolution;
  switch (scope) {
    case 'project-id':
      ownership = await resolveProjectOwnership(store, resourceId);
      break;
    case 'asset-id':
      ownership = await resolveAssetOwnership(store, resourceId);
      break;
    case 'render-id':
      ownership = await resolveRenderOwnership(store, resourceId);
      break;
    case 'job-id':
      if (!job) return { ok: false, reason: 'invalid-job-reference' };
      ownership = await resolveJobOwnership(store, job.provider, job.externalId);
      break;
    default:
      return { ok: false, reason: 'resource-scope-requires-dedicated-handler' };
  }
  if (!ownership.ok) return ownership;
  try {
    authorize(principal, ownership.tenantId, permission);
  } catch {
    return { ok: false, reason: 'fortress-authorization-denied' };
  }
  return ownership;
}
