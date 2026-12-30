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