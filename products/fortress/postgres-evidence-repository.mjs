/**
 * PostgreSQL adapter for the FORTRESS evidence registry.
 * Accepts a pg-compatible Pool. Every operation sets transaction-local tenant scope.
 */
function requiredTenant(value) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('tenantId is required');
  return value.trim();
}

export function createPostgresEvidenceRepository(pool) {
  if (!pool || typeof pool.connect !== 'function') {
    throw new TypeError('A PostgreSQL Pool with connect() is required');
  }

  async function withTenant(tenantId, work) {
    const tenant = requiredTenant(tenantId);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
      const result = await work(client, tenant);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* preserve original failure */ }
      throw error;
    } finally {
      client.release();
    }
  }

  async function transaction(tenantId, work) {
    if (typeof work !== 'function') throw new TypeError('transaction callback is required');
    return withTenant(tenantId, async (client, tenant) => {
      const tx = Object.freeze({
        async insertEvidenceImmutable(record) {
          if (record.tenantId !== tenant) throw new Error('evidence tenant scope mismatch');
          await client.query(
            `INSERT INTO fortress_acceptance_evidence
             (tenant_id,evidence_ref,provisioning_id,domain,channel,verified_at,issuer,
              evidence_digest,signature,status,recorded_by,recorded_at,record_digest)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [tenant, record.evidenceRef, record.provisioningId, record.domain, record.channel,
              record.verifiedAt, record.issuer, record.evidenceDigest, record.signature,
              record.status, record.recordedBy, record.recordedAt, record.recordDigest]
          );
        },
        async appendAuditImmutable(event) {
          if (event.tenantId !== tenant) throw new Error('audit tenant scope mismatch');
          await client.query(
            `INSERT INTO fortress_acceptance_audit_events
             (tenant_id,event_type,actor_id,evidence_ref,provisioning_id,domain,channel,
              record_digest,occurred_at,details)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
            [tenant, event.event, event.actorId, event.evidenceRef, event.provisioningId,
              event.domain, event.channel, event.recordDigest, event.occurredAt,
              JSON.stringify({ source: 'fortress-evidence-registry' })]
          );
        }
      });
      return work(tx);
    });
  }

  async function getEvidenceByRef(tenantId, evidenceRef) {
    return withTenant(tenantId, async client => {
      const result = await client.query(
        `SELECT tenant_id,evidence_ref,provisioning_id,domain,channel,verified_at,issuer,
                evidence_digest,signature,status,recorded_by,recorded_at,record_digest
           FROM fortress_acceptance_evidence
          WHERE tenant_id=$1 AND evidence_ref=$2`,
        [requiredTenant(tenantId), evidenceRef]
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        tenantId: row.tenant_id,
        evidenceRef: row.evidence_ref,
        provisioningId: row.provisioning_id,
        domain: row.domain,
        channel: row.channel,
        verifiedAt: new Date(row.verified_at).toISOString(),
        issuer: row.issuer,
        evidenceDigest: row.evidence_digest,
        signature: row.signature,
        status: row.status,
        recordedBy: row.recorded_by,
        recordedAt: new Date(row.recorded_at).toISOString(),
        recordDigest: row.record_digest
      };
    });
  }

  return Object.freeze({ transaction, getEvidenceByRef });
}
