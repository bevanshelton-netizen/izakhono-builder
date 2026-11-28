import {
  createDirectApplication,
  markEmployerReceived,
  WorknowPolicyError,
  type ApplicantConsent,
  type Application,
  type Employer,
  type Vacancy,
} from "./core.js";

export type WorknowRole = "owner" | "admin" | "recruiter" | "viewer";
export interface AuthenticatedActor {
  /** Established by verified IZAKHONO session middleware, never request JSON. */
  subjectId: string;
  /** Required only for employer-side actions; candidates do not join employer tenants. */
  tenantId?: string;
}
export interface EmployerMembership { employerId: string; role: WorknowRole; }
export interface ApplicationRecord extends Application { tenantId: string; }
export interface TenantScopedVacancy extends Vacancy { tenantId: string; }
export interface AuditEvent {
  tenantId: string; actorSubjectId: string; action: string; resourceType: string;
  resourceId: string; outcome: "success" | "denied" | "failed"; eventTime: string;
  requestId: string; metadata?: Record<string, string | number | boolean>;
}

/** Persistence contract. Mutations and their success audit records must be atomic. */
export interface WorknowStore {
  getMembership(actor: AuthenticatedActor, employerId: string): Promise<EmployerMembership | null>;
  getEmployer(actor: AuthenticatedActor, employerId: string): Promise<Employer | null>;
  /** Public, projection-limited lookup; returns tenant from the trusted database row. */
  getPublishedVacancy(actor: AuthenticatedActor, vacancyId: string): Promise<TenantScopedVacancy | null>;
  getApplicationForApplicant(actor: AuthenticatedActor, applicationId: string): Promise<ApplicationRecord | null>;
  getApplicationForEmployer(actor: AuthenticatedActor, applicationId: string): Promise<ApplicationRecord | null>;
  createApplicationWithAudit(input: {
    tenantId: string; application: Application; requestId: string; actorSubjectId: string;
  }): Promise<ApplicationRecord>;
  acknowledgeWithAudit(input: { tenantId: string; application: Application; requestId: string; actorSubjectId: string; receivedAt: string }): Promise<ApplicationRecord>;
  withdrawApplicationWithAudit(input: { tenantId: string; applicationId: string; requestId: string; actorSubjectId: string; withdrawnAt: string }): Promise<ApplicationRecord>;
  withdrawApplicationWithAudit(input: { tenantId: string; applicationId: string; requestId: string; actorSubjectId: string; withdrawnAt: string }): Promise<ApplicationRecord>;
  appendAudit(event: AuditEvent): Promise<void>;
}
export interface WorknowRequestContext { actor: AuthenticatedActor; requestId: string; now: () => string; }

const requireSubject = (ctx: WorknowRequestContext): void => {
  if (!ctx.actor?.subjectId?.trim()) throw new WorknowPolicyError("Authenticated customer identity is required");
  if (!ctx.requestId?.trim()) throw new WorknowPolicyError("requestId is required");
};
const requireEmployerTenant = (ctx: WorknowRequestContext): string => {
  const tenantId = ctx.actor.tenantId?.trim();
  if (!tenantId) throw new WorknowPolicyError("Employer tenant context is required");
  return tenantId;
};
const canManageApplications = (role: WorknowRole): boolean =>
  role === "owner" || role === "admin" || role === "recruiter";

export class WorknowServerAdapter {
  constructor(private readonly store: WorknowStore) {}

  /** Candidate identity is independent of employer tenant membership. */
  async applyDirect(ctx: WorknowRequestContext, input: {
    vacancyId: string; consent: ApplicantConsent;
  }): Promise<ApplicationRecord> {
    requireSubject(ctx);
    const vacancy = await this.store.getPublishedVacancy(ctx.actor, input.vacancyId);
    if (!vacancy || vacancy.status !== "published") {
      throw new WorknowPolicyError("Published vacancy not found");
    }
    const application = createDirectApplication({
      id: `${ctx.requestId}:application`, vacancy, applicantId: ctx.actor.subjectId,
      consent: input.consent, submittedAt: ctx.now(),
    });
    return this.store.createApplicationWithAudit({
      tenantId: vacancy.tenantId, application, requestId: ctx.requestId,
      actorSubjectId: ctx.actor.subjectId,
    });
  }

  async acknowledgeReceipt(ctx: WorknowRequestContext, applicationId: string): Promise<ApplicationRecord> {
    requireSubject(ctx);
    const tenantId = requireEmployerTenant(ctx);
    const record = await this.store.getApplicationForEmployer(ctx.actor, applicationId);
    if (!record || record.tenantId !== tenantId) {
      throw new WorknowPolicyError("Application not found in the authenticated employer tenant");
    }
    const membership = await this.store.getMembership(ctx.actor, record.employerId);
    if (!membership || !canManageApplications(membership.role)) {
      throw new WorknowPolicyError("Employer membership does not permit application acknowledgement");
    }
    const employer = await this.store.getEmployer(ctx.actor, record.employerId);
    if (!employer || employer.id !== record.employerId || !employer.verified) {
      throw new WorknowPolicyError("Verified employer record is required");
    }
    const updated = markEmployerReceived(record, record.employerId);
    return this.store.acknowledgeWithAudit({
      tenantId, application: updated, requestId: ctx.requestId, actorSubjectId: ctx.actor.subjectId, receivedAt: ctx.now(),
    });
  }

  /** Applicant withdrawal is subject-scoped and persisted with its audit event atomically. */
  async withdrawApplicantApplication(ctx: WorknowRequestContext, applicationId: string): Promise<ApplicationRecord> {
    requireSubject(ctx);
    const record = await this.store.getApplicationForApplicant(ctx.actor, applicationId);
    if (!record || record.applicantId !== ctx.actor.subjectId) {
      throw new WorknowPolicyError("Application not found for this applicant");
    }
    if (record.status === "withdrawn") {
      throw new WorknowPolicyError("Application has already been withdrawn");
    }
    return this.store.withdrawApplicationWithAudit({
      tenantId: record.tenantId,
      applicationId: record.id,
      requestId: ctx.requestId,
      actorSubjectId: ctx.actor.subjectId,
      withdrawnAt: ctx.now(),
    });
  }

  /** Applicant reads are subject-scoped across employer tenants. */
  async getApplicantApplication(ctx: WorknowRequestContext, applicationId: string): Promise<ApplicationRecord> {
    requireSubject(ctx);
    const record = await this.store.getApplicationForApplicant(ctx.actor, applicationId);
    if (!record || record.applicantId !== ctx.actor.subjectId) {
      throw new WorknowPolicyError("Application not found for this applicant");
    }
    return record;
  }

  /** Candidate withdrawal remains scoped to the employer tenant recorded on the application. */
  async withdrawApplicantApplication(ctx: WorknowRequestContext, applicationId: string): Promise<ApplicationRecord> {
    requireSubject(ctx);
    const record = await this.store.getApplicationForApplicant(ctx.actor, applicationId);
    if (!record || record.applicantId !== ctx.actor.subjectId) {
      throw new WorknowPolicyError("Application not found for this applicant");
    }
    if (record.status === "withdrawn") return record;
    return this.store.withdrawApplicationWithAudit({
      tenantId: record.tenantId, applicationId: record.id,
      requestId: ctx.requestId, actorSubjectId: ctx.actor.subjectId, withdrawnAt: ctx.now(),
    });
  }
}
