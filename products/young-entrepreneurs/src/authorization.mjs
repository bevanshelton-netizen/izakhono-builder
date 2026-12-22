/**
 * IZAKHONO Young Entrepreneurs — pure authorization policy.
 *
 * Framework/database/identity adapters must resolve these inputs from trusted
 * server-side records after FORTRESS live-session validation. Never construct
 * a policy context from request-body role, tenant, consent, or learner fields.
 *
 * This module does not authenticate tokens or query a database.
 */

const deny = (reason) => ({ allowed: false, reason });
const allow = () => ({ allowed: true, reason: null });

function validBase(ctx, learner) {
  if (!ctx || !learner) return deny("missing_context");
  if (!ctx.sessionActive || !ctx.principalId) return deny("inactive_session");
  if (!ctx.programmeId || ctx.programmeId !== learner.programmeId) {
    return deny("programme_scope_mismatch");
  }
  if (learner.status !== "active") return deny("learner_inactive");
  return null;
}

function hasConsent(ctx, purpose) {
  if (!Array.isArray(ctx.consents)) return false;

  // Map application purposes to the persisted consent types in the SQL model.
  // Programme access requires BOTH participation and data-processing consent.
  const requiredTypes = purpose === "programme_data"
    ? ["programme_participation", "data_processing"]
    : [purpose];

  return requiredTypes.every((requiredType) => {
    const records = ctx.consents.filter((item) => item.purpose === requiredType);
    if (records.length === 0) return false;

    let effective;
    if (records.length === 1) {
      effective = records[0];
    } else {
      // When history is supplied, determine the latest decision explicitly.
      // Ambiguous timestamps fail closed rather than reviving an old grant.
      const dated = records.map((item) => ({
        item,
        time: typeof item.recordedAt === "string" ? Date.parse(item.recordedAt) : NaN,
      }));
      if (dated.some((entry) => !Number.isFinite(entry.time))) return false;
      dated.sort((a, b) => b.time - a.time);
      if (dated.length > 1 && dated[0].time === dated[1].time) return false;
      effective = dated[0].item;
    }

    return effective.status === "granted" &&
      effective.verified === true &&
      effective.withdrawnAt == null;
  });
}

function isGuardian(ctx, learner) {
  return Array.isArray(ctx.guardianLinks) &&
    ctx.guardianLinks.some((link) =>
      link.learnerId === learner.id &&
      link.status === "verified" &&
      link.revokedAt == null
    );
}

function isAssignedStaff(ctx, learner) {
  return Array.isArray(ctx.staffAssignments) &&
    Array.isArray(ctx.enrolments) &&
    ctx.staffAssignments.some((assignment) =>
      assignment.programmeId === learner.programmeId &&
      assignment.cohortId === learner.cohortId &&
      assignment.status === "active" &&
      assignment.cohortStatus === "active"
    ) &&
    ctx.enrolments.some((enrolment) =>
      enrolment.learnerId === learner.id &&
      enrolment.cohortId === learner.cohortId &&
      enrolment.status === "active"
    );
}

export function authorizeLearnerRead(ctx, learner) {
  const base = validBase(ctx, learner);
  if (base) return base;

  if (ctx.role === "PROGRAMME_ADMIN") return allow();

  if (ctx.role === "GUARDIAN" &&
      isGuardian(ctx, learner) &&
      hasConsent(ctx, "programme_data")) return allow();

  if ((ctx.role === "EDUCATOR" || ctx.role === "FACILITATOR") &&
      isAssignedStaff(ctx, learner) &&
      hasConsent(ctx, "programme_data")) return allow();

  return deny("no_learner_read_authority");
}

export function authorizeCompletionWrite(ctx, learner, lesson) {
  const base = validBase(ctx, learner);
  if (base) return base;

  if (ctx.role !== "EDUCATOR" && ctx.role !== "FACILITATOR") {
    return deny("adult_facilitator_required");
  }
  if (!isAssignedStaff(ctx, learner)) return deny("cohort_scope_required");
  if (!lesson || lesson.status !== "published" ||
      lesson.programmeId !== learner.programmeId ||
      lesson.ageBand !== learner.ageBand) {
    return deny("lesson_not_available_for_learner");
  }
  if (!hasConsent(ctx, "programme_data")) {
    return deny("programme_data_consent_required");
  }
  return allow();
}

export function authorizePortfolioRead(ctx, learner) {
  const base = validBase(ctx, learner);
  if (base) return base;

  if (ctx.role === "GUARDIAN" &&
      isGuardian(ctx, learner) &&
      hasConsent(ctx, "portfolio_storage")) return allow();

  if ((ctx.role === "EDUCATOR" || ctx.role === "FACILITATOR") &&
      isAssignedStaff(ctx, learner) &&
      ctx.documentedPurpose === "supervised_learning_review" &&
      hasConsent(ctx, "programme_data")) return allow();

  return deny("portfolio_authority_required");
}

export function authorizeConsentChange(ctx, learner, requestedPurpose) {
  const base = validBase(ctx, learner);
  if (base) return base;

  if (ctx.role !== "GUARDIAN" || !isGuardian(ctx, learner)) {
    return deny("verified_guardian_required");
  }
  if (!["programme_data", "portfolio_storage", "media_publication"].includes(requestedPurpose)) {
    return deny("unsupported_consent_purpose");
  }
  return allow();
}
