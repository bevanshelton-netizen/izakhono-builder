import {
  normalizeEmail, slugify, assertTenantAccess, validatePlan,
  transitionSubscription, acceptPaymentEvent, isPublicListing, createAuditEvent
} from "./domain.mjs";

function requireMethod(repository, name) {
  if (typeof repository?.[name] !== "function") throw new TypeError(`Repository must implement ${name}()`);
}

export function createMembershipService({ repository, paymentVerifier, clock = () => new Date().toISOString() }) {
  for (const name of ["createTenant","getTenant","createPlan","getPlan","updatePlan","createMember","getMember","updateMember","createListing","getListing","updateListing","createSubscription","getSubscription","saveSubscription","findPaymentEvent","recordPaymentEvent","writeAudit"]) {
    requireMethod(repository, name);
  }
  if (!paymentVerifier || typeof paymentVerifier.verify !== "function") {
    throw new TypeError("A trusted iKhokha payment verifier is required");
  }

  async function tenantSettings(tenantId) {
    const tenant = await repository.getTenant({ tenantId });
    if (!tenant) throw new Error("NOT_FOUND: tenant");
    return { ...(tenant.settings || {}), tenantStatus: tenant.status || "active" };
  }

  function assertDirectoryMemberAllowed(settings, member) {
    if (settings.publicStudentDirectory === false && member?.profile?.memberCategory === "student") {
      throw new Error("DENIED: student profiles cannot appear in the public directory");
    }
    if (Array.isArray(settings.publicListingMemberCategories)) {
      if (!member || member.status !== "active" || !settings.publicListingMemberCategories.includes(member.profile?.memberCategory)) {
        throw new Error("DENIED: member category is not eligible for the public directory");
      }
    }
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
      const settings = await tenantSettings(tenantId);
      if (settings.membershipSubscriptionsEnabled === false) throw new Error("DENIED: membership subscriptions are disabled for this tenant");
      const safePlan = validatePlan(plan);
      const record = await repository.createPlan({ ...safePlan, tenantId, status: "draft", createdAt: clock() });
      await audit({ tenantId, actorSubject: principal.subject, action: "plan.create", resourceType: "plan", resourceId: record.id, outcome: "allowed" });
      return record;
    },

    async publishPlan({ principal, tenantId, planId }) {
      assertTenantAccess({ principal, tenantId, allowedRoles: ["tenant_admin","membership_manager"] });
      const settings = await tenantSettings(tenantId);
      if (settings.membershipSubscriptionsEnabled === false) throw new Error("DENIED: membership subscriptions are disabled for this tenant");
      const plan = await repository.getPlan({ tenantId, planId });
      if (!plan) throw new Error("NOT_FOUND: plan");
      if (plan.status !== "draft") throw new Error("INVALID: only draft plans can be published");
      const updated = await repository.updatePlan({ tenantId, planId, status: "active", updatedAt: clock() });
      await audit({ tenantId, actorSubject: principal.subject, action: "plan.publish", resourceType: "plan", resourceId: planId, outcome: "allowed" });
      return updated;
    },

    async enrollMember({ principal, tenantId, member }) {
      assertTenantAccess({ principal, tenantId, allowedRoles: ["tenant_admin","membership_manager"] });
      const settings = await tenantSettings(tenantId);
      const memberCategory = String(member.memberCategory || "member");
      if (Array.isArray(settings.allowedMemberCategories) && !settings.allowedMemberCategories.includes(memberCategory)) {
        throw new Error("DENIED: member category is not enabled for this tenant");
      }
      const record = await repository.createMember({
        tenantId,
        email: String(member.email || "").trim(),
        emailNormalized: normalizeEmail(member.email),
        displayName: String(member.displayName || "").trim(),
        profile: { ...(member.profile || {}), memberCategory },
        status: "pending",
        privacyNoticeVersion: member.privacyNoticeVersion || null,
        createdAt: clock()
      });
      await audit({ tenantId, actorSubject: principal.subject, action: "member.enroll", resourceType: "member", resourceId: record.id, outcome: "allowed" });
      return record;
    },

    async approveMember({ principal, tenantId, memberId }) {
      assertTenantAccess({ principal, tenantId, allowedRoles: ["tenant_admin","membership_manager"] });
      const member = await repository.getMember({ tenantId, memberId });
      if (!member) throw new Error("NOT_FOUND: member");
      const updated = await repository.updateMember({ tenantId, memberId, status: "active", updatedAt: clock() });
      await audit({ tenantId, actorSubject: principal.subject, action: "member.approve", resourceType: "member", resourceId: memberId, outcome: "allowed" });
      return updated;
    },

    async createListing({ principal, tenantId, listing }) {
      assertTenantAccess({ principal, tenantId, allowedRoles: ["tenant_admin","membership_manager","member"] });
      const settings = await tenantSettings(tenantId);
      if (settings.publicListingMemberCategories) {
        const owner = listing.ownerMemberId ? await repository.getMember({ tenantId, memberId: listing.ownerMemberId }) : null;
        assertDirectoryMemberAllowed(settings, owner);
        if (settings.workplacePartnerDirectoryRequiresConsent === true && listing.directoryConsent !== true) {
          throw new Error("DENIED: explicit workplace partner directory consent is required");
        }
      }
      const record = await repository.createListing({
        tenantId,
        ownerMemberId: listing.ownerMemberId || null,
        name: String(listing.name || "").trim(),
        slug: slugify(listing.slug || listing.name),
        summary: String(listing.summary || "").trim(),
        description: String(listing.description || ""),
        category: listing.category || null,
        location: listing.location || {},
        contact: listing.contact || {},
        attributes: { ...(listing.attributes || {}), directoryConsent: listing.directoryConsent === true, consentTimestamp: listing.directoryConsent === true ? clock() : null },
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
      if (decision === "approved") {
        const settings = await tenantSettings(tenantId);
        if (settings.publicListingMemberCategories) {
          const owner = listing.ownerMemberId ? await repository.getMember({ tenantId, memberId: listing.ownerMemberId }) : null;
          assertDirectoryMemberAllowed(settings, owner);
          if (settings.workplacePartnerDirectoryRequiresConsent === true && listing.attributes?.directoryConsent !== true) {
            throw new Error("DENIED: workplace partner directory consent is not recorded");
          }
        }
      }
      const updated = await repository.updateListing({ tenantId, listingId, moderationStatus: decision, visibility: decision === "approved" ? "public" : "private", updatedAt: clock() });
      await audit({ tenantId, actorSubject: principal.subject, action: `listing.moderate.${decision}`, resourceType: "listing", resourceId: listingId, outcome: "allowed" });
      return updated;
    },

    async getPublicListing({ tenantId, listingId }) {
      const listing = await repository.getListing({ tenantId, listingId });
      if (!isPublicListing(listing)) return null;
      const settings = await tenantSettings(tenantId);
      if (settings.tenantStatus !== "active" || settings.publicDirectoryEnabled === false) return null;
      if (settings.publicListingMemberCategories) {
        const owner = listing.ownerMemberId ? await repository.getMember({ tenantId, memberId: listing.ownerMemberId }) : null;
        try { assertDirectoryMemberAllowed(settings, owner); } catch { return null; }
        if (settings.workplacePartnerDirectoryRequiresConsent === true && listing.attributes?.directoryConsent !== true) return null;
      }
      return listing;
    },

    async createSubscription({ principal, tenantId, memberId, planId }) {
      assertTenantAccess({ principal, tenantId, allowedRoles: ["tenant_admin","membership_manager"] });
      const settings = await tenantSettings(tenantId);
      if (settings.membershipSubscriptionsEnabled === false) throw new Error("DENIED: membership subscriptions are disabled for this tenant");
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
