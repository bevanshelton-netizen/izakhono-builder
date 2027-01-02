import { EduBuildDataError } from './postgres.mjs';

export class EduBuildAdmissionsConversionPostgres {
  constructor(database) {
    if (!database || typeof database.withTenantContext !== 'function') {
      throw new TypeError('The EDU-BUILD PostgreSQL transaction adapter is required.');
    }
    this.database = database;
  }

  async listAdmissions({ tenantId, actorUserId }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `SELECT a.id, a.application_number, a.applicant_name, a.applicant_email,
                a.application_status, a.intake_code, a.submitted_at, a.created_at,
                p.programme_code, p.title AS programme_title, p.offering_type,
                p.public_status, p.approval_state
         FROM edu_build.applications a
         JOIN edu_build.programmes p ON p.tenant_id = a.tenant_id AND p.id = a.programme_id
         WHERE a.tenant_id = $1
           AND a.application_status NOT IN ('withdrawn')
         ORDER BY a.submitted_at DESC NULLS LAST, a.created_at DESC
         LIMIT 200`,
        [tenantId],
      );
      return result.rows ?? [];
    });
  }

  async convertAcceptedApplication({ tenantId, actorUserId, applicationId, idempotencyKey, convertedAt }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const existing = await client.query(
        `SELECT c.id AS conversion_id, c.application_id, c.student_id, c.enrolment_id,
                c.converted_at, s.student_number, e.enrolment_status
         FROM edu_build.admission_conversions c
         JOIN edu_build.students s ON s.tenant_id = c.tenant_id AND s.id = c.student_id
         JOIN edu_build.enrolments e ON e.tenant_id = c.tenant_id AND e.id = c.enrolment_id
         WHERE c.tenant_id = $1 AND c.application_id = $2
         LIMIT 1`,
        [tenantId, applicationId],
      );
      if (existing.rows?.[0]) return { ...existing.rows[0], alreadyConverted: true };

      const applicationResult = await client.query(
        `SELECT a.id, a.application_number, a.applicant_user_id, a.application_status,
                a.privacy_notice_version, a.privacy_acknowledged_at,
                a.intake_code, p.id AS programme_id, p.programme_code, p.public_status,
                p.offering_type, p.approval_state, p.approval_authority,
                p.approval_reference, p.approval_evidence_key, p.approval_valid_until,
                p.duration_months
         FROM edu_build.applications a
         JOIN edu_build.programmes p ON p.tenant_id = a.tenant_id AND p.id = a.programme_id
         WHERE a.tenant_id = $1 AND a.id = $2
         FOR UPDATE OF a`,
        [tenantId, applicationId],
      );
      const application = applicationResult.rows?.[0];
      if (!application) throw new EduBuildDataError('Application was not found.', 404, 'APPLICATION_NOT_FOUND');
      if (application.application_status === 'converted') {
        const committed = await client.query(
          `SELECT c.id AS conversion_id, c.application_id, c.student_id, c.enrolment_id,
                  c.converted_at, s.student_number, e.enrolment_status
           FROM edu_build.admission_conversions c
           JOIN edu_build.students s ON s.tenant_id = c.tenant_id AND s.id = c.student_id
           JOIN edu_build.enrolments e ON e.tenant_id = c.tenant_id AND e.id = c.enrolment_id
           WHERE c.tenant_id = $1 AND c.application_id = $2
           LIMIT 1`,
          [tenantId, applicationId],
        );
        if (committed.rows?.[0]) return { ...committed.rows[0], alreadyConverted: true };
        throw new EduBuildDataError('Application is marked converted but its conversion record is missing.', 409, 'CONVERSION_RECORD_MISSING');
      }
      if (!['accepted','conditionally_accepted'].includes(application.application_status)) {
        throw new EduBuildDataError('Only an accepted application may be converted to a student record.', 409, 'APPLICATION_NOT_ACCEPTED');
      }
      if (!application.applicant_user_id || !application.privacy_notice_version || !application.privacy_acknowledged_at) {
        throw new EduBuildDataError('The applicant identity and privacy acknowledgement must be complete before conversion.', 409, 'APPLICANT_IDENTITY_OR_CONSENT_MISSING');
      }
      if (application.public_status !== 'published') {
        throw new EduBuildDataError('The selected programme is not currently published for enrolment.', 409, 'PROGRAMME_NOT_PUBLISHED');
      }
      if (['formal_qualification','occupational_qualification','skills_programme'].includes(application.offering_type)) {
        if (application.approval_state !== 'verified_approved'
          || !application.approval_authority || !application.approval_reference
          || !application.approval_evidence_key
          || (application.approval_valid_until && new Date(application.approval_valid_until).getTime() < Date.parse(convertedAt))) {
          throw new EduBuildDataError('Current programme-specific regulatory approval is required before student conversion.', 409, 'PROGRAMME_APPROVAL_NOT_CURRENT');
        }
      }

      const userResult = await client.query(
        `SELECT id, role, account_status FROM edu_build.users
         WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, application.applicant_user_id],
      );
      const applicant = userResult.rows?.[0];
      if (!applicant || applicant.account_status !== 'active' || !['applicant','student'].includes(applicant.role)) {
        throw new EduBuildDataError('The applicant must have an active institutional identity.', 409, 'APPLICANT_ACCOUNT_NOT_ACTIVE');
      }

      const year = new Date(convertedAt).getUTCFullYear();
      const sequenceResult = await client.query(
        `INSERT INTO edu_build.student_number_sequences
           (tenant_id, admission_year, last_issued, updated_at)
         VALUES ($1,$2,1,$3)
         ON CONFLICT (tenant_id, admission_year)
         DO UPDATE SET last_issued = edu_build.student_number_sequences.last_issued + 1,
                       updated_at = EXCLUDED.updated_at
         RETURNING last_issued`,
        [tenantId, year, convertedAt],
      );
      const sequence = Number(sequenceResult.rows?.[0]?.last_issued);
      if (!Number.isSafeInteger(sequence) || sequence < 1) {
        throw new EduBuildDataError('Student number sequence could not be allocated.', 500, 'STUDENT_NUMBER_SEQUENCE_FAILED');
      }
      const studentNumber = 'EBI-' + year + '-' + String(sequence).padStart(6, '0');

      await client.query(
        `UPDATE edu_build.users SET role = 'student', updated_at = $3
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, applicant.id, convertedAt],
      );
      const studentResult = await client.query(
        `INSERT INTO edu_build.students
           (tenant_id, user_id, application_id, student_number, student_status, admission_date, created_at, updated_at)
         VALUES ($1,$2,$3,$4,'active',$5::date,$5,$5)
         RETURNING id, student_number, student_status, admission_date`,
        [tenantId, applicant.id, application.id, studentNumber, convertedAt],
      );
      const student = studentResult.rows?.[0];
      const enrolmentResult = await client.query(
        `INSERT INTO edu_build.enrolments
           (tenant_id, student_id, programme_id, intake_code, enrolment_status, start_date, expected_end_date, created_at, updated_at)
         VALUES ($1,$2,$3,$4,'pending',null,
           CASE WHEN $5::integer IS NULL THEN null ELSE ($6::date + make_interval(months => $5::integer))::date END,
           $6,$6)
         RETURNING id, enrolment_status, intake_code, expected_end_date`,
        [tenantId, student.id, application.programme_id, application.intake_code, application.duration_months, convertedAt],
      );
      const enrolment = enrolmentResult.rows?.[0];

      await client.query(
        `UPDATE edu_build.applications
         SET application_status = 'converted', updated_at = $3
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, application.id, convertedAt],
      );
      const conversionResult = await client.query(
        `INSERT INTO edu_build.admission_conversions
           (tenant_id, application_id, student_id, enrolment_id, idempotency_key, created_by, converted_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING id`,
        [tenantId, application.id, student.id, enrolment.id, idempotencyKey, actorUserId, convertedAt],
      );
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'admissions.application_converted','student',$3,$4::jsonb,$5)`,
        [tenantId, actorUserId, student.id,
          JSON.stringify({ applicationId: application.id, enrolmentId: enrolment.id, studentNumber }),
          convertedAt],
      );
      return {
        conversionId: conversionResult.rows?.[0]?.id,
        applicationId: application.id,
        studentId: student.id,
        studentNumber: student.student_number,
        studentStatus: student.student_status,
        admissionDate: student.admission_date,
        enrolmentId: enrolment.id,
        enrolmentStatus: enrolment.enrolment_status,
        intakeCode: enrolment.intake_code,
        expectedEndDate: enrolment.expected_end_date,
        alreadyConverted: false,
      };
    });
  }
}
