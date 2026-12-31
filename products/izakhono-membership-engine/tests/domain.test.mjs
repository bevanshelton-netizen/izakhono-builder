import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEmail, slugify, assertTenantAccess, validatePlan,
  transitionSubscription, acceptPaymentEvent, isPublicListing,
  canReadContent, createAuditEvent
} from "../src/domain.mjs";

test("normalizes email and creates stable slugs", () => {
  assert.equal(normalizeEmail("  MEMBER@Example.COM "), "member@example.com");
  assert.equal(slugify("Café & Construction Association"), "cafe-construction-association");
  assert.throws(() => normalizeEmail("not-an-email"));
});

test("tenant authorization fails closed", () => {
  const principal = { subject: "fortress:user-1", tenantId: "tenant-a", roles: ["tenant_admin"] };
  assert.equal(assertTenantAccess({ principal, tenantId: "tenant-a", allowedRoles: ["tenant_admin"] }), true);
  assert.throws(() => assertTenantAccess({ principal, tenantId: "tenant-b", allowedRoles: ["tenant_admin"] }), /DENIED/);
  assert.throws(() => assertTenantAccess({ principal: null, tenantId: "tenant-a", allowedRoles: ["tenant_admin"] }), /DENIED/);
  assert.throws(() => assertTenantAccess({ principal: { ...principal, roles: ["member"] }, tenantId: "tenant-a", allowedRoles: ["tenant_admin"] }), /DENIED/);
});

test("validates plans in minor currency units", () => {
  assert.equal(validatePlan({ name: "Professional", amountMinor: 49900, currency: "ZAR", interval: "monthly" }).amountMinor, 49900);
  assert.throws(() => validatePlan({ name: "Bad", amountMinor: 49.99, currency: "ZAR", interval: "monthly" }));
  assert.throws(() => validatePlan({ name: "Bad", amountMinor: 100, currency: "ZAR", interval: "weekly" }));
});

test("paid subscription cannot be activated by an untrusted redirect", () => {
  const pending = { status: "pending", amountMinor: 49900 };
  assert.throws(() => transitionSubscription(pending, "active"), /authoritative verified payment/);
  assert.equal(transitionSubscription(pending, "active", { authoritativePayment: true }).status, "active");
  assert.throws(() => transitionSubscription({ status: "expired" }, "active"), /Invalid subscription transition/);
});

test("only verified iKhokha payment events are accepted", () => {
  const event = { provider: "ikhokha", providerEventId: "evt-1", verified: true, amountMinor: 49900, currency: "ZAR", payloadDigest: "a".repeat(64) };
  assert.equal(acceptPaymentEvent(event).provider, "ikhokha");
  assert.throws(() => acceptPaymentEvent({ ...event, provider: "stripe" }), /only the configured iKhokha/);
  assert.throws(() => acceptPaymentEvent({ ...event, verified: false }), /not passed authoritative verification/);
});

test("directory visibility requires both public visibility and moderation approval", () => {
  assert.equal(isPublicListing({ visibility: "public", moderationStatus: "approved" }), true);
  assert.equal(isPublicListing({ visibility: "public", moderationStatus: "pending" }), false);
  assert.equal(isPublicListing({ visibility: "private", moderationStatus: "approved" }), false);
});

test("content access enforces tenant and membership level", () => {
  const content = { tenantId: "tenant-a", status: "published", accessLevel: "paid_member" };
  assert.equal(canReadContent({ content, principal: { tenantId: "tenant-a", memberStatus: "active", subscriptionStatus: "active" } }), true);
  assert.equal(canReadContent({ content, principal: { tenantId: "tenant-b", memberStatus: "active", subscriptionStatus: "active" } }), false);
  assert.equal(canReadContent({ content, principal: { tenantId: "tenant-a", memberStatus: "active", subscriptionStatus: "past_due" } }), false);
});

test("audit event captures outcome and metadata", () => {
  const entry = createAuditEvent({ tenantId: "tenant-a", actorSubject: "fortress:user-1", action: "member.invite", resourceType: "member", outcome: "allowed", metadata: { source: "admin" } });
  assert.equal(entry.outcome, "allowed");
  assert.throws(() => createAuditEvent({ tenantId: "tenant-a", actorSubject: "u1", action: "delete", resourceType: "member", outcome: "maybe" }));
});
