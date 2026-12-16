import { isIP } from "node:net";
import { withTenantTransaction } from "./control-plane-auth.mjs";

const WRITE_ROLES = new Set(["owner", "admin", "operator"]);
const HOSTNAME = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/;

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function validHostname(value) {
  return typeof value === "string" && value === value.toLowerCase() &&
    HOSTNAME.test(value) && value.includes(".") && !value.endsWith(".") &&
    !value.endsWith(".localhost") && !value.endsWith(".local") && !value.endsWith(".internal");
}

function isPublicIPv4(address) {
  const octets = address.split(".").map(Number);
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 192 && b === 0 && c === 0) || (a === 192 && b === 0 && c === 2) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113) ||
      (a === 255 && b === 255 && c === 255)) return false;
  return true;
}

function isPublicAddress(address) {
  const version = isIP(address);
  if (version === 4) return isPublicIPv4(address);
  if (version !== 6) return false;
  const normalized = address.toLowerCase();
  // Accept only global-unicast 2000::/3. Exclude documentation and mapped
  // addresses; the latter must be evaluated as IPv4 by the resolver adapter.
  return /^2[0-9a-f]{3}:/i.test(normalized) && !normalized.startsWith("2001:db8:") &&
    !normalized.startsWith("2002:") && !normalized.startsWith("2001:0000:");
}

function parseOrigin(originUrl) {
  if (typeof originUrl !== "string" || originUrl.length > 2048) fail("INVALID_ORIGIN");
  let url;
  try { url = new URL(originUrl); } catch { fail("INVALID_ORIGIN"); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash ||
      (url.port && url.port !== "443") || !validHostname(url.hostname) || isIP(url.hostname)) {
    fail("INVALID_ORIGIN");
  }
  return url;
}

async function writeAudit(db, context, routeId, eventData) {
  await db.query(
    `INSERT INTO edge.audit_events
      (tenant_id, actor_id, action, target_type, target_id, event_data)
     VALUES ($1::uuid, $2, 'route.verify.passed', 'route', $3, $4::jsonb)`,
    [context.tenantId, context.subject, routeId, JSON.stringify(eventData)]
  );
}

/**
 * Verify a pending route without activating public traffic.
 *
 * inspectOrigin is a trusted adapter which resolves the hostname using
 * controlled DNS and returns { addresses: string[] }. It must not follow
 * redirects or make an HTTP request. Every returned address is checked here.
 */
export async function verifyRoute({
  pool, tenantContext, routeId, inspectOrigin, now = () => new Date()
}) {
  if (!tenantContext || !WRITE_ROLES.has(tenantContext.role)) fail("FORBIDDEN");
  if (typeof routeId !== "string" || !/^[0-9a-f-]{36}$/i.test(routeId) ||
      typeof inspectOrigin !== "function") fail("INVALID_INPUT");

  const candidate = await withTenantTransaction({ pool, tenantContext }, async (db, context) => {
    const result = await db.query(
      `SELECT r.id, r.hostname, r.origin_url, r.zone_id, r.waf_policy_id,
              z.fqdn, z.status AS zone_status, z.ownership_verified_at,
              p.status AS policy_status
       FROM edge.routes r
       JOIN edge.zones z ON z.tenant_id = r.tenant_id AND z.id = r.zone_id
       JOIN edge.security_policies p ON p.tenant_id = r.tenant_id AND p.id = r.waf_policy_id
       WHERE r.tenant_id = $1::uuid AND r.id = $2::uuid`,
      [context.tenantId, routeId]
    );
    if (!result.rows[0]) fail("ROUTE_NOT_FOUND");
    return result.rows[0];
  });

  if (candidate.zone_status !== "verified" && candidate.zone_status !== "active") {
    fail("ZONE_NOT_VERIFIED");
  }
  if (!candidate.ownership_verified_at) fail("ZONE_NOT_VERIFIED");
  if (candidate.policy_status !== "active") fail("WAF_POLICY_NOT_ACTIVE");
  if (!(candidate.hostname === candidate.fqdn || candidate.hostname.endsWith("." + candidate.fqdn))) {
    fail("HOSTNAME_OUTSIDE_ZONE");
  }
  const origin = parseOrigin(candidate.origin_url);
  let inspection;
  try {
    inspection = await inspectOrigin({ hostname: origin.hostname, port: 443 });
  } catch {
    fail("ORIGIN_INSPECTION_FAILED");
  }
  const addresses = inspection?.addresses;
  if (!Array.isArray(addresses) || addresses.length === 0 ||
      addresses.some((address) => typeof address !== "string" || !isPublicAddress(address))) {
    fail("ORIGIN_ADDRESS_NOT_PUBLIC");
  }

  return withTenantTransaction({ pool, tenantContext }, async (db, context) => {
    const locked = await db.query(
      `SELECT r.id, r.hostname, r.origin_url, r.zone_id, r.waf_policy_id, r.status,
              z.fqdn, z.status AS zone_status, z.ownership_verified_at,
              p.status AS policy_status
       FROM edge.routes r
       JOIN edge.zones z ON z.tenant_id = r.tenant_id AND z.id = r.zone_id
       JOIN edge.security_policies p ON p.tenant_id = r.tenant_id AND p.id = r.waf_policy_id
       WHERE r.tenant_id = $1::uuid AND r.id = $2::uuid
       FOR UPDATE OF r, z, p`,
      [context.tenantId, routeId]
    );
    const route = locked.rows[0];
    if (!route) fail("ROUTE_NOT_FOUND");
    if (route.status !== "pending") fail("ROUTE_NOT_PENDING");
    if ((route.zone_status !== "verified" && route.zone_status !== "active") ||
        !route.ownership_verified_at) fail("ZONE_NOT_VERIFIED");
    if (route.policy_status !== "active") fail("WAF_POLICY_NOT_ACTIVE");
    if (route.hostname !== candidate.hostname || route.origin_url !== candidate.origin_url ||
        route.fqdn !== candidate.fqdn || route.zone_id !== candidate.zone_id ||
        route.waf_policy_id !== candidate.waf_policy_id) fail("ROUTE_CHANGED_DURING_VERIFICATION");

    const cert = await db.query(
      `SELECT status, not_after FROM edge.certificates
       WHERE tenant_id = $1::uuid AND hostname = $2
       FOR SHARE`,
      [context.tenantId, route.hostname]
    );
    const certificate = cert.rows[0];
    const certificateExpiry = certificate?.not_after ? new Date(certificate.not_after).getTime() : Number.NaN;
    if (!certificate || certificate.status !== "issued" ||
        !Number.isFinite(certificateExpiry) || certificateExpiry <= now().getTime()) {
      fail("CERTIFICATE_NOT_READY");
    }

    await db.query(
      `UPDATE edge.routes SET status = 'verified', updated_at = now()
       WHERE tenant_id = $1::uuid AND id = $2::uuid AND status = 'pending'`,
      [context.tenantId, routeId]
    );
    await writeAudit(db, context, routeId, {
      hostname: route.hostname,
      originHost: origin.hostname,
      originAddresses: addresses,
      certificateNotAfter: new Date(certificate.not_after).toISOString(),
      publicActivation: false
    });
    return { id: routeId, hostname: route.hostname, status: "verified", publicActivation: false };
  });
}
