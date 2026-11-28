import { strict as assert } from "node:assert";
import { WorknowServerAdapter, type WorknowStore, type AuthenticatedActor, type ApplicationRecord, type TenantScopedVacancy } from "./server-adapter.js";
import type { Employer } from "./core.js";

async function main(): Promise<void> {
  const employer: Employer = { id:"emp-1",legalName:"Example (Pty) Ltd",registrationNumber:"ZA-123",country:"ZA",verified:true,verifiedAt:"2026-01-01T00:00:00Z" };
  const vacancy: TenantScopedVacancy = { tenantId:"employer-tenant",id:"vac-1",employerId:"emp-1",title:"Developer",description:"Role",country:"ZA",status:"published",publishedAt:"2026-01-02T00:00:00Z" };
  let stored:ApplicationRecord|null=null;
  let lastAudit:string|null=null;
  const store:WorknowStore = {
    async getMembership(){return {employerId:"emp-1",role:"recruiter"};},
    async getEmployer(){return employer;},
    async getPublishedVacancy(){return vacancy;},
    async getApplicationForApplicant(actor,id){return stored?.id===id && stored.applicantId===actor.subjectId?stored:null;},
    async getApplicationForEmployer(actor,id){return stored?.id===id && stored.tenantId===actor.tenantId?stored:null;},
    async createApplicationWithAudit(input){stored={...input.application,tenantId:input.tenantId};lastAudit="created";return stored;},
    async acknowledgeWithAudit(input){stored={...input.application,tenantId:input.tenantId};lastAudit="acknowledged";return stored;},
    async withdrawApplicationWithAudit(input){
      if(!stored || stored.id!==input.applicationId || stored.applicantId!==input.actorSubjectId) throw new Error("not found");
      stored={...stored,status:"withdrawn"};lastAudit="withdrawn";return stored;
    },
    async appendAudit(event){lastAudit=event.outcome;},
  };
  const ctx=(subjectId:string,tenantId?:string)=>({actor:{subjectId,...(tenantId?{tenantId}:{})} as AuthenticatedActor,requestId:"req-1",now:()=>"2026-01-03T00:00:00Z"});
  const adapter=new WorknowServerAdapter(store);

  const application=await adapter.applyDirect(ctx("candidate-1"),{
    vacancyId:"vac-1",consent:{directEmployerApplication:true,privacyNoticeVersion:"v1",consentedAt:"2026-01-02T23:00:00Z"},
  });
  assert.equal(application.applicantId,"candidate-1");
  assert.equal(application.employerId,"emp-1");
  assert.equal(application.tenantId,"employer-tenant","employer tenant is derived from published vacancy, not candidate session");
  assert.equal(lastAudit,"created");

  assert.equal((await adapter.getApplicantApplication(ctx("candidate-1"),application.id)).id,application.id);
  await assert.rejects(()=>adapter.getApplicantApplication(ctx("candidate-2"),application.id),/not found for this applicant/);

  const acknowledged=await adapter.acknowledgeReceipt(ctx("employer-user","employer-tenant"),application.id);
  assert.equal(acknowledged.status,"employer_received");
  assert.equal(lastAudit,"acknowledged");
  await assert.rejects(()=>adapter.acknowledgeReceipt(ctx("other-employer","different-tenant"),application.id),/not found in the authenticated employer tenant/);

  const withdrawn=await adapter.withdrawApplicantApplication(ctx("candidate-1"),application.id);
  assert.equal(withdrawn.status,"withdrawn");
  assert.equal(lastAudit,"withdrawn");
  await assert.rejects(()=>adapter.withdrawApplicantApplication(ctx("candidate-2"),application.id),/not found for this applicant/);
  assert.equal((await adapter.withdrawApplicantApplication(ctx("candidate-1"),application.id)).status,"withdrawn","withdrawal retries are idempotent");

  await assert.rejects(()=>adapter.applyDirect({...ctx(""),actor:{subjectId:""}},{
    vacancyId:"vac-1",consent:{directEmployerApplication:true,privacyNoticeVersion:"v1",consentedAt:"2026-01-02T23:00:00Z"},
  }),/Authenticated customer identity is required/);
  console.log("WORKNOW server adapter tests passed");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
