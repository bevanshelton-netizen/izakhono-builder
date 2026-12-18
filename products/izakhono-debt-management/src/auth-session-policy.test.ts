import { strict as assert } from "node:assert";
import { assessVerifiedDebtSession, type VerifiedDebtSession } from "./auth-session-policy";

const now = Date.parse("2026-12-17T05:00:00.000Z");
const valid: VerifiedDebtSession = {
  actorId: "actor-1", tenantId: "tenant-1", role: "creditor_admin", accountStatus: "active",
  issuedAt: now - 60_000, expiresAt: now + 15 * 60_000, mfaVerifiedAt: now - 60_000,
  sessionVersion: 4, currentSessionVersion: 4, revoked: false,
};
function denied(session: VerifiedDebtSession | null, reason: string, options = {}) {
  assert.deepEqual(assessVerifiedDebtSession(session, now, options), { allowed: false, reason });
}
const accepted = assessVerifiedDebtSession(valid, now);
assert.equal(accepted.allowed, true);
if (accepted.allowed) {
  assert.equal(accepted.actor.organisationId, "tenant-1");
  assert.equal(accepted.actor.userId, "actor-1");
}
denied(null, "SESSION_INVALID");
denied({ ...valid, expiresAt: valid.issuedAt }, "SESSION_INVALID");
denied({ ...valid, issuedAt: now + 120_000 }, "SESSION_INVALID");
denied({ ...valid, revoked: true }, "SESSION_REVOKED");
denied({ ...valid, sessionVersion: 3 }, "SESSION_VERSION_MISMATCH");
denied({ ...valid, sessionVersion: 0 }, "SESSION_VERSION_MISMATCH");
denied({ ...valid, currentSessionVersion: Number.MAX_SAFE_INTEGER + 1 }, "SESSION_VERSION_MISMATCH");
denied({ ...valid, role: "platform_admin" } as unknown as VerifiedDebtSession, "SESSION_INVALID");
denied({ ...valid, expiresAt: now }, "SESSION_EXPIRED");
denied({ ...valid, accountStatus: "suspended" }, "ACCOUNT_NOT_ACTIVE");
denied({ ...valid, mfaVerifiedAt: null }, "MFA_REQUIRED");
denied({ ...valid, mfaVerifiedAt: now + 120_000 }, "SESSION_INVALID");
denied({ ...valid, mfaVerifiedAt: now - 13 * 60 * 60_000 }, "MFA_STALE", { requireFreshMfa: true });
denied({ ...valid, mfaVerifiedAt: now - 6 * 60_000 }, "STEP_UP_REQUIRED", { requireStepUp: true });
console.log("auth-session-policy: 21 assertions passed");
