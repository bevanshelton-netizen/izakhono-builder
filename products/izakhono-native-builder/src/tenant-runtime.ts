import {
  resolveCustomerSession,
  resolveCustomerTenantScope,
  type CustomerAuthDB,
} from "../../../src/customer-auth.js";
import {
  BuilderError,
  NativeBuilderCore,
  type BuilderClock,
  type PlatformStackCapabilityResolver,
  type BuilderProject,
  type BuildRequest,
  type BuildJob,
} from "./index.js";
import { D1BuilderStore, type D1Database } from "./d1-store.js";

export interface TenantScopedBuilderOperations {
  registerProject(input: Omit<BuilderProject, "createdAt" | "updatedAt">): Promise<BuilderProject>;
  requestBuild(input: BuildRequest): Promise<BuildJob>;
  approveJob(jobId: string): Promise<BuildJob>;
  cancel(jobId: string): Promise<BuildJob>;
}

export interface TenantScopedBuilderRuntime {
  core: TenantScopedBuilderOperations;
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
  sessionToken: string,
  requestedTenantId: string,
  clock: BuilderClock,
  capabilities?: PlatformStackCapabilityResolver,
): Promise<TenantScopedBuilderRuntime> {
  const identity = await resolveCustomerSession(db, sessionToken);
  if (!identity) {
    throw new BuilderError("A valid active customer session is required.", "CUSTOMER_SESSION_REQUIRED");
  }
  const membership = await resolveCustomerTenantScope(db, identity, requestedTenantId);
  if (!membership) {
    throw new BuilderError(
      "An active customer session and tenant membership are required.",
      "TENANT_ACCESS_DENIED",
    );
  }

  const store = new D1BuilderStore(db, membership.tenant_id);
  const domain = new NativeBuilderCore(store, clock, capabilities);
  const mayWrite = membership.role !== "viewer";
  const mayAdminister = membership.role === "owner" || membership.role === "admin";
  const forbidden = () => new BuilderError(
    "This tenant role is not permitted to perform that Builder action.",
    "TENANT_ROLE_FORBIDDEN",
  );

  // Expose a narrow customer-facing facade, not the unrestricted domain core.
  // Customer identities cannot advance internal worker states or supply their
  // own requester/approver identity, tenant scope, or low-risk classification.
  const core: TenantScopedBuilderOperations = {
    async registerProject(input) {
      if (!mayWrite) throw forbidden();
      return await domain.registerProject({ ...input, tenantId: membership.tenant_id });
    },
    async requestBuild(input) {
      if (!mayWrite) throw forbidden();
      return await domain.requestBuild({
        ...input,
        requestedBy: identity.id,
        risk: "external",
        ...(input.applicationKind ? { tenantId: membership.tenant_id } : { tenantId: undefined }),
      });
    },
    async approveJob(jobId) {
      if (!mayAdminister) throw forbidden();
      return await domain.approveJob(jobId, identity.id);
    },
    async cancel(jobId) {
      if (!mayAdminister) throw forbidden();
      return await domain.cancel(jobId, identity.id);
    },
  };

  return { core, tenant: membership };
}
