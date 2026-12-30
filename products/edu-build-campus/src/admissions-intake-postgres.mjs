import { EduBuildDataError } from './postgres.mjs';

export class EduBuildAdmissionsIntakePostgres {
  constructor(database) {
    if (!database || typeof database.withTenantContext !== 'function') {
      throw new TypeError('The EDU-BUILD PostgreSQL transaction adapter is required.');
    }
    this.database = database;
  }

  async createApplication({
    tenantId, idempotencyKeyHash, requestHash, applicantName, applicantEmail,
    programmeCode, intakeCode, privacyNoticeVersion, submittedAt, sequenceYear,
  }) {
    return this.database.withTenantContext({ tenantId }, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text || \' : \' || $2, 0))',[tenantId,idempotencyKeyHash]);
      const prior = await client.query(
        `SELECT r.request_sha256, a.id, a.application_number, a.application_status, a.submitted_at
         FROM edu_build.application_intake_requests r
         JOIN edu_build.applications a ON a.tenant_id=r.tenant_id AND a.id=r.application_id
         WHERE r.tenant_id=$1 AND r.idempotency_key_sha256=$2
         LIMIT 1`,
        [tenantId,idempotencyKeyHash],
      );
      if (prior.rows?.[0]) {
        if (prior.rows[0].request_sha256 !== requestHash) {
          throw new EduBuildDataError('This admissions idempotency key was already used for different application data.',409,'APPLICATION_IDEMPOTENCY_CONFLICT');
        }
        return {
          id: prior.rows[0].id,
          applicationNumber: prior.rows[0].application_number,
          applicationStatus: prior.rows[0].application_status,
          submittedAt: prior.rows[0].submitted_at,
          alreadySubmitted: true,
        };
      }

      const programme = await client.query(
        `SELECT id, offering_type, approval_state
         FROM edu_build.programmes
         WHERE tenant_id=$1 AND programme_code=$2 AND public_status='published'
           AND publication_evidence_key IS NOT NULL
           AND publication_verified_by IS NOT NULL AND publication_verified_at IS NOT NULL
           AND (
             offering_type NOT IN ('formal_qualification','occupational_qualification','skills_programme')
             OR (approval_state='verified_approved' AND approval_authority IS NOT NULL
               AND approval_reference IS NOT NULL AND approval_evidence_key IS NOT NULL
               AND (approval_valid_until IS NULL OR approval_valid_until >= CURRENT_DATE))
           )
         LIMIT 1`,
        [tenantId,programmeCode],
      );
      if (!programme.rows?.[0]) throw new EduBuildDataError('The selected programme is not currently available for applications.',404,'PROGRAMME_NOT_OPEN_FOR_APPLICATION');

      const sequence = await client.query(
        `INSERT INTO edu_build.application_number_sequences (tenant_id,sequence_year,last_issued,updated_at)
         VALUES ($1,$2,1,$3)
         ON CONFLICT (tenant_id,sequence_year)
         DO UPDATE SET last_issued=edu_build.application_number_sequences.last_issued+1,updated_at=EXCLUDED.updated_at
         RETURNING last_issued`,
        [tenantId,sequenceYear,submittedAt],
      );
      const number = Number(sequence.rows?.[0]?.last_issued);
      if (!Number.isSafeInteger(number) || number < 1) throw new EduBuildDataError('Application number sequence could not be issued.',500,'APPLICATION_NUMBER_SEQUENCE_FAILED');
      const applicationNumber = 'EBI-APP-' + sequenceYear + '-' + String(number).padStart(6,'0');

      const inserted = await client.query(
        `INSERT INTO edu_build.applications
           (tenant_id,application_number,applicant_email,applicant_name,programme_id,
            intake_code,application_status,submitted_at,privacy_notice_version,
            privacy_acknowledged_at,created_at,updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'submitted',$7,$8,$7,$7,$7)
         RETURNING id,application_number,application_status,submitted_at`,
        [tenantId,applicationNumber,applicantEmail,applicantName,programme.rows[0].id,intakeCode,submittedAt,privacyNoticeVersion],
      );
      const application = inserted.rows?.[0];
      if (!application) throw new EduBuildDataError('Admissions application was not recorded.',500,'APPLICATION_NOT_RECORDED');
      await client.query(
        `INSERT INTO edu_build.application_intake_requests
           (tenant_id,idempotency_key_sha256,request_sha256,application_id,created_at)
         VALUES ($1,$2,$3,$4,$5)`,
        [tenantId,idempotencyKeyHash,requestHash,application.id,submittedAt],
      );
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id,actor_user_id,event_type,entity_type,entity_id,event_data,occurred_at)
         VALUES ($1,null,'application.public_submitted','application',$2,$3::jsonb,$4)`,
        [tenantId,application.id,JSON.stringify({programmeCode,intakeCode,privacyNoticeVersion}),submittedAt],
      );
      return {
        id: application.id, applicationNumber: application.application_number,
        applicationStatus: application.application_status,
        submittedAt: application.submitted_at, alreadySubmitted: false,
      };
    });
  }

  async decideApplication({
    tenantId, actorUserId, applicationId, idempotencyKeyHash, requestHash,
    decision, reason, decidedAt,
  }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text || \' : \' || $2, 0))',[tenantId,idempotencyKeyHash]);
      const prior = await client.query(
        `SELECT r.request_sha256,a.id,a.application_number,a.application_status,a.decision_at
         FROM edu_build.application_decision_requests r
         JOIN edu_build.applications a ON a.tenant_id=r.tenant_id AND a.id=r.application_id
         WHERE r.tenant_id=$1 AND r.idempotency_key_sha256=$2 LIMIT 1`,
        [tenantId,idempotencyKeyHash],
      );
      if (prior.rows?.[0]) {
        if (prior.rows[0].request_sha256 !== requestHash) {
          throw new EduBuildDataError('This decision idempotency key was already used for different decision data.',409,'APPLICATION_DECISION_IDEMPOTENCY_CONFLICT');
        }
        return {
          id: prior.rows[0].id, applicationNumber: prior.rows[0].application_number,
          applicationStatus: prior.rows[0].application_status, decisionAt: prior.rows[0].decision_at,
          alreadyDecided: true,
        };
      }
      const found = await client.query(
        `SELECT id,application_number,application_status
         FROM edu_build.applications
         WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,
        [tenantId,applicationId],
      );
      const application = found.rows?.[0];
      if (!application) throw new EduBuildDataError('Admissions application was not found.',404,'APPLICATION_NOT_FOUND');
      if (!['submitted','documents_required','under_review'].includes(application.application_status)) {
        throw new EduBuildDataError('This application is not in a state that permits an admissions decision.',409,'APPLICATION_NOT_DECIDABLE');
      }
      const updated = await client.query(
        `UPDATE edu_build.applications
         SET application_status=$3,decision_at=$4,decision_by=$5,decision_reason=$6,updated_at=$4
         WHERE tenant_id=$1 AND id=$2
         RETURNING id,application_number,application_status,decision_at`,
        [tenantId,applicationId,decision,decidedAt,actorUserId,reason],
      );
      const result = updated.rows?.[0];
      await client.query(
        `INSERT INTO edu_build.application_decision_requests
           (tenant_id,idempotency_key_sha256,request_sha256,application_id,decision_by,created_at)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [tenantId,idempotencyKeyHash,requestHash,applicationId,actorUserId,decidedAt],
      );
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id,actor_user_id,event_type,entity_type,entity_id,event_data,occurred_at)
         VALUES ($1,$2,'application.decision_recorded','application',$3,$4::jsonb,$5)`,
        [tenantId,actorUserId,result.id,JSON.stringify({decision,reason}),decidedAt],
      );
      return {
        id: result.id, applicationNumber: result.application_number,
        applicationStatus: result.application_status, decisionAt: result.decision_at,
        alreadyDecided: false,
      };
    });
  }
}
