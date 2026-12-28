import type { AuditEvent } from "./audit-log.js";
import type { PgPoolLike } from "./assurance-store.js";

export class PostgresAssuranceAuditStore {
  constructor(private readonly pool: PgPoolLike) {}

  async append(event: AuditEvent): Promise<void> {
    if (!/^[a-f0-9]{24}$/i.test(event.id) || !event.tenantId.trim() || !event.principalId.trim() ||
        !event.action.trim() || !event.resource.trim() || !Number.isFinite(Date.parse(event.occurredAt))) {
      throw new Error("FORTRESS assurance audit event is incomplete.");
    }
    if (event.evidenceDigest && !/^[a-f0-9]{64}$/i.test(event.evidenceDigest)) {
      throw new Error("FORTRESS audit evidence digest must be SHA-256 hexadecimal.");
    }
    const client=await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('izakhono.tenant_id',$1,true)",[event.tenantId]);
      await client.query(
        "INSERT INTO fortress_assurance_audit_events (tenant_id,event_id,occurred_at,principal_id,action,resource,outcome,reason,evidence_digest) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (tenant_id,event_id) DO NOTHING",
        [event.tenantId,event.id,event.occurredAt,event.principalId,event.action,event.resource,event.outcome,event.reason??null,event.evidenceDigest??null],
      );
      const stored=await client.query<{
        occurred_at: string; principal_id: string; action: string; resource: string;
        outcome: string; reason: string|null; evidence_digest: string|null;
      }>(
        "SELECT occurred_at,principal_id,action,resource,outcome,reason,evidence_digest FROM fortress_assurance_audit_events WHERE tenant_id=$1 AND event_id=$2",
        [event.tenantId,event.id],
      );
      const row=stored.rows[0];
      if(!row || new Date(row.occurred_at).toISOString()!==new Date(event.occurredAt).toISOString() ||
        row.principal_id!==event.principalId || row.action!==event.action || row.resource!==event.resource ||
        row.outcome!==event.outcome || row.reason!==(event.reason??null) ||
        row.evidence_digest!==(event.evidenceDigest??null)) {
        throw new Error("FORTRESS assurance audit event ID conflicts with persisted evidence.");
      }
      await client.query("COMMIT");
    } catch(error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
}
