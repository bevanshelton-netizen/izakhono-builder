import type { Application, Employer } from "./core.js";
import type { ApplicationRecord, AuditEvent, TenantScopedVacancy, AuthenticatedActor, EmployerMembership, WorknowStore } from "./server-adapter.js";

export interface D1Result<T = Record<string, unknown>> { results?: T[]; success?: boolean; meta?: { changes?: number }; }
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
type EmployerRow = { id:string; legal_name:string; registration_number:string; country_code:"ZA"; verification_status:string; verified_at:string|null };
type VacancyRow = { id:string; tenant_id:string; employer_id:string; title:string; description:string; country_code:"ZA"; status:Application["status"] | "draft" | "pending_review" | "published" | "paused" | "closed" | "rejected"; published_at:string|null };
type ApplicationRow = { id:string; tenant_id:string; vacancy_id:string; employer_id:string; applicant_subject_id:string; status:Application["status"]; direct_employer_consent:number; privacy_notice_version:string; consented_at:string; submitted_at:string };
const APP_COLUMNS = "id,tenant_id,vacancy_id,employer_id,applicant_subject_id,status,direct_employer_consent,privacy_notice_version,consented_at,submitted_at";
const mapEmployer = (r:EmployerRow):Employer => ({ id:r.id, legalName:r.legal_name, registrationNumber:r.registration_number, country:r.country_code, verified:r.verification_status==="verified", ...(r.verified_at?{verifiedAt:r.verified_at}:{}) });
const mapVacancy = (r:VacancyRow):TenantScopedVacancy => ({ tenantId:r.tenant_id,id:r.id,employerId:r.employer_id,title:r.title,description:r.description,country:r.country_code,status:r.status as TenantScopedVacancy["status"],...(r.published_at?{publishedAt:r.published_at}:{}) });
const mapApplication = (r:ApplicationRow):ApplicationRecord => ({
  id:r.id,tenantId:r.tenant_id,vacancyId:r.vacancy_id,employerId:r.employer_id,applicantId:r.applicant_subject_id,status:r.status,
  consent:{directEmployerApplication:r.direct_employer_consent===1,privacyNoticeVersion:r.privacy_notice_version,consentedAt:r.consented_at},
  submittedAt:r.submitted_at,
});

/**
 * Tenant-safe D1 store. Candidate reads are scoped to immutable customer subject
 * across employer tenants. Employer operations require tenant + employer membership.
 * Each mutation and conditional success-audit insert is one D1 batch transaction.
 */
export class D1WorknowStore implements WorknowStore {
  constructor(private readonly db:WorknowD1Database, private readonly clock:()=>string=()=>new Date().toISOString()) {}

  async getMembership(actor:AuthenticatedActor, employerId:string):Promise<EmployerMembership|null> {
    if(!actor.tenantId) return null;
    const r=await this.db.prepare(`SELECT employer_id,role FROM worknow_employer_memberships
      WHERE tenant_id=? AND user_id=? AND employer_id=? LIMIT 1`)
      .bind(actor.tenantId,actor.subjectId,employerId).first<{employer_id:string;role:EmployerMembership["role"]}>();
    if(!r || !["owner","admin","recruiter","viewer"].includes(r.role)) return null;
    return {employerId:r.employer_id,role:r.role};
  }

  async getEmployer(actor:AuthenticatedActor, employerId:string):Promise<Employer|null> {
    if(!actor.tenantId) return null;
    const r=await this.db.prepare(`SELECT id,legal_name,registration_number,country_code,verification_status,verified_at
      FROM worknow_employers WHERE tenant_id=? AND id=? LIMIT 1`).bind(actor.tenantId,employerId).first<EmployerRow>();
    return r?mapEmployer(r):null;
  }

  async getPublishedVacancy(_actor:AuthenticatedActor, vacancyId:string):Promise<TenantScopedVacancy|null> {
    const r=await this.db.prepare(`SELECT v.id,v.tenant_id,v.employer_id,v.title,v.description,v.country_code,v.status,v.published_at
      FROM worknow_vacancies v JOIN worknow_employers e ON e.tenant_id=v.tenant_id AND e.id=v.employer_id
      WHERE v.id=? AND v.country_code='ZA' AND v.status='published' AND e.verification_status='verified'
        AND e.public_display_name IS NOT NULL AND e.public_display_name_approved_at IS NOT NULL LIMIT 1`)
      .bind(vacancyId).first<VacancyRow>();
    return r?mapVacancy(r):null;
  }

  async getApplicationForApplicant(actor:AuthenticatedActor, applicationId:string):Promise<ApplicationRecord|null> {
    const r=await this.db.prepare(`SELECT ${APP_COLUMNS} FROM worknow_applications
      WHERE id=? AND applicant_subject_id=? LIMIT 1`).bind(applicationId,actor.subjectId).first<ApplicationRow>();
    return r?mapApplication(r):null;
  }

  async getApplicationForEmployer(actor:AuthenticatedActor, applicationId:string):Promise<ApplicationRecord|null> {
    if(!actor.tenantId) return null;
    const r=await this.db.prepare(`SELECT ${APP_COLUMNS} FROM worknow_applications
      WHERE tenant_id=? AND id=? LIMIT 1`).bind(actor.tenantId,applicationId).first<ApplicationRow>();
    return r?mapApplication(r):null;
  }

  async createApplicationWithAudit(input:{tenantId:string;application:Application;requestId:string;actorSubjectId:string}):Promise<ApplicationRecord> {
    const a=input.application, now=this.clock();
    await this.db.batch([
      this.db.prepare(`INSERT OR IGNORE INTO worknow_applications
        (id,tenant_id,vacancy_id,employer_id,applicant_subject_id,status,direct_employer_consent,privacy_notice_version,consented_at,submitted_at)
        SELECT ?,v.tenant_id,v.id,v.employer_id,?,'submitted',1,?,?,?
        FROM worknow_vacancies v JOIN worknow_employers e ON e.tenant_id=v.tenant_id AND e.id=v.employer_id
        WHERE v.id=? AND v.tenant_id=? AND v.status='published' AND v.country_code='ZA' AND e.verification_status='verified'
          AND e.public_display_name IS NOT NULL AND e.public_display_name_approved_at IS NOT NULL`)
        .bind(a.id,input.actorSubjectId,a.consent.privacyNoticeVersion,a.consent.consentedAt,a.submittedAt,a.vacancyId,input.tenantId),
      this.db.prepare(`INSERT OR IGNORE INTO worknow_audit_events
        (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
        SELECT ?,?,?,?,?,?,'success',?,?,? WHERE changes()=1`)
        .bind(`wa_${input.requestId}_submit`,input.tenantId,input.actorSubjectId,"application.submit","application",a.id,now,input.requestId,"{}"),
    ]);
    const r=await this.db.prepare(`SELECT ${APP_COLUMNS} FROM worknow_applications
      WHERE tenant_id=? AND vacancy_id=? AND applicant_subject_id=? LIMIT 1`)
      .bind(input.tenantId,a.vacancyId,input.actorSubjectId).first<ApplicationRow>();
    if(!r) throw new Error("Application insert failed or vacancy is no longer available");
    return mapApplication(r);
  }

  async acknowledgeWithAudit(input:{tenantId:string;application:Application;requestId:string;actorSubjectId:string;receivedAt:string}):Promise<ApplicationRecord> {
    const a=input.application, now=input.receivedAt;
    await this.db.batch([
      this.db.prepare(`UPDATE worknow_applications SET status='employer_received',employer_received_at=?
        WHERE tenant_id=? AND id=? AND employer_id=? AND status='submitted'`)
        .bind(now,input.tenantId,a.id,a.employerId),
      this.db.prepare(`INSERT OR IGNORE INTO worknow_audit_events
        (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
        SELECT ?,?,?,?,?,?,'success',?,?,? WHERE changes()=1`)
        .bind(`wa_${input.requestId}_ack`,input.tenantId,input.actorSubjectId,"application.acknowledge","application",a.id,now,input.requestId,"{}"),
    ]);
    const r=await this.db.prepare(`SELECT ${APP_COLUMNS} FROM worknow_applications
      WHERE tenant_id=? AND id=? AND employer_id=? LIMIT 1`).bind(input.tenantId,a.id,a.employerId).first<ApplicationRow>();
    if(!r || r.status!=="employer_received") throw new Error("Application acknowledgement did not commit");
    return mapApplication(r);
  }

  async withdrawApplicationWithAudit(input:{tenantId:string;applicationId:string;requestId:string;actorSubjectId:string;withdrawnAt:string}):Promise<ApplicationRecord> {
    const now=input.withdrawnAt;
    await this.db.batch([
      this.db.prepare(`UPDATE worknow_applications SET status='withdrawn',withdrawn_at=?
        WHERE tenant_id=? AND id=? AND applicant_subject_id=? AND status IN ('submitted','employer_received')`)
        .bind(now,input.tenantId,input.applicationId,input.actorSubjectId),
      this.db.prepare(`INSERT OR IGNORE INTO worknow_audit_events
        (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
        SELECT ?,?,?,?,?,?,'success',?,?,? WHERE changes()=1`)
        .bind(`wa_${input.requestId}_withdraw`,input.tenantId,input.actorSubjectId,"application.withdraw","application",input.applicationId,now,input.requestId,"{}"),
    ]);
    const r=await this.db.prepare(`SELECT ${APP_COLUMNS} FROM worknow_applications
      WHERE tenant_id=? AND id=? AND applicant_subject_id=? LIMIT 1`)
      .bind(input.tenantId,input.applicationId,input.actorSubjectId).first<ApplicationRow>();
    if(!r || r.status!=="withdrawn") throw new Error("Application withdrawal did not commit");
    return mapApplication(r);
  }

  async appendAudit(event:AuditEvent):Promise<void> {
    await this.db.prepare(`INSERT OR IGNORE INTO worknow_audit_events
      (id,tenant_id,actor_subject_id,action,resource_type,resource_id,outcome,event_time,request_id,metadata_json)
      VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .bind(`wa_${event.requestId}_${event.action}`,event.tenantId,event.actorSubjectId,event.action,event.resourceType,
        event.resourceId,event.outcome,event.eventTime,event.requestId,JSON.stringify(event.metadata||{})).run();
  }
}
