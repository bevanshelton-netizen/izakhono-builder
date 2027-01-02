/**
 * IZA RIDE owned-runtime adapter boundary.
 * No vendor SDKs or network calls are made here. Missing capabilities fail closed.
 */
export const RUNTIME_CAPABILITIES = Object.freeze({
  fortress: ["authenticate", "authorize", "audit"],
  nav: ["getProviderClearance"],
  identity: ["getPassengerIdentity"],
  database: ["ping", "transaction"],
  routing: ["getRoute", "resolvePlace"],
  payments: ["createIntent", "verifyWebhook"],
  safety: ["createIncident", "notifyOnCall"],
  notifications: ["send"],
  configuration: ["getFarePolicy", "getDispatchPolicy", "getPaymentPolicy"],
});
export class RuntimeGateError extends Error {
  constructor(code, message = code) { super(message); this.name = "RuntimeGateError"; this.code = code; }
}
const isFunction = value => typeof value === "function";
const validTenantId = value => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const validTimestamp = (value, allowDateOnly = false) => {
  if (typeof value !== "string") return false;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (dateOnly && !allowDateOnly) return false;
  if (!dateOnly && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return false;
  const timestamp = Date.parse(value), day = value.slice(0, 10), dayTimestamp = Date.parse(day + "T00:00:00.000Z");
  return Number.isFinite(timestamp) && Number.isFinite(dayTimestamp) && new Date(dayTimestamp).toISOString().slice(0, 10) === day;
};
export function inspectRuntimeAdapters(adapters = {}) {
  const missing = [];
  for (const [name, methods] of Object.entries(RUNTIME_CAPABILITIES)) {
    for (const method of methods) if (!isFunction(adapters?.[name]?.[method])) missing.push(name + "." + method);
  }
  return Object.freeze({ ready: missing.length === 0, state: missing.length ? "blocked" : "configured_unverified", missing: Object.freeze(missing), productionVerified: false });
}
export function assertRuntimeAdapters(adapters) {
  const readiness = inspectRuntimeAdapters(adapters);
  if (!readiness.ready) throw new RuntimeGateError("IZA_RIDE_RUNTIME_INCOMPLETE", readiness.missing.join(","));
  return readiness;
}
/** Tenant and role are derived exclusively from verified FORTRESS context. */
export async function authorizeRuntimeRequest({ request, adapters, action, resource, sensitive = false }) {
  const fortress = adapters?.fortress;
  if (!fortress || !isFunction(fortress.authenticate) || !isFunction(fortress.authorize) || !isFunction(fortress.audit)) throw new RuntimeGateError("FORTRESS_UNAVAILABLE");
  const principal = await fortress.authenticate(request);
  if (!principal || principal.authenticated !== true || principal.verified !== true || typeof principal.id !== "string" || !principal.id.trim() || !validTenantId(principal.tenantId) || typeof principal.role !== "string" || !principal.role.trim()) throw new RuntimeGateError("FORTRESS_AUTHENTICATION_REQUIRED");
  const decision = await fortress.authorize({ principal, action, resource, sensitive });
  if (decision?.decision !== "allow") throw new RuntimeGateError("FORTRESS_ACCESS_DENIED");
  return Object.freeze({
    subjectId: principal.id, tenantId: principal.tenantId, role: principal.role, correlationId: principal.correlationId || null,
    // Caller-supplied event fields are data only; trusted scope always wins.
    audit: async event => fortress.audit({ ...(event && typeof event === "object" ? event : {}), tenantId: principal.tenantId, actorSubject: principal.id, action, resource, correlationId: principal.correlationId || null }),
  });
}
/** NAV is authoritative; the freshness and service-permission checks are repeated locally. */
export async function requireCurrentNavProvider({ adapters, tenantId, providerId, now = new Date() }) {
  if (!isFunction(adapters?.nav?.getProviderClearance)) throw new RuntimeGateError("NAV_UNAVAILABLE");
  if (!validTenantId(tenantId) || typeof providerId !== "string" || !providerId.trim()) throw new RuntimeGateError("NAV_PROVIDER_NOT_CLEARED");
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new RuntimeGateError("INVALID_CURRENT_TIME");
  let c;
  try { c = await adapters.nav.getProviderClearance({ tenantId, providerId }); }
  catch { throw new RuntimeGateError("NAV_UNAVAILABLE"); }
  const providerTypeAllowed = ["driver", "fleet", "subcontractor"].includes(c?.providerType);
  if (!c || c.tenantId !== tenantId || c.providerId !== providerId || !providerTypeAllowed || c.status !== "verified"
    || c.identityStatus !== "verified" || c.complianceStatus !== "active" || c.suspended !== false
    || c.agreementStatus !== "signed" || typeof c.agreementRef !== "string" || !c.agreementRef.trim()
    || typeof c.evidenceRef !== "string" || !c.evidenceRef.trim()
    || !Array.isArray(c.permissions) || !c.permissions.includes("iza_ride")
    || !validTimestamp(c.validUntil, true) || Date.parse(c.validUntil) <= now.getTime()
    || !validTimestamp(c.lastCheckedAt) || now.getTime() - Date.parse(c.lastCheckedAt) > 300000 || Date.parse(c.lastCheckedAt) > now.getTime() + 30000) {
    throw new RuntimeGateError("NAV_PROVIDER_NOT_CLEARED");
  }
  return c;
}
/** A ping is not deployment proof. Only the independent release verifier may promote runtime state. */
export async function inspectRuntimeHealth(adapters = {}) {
  const configured = inspectRuntimeAdapters(adapters);
  if (!configured.ready) return { status: "blocked", ready: false, productionVerified: false, missing: configured.missing };
  try {
    const db = await adapters.database.ping();
    if (db?.healthy !== true || typeof db.evidenceRef !== "string" || !db.evidenceRef) return { status: "degraded", ready: false, productionVerified: false, reason: "DATABASE_HEALTH_UNVERIFIED" };
    return { status: "configured_unverified", ready: false, productionVerified: false, databaseEvidenceRef: db.evidenceRef, note: "Independent deployment and acceptance verification remains required." };
  } catch { return { status: "degraded", ready: false, productionVerified: false, reason: "DATABASE_UNAVAILABLE" }; }
}
