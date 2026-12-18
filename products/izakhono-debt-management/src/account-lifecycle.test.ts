import { strict as assert } from "node:assert";
import { transitionAccount, type LifecycleActor, type LifecycleAccount } from "./account-lifecycle";

const supervisor: LifecycleActor = {
  userId: "staff-1", organisationId: "tenant-a", role: "supervisor", active: true, mfaEnrolled: true,
};
const invited = transitionAccount(supervisor, null, {
  type: "invite", invitedUserId: "invite-1", email: " NEW.USER@example.com ", organisationId: "tenant-a",
  role: "collector", eventId: "evt-1", occurredAt: "2026-12-16T12:00:00Z",
});
assert.equal(invited.ok, true);
if (invited.ok) {
  assert.equal(invited.account.email, "new.user@example.com");
  assert.equal(invited.account.state, "invited");
  assert.equal(invited.account.organisationId, "tenant-a");
  assert.equal(invited.audit.action, "account.invited");
}
assert.deepEqual(
  transitionAccount(supervisor, null, {
    type: "invite", invitedUserId: "invite-1", email: "x@example.com", organisationId: "tenant-b",
    role: "collector", eventId: "evt-2", occurredAt: "2026-12-16T12:00:00Z",
  }),
  { ok: false, reason: "TENANT_SCOPE_MISMATCH" },
);
assert.equal(transitionAccount(
  { ...supervisor, role: "creditor_admin" }, null,
  { type: "invite", invitedUserId: "invite-1", email: "x@example.com", organisationId: "tenant-a", role: "collector", eventId: "evt-3", occurredAt: "2026-12-16T12:00:00Z" },
).ok, false);
assert.deepEqual(
  transitionAccount({ ...supervisor, mfaEnrolled: false }, null, {
    type: "invite", invitedUserId: "invite-1", email: "x@example.com", organisationId: "tenant-a",
    role: "collector", eventId: "evt-4", occurredAt: "2026-12-16T12:00:00Z",
  }),
  { ok: false, reason: "ACTOR_NOT_AUTHORISED" },
);
const account: LifecycleAccount = {
  userId: "staff-2", email: "staff2@example.com", organisationId: "tenant-a", role: "collector", state: "invited",
};
assert.deepEqual(
  transitionAccount({ ...supervisor, userId: "staff-2", role: "collector" }, account, {
    type: "accept_invitation", tokenVerified: true, emailVerified: true, mfaEnrolled: false,
    eventId: "evt-5", occurredAt: "2026-12-16T12:00:00Z",
  }),
  { ok: false, reason: "VERIFICATION_REQUIRED" },
);
const activated = transitionAccount({ ...supervisor, userId: "staff-2", role: "collector" }, account, {
  type: "accept_invitation", tokenVerified: true, emailVerified: true, mfaEnrolled: true,
  eventId: "evt-6", occurredAt: "2026-12-16T12:00:00Z",
});
assert.equal(activated.ok && activated.account.state, "active");
const active: LifecycleAccount = { ...account, state: "active" };
const suspended = transitionAccount(supervisor, active, {
  type: "suspend", reason: "Access review", eventId: "evt-7", occurredAt: "2026-12-16T12:00:00Z",
});
assert.equal(suspended.ok && suspended.account.state, "suspended");
const suspendedAccount = { ...active, state: "suspended" as const };
assert.deepEqual(
  transitionAccount(supervisor, suspendedAccount, {
    type: "reinstate", reason: "Review complete", eventReviewComplete: false,
    eventId: "evt-8", eventOccurredAt: "2026-12-16T12:00:00Z",
  }),
  { ok: false, reason: "VERIFICATION_REQUIRED" },
);
assert.equal(transitionAccount(supervisor, suspendedAccount, {
  type: "reinstate", reason: "Review complete", eventReviewComplete: true,
  eventId: "evt-9", eventOccurredAt: "2026-12-16T12:00:00Z",
}).ok, true);
assert.equal(transitionAccount(supervisor, active, {
  type: "close", reason: "Offboarding", eventId: "evt-10", occurredAt: "2026-12-16T12:00:00Z",
}).ok, false);
assert.equal(transitionAccount({ ...supervisor, role: "compliance_officer" }, active, {
  type: "close", reason: "Offboarding", eventId: "evt-11", occurredAt: "2026-12-16T12:00:00Z",
}).ok, true);
assert.deepEqual(
  transitionAccount(supervisor, active, {
    type: "suspend", reason: " ", eventId: "", occurredAt: "not-a-date",
  }),
  { ok: false, reason: "AUDIT_REQUIRED" },
);
console.log("account-lifecycle: 12 assertions passed");
