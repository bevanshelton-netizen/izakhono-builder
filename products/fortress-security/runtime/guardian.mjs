import { verifyEd25519Jwt } from './session.mjs';
import { GuardianCycleBridge } from './dist/guardian-cycle-bridge.js';

const LAYERS = new Set([
  'EXTERNAL_EXPOSURE','NETWORK_PROTECTION','INFRASTRUCTURE_INTEGRITY','IDENTITY_AND_ACCESS',
  'APPLICATION_SECURITY','DATA_PROTECTION','SECRETS_AND_CRYPTOGRAPHY','SOFTWARE_SUPPLY_CHAIN',
  'MONITORING_AND_INTELLIGENCE','INCIDENT_RESPONSE','CONTINUITY_AND_RESILIENCE','GOVERNANCE_AND_ASSURANCE',
]);
const SEVERITIES = new Set(['CRITICAL','HIGH','MEDIUM','LOW','INFO']);

export function createGuardianEventReceiver({ pool, cycles, jwks, issuer, audience, clock = () => Date.now() }) {
  if (!pool || !cycles || !jwks || !issuer || !audience) throw new Error('FORTRESS_GUARDIAN_RECEIVER_CONFIGURATION_REQUIRED');
  const verifier = {
    async verify(event) {
      const claims = verifyEd25519Jwt(event.signature, jwks, issuer, audience, {
        clock, maxLifetimeSeconds: 300,
      });
      if (!claims || claims.typ !== 'GUARDIAN_SECURITY_EVENT' || claims.action !== 'FORTRESS_REOPEN_LAYER' ||
          claims.event_id !== event.eventId || claims.tenant_id !== event.tenantId ||
          claims.asset_id !== event.assetId || claims.finding_reference !== event.findingReference ||
          claims.evidence_digest !== event.evidenceDigest || claims.severity !== event.severity ||
          claims.confidence !== event.confidence || claims.occurred_at !== event.occurredAt ||
          claims.affected_layer !== event.affectedLayer || !LAYERS.has(claims.affected_layer) ||
          !SEVERITIES.has(claims.severity) || event.eventId.length > 200 || event.tenantId.length > 200 ||
          event.assetId.length > 200 || event.findingReference.length > 200) return false;
      const occurredAt = Date.parse(claims.occurred_at);
      if (!Number.isFinite(occurredAt) || Math.abs(clock() - occurredAt) > 10 * 60 * 1000) return false;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [event.tenantId]);
        const inserted = await client.query(
          `INSERT INTO fortress_guardian_event_consumptions (tenant_id, event_id, consumed_at)
           VALUES ($1,$2,now()) ON CONFLICT (tenant_id, event_id) DO NOTHING RETURNING event_id`,
          [event.tenantId, event.eventId],
        );
        await client.query('COMMIT');
        return inserted.rows.length === 1;
      } catch {
        await client.query('ROLLBACK').catch(() => undefined);
        return false;
      } finally {
        client.release();
      }
    },
  };
  const bridge = new GuardianCycleBridge(cycles, verifier, 0.9);
  return {
    async receive(token) {
      const claims = verifyEd25519Jwt(token, jwks, issuer, audience, { clock, maxLifetimeSeconds: 300 });
      if (!claims || typeof claims.event_id !== 'string' || typeof claims.tenant_id !== 'string' ||
          typeof claims.asset_id !== 'string' || typeof claims.finding_reference !== 'string' ||
          typeof claims.evidence_digest !== 'string' || typeof claims.severity !== 'string' ||
          typeof claims.confidence !== 'number' || typeof claims.occurred_at !== 'string' ||
          typeof claims.affected_layer !== 'string') {
        throw new Error('GUARDIAN signed event payload is invalid');
      }
      const event = {
        eventId: claims.event_id,
        tenantId: claims.tenant_id,
        assetId: claims.asset_id,
        findingReference: claims.finding_reference,
        evidenceDigest: claims.evidence_digest,
        severity: claims.severity,
        confidence: claims.confidence,
        occurredAt: claims.occurred_at,
        affectedLayer: claims.affected_layer,
        signature: token,
      };
      await cycles.status(event.tenantId);
      return bridge.receive(event);
    },
  };
}
