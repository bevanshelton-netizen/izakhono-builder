import { verifyEd25519Jwt } from './session.mjs';

/** Verify and atomically consume an independently issued, one-time change approval. */
export function createPostgresApprovalVerifier({
  pool, jwks, issuer, audience, clock = () => Date.now(),
}) {
  if (!pool || !jwks || !issuer || !audience) throw new Error('FORTRESS_APPROVAL_VERIFIER_CONFIGURATION_REQUIRED');
  return {
    async verify(input) {
      const claims = verifyEd25519Jwt(input.approvalReference, jwks, issuer, audience, {
        clock, maxLifetimeSeconds: 600,
      });
      if (!claims || claims.typ !== 'FORTRESS_CHANGE_APPROVAL' || claims.approved !== true ||
          claims.action !== 'FORTRESS_HARDEN' || !['OWNER', 'SECURITY_ADMIN'].includes(claims.approver_role) ||
          typeof claims.approval_id !== 'string' || !claims.approval_id.trim() ||
          claims.tenant_id !== input.tenantId || claims.layer !== input.layer ||
          claims.evidence_reference !== input.evidenceReference ||
          claims.requester_sub !== input.requestingPrincipal.id ||
          typeof claims.approver_sub !== 'string' || !claims.approver_sub.trim() ||
          claims.approver_sub === claims.requester_sub) return false;
      if (claims.approval_id.length > 200 || claims.approver_sub.length > 200) return false;

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [input.tenantId]);
        const inserted = await client.query(
          `INSERT INTO fortress_change_approval_consumptions
            (tenant_id, approval_id, approver_id, requester_id, layer_id, evidence_reference, consumed_at)
           VALUES ($1,$2,$3,$4,$5,$6,now())
           ON CONFLICT (tenant_id, approval_id) DO NOTHING
           RETURNING approval_id`,
          [input.tenantId, claims.approval_id, claims.approver_sub, claims.requester_sub,
            input.layer, input.evidenceReference],
        );
        await client.query('COMMIT');
        return inserted.rows.length === 1 ? claims.approval_id : false;
      } catch {
        await client.query('ROLLBACK').catch(() => undefined);
        return false;
      } finally {
        client.release();
      }
    },
  };
}
