const PLAN_INTERVALS = new Set(["once", "monthly", "quarterly", "annual"]);
const SUBSCRIPTION_STATES = new Set(["pending", "trialing", "active", "past_due", "cancelled", "expired"]);
const ALLOWED_TRANSITIONS = {
  pending: new Set(["trialing", "active", "cancelled", "expired"]),
  trialing: new Set(["active", "past_due", "cancelled", "expired"]),
  active: new Set(["past_due", "cancelled", "expired"]),
  past_due: new Set(["active", "cancelled", "expired"]),
  cancelled: new Set(["expired"]),
  expired: new Set()
};

export function normalizeEmail(value) {
  if (typeof value !== "string") throw new TypeError("Email must be a string");
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new TypeError("A valid email address is required");
  return email;
}

export function slugify(value) {
  if (typeof value !== "string") throw new TypeError("Slug source must be a string");
  const slug = value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug) throw new TypeError("A non-empty slug is required");
  return slug;
}

export function assertTenantAccess({ principal, tenantId, allowedRoles = [] }) {
  if (!principal || typeof principal.subject !== "string" || !principal.subject) {
    throw new Error("DENIED: authenticated principal required");
  }
  if (!tenantId || principal.tenantId !== tenantId) {
    throw new Error("DENIED: tenant context mismatch");
  }
  if (!Array.isArray(principal.roles) || !allowedRoles.some(role => principal.roles.includes(role))) {
    throw new Error("DENIED: required tenant role missing");
  }
  return true;
}

export function validatePlan(plan) {
  if (!plan || typeof plan.name !== "string" || !plan.name.trim()) throw new TypeError("Plan name is required");
  if (!Number.isSafeInteger(plan.amountMinor) || plan.amountMinor < 0) throw new TypeError("Plan amount must be a non-negative integer in minor currency units");
  if (!/^[A-Z]{3}$/.test(plan.currency || "")) throw new TypeError("Currency must be an ISO 4217 code");
  if (!PLAN_INTERVALS.has(plan.interval)) throw new TypeError("Unsupported billing interval");
  if (!Number.isInteger(plan.trialDays ?? 0) || (plan.trialDays ?? 0) < 0 || (plan.trialDays ?? 0) > 365) {
    throw new TypeError("Trial days must be between 0 and 365");
  }
  return Object.freeze({ ...plan, name: plan.name.trim(), trialDays: plan.trialDays ?? 0 });
}

export function transitionSubscription(subscription, nextStatus, { authoritativePayment = false } = {}) {
  if (!subscription || !SUBSCRIPTION_STATES.has(subscription.status)) throw new TypeError("Unknown subscription state");
  if (!SUBSCRIPTION_STATES.has(nextStatus)) throw new TypeError("Unknown target subscription state");
  if (!ALLOWED_TRANSITIONS[subscription.status].has(nextStatus)) {
    throw new Error(`Invalid subscription transition: ${subscription.status} -> ${nextStatus}`);
  }
  if (nextStatus === "active" && subscription.status !== "active" && !authoritativePayment && subscription.amountMinor > 0) {
    throw new Error("DENIED: paid subscription activation requires an authoritative verified payment event");
  }
  return { ...subscription, status: nextStatus, updatedAt: new Date().toISOString() };
}

export function acceptPaymentEvent(event) {
  if (!event || event.provider !== "ikhokha") throw new Error("DENIED: only the configured iKhokha provider is accepted");
  if (typeof event.providerEventId !== "string" || !event.providerEventId.trim()) throw new TypeError("Provider event ID is required");
  if (event.verified !== true) throw new Error("DENIED: payment event has not passed authoritative verification");
  if (!Number.isSafeInteger(event.amountMinor) || event.amountMinor < 0) throw new TypeError("Invalid payment amount");
  if (!/^[A-Z]{3}$/.test(event.currency || "")) throw new TypeError("Invalid payment currency");
  if (typeof event.payloadDigest !== "string" || !/^[a-f0-9]{64}$/i.test(event.payloadDigest)) {
    throw new TypeError("A SHA-256 payload digest is required");
  }
  return Object.freeze({
    provider: "ikhokha",
    providerEventId: event.providerEventId,
    amountMinor: event.amountMinor,
    currency: event.currency,
    payloadDigest: event.payloadDigest.toLowerCase(),
    verified: true
  });
}

export function isPublicListing(listing) {
  return Boolean(listing && listing.visibility === "public" && listing.moderationStatus === "approved");
}

export function canReadContent({ content, principal }) {
  if (!content) return false;
  if (content.status !== "published") return false;
  if (content.accessLevel === "public") return true;
  if (!principal || principal.tenantId !== content.tenantId) return false;
  if (content.accessLevel === "admin") return Array.isArray(principal.roles) && principal.roles.includes("tenant_admin");
  if (content.accessLevel === "member") return principal.memberStatus === "active";
  if (content.accessLevel === "paid_member") return principal.memberStatus === "active" && principal.subscriptionStatus === "active";
  return false;
}

export function createAuditEvent({ tenantId, actorSubject, action, resourceType, resourceId = null, outcome, metadata = {} }) {
  if (!tenantId || !actorSubject || !action || !resourceType) throw new TypeError("Audit tenant, actor, action and resource type are required");
  if (!["allowed", "denied"].includes(outcome)) throw new TypeError("Audit outcome must be allowed or denied");
  return Object.freeze({
    tenantId, actorSubject, action, resourceType, resourceId, outcome,
    metadata: structuredClone(metadata),
    createdAt: new Date().toISOString()
  });
}
