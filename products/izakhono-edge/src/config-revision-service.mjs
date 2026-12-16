import { verifyEdgeConfig } from "./config-contract.mjs";
import { withTenantTransaction } from "./control-plane-auth.mjs";

const WRITE_ROLES = new Set(["owner", "admin", "operator"]);

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

/**
 * Persist an immutable, signed zone configuration revision.
 * The signing key is resolved by trusted server-side key management; private
 * keys and client-provided public keys never enter this API.
 */
export async function publishSignedConfig({
  pool, tenantContext, zoneId, config, envelope, signingKeyId, resolvePublicKey
}) {
  if (!tenantContext || !WRITE_ROLES.has(tenantContext.role)) fail("FORBIDDEN");
  if (typeof zoneId !== "string" || typeof signingKeyId !== "string" ||
      signingKeyId.length < 1 || signingKeyId.length > 128 ||
      typeof resolvePublicKey !== "function") fail("INVALID_INPUT");

  return withTenantTransaction({ pool, tenantContext }, async (db, context) => {
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [context.tenantId + ":" + zoneId]
    );

    const zoneResult = await db.query(
      `SELECT z.fqdn, z.status, t.slug AS tenant_slug
       FROM edge.zones z
       JOIN edge.tenants t ON t.id = z.tenant_id
       WHERE z.tenant_id = $1::uuid AND z.id = $2::uuid
       FOR UPDATE OF z`,
      [context.tenantId, zoneId]
    );
    const zone = zoneResult.rows[0];
    if (!zone || !["verified", "active"].includes(zone.status)) {
      fail("ZONE_NOT_VERIFIED", "zone ownership must be verified before publishing");
    }
    if (!config || config.tenantId !== zone.tenant_slug || config.zone !== zone.fqdn) {
      fail("CONFIG_SCOPE_MISMATCH", "configuration tenant and zone must match the verified zone");
    }

    let publicKey;
    try {
      publicKey = await resolvePublicKey({
        tenantId: context.tenantId, keyId: signingKeyId, purpose: "izakhono-edge-config"
      });
    } catch {
      fail("SIGNING_KEY_UNAVAILABLE");
    }
    if (!publicKey) fail("SIGNING_KEY_UNAVAILABLE");
    const verification = verifyEdgeConfig(config, envelope, publicKey);
    if (!verification.valid) fail("INVALID_SIGNATURE", verification.reason);

    const routeResult = await db.query(
      `SELECT hostname, origin_url, waf_policy_id::text AS "wafPolicyId", cache_mode, status
       FROM edge.routes
       WHERE tenant_id = $1::uuid AND zone_id = $2::uuid
       ORDER BY hostname`,
      [context.tenantId, zoneId]
    );
    const eligibleRoutes = routeResult.rows.filter((route) =>
      ["verified", "active"].includes(route.status)
    );
    if (eligibleRoutes.length !== config.routes.length) {
      fail("ROUTE_SET_MISMATCH", "configuration must contain exactly the verified routes for this zone");
    }
    const expected = new Map(eligibleRoutes.map((route) => [route.hostname, route]));
    for (const route of config.routes) {
      const stored = expected.get(route.hostname);
      if (!stored || stored.origin_url !== route.origin ||
          stored.wafPolicyId !== route.wafPolicyId || stored.cache_mode !== route.cacheMode) {
        fail("ROUTE_CONFIG_MISMATCH", "configuration route does not match verified control-plane state");
      }
    }

    const latestResult = await db.query(
      `SELECT revision FROM edge.config_revisions
       WHERE tenant_id = $1::uuid AND zone_id = $2::uuid
       ORDER BY revision DESC LIMIT 1`,
      [context.tenantId, zoneId]
    );
    const latest = latestResult.rows[0]?.revision;
    const revision = Number(config.revision);
    if (!Number.isSafeInteger(revision) || revision < 1 ||
        (latest !== undefined && revision <= Number(latest))) {
      fail("NON_MONOTONIC_REVISION", "configuration revision must be strictly newer");
    }

    const inserted = await db.query(
      `INSERT INTO edge.config_revisions
        (tenant_id, zone_id, revision, config, digest_sha256, signature,
         signing_key_id, published_by)
       VALUES ($1::uuid, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8)
       RETURNING id, revision, digest_sha256, signing_key_id, published_at`,
      [context.tenantId, zoneId, revision, JSON.stringify(config),
        envelope.digest, envelope.signature, signingKeyId, context.subject]
    );
    await db.query(
      `INSERT INTO edge.audit_events
        (tenant_id, actor_id, action, target_type, target_id, event_data)
       VALUES ($1::uuid, $2, $3, $4, $5, $6::jsonb)`,
      [context.tenantId, context.subject, "config.revision.published",
        "zone", zoneId, JSON.stringify({
          revision, digest: envelope.digest, signingKeyId
        })]
    );
    return inserted.rows[0];
  });
}
