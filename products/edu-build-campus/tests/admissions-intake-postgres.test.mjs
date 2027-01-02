import test from 'node:test';
import assert from 'node:assert/strict';
import { EduBuildAdmissionsIntakePostgres } from '../src/admissions-intake-postgres.mjs';

const tenantId='11111111-1111-4111-8111-111111111111';
const actorUserId='22222222-2222-4222-8222-222222222222';

function databaseFor(handler) {
  const calls=[];
  const client={async query(sql,params=[]){calls.push({sql:String(sql),params});return handler(String(sql),params,calls);}};
  return {
    calls,
    async withTenantContext(context,callback){return callback(client);},
  };
}

test('public application repository locks idempotency key and allocates a tenant/year number', async () => {
  const db=databaseFor((sql,params)=>{
    if(sql.includes('application_intake_requests r')) return {rows:[]};
    if(sql.includes('FROM edu_build.programmes')) return {rows:[{id:'programme-1'}]};
    if(sql.includes('application_number_sequences')) return {rows:[{last_issued:'7'}]};
    if(sql.includes('INSERT INTO edu_build.applications')) return {rows:[{id:'application-7',application_number:params[1],application_status:'submitted',submitted_at:params[6]}]};
    return {rows:[]};
  });
  const repository=new EduBuildAdmissionsIntakePostgres(db);
  const result=await repository.createApplication({
    tenantId,idempotencyKeyHash:'a'.repeat(64),requestHash:'b'.repeat(64),
    applicantName:'Applicant',applicantEmail:'applicant@example.com',programmeCode:'ECD-01',
    intakeCode:'2027-JAN',privacyNoticeVersion:'privacy-2026-12',
    submittedAt:'2026-12-30T12:00:00.000Z',sequenceYear:2026,
  });
  assert.equal(result.applicationNumber,'EBI-APP-2026-000007');
  assert.equal(result.alreadySubmitted,false);
  assert.ok(db.calls[0].sql.includes('pg_advisory_xact_lock'));
  assert.ok(db.calls.some(call=>call.sql.includes('INSERT INTO edu_build.application_intake_requests')));
});

test('public application repository replays a matching idempotency key and rejects changed payloads', async () => {
  const db=databaseFor((sql)=>{
    if(sql.includes('application_intake_requests r')) return {rows:[{
      request_sha256:'b'.repeat(64),id:'application-1',application_number:'EBI-APP-2026-000001',
      application_status:'submitted',submitted_at:'2026-12-30T12:00:00.000Z',
    }]};
    return {rows:[]};
  });
  const repository=new EduBuildAdmissionsIntakePostgres(db);
  const input={
    tenantId,idempotencyKeyHash:'a'.repeat(64),requestHash:'b'.repeat(64),
    applicantName:'Applicant',applicantEmail:'applicant@example.com',programmeCode:'ECD-01',
    intakeCode:'2027-JAN',privacyNoticeVersion:'privacy-2026-12',
    submittedAt:'2026-12-30T12:00:00.000Z',sequenceYear:2026,
  };
  const result=await repository.createApplication(input);
  assert.equal(result.alreadySubmitted,true);
  await assert.rejects(
    repository.createApplication({...input,requestHash:'c'.repeat(64)}),
    (error)=>error.code==='APPLICATION_IDEMPOTENCY_CONFLICT',
  );
});

test('admissions decision repository locks the request and writes an immutable decision ledger row', async () => {
  const db=databaseFor((sql,params)=>{
    if(sql.includes('application_decision_requests r')) return {rows:[]};
    if(sql.includes('SELECT id,application_number,application_status')) return {rows:[{id:'application-1',application_number:'EBI-APP-2026-000001',application_status:'submitted'}]};
    if(sql.includes('UPDATE edu_build.applications')) return {rows:[{id:'application-1',application_number:'EBI-APP-2026-000001',application_status:'accepted',decision_at:params[3]}]};
    return {rows:[]};
  });
  const repository=new EduBuildAdmissionsIntakePostgres(db);
  const result=await repository.decideApplication({
    tenantId,actorUserId,applicationId:'application-1',
    idempotencyKeyHash:'a'.repeat(64),requestHash:'b'.repeat(64),
    decision:'accepted',reason:'All requirements verified.',decidedAt:'2026-12-30T12:00:00.000Z',
  });
  assert.equal(result.applicationStatus,'accepted');
  assert.ok(db.calls[0].sql.includes('pg_advisory_xact_lock'));
  assert.ok(db.calls.some(call=>call.sql.includes('INSERT INTO edu_build.application_decision_requests')));
});
