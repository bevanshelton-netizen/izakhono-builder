import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPublicApplication,
  decideAdmissionsApplication,
} from '../src/admissions-intake.mjs';
import { createEduBuildRateLimitServices } from '../src/rate-limit-services.mjs';

const tenantId='11111111-1111-4111-8111-111111111111';
const admissionsOfficer={userId:'officer-1',tenantId,role:'admissions_officer'};

test('public admissions intake normalises fields and sends only hashed idempotency material to the repository', async () => {
  let input;
  const repository={async createApplication(value){input=value;return {id:'application-1',applicationNumber:'EBI-APP-2026-000001',applicationStatus:'submitted',alreadySubmitted:false};}};
  const result=await createPublicApplication({
    tenantId,idempotencyKey:'request-key-123456',applicantName:'  Applicant Name ',
    applicantEmail:' Applicant@Example.com ',programmeCode:' ecd-01 ',intakeCode:' 2027-JAN ',
    privacyNoticeVersion:'privacy-2026-12',consent:true,repository,
    clock:()=>new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(result.applicationNumber,'EBI-APP-2026-000001');
  assert.equal(input.applicantName,'Applicant Name');
  assert.equal(input.applicantEmail,'applicant@example.com');
  assert.equal(input.programmeCode,'ECD-01');
  assert.equal(input.intakeCode,'2027-JAN');
  assert.equal(input.sequenceYear,2026);
  assert.equal(input.idempotencyKeyHash.length,64);
  assert.equal(input.requestHash.length,64);
  assert.equal('idempotencyKey' in input,false);
});

test('public admissions intake rejects missing consent and malformed email', async () => {
  const repository={async createApplication(){throw new Error('must not run');}};
  await assert.rejects(
    createPublicApplication({
      tenantId,idempotencyKey:'request-key-123456',applicantName:'Applicant',
      applicantEmail:'applicant@example.com',programmeCode:'ECD-01',intakeCode:'2027-JAN',
      privacyNoticeVersion:'privacy-2026-12',consent:false,repository,
    }),
    (error)=>error.code==='PRIVACY_CONSENT_REQUIRED',
  );
  await assert.rejects(
    createPublicApplication({
      tenantId,idempotencyKey:'request-key-123456',applicantName:'Applicant',
      applicantEmail:'not-an-email',programmeCode:'ECD-01',intakeCode:'2027-JAN',
      privacyNoticeVersion:'privacy-2026-12',consent:true,repository,
    }),
    (error)=>error.code==='APPLICATION_INTAKE_INVALID',
  );
});

test('admissions decisions require an authorised officer and idempotency key', async () => {
  let input;
  const repository={async decideApplication(value){input=value;return {id:'application-1',applicationStatus:'accepted',alreadyDecided:false};}};
  const result=await decideAdmissionsApplication({
    principal:admissionsOfficer,tenantId,applicationId:'application-1',
    idempotencyKey:'decision-key-12345',decision:'accepted',
    reason:'All verified entry requirements have been satisfied.',
    repository,clock:()=>new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(result.applicationStatus,'accepted');
  assert.equal(input.actorUserId,admissionsOfficer.userId);
  assert.equal(input.requestHash.length,64);
});

test('EDGE rate limiter is mandatory and its decisions are passed through', async () => {
  const services=createEduBuildRateLimitServices({
    tenantId,edgeRateLimiter:{async consume(input){assert.equal(input.scope,'public-admissions-intake');return {allowed:false,remaining:0,retryAfterSeconds:30};}},
  });
  const result=await services.rateLimit({request:new Request('https://campus.invalid'),scope:'public-admissions-intake'});
  assert.equal(result.allowed,false);
  assert.equal(result.retryAfterSeconds,30);
  await assert.rejects(
    createEduBuildRateLimitServices({tenantId}).rateLimit({request:new Request('https://campus.invalid'),scope:'public-admissions-intake'}),
    (error)=>error.code==='EDGE_RATE_LIMIT_UNAVAILABLE',
  );
});
