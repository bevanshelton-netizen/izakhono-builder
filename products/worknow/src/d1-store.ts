import type {
  Application,
  Employer,
  Vacancy,
} from "./core.js";
import type {
  ApplicationRecord,
  AuditEvent,
  TenantScopedVacancy,
  AuthenticatedActor,
  EmployerMembership,
  WorknowStore,
} from "./server-adapter.js";

export interface D1Result<T = Record<string, unknown>> {
  results?: T[];
  success?: boolean;
  meta?: { changes?: number };
}
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
export interface WorknowD1Database {
  prepare(sql: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

type EmployerRow = {
  id: string; tenant_id: string; legal_name: string; registration_number: string;
  country_code: "ZA"; verification_status: string; verified_at: string | null;
};
type VacancyRow = {
  id: string; tenant_id: string; employer_id: string; title: string; description: string;
  country_code: "ZA"; status: Vacancy["status"]; published_at: string | null;
};
type ApplicationRow = {
  id: string; tenant_id: string; vacancy_id: string; employer_id: string;
  applicant_subject_id: string; status: Application["status"];
  direct_employer_consent: number; privacy_notice_version: string;
  consented_at: string; submitted_at: string;
};

function mapEmployer(row: EmployerRow): Employer {
  return {
    id: row.id, legalName: row.legal_name, registrationNumber: row.registration_number,
    country: row.country_code, verified: row.verification_status === "verified",
    ...(row.verified_at ? { verifiedAt: row.verified_at } : {}),
  };
}
function mapVacancy(row: VacancyRow): TenantScopedVacancy {
  return {
    id: row.id, tenantId: row.tenant_id, employerId: row.employer_id,
    title: row.title, description: row.description, country: row.country_code,
    status: row.status, ...(row.published_at ? { publishedAt: row.published_at } : {}),
  };
}
function mapApplication(row: ApplicationRow): ApplicationRecord {
  return {
    id: row.id, tenantId: row.tenant_id, vacancyId: row.vacancy_id,
    employerId: row.employer_id, applicantId: row.applicant_subject_id,
    status: row.status,
    consent: {
      directEmployerApplication: row.direct_employer_consent === 1,
      privacyNoticeVersion: row.privacy_notice_version,
      consentedAt: row.consented_at,
    },
    submittedAt: row.submitted_at,
  };
}
const APP_COLUMNS = `id,tenant_id,vacancy_id,employer_id,applicant_subject_id,status,
  direct_employer_consent,privacy_notice_version,consented_at,submitted_at`;

/**
 * D1 persistence implementation. Employer operations are tenant-scoped.
 * Published vacancy discovery and applicant-owned reads intentionally cross
 * employer-tenant boundaries: the vacancy's tenant is derived from the
 * published vacancy row, and applicant reads are bound to the authenticated
 * immutable customer subject. Never use a candidate's personal tenant as the
 * employer tenant for an application.
 */
export class D1WorknowStore implements WorknowStore {
  constructor(private readonly db: WorknowD1Database) {}

  async getMembership(actor: AuthenticatedActor, employerId: string): Promise<EmployerMembership | null> {
    const row = await this.db.prepare(
      `SELECT m.employer_id,m.role
       FROM worknow_employer_memberships m
       JOIN worknow_employers e ON e.tenant_id=m.tenant_id AND e.id=m.employer_id
       WHERE m.tenant_id=? AND m.user_id=? AND m.employer_id=? LIMIT 1`,
    ).bind(actor.tenantId, actor.subjectId, employerId).first<{ employer_id: string; role: EmployerMembership["role"] }>();
    return row ? { employerId: row.employer_id, role: row.role } : null;
  }

  async getEmployer(actor: AuthenticatedActor, employerId: string): Promise<Employer | null> {
    const row = await this.db.prepare(
      `SELECT id,tenant_id,legal_name,registration_number,country_code,verification_status,verified_at
       FROM worknow_employers WHERE tenant_id=? AND id=? LIMIT 1`,
    ).bind(actor.tenantId, employerId).first<EmployerRow>();
    return row ? mapEmployer(row) : null;
  }

  async getPublishedVacancy(_actor: AuthenticatedActor, vacancyId: string): Promise<TenantScopedVacancy | null> {
    const row = await this.db.prepare(
      `SELECT v.id,v.tenant_id,v.employer_id,v.title,v.description,v.country_code,v.status,v.published_at
       FROM worknow_vacancies v JOIN worknow_employers e ON e.tenant_id=v.tenant_id AND e.id=v.employer_id\n       WHERE v.id=? AND v.country_code='ZA' AND v.status='published' AND e.verification_status='verified' LIMIT 1`,
    ).bind(vacancyId).first<VacancyRow>();
    return row ? mapVacancy(row) : null;
  }

  async getApplicationForApplicant(actor: AuthenticatedActor, applicationId: string): Promise<ApplicationRecord | null> {
    const row = await this.db.prepare(
      `SELECT ${APP_COLUMNS} FROM worknow_applications
       WHERE id=? AND applicant_subject_id=? LIMIT 1`,
    ).bind(applicationId, actor.subjectId).first<ApplicationRow>();
    return row ? mapApplication(row) : null;
  }

  async getApplicationForEmployer(actor: AuthenticatedActor, applicationId: string): Promise<ApplicationRecord | null> {
    const row = await this.db.prepare(
      `SELECT ${APP_COLUMNS} FROM worknow_applications
       WHERE tenant_id=? AND id=? LIMIT 1`,
    ).bind(actor.tenantId, applicationId).first<ApplicationRow>();
    return row ? mapApplication(row) : null;
  }

  async createApplicationWithAudit(input: {
    tenantId: string; application: Application; requestId: string; actorSubjectId: string;
  }): Promise<ApplicationRecord> {
    const a = input.application;
    const auditId = `wa_${input.requestId}`;
    const statements = [
      this.db.prepare(
        `INSERT OR IGNORE INTO worknow_applications
         (id,tenant_id,vacancy_id,employer_id,applicant_subject_id,status,direct_employer_consent,
          privacy_notice_version,consented_at,submitted_at)
         SELECT ?,v.tenant_id,?,?,?,?,1,?,?,?
         FROM worknow_vacancies v
         WHERE v.id=? AND v.tenant_id=? AND v.status='published' AND v.country_code='ZA'`,
      ).bind(a.id, a.vacancyId, a.employerId, a.applicantId, a.status,
        a.consent.privacyNoticeVersion, a.consent.consentedAt, a.submittedAt, a.vacancyId, input.tenantId),
      this.db.prepare(
        `INSERT INTO worknow_audit_events
         (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
         SELECT ?,?,?,?,?,?,'success',?,?,?
         WHERE changes()=1`,
      ).bind(auditId, input.tenantId, input.actorSubjectId, "application.submit", "application",
        a.id, input.receivedAt, input.requestId, "{}"),
    ];
    await this.db.batch(statements);
    const row = await this.db.prepare(
      `SELECT ${APP_COLUMNS} FROM worknow_applications
       WHERE tenant_id=? AND vacancy_id=? AND applicant_subject_id=? LIMIT 1`,
    ).bind(input.tenantId, a.vacancyId, a.applicantId).first<ApplicationRow>();
    if (!row) throw new Error("Application insert did not produce a persisted record");
    return mapApplication(row);
  }

  async acknowledgeWithAudit(input: { tenantId: string; application: Application; requestId: string; actorSubjectId: string; receivedAt: string }): Promise<ApplicationRecord> {
    const a = input.application;
    const statements = [
      this.db.prepare(
        `UPDATE worknow_applications SET status='employer_received',employer_received_at=?
         WHERE tenant_id=? AND id=? AND employer_id=? AND status='submitted'`,
      ).bind(input.receivedAt, input.tenantId, a.id, a.employerId),
      this.db.prepare(
        `INSERT INTO worknow_audit_events
         (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
         SELECT ?,?,?,?,?,?,'success',?,?,?
         WHERE changes()=1`,
      ).bind(`wa_${input.requestId}`, input.tenantId, input.actorSubjectId,
        "application.acknowledge", "application", a.id, input.receivedAt, input.requestId, "{}"),
    ];
    await this.db.batch(statements);
    const row = await this.db.prepare(
      `SELECT ${APP_COLUMNS} FROM worknow_applications
       WHERE tenant_id=? AND id=? AND employer_id=? LIMIT 1`,
    ).bind(input.tenantId, a.id, a.employerId).first<ApplicationRow>();
    if (!row) throw new Error("Application not found in employer tenant");
    return mapApplication(row);
  }

  async appendAudit(event: AuditEvent): Promise<void> {
    await this.db.prepare(
      `INSERT INTO worknow_audit_events
       (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
       VALUES(?,?,?,?,?,?,?,?,?,?)`,
    ).bind(`wa_${event.requestId}_${event.action}`, event.tenantId, event.actorSubjectId,
      event.action, event.resourceType, event.resourceId, event.outcome, event.eventTime,
      event.requestId, JSON.stringify(event.metadata || {})).run();
  }
}
