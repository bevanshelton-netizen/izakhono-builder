import { withTenantTransaction } from "./control-plane-auth.mjs";

const HOSTNAME = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/;
const WRITE_ROLES = new Set(["owner", "admin", "operator"]);

function requireRole(context, allowed) {
  if (!context || !allowed.has(context.role)) {
    const error = new Error("forbidden");
    error.code = "FORBIDDEN";
    throw error;
  }
}

function validHostname(value) {
  return typeof value === "string" && value === value.toLowerCase() &&
    HOSTNAME.test(value) && !value.endsWith(".");
}

function validOrigin(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password &&
      validHostname(url.hostname) && !url.hash;
  } catch {
    return false;
  }
}

async function writeAudit(db, context, action, targetType, targetId, eventData = {}) {
  await db.query(
    `INSERT INTO edge.audit_events
      (tenant_id, actor_id, action, target_type, target_id, event_data)
     VALUES ($1::uuid, $2, $3, $4, $5, $6::jsonb)`,
    [context.tenantId, context.subject, action, targetType, targetId, JSON.stringify(eventData)]
  );
}

/** Create an unverified zone record. DNS is not changed by this operation. */
export async function createZone({ pool, tenantContext, fqdn, dnsAdapter = "knot-primary" }) {
  requireRole(tenantContext, WRITE_ROLES);
  if (!validHostname(fqdn) || typeof dnsAdapter !== "string" ||
      !/^[a-z0-9][a-z0-9_-]{1,78}[a-z0-9]$/i.test(dnsAdapter)) {
    const error = new Error("invalid_zone_input");
    error.code = "INVALID_INPUT";
    throw error;
  }

  return withTenantTransaction({ pool, tenantContext }, async (db, context) => {
    const id = (await db.query("SELECT gen_random_uuid() AS id")).rows[0].id;
    await writeAudit(db, context, "zone.create.requested", "zone", id, { fqdn, dnsAdapter });
    const result = await db.query(
      `INSERT INTO edge.zones (id, tenant_id, fqdn, dns_adapter, status)
       VALUES ($1::uuid, $2::uuid, $3, $4, 'pending')
       RETURNING id, fqdn, dns_adapter, status, created_at`,
      [id, context.tenantId, fqdn, dnsAdapter]
    );
    return result.rows[0];
  });
}

/** Create a pending route; it cannot receive traffic until separately verified and promoted. */
export async function createRoute({
  pool, tenantContext, zoneId, hostname, originUrl, wafPolicyId, cacheMode = "bypass"
}) {
  requireRole(tenantContext, WRITE_ROLES);
  if (typeof zoneId !== "string" || typeof wafPolicyId !== "string" ||
      !validHostname(hostname) || !validOrigin(originUrl) ||
      !["bypass", "static-only", "public-cache"].includes(cacheMode)) {
    const error = new Error("invalid_route_input");
    error.code = "INVALID_INPUT";
    throw error;
  }

  return withTenantTransaction({ pool, tenantContext }, async (db, context) => {
    const parent = await db.query(
      `SELECT z.fqdn, p.status AS policy_status
       FROM edge.zones z
       JOIN edge.security_policies p
         ON p.tenant_id = z.tenant_id
       WHERE z.tenant_id = $1::uuid AND z.id = $2::uuid AND p.id = $3::uuid`,
      [context.tenantId, zoneId, wafPolicyId]
    );
    const zone = parent.rows[0];
    if (!zone || !["draft", "active"].includes(zone.policy_status) ||
        !(hostname === zone.fqdn || hostname.endsWith("." + zone.fqdn))) {
      const error = new Error("route_zone_or_policy_not_eligible");
      error.code = "INVALID_REFERENCE";
      throw error;
    }
    const id = (await db.query("SELECT gen_random_uuid() AS id")).rows[0].id;
    await writeAudit(db, context, "route.create.requested", "route", id, {
      zoneId, hostname, originHost: new URL(originUrl).hostname, cacheMode
    });
    const result = await db.query(
      `INSERT INTO edge.routes
        (id, tenant_id, zone_id, hostname, origin_url, waf_policy_id, cache_mode, status)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::uuid, $7, 'pending')
       RETURNING id, zone_id, hostname, origin_url, waf_policy_id, cache_mode, status, created_at`,
      [id, context.tenantId, zoneId, hostname, originUrl, wafPolicyId, cacheMode]
    );
    return result.rows[0];
  });
}

export async function listZones({ pool, tenantContext, limit = 50 }) {
  if (!tenantContext || !["owner", "admin", "operator", "viewer"].includes(tenantContext.role)) {
    const error = new Error("forbidden");
    error.code = "FORBIDDEN";
    throw error;
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    const error = new Error("invalid_limit");
    error.code = "INVALID_INPUT";
    throw error;
  }
  return withTenantTransaction({ pool, tenantContext }, async (db) => {
    const result = await db.query(
      `SELECT id, fqdn, dns_adapter, status, ownership_verified_at, created_at
       FROM edge.zones ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    return result.rows;
  });
}

export {
  replaceZoneRecords,
  createSignedZoneRevision,
  activateSignedZoneRevision,
  recordZoneActivation
} from './zone-revision-service.mjs';
