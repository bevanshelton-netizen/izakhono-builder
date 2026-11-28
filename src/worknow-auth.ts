import { resolveCustomerSession, type CustomerAuthDB } from "./customer-auth";

export type WorknowCustomerRole = "candidate" | "owner" | "admin" | "recruiter" | "viewer";

export interface WorknowAuthenticatedActor {
  subjectId: string;
  tenantId: string;
  role: WorknowCustomerRole;
}

/**
 * Resolves a WORKNOW actor from a verified IZAKHONO customer session and an
 * active, persisted tenant membership. requestedTenantId is only a selector:
 * it grants nothing unless the database confirms the membership.
 *
 * The caller must obtain sessionToken from the configured secure session
 * cookie/header parser; never accept it from JSON request bodies.
 */
export async function resolveWorknowActor(
  db: CustomerAuthDB,
  sessionToken: string,
  requestedTenantId: string,
  now = new Date(),
): Promise<WorknowAuthenticatedActor | null> {
  if (!sessionToken || !requestedTenantId?.trim() || requestedTenantId.length > 128) return null;
  const customer = await resolveCustomerSession(db, sessionToken, now);
  if (!customer || customer.status !== "active") return null;

  const membership = await db.prepare(
    `SELECT role FROM worknow_customer_tenant_memberships
     WHERE customer_id=? AND tenant_id=? AND status='active'
     LIMIT 1`,
  ).bind(customer.id, requestedTenantId).first<{ role: string }>();
  if (!membership) return null;
  const roles: WorknowCustomerRole[] = ["candidate", "owner", "admin", "recruiter", "viewer"];
  if (!roles.includes(membership.role as WorknowCustomerRole)) return null;
  return { subjectId: customer.id, tenantId: requestedTenantId, role: membership.role as WorknowCustomerRole };
}


/**
 * Candidate authentication does not require WORKNOW membership in an employer
 * tenant. The verified IZAKHONO customer session is the candidate identity.
 */
export async function resolveWorknowCandidate(
  db: CustomerAuthDB,
  sessionToken: string,
  now = new Date(),
): Promise<{ subjectId: string; role: "candidate" } | null> {
  if (!sessionToken) return null;
  const customer = await resolveCustomerSession(db, sessionToken, now);
  if (!customer || customer.status !== "active") return null;
  return { subjectId: customer.id, role: "candidate" };
}
