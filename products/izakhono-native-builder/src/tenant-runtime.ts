import {
  resolveCustomerTenantScope,
  type CustomerAuthDB,
  type CustomerIdentity,
} from "../../../src/customer-auth.js";
import {
  BuilderError,
  NativeBuilderCore,
  type BuilderClock,
  type PlatformStackCapabilityResolver,
} from "./index.js";
import { D1BuilderStore, type D1Database } from "./d1-store.js";

export interface TenantScopedBuilderRuntime {
  core: NativeBuilderCore;
  tenant: {
    tenant_id: string;
    tenant_name: string;
    role: "owner" | "admin" | "member" | "viewer";
  };
}

/**
 * Creates a tenant-bound Builder core only after a verified customer identity
 * has been checked against an active tenant membership. The tenant ID is a
 * selector, not an authorization credential.
 */
export async function createTenantScopedBuilderRuntime(
  db: D1Database & CustomerAuthDB,
  identity: CustomerIdentity,
  requestedTenantId: string,
  clock: BuilderClock,
  capabilities?: PlatformStackCapabilityResolver,
): Promise<TenantScopedBuilderRuntime> {
  const membership = await resolveCustomerTenantScope(db, identity, requestedTenantId);
  if (!membership) {
    throw new BuilderError(
      "An active customer session and tenant membership are required.",
      "TENANT_ACCESS_DENIED",
    );
  }

  const store = new D1BuilderStore(db, membership.tenant_id);
  return {
    core: new NativeBuilderCore(store, clock, capabilities),
    tenant: membership,
  };
}
