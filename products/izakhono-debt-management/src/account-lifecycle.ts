export type LifecycleRole =
  | "compliance_officer"
  | "supervisor"
  | "collector"
  | "finance"
  | "auditor"
  | "creditor_admin"
  | "creditor_viewer";

export type AccountState = "invited" | "active" | "suspended" | "closed";

export interface LifecycleActor {
  /** Resolved from the authenticated server session, never from request JSON. */
  userId: string;
  organisationId: string;
  role: LifecycleRole;
  active: boolean;
  mfaEnrolled: boolean;
}

export interface LifecycleAccount {
  userId: string;
  email: string;
  organisationId: string;
  role: LifecycleRole;
  state: AccountState;
}

export interface LifecycleAudit {
  eventId: string;
  actorUserId: string;
  organisationId: string;
  action: "account.invited" | "account.activated" | "account.suspended" | "account.reinstated" | "account.closed";
  subjectUserId: string;
  occurredAt: string;
  reason?: string;
}

export type LifecycleCommand =
  | { type: "invite"; email: string; organisationId: string; role: LifecycleRole; eventId: string; occurredAt: string }
  | { type: "accept_invitation"; tokenVerified: boolean; emailVerified: boolean; mfaEnrolled: boolean; eventId: string; occurredAt: string }
  | { type: "suspend"; reason: string; eventId: string; occurredAt: string }
  | { type: "reinstate"; reason: string; eventId: string; eventReviewComplete: boolean; eventOccurredAt: string }
  | { type: "close"; reason: string; eventId: string; occurredAt: string };

export type LifecycleResult =
  | { ok: true; account: LifecycleAccount; audit: LifecycleAudit }
  | { ok: false; reason: "ACTOR_NOT_AUTHORISED" | "TENANT_SCOPE_MISMATCH" | "INVALID_STATE" | "VERIFICATION_REQUIRED" | "INVALID_INPUT" | "AUDIT_REQUIRED" };

/**
 * Pure policy only. The caller must persist the account and audit record atomically,
 * send invitations through a trusted mail service, hash/expire tokens, and enforce
 * database tenant constraints. This function never authenticates a person.
 */
export function transitionAccount(
  actor: LifecycleActor,
  account: LifecycleAccount | null,
  command: LifecycleCommand,
): LifecycleResult {
  if (!actor.active || !actor.mfaEnrolled || !actor.userId || !actor.organisationId) {
    return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
  }

  const eventId = command.eventId.trim();
  const occurredAt = command.type === "reinstate" ? command.eventOccurredAt : command.occurredAt;
  if (!eventId || !Number.isFinite(Date.parse(occurredAt))) {
    return { ok: false, reason: "AUDIT_REQUIRED" };
  }

  if (command.type === "invite") {
    if (account !== null) return { ok: false, reason: "INVALID_STATE" };
    if (command.organisationId !== actor.organisationId) return { ok: false, reason: "TENANT_SCOPE_MISMATCH" };
    const permitted =
      (actor.role === "creditor_admin" && command.role === "creditor_viewer") ||
      (actor.role === "supervisor" && ["collector", "finance", "auditor"].includes(command.role)) ||
      (actor.role === "compliance_officer" && ["supervisor", "collector", "finance", "auditor", "creditor_admin", "creditor_viewer"].includes(command.role));
    if (!permitted) return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
    const email = command.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, reason: "INVALID_INPUT" };
    const invited: LifecycleAccount = {
      userId: "pending-invitation",
      email,
      organisationId: actor.organisationId,
      role: command.role,
      state: "invited",
    };
    return {
      ok: true,
      account: invited,
      audit: { eventId, actorUserId: actor.userId, organisationId: actor.organisationId, action: "account.invited", subjectUserId: invited.userId, occurredAt },
    };
  }

  if (!account) return { ok: false, reason: "INVALID_STATE" };
  if (account.organisationId !== actor.organisationId) return { ok: false, reason: "TENANT_SCOPE_MISMATCH" };

  let nextState: AccountState;
  let action: LifecycleAudit["action"];
  let reason: string | undefined;

  switch (command.type) {
    case "accept_invitation":
      if (account.state !== "invited") return { ok: false, reason: "INVALID_STATE" };
      if (!command.tokenVerified || !command.emailVerified || !command.mfaEnrolled) {
        return { ok: false, reason: "VERIFICATION_REQUIRED" };
      }
      // The trusted identity provider must replace the placeholder with its subject ID.
      if (!account.userId || account.userId === "pending-invitation") return { ok: false, reason: "VERIFICATION_REQUIRED" };
      if (actor.userId !== account.userId) return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      nextState = "active";
      action = "account.activated";
      break;
    case "suspend":
      if (!["supervisor", "compliance_officer"].includes(actor.role)) return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (account.state !== "active" || !command.reason.trim()) return { ok: false, reason: "INVALID_STATE" };
      nextState = "suspended";
      action = "account.suspended";
      reason = command.reason.trim();
      break;
    case "reinstate":
      if (!["supervisor", "compliance_officer"].includes(actor.role)) return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (account.state !== "suspended" || !command.reason.trim() || !command.eventReviewComplete) {
        return { ok: false, reason: "VERIFICATION_REQUIRED" };
      }
      nextState = "active";
      action = "account.reinstated";
      reason = command.reason.trim();
      break;
    case "close":
      if (actor.role !== "compliance_officer") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (account.state === "closed" || !command.reason.trim()) return { ok: false, reason: "INVALID_STATE" };
      nextState = "closed";
      action = "account.closed";
      reason = command.reason.trim();
      break;
  }

  const updated = { ...account, state: nextState };
  return {
    ok: true,
    account: updated,
    audit: {
      eventId,
      actorUserId: actor.userId,
      organisationId: actor.organisationId,
      action,
      subjectUserId: account.userId,
      occurredAt,
      ...(reason ? { reason } : {}),
    },
  };
}
