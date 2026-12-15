import { randomUUID } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const authorizedContexts = new WeakSet();

/**
 * Verify a bearer token with the configured IZAKHONO identity adapter, then
 * resolve tenant membership from the trusted server-side membership store.
 * A tenant identifier from a URL is only a lookup selector; it is never proof
 * of membership or identity.
 */
export async function authorizeTenantRequest({
  request,
  requestedTenantId,
  verifyAccessToken,
  findTenantMembership
}) {
  if (!(request instanceof Request)) throw new TypeError("request must be a Request");
  if (typeof verifyAccessToken !== "function" || typeof findTenantMembership !== "function") {
    throw new TypeError("identity and membership adapters are required");
  }
  if (typeof requestedTenantId !== "string" || !UUID.test(requestedTenantId)) {
    return { authorized: false, reason: "invalid_tenant_selector" };
  }

  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(authorization);
  if (!match) return { authorized: false, reason: "missing_or_invalid_bearer_token" };

  let claims;
  try {
    claims = await verifyAccessToken(match[1]);
  } catch {
    return { authorized: false, reason: "token_verification_failed" };
  }
  if (!claims || typeof claims.sub !== "string" || claims.sub.length < 1 || claims.sub.length > 200) {
    return { authorized: false, reason: "invalid_identity_claims" };
  }

  let membership;
  try {
    membership = await findTenantMembership({ subject: claims.sub, tenantId: requestedTenantId });
  } catch {
    return { authorized: false, reason: "membership_lookup_failed" };
  }
  if (!membership || membership.status !== "active" ||
      membership.subject !== claims.sub || membership.tenantId !== requestedTenantId ||
      !["owner", "admin", "operator", "viewer"].includes(membership.role)) {
    return { authorized: false, reason: "tenant_membership_denied" };
  }

  const context = Object.freeze({
    requestId: randomUUID(),
    subject: claims.sub,
    tenantId: membership.tenantId,
    role: membership.role,
    scopes: Object.freeze(Array.isArray(claims.scopes) ? claims.scopes.filter((s) => typeof s === "string") : [])
  });
  authorizedContexts.add(context);
  return { authorized: true, context };
}

/**
 * Execute tenant SQL in one transaction. The tenant context is transaction-local,
 * so it cannot leak through a pooled connection to the next request.
 */
export async function withTenantTransaction({ pool, tenantContext }, operation) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("a PostgreSQL pool is required");
  if (!tenantContext || !authorizedContexts.has(tenantContext)) {
    throw new Error("a verified tenant authorization context is required");
  }
  if (typeof operation !== "function") throw new TypeError("transaction operation is required");

  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    await client.query("SELECT set_config($1, $2, true)", ["izakhono.tenant_id", tenantContext.tenantId]);
    const result = await operation(client, tenantContext);
    await client.query("COMMIT");
    transactionOpen = false;
    return result;
  } catch (error) {
    if (transactionOpen) {
      try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    }
    throw error;
  } finally {
    client.release();
  }
}
