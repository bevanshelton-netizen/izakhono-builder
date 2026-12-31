import {
  normalizeEmail, slugify, assertTenantAccess, validatePlan,
  transitionSubscription, acceptPaymentEvent, isPublicListing, createAuditEvent
} from "./domain.mjs";

function requireMethod(repository, name) {
  if (typeof repository?.[name] !== "function") throw new TypeError(`Repository must implement ${name}()`);
}

export function createMembershipService({ repository, paymentVerifier, clock = () => new Date().toISOString() }) {
  for (const name of ["createTenant","getTenant","createPlan","createMember","createListing","getListing","updateListing","createSubscription","getSubscription","saveSubscription","findPaymentEvent","recordPaymentEvent","writeAudit"]) {
    requireMethod(repository, name);
  }
  if (!paymentVerifier || typeof paymentVerifier.verify !== "function") {
    throw new TypeError("A trusted iKhokha payment verifier is required");
  }

  async function audit(input) {
    await repository.writeAudit(createAuditEvent({ ...input, createdAt: clock() }));
  }

  return Object.freeze({
    async createTenant({ principal, legalName, displayName, slug }) {
      if (!principal || principal.platformRole !== "platform_owner") throw new Error("DENIED: platform owner role required");
      const record = await repository.createTenant({
        legalName: String(legalName || "").trim(),
        displayName: String(displayName || "").trim(),
        slug: slugify(slug || displayName || legalName),
        status: "pending",
        createdAt: clock()
      });
      await audit({ tenantId: record.id, actorSubject: principal.subject, action: "tenant.create", resourceType: "tenant", resourceId: record.id, outcome: "allowed" });
      return record;
    },

    async createPlan({ principal, tenantId, plan }) {
      assertTenantAccess({ principal, tenantId, allowedRoles: ["tenant_admin","membership_manager"] });
      const safePlan = validatePlan(plan);
      const record = await repository.createPlan({ ...safePlan, tenantId, status: "draft", createdAt: clock() });
      await audit({ tenantId, actorSubject: principal.subject, action: "plan.create", resourceType: "plan", resourceId: record.id, outcome: "allowed" });
      return record;
    },

    async enrollMember({ principal, tenantId, member }) {
      assertTenantAccess({ principal, tenantId, allowedRoles: ["tenant_admin","membership_manager"] });
      const record = await repository.createMember({
        tenantId,
        email: String(member.email || "").trim(),
        emailNormalized: normalizeEmail(member.email),
        displayName: String(member.displayName || "").trim(),
        status: "pending",
        privacyNoticeVersion: member.privacyNoticeVersion || null,
        createdAt: clock()
      });
      await audit({ tenantId, actorSubject: principal.subject, action: "member.enroll", resourceType: "member", resourceId: record.id, outcome: "allowed" });
      return record;
    },

    async createListing({ principal, tenantId, listing }) {
      assertTenantAccess({ principal, tenantId, allowedRoles: ["tenant_admin","membership_manager","member"] });
      const record = await repository.createListing({
        tenantId,
        ownerMemberId: listing.ownerMemberId || null,
        name: String(listing.name || "").trim(),
        slug: slugify(listing.slug || listing.name),
        summary: String(listing.summary || "").trim(),
        description: String(listing.description || ""),
        category: listing.category || null,
        visibility: "private",
        moderationStatus: "pending",
        createdAt: clock()
      });
      await audit({ tenantId, actorSubject: principal.subject, action: "listing.create", resourceType: "listing", resourceId: record.id, outcome: "allowed" });
      return record;
    },

    async moderateListing({ principal, tenantId, listingId, decision }) {
      assertTenantAccess({ principal, tenantId, allowedRoles: ["tenant_admin","directory_moderator"] });
      if (!["approved","rejected","suspended"].includes(decision)) throw new TypeError("Unsupported moderation decision");
      const listing = await repository.getListing({ tenantId, listingId });
      if (!listing) throw new Error("NOT_FOUND: listing");
      const updated = await repository.updateListing({ tenantId, listingId, moderationStatus: decision, visibility: decision === "approved" ? "public" : "private", updatedAt: clock() });
      await audit({ tenantId, actorSubject: principal.subject, action: `listing.moderate.${decision}`, resourceType: "listing", resourceId: listingId, outcome: "allowed" });
      return updated;
    },

    async getPublicListing({ tenantId, listingId }) {
      const listing = await repository.getListing({ tenantId, listingId });
      return isPublicListing(listing) ? listing : null;
    },

    async createSubscription({ principal, tenantId, memberId, planId }) {
      assertTenantAccess({ principal, tenantId, allowedRoles: ["tenant_admin","membership_manager"] });
      const record = await repository.createSubscription({ tenantId, memberId, planId, status: "pending", provider: "ikhokha", createdAt: clock() });
      await audit({ tenantId, actorSubject: principal.subject, action: "subscription.create", resourceType: "subscription", resourceId: record.id, outcome: "allowed" });
      return record;
    },

    async processVerifiedPayment(rawEvent) {
      // The verifier owns signature, merchant-account, amount/reference and provider-status checks.
      const verified = await paymentVerifier.verify(rawEvent);
      const event = acceptPaymentEvent({ ...verified, verified: true });
      const prior = await repository.findPaymentEvent({ provider: event.provider, providerEventId: event.providerEventId });
      if (prior) return { duplicate: true, event: prior };
      const subscription = await repository.getSubscription({ tenantId: verified.tenantId, subscriptionId: verified.subscriptionId });
      if (!subscription) throw new Error("NOT_FOUND: subscription");
      if (subscription.amountMinor !== event.amountMinor || subscription.currency !== event.currency) {
        throw new Error("DENIED: verified payment amount or currency does not match subscription");
      }
      const savedEvent = await repository.recordPaymentEvent({
        tenantId: verified.tenantId,
        subscriptionId: verified.subscriptionId,
        ...event,
        eventType: verified.eventType,
        receivedAt: clock(),
        processedAt: clock()
      });
      const updated = transitionSubscription(subscription, "active", { authoritativePayment: true });
      await repository.saveSubscription({ tenantId: verified.tenantId, subscriptionId: verified.subscriptionId, patch: updated });
      await audit({ tenantId: verified.tenantId, actorSubject: "system:ikhokha-webhook", action: "subscription.payment_verified", resourceType: "subscription", resourceId: verified.subscriptionId, outcome: "allowed" });
      return { duplicate: false, event: savedEvent, subscription: updated };
    }
  });
}
