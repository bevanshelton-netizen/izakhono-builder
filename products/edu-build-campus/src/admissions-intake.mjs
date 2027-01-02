import { EduBuildDataError } from './postgres.mjs';
import { assertPermission, assertTenantScope } from './identity.mjs';

export class EduBuildAdmissionsIntakeError extends Error {
  constructor(message,status=400,code='APPLICATION_INTAKE_INVALID') {
    super(message);
    this.name='EduBuildAdmissionsIntakeError';
    this.status=status;
    this.code=code;
  }
}

async function sha256Hex(value) {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest),(byte)=>byte.toString(16).padStart(2,'0')).join('');
}

function localSouthAfricanYear(date) {
  return Number(new Intl.DateTimeFormat('en-ZA',{timeZone:'Africa/Johannesburg',year:'numeric'}).format(date));
}

export async function createPublicApplication({
  tenantId,idempotencyKey,applicantName,applicantEmail,programmeCode,intakeCode,
  privacyNoticeVersion,consent,repository,clock=()=>new Date(),
}) {
  if(!repository||typeof repository.createApplication!=='function') throw new EduBuildAdmissionsIntakeError('Admissions intake repository is unavailable.',503,'APPLICATION_INTAKE_UNAVAILABLE');
  if(typeof idempotencyKey!=='string'||idempotencyKey.trim().length<8||idempotencyKey.length>128) throw new EduBuildAdmissionsIntakeError('A valid Idempotency-Key header is required.');
  const name=typeof applicantName==='string'?applicantName.trim():'';
  const email=typeof applicantEmail==='string'?applicantEmail.trim().toLowerCase():'';
  const programme=typeof programmeCode==='string'?programmeCode.trim().toUpperCase():'';
  const intake=typeof intakeCode==='string'?intakeCode.trim().toUpperCase():'';
  const notice=typeof privacyNoticeVersion==='string'?privacyNoticeVersion.trim():'';
  if(name.length<2||name.length>160) throw new EduBuildAdmissionsIntakeError('Enter the applicant’s full name.');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254) throw new EduBuildAdmissionsIntakeError('Enter a valid applicant email address.');
  if(!/^[A-Z0-9_-]{2,40}$/.test(programme)||!intake||intake.length>40) throw new EduBuildAdmissionsIntakeError('Select a valid published programme and intake.');
  if(!notice||notice.length>80||consent!==true) throw new EduBuildAdmissionsIntakeError('Current privacy notice acknowledgement is required.',400,'PRIVACY_CONSENT_REQUIRED');
  const submittedAt=clock();
  const request={name,email,programme,intake,notice,consent:true};
  return repository.createApplication({
    tenantId,idempotencyKeyHash:await sha256Hex(idempotencyKey.trim()),
    requestHash:await sha256Hex(JSON.stringify(request)),
    applicantName:name,applicantEmail:email,programmeCode:programme,intakeCode:intake,
    privacyNoticeVersion:notice,submittedAt:submittedAt.toISOString(),
    sequenceYear:localSouthAfricanYear(submittedAt),
  });
}

export async function decideAdmissionsApplication({
  principal,tenantId,applicationId,idempotencyKey,decision,reason,repository,clock=()=>new Date(),
}) {
  assertTenantScope(principal,tenantId);
  assertPermission(principal,'application:decide');
  if(!repository||typeof repository.decideApplication!=='function') throw new EduBuildAdmissionsIntakeError('Admissions decision service is unavailable.',503,'APPLICATION_DECISION_UNAVAILABLE');
  if(typeof idempotencyKey!=='string'||idempotencyKey.trim().length<8||idempotencyKey.length>128) throw new EduBuildAdmissionsIntakeError('A valid Idempotency-Key header is required.');
  const allowed=new Set(['accepted','conditionally_accepted','declined','documents_required']);
  const cleanReason=typeof reason==='string'?reason.trim():'';
  if(!allowed.has(decision)||cleanReason.length<10||cleanReason.length>2000) throw new EduBuildAdmissionsIntakeError('A valid decision and reason are required.');
  const decidedAt=clock();
  const request={applicationId,decision,reason:cleanReason};
  return repository.decideApplication({
    tenantId,actorUserId:principal.userId,applicationId,
    idempotencyKeyHash:await sha256Hex(idempotencyKey.trim()),
    requestHash:await sha256Hex(JSON.stringify(request)),
    decision,reason:cleanReason,decidedAt:decidedAt.toISOString(),
  });
}
