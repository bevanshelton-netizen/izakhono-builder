const REGULATED_OFFERINGS = new Set([
  'formal_qualification',
  'occupational_qualification',
  'skills_programme',
]);

const PUBLIC_PROGRAMME_SELECT = `
  SELECT id, programme_code, title, description, offering_type, nqf_level,
         credits, duration_months, delivery_mode, approval_state,
         approval_authority, approval_reference, approval_valid_from,
         approval_valid_until, accreditation_disclosure
  FROM edu_build.programmes
  WHERE tenant_id = $1
    AND public_status = 'published'
    AND publication_evidence_key IS NOT NULL
    AND publication_verified_by IS NOT NULL
    AND publication_verified_at IS NOT NULL
    AND (
      offering_type NOT IN ('formal_qualification','occupational_qualification','skills_programme')
      OR (
        approval_state = 'verified_approved'
        AND approval_authority IS NOT NULL
        AND approval_reference IS NOT NULL
        AND approval_evidence_key IS NOT NULL
        AND (approval_valid_until IS NULL OR approval_valid_until >= CURRENT_DATE)
      )
    )
`;

export class EduBuildPostgres {
  constructor(pool) {
    if (!pool || typeof pool.connect !== 'function') {
      throw new TypeError('A PostgreSQL pool with connect() is required.');
    }
    this.pool = pool;
  }

  /**
   * All institution queries run inside a transaction with transaction-local
   * tenant and user context. The caller must pass only server-verified IDs.
   * Values are parameterised; request JSON is never accepted here.
   */
  async withTenantContext({ tenantId, userId = '' }, operation) {
    if (typeof tenantId !== 'string' || !tenantId.trim()) {
      throw new TypeError('A trusted institution tenant ID is required.');
    }
    if (typeof operation !== 'function') {
      throw new TypeError('A database operation callback is required.');
    }

    const client = await this.pool.connect();
    let transactionOpen = false;
    try {
      await client.query('BEGIN');
      transactionOpen = true;
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      await client.query("SELECT set_config('app.user_id', $1, true)", [userId || '']);
      const result = await operation(client);
      await client.query('COMMIT');
      transactionOpen = false;
      return result;
    } catch (error) {
      if (transactionOpen) {
        try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
      }
      throw error;
    } finally {
      client.release?.();
    }
  }

  async findByIdentity({ tenantId, identitySubject }) {
    if (typeof identitySubject !== 'string' || !identitySubject.trim()) return null;
    return this.withTenantContext({ tenantId }, async (client) => {
      const result = await client.query(
        `SELECT id, tenant_id, identity_subject, role, account_status
         FROM edu_build.users
         WHERE tenant_id = $1 AND identity_subject = $2
         LIMIT 1`,
        [tenantId, identitySubject],
      );
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        id: row.id,
        tenantId: row.tenant_id,
        identitySubject: row.identity_subject,
        role: row.role,
        accountStatus: row.account_status,
      };
    });
  }

  async withTenantTransaction(scope, operation) {
    return this.withTenantContext(scope, operation);
  }

  async getApplicationForApplicant({ tenantId, applicationId, applicantUserId }) {
    return this.withTenantContext({ tenantId, userId: applicantUserId }, async (client) => {
      const result = await client.query(
        `SELECT id, applicant_user_id, application_status,
                privacy_notice_version, privacy_acknowledged_at
         FROM edu_build.applications
         WHERE tenant_id = $1 AND id = $2 AND applicant_user_id = $3
         LIMIT 1`,
        [tenantId, applicationId, applicantUserId],
      );
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        id: row.id,
        applicantUserId: row.applicant_user_id,
        applicationStatus: row.application_status,
        privacyNoticeVersion: row.privacy_notice_version,
        consentAt: row.privacy_acknowledged_at,
      };
    });
  }

  async createApplicationDocument(transaction, input) {
    const result = await transaction.query(
      `INSERT INTO edu_build.application_documents
       (tenant_id, application_id, document_type, object_key, sha256,
        media_type, file_size_bytes, verification_status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [
        input.tenantId, input.applicationId, input.documentType, input.objectKey,
        input.sha256, input.mediaType, input.fileSizeBytes,
        input.verificationStatus, input.createdAt,
      ],
    );
    if (!result.rows?.[0]?.id) throw new Error('Application document record was not created.');
    return { id: result.rows[0].id };
  }

  async appendAuditEvent(transaction, event) {
    await transaction.query(
      `INSERT INTO edu_build.audit_events
       (tenant_id, actor_user_id, event_type, entity_type, entity_id, occurred_at, event_data)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [
        event.tenantId, event.actorUserId ?? null, event.eventType,
        event.entityType, event.entityId, event.occurredAt,
        JSON.stringify(event.eventData ?? {}),
      ],
    );
  }

  async getDocumentAccessContext({ tenantId, documentId, userId }) {
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT d.id AS document_id, d.object_key, d.verification_status,
                a.id AS application_id, a.applicant_user_id,
                a.assigned_admissions_user_id
         FROM edu_build.application_documents d
         JOIN edu_build.applications a
           ON a.tenant_id = d.tenant_id AND a.id = d.application_id
         WHERE d.tenant_id = $1 AND d.id = $2
         LIMIT 1`,
        [tenantId, documentId],
      );
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        document: {
          id: row.document_id,
          objectKey: row.object_key,
          verificationStatus: row.verification_status,
        },
        application: {
          id: row.application_id,
          applicantUserId: row.applicant_user_id,
        },
        assignedStaffUserIds: row.assigned_admissions_user_id ? [row.assigned_admissions_user_id] : [],
      };
    });
  }

  async listPublicCatalogue(tenantId) {
    return this.withTenantContext({ tenantId }, async (client) => {
      const result = await client.query(
        PUBLIC_PROGRAMME_SELECT + ' ORDER BY title, programme_code',
        [tenantId],
      );
      return (result.rows ?? []).map((row) => ({
        id: row.id,
        programme_code: row.programme_code,
        title: row.title,
        description: row.description,
        offering_type: row.offering_type,
        nqf_level: row.nqf_level,
        credits: row.credits,
        duration_months: row.duration_months,
        delivery_mode: row.delivery_mode,
        approval_state: row.approval_state,
        approval_authority: row.approval_authority,
        approval_reference: row.approval_reference,
        approval_valid_from: row.approval_valid_from,
        approval_valid_until: row.approval_valid_until,
        accreditation_disclosure: row.accreditation_disclosure,
        publication_verified: true,
      }));
    });
  }

  async getPublicProgramme(tenantId, programmeCode) {
    if (typeof programmeCode !== 'string' || !programmeCode.trim()) return null;
    return this.withTenantContext({ tenantId }, async (client) => {
      const result = await client.query(
        PUBLIC_PROGRAMME_SELECT + ' AND programme_code = $2 LIMIT 1',
        [tenantId, programmeCode],
      );
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        id: row.id,
        programme_code: row.programme_code,
        title: row.title,
        description: row.description,
        offering_type: row.offering_type,
        nqf_level: row.nqf_level,
        credits: row.credits,
        duration_months: row.duration_months,
        delivery_mode: row.delivery_mode,
        approval_state: row.approval_state,
        approval_authority: row.approval_authority,
        approval_reference: row.approval_reference,
        approval_valid_from: row.approval_valid_from,
        approval_valid_until: row.approval_valid_until,
        accreditation_disclosure: row.accreditation_disclosure,
        publication_verified: true,
      };
    });
  }
}

export { REGULATED_OFFERINGS };