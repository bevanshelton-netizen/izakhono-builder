import type { RetentionActor } from "./document-retention-policy";
import type {
  RetentionApproval, RetentionClaim, RetentionExecutionRepository,
} from "./document-retention-execution";

export interface RetentionPgResult<Row = Record<string, unknown>> {
  rows: Row[];
  rowCount: number | null;
}
export interface RetentionPgConnection {
  query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<RetentionPgResult<Row>>;
  release(): void;
}
export interface RetentionPgPool { connect(): Promise<RetentionPgConnection>; }
export interface PostgresRetentionOptions {
  pool: RetentionPgPool;
  /** Must verify the signed server session and current tenant membership. */
  resolveSession(): Promise<RetentionActor | null>;
  createId?(): string;
}
interface DocumentRow {
  id: string;
  organisation_id: string;
  object_key: string;
  retention_until: string | null;
  legal_hold: boolean;
  deletion_state: string;
  retention_approval_id: string | null;
  deletion_claim_id: string | null;
  malware_scan_status: string;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function sameActor(a: RetentionActor, b: RetentionActor): boolean {
  return a.userId === b.userId && a.organisationId === b.organisationId &&
    a.role === b.role && a.active === b.active && a.mfaEnrolled === b.mfaEnrolled;
}
function validActor(actor: RetentionActor): boolean {
  return UUID.test(actor.userId) && UUID.test(actor.organisationId) &&
    actor.role === "compliance_officer" && actor.active && actor.mfaEnrolled;
}
function due(document: DocumentRow, now: string): boolean {
  if (!document.retention_until || !/^\d{4}-\d{2}-\d{2}$/.test(document.retention_until)) return false;
  const d = new Date(document.retention_until + "T00:00:00.000Z");
  const n = new Date(now);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === document.retention_until &&
    Number.isFinite(n.getTime()) && document.retention_until <= n.toISOString().slice(0,10);
}
async function trustedActor(options: PostgresRetentionOptions, actor: RetentionActor): Promise<RetentionActor | null> {
  const session = await options.resolveSession();
  return session && validActor(session) && validActor(actor) && sameActor(session, actor) ? session : null;
}
async function begin(client: RetentionPgConnection, actor: RetentionActor): Promise<void> {
  await client.query("BEGIN");
  await client.query(
    "SELECT set_config('app.tenant_id', $1, true), set_config('app.actor_id', $2, true)",
    [actor.organisationId, actor.userId],
  );
}
async function rollback(client: RetentionPgConnection): Promise<void> {
  try { await client.query("ROLLBACK"); } catch { /* retain the original failure */ }
}
async function loadLocked(client: RetentionPgConnection, actor: RetentionActor, documentId: string): Promise<DocumentRow | null> {
  const result = await client.query<DocumentRow>(
    `SELECT id::text, organisation_id::text, object_key, retention_until::text,
            legal_hold, deletion_state, retention_approval_id, deletion_claim_id,
            malware_scan_status
       FROM account_documents
      WHERE organisation_id = $1::uuid AND id = $2::uuid
      FOR UPDATE`,
    [actor.organisationId, documentId],
  );
  return result.rows[0] ?? null;
}

/**
 * PostgreSQL repository for the audited two-phase retention workflow.
 * The database role must be non-superuser, NOBYPASSRLS and not table owner.
 * Storage is never called here; only the orchestration service calls it after
 * both the approval and deletion-claim transactions have committed.
 */
export function createPostgresDocumentRetentionRepository(
  options: PostgresRetentionOptions,
): RetentionExecutionRepository {
  const createId = options.createId ?? (() => crypto.randomUUID());
  return {
    async approveAndPersist(input) {
      const session = await trustedActor(options, input.actor);
      if (!session || !UUID.test(input.documentId) || !input.approvalId.trim() || !input.reason.trim()) {
        return { ok: false, reason: "PERSISTENCE_FAILED" };
      }
      const client = await options.pool.connect();
      let began = false;
      try {
        await begin(client, session); began = true;
        const document = await loadLocked(client, session, input.documentId);
        if (!document) { await client.query("ROLLBACK"); began = false; return { ok: false, reason: "DOCUMENT_NOT_FOUND" }; }
        if (document.organisation_id !== session.organisationId) { await client.query("ROLLBACK"); began = false; return { ok: false, reason: "TENANT_SCOPE_MISMATCH" }; }
        if (document.legal_hold) { await client.query("ROLLBACK"); began = false; return { ok: false, reason: "LEGAL_HOLD_ACTIVE" }; }
        if (!due(document, input.now) || document.malware_scan_status !== "clean" ||
            document.deletion_state !== "active") {
          await client.query("ROLLBACK"); began = false; return { ok: false, reason: "NOT_DUE" };
        }
        await client.query(
          `INSERT INTO document_retention_events
             (organisation_id, document_id, actor_user_id, event_type, approval_id, reason, occurred_at)
           VALUES ($1::uuid,$2::uuid,$3::uuid,'retention.approved',$4,$5,$6::timestamptz)`,
          [session.organisationId, document.id, session.userId, input.approvalId, input.reason, input.now],
        );
        const updated = await client.query(
          `UPDATE account_documents
              SET deletion_state='approved_pending', retention_approval_id=$3
            WHERE organisation_id=$1::uuid AND id=$2::uuid AND deletion_state='active'
              AND legal_hold=false AND retention_until <= $4::date`,
          [session.organisationId, document.id, input.approvalId, input.now.slice(0,10)],
        );
        if (updated.rowCount !== 1) throw new Error("Retention approval state changed concurrently");
        await client.query("COMMIT"); began = false;
        const approval: RetentionApproval = {
          approvalId: input.approvalId, organisationId: session.organisationId,
          documentId: document.id, actorUserId: session.userId,
          reason: input.reason, approvedAt: input.now,
        };
        return { ok: true, approval };
      } catch {
        if (began) await rollback(client);
        return { ok: false, reason: "PERSISTENCE_FAILED" };
      } finally { client.release(); }
    },

    async claimDeletion(input) {
      const session = await trustedActor(options, input.actor);
      const approval = input.approval;
      if (!session || approval.organisationId !== session.organisationId ||
          approval.actorUserId !== session.userId || !UUID.test(approval.documentId)) {
        return { ok: false, reason: "TENANT_SCOPE_MISMATCH" };
      }
      const client = await options.pool.connect();
      let began = false;
      try {
        await begin(client, session); began = true;
        const document = await loadLocked(client, session, approval.documentId);
        if (!document) { await client.query("ROLLBACK"); began = false; return { ok: false, reason: "DOCUMENT_NOT_FOUND" }; }
        if (document.legal_hold) { await client.query("ROLLBACK"); began = false; return { ok: false, reason: "LEGAL_HOLD_ACTIVE" }; }
        if (!due(document, input.now) || document.malware_scan_status !== "clean") {
          await client.query("ROLLBACK"); began = false; return { ok: false, reason: "NOT_DUE" };
        }
        if (document.retention_approval_id !== approval.approvalId ||
            !["approved_pending","delete_failed"].includes(document.deletion_state)) {
          await client.query("ROLLBACK"); began = false; return { ok: false, reason: "NOT_APPROVED" };
        }
        const claimId = document.deletion_state === "delete_failed" && document.deletion_claim_id
          ? document.deletion_claim_id : createId();
        await client.query(
          `INSERT INTO document_retention_events
             (organisation_id, document_id, actor_user_id, event_type, approval_id, claim_id, reason, occurred_at)
           VALUES ($1::uuid,$2::uuid,$3::uuid,'retention.deletion_claimed',$4,$5,$6,$7::timestamptz)`,
          [session.organisationId, document.id, session.userId, approval.approvalId, claimId, approval.reason, input.now],
        );
        const updated = await client.query(
          `UPDATE account_documents
              SET deletion_state='deleting', deletion_claim_id=$3
            WHERE organisation_id=$1::uuid AND id=$2::uuid
              AND deletion_state IN ('approved_pending','delete_failed')
              AND legal_hold=false AND retention_until <= $4::date`,
          [session.organisationId, document.id, claimId, input.now.slice(0,10)],
        );
        if (updated.rowCount !== 1) throw new Error("Retention deletion claim changed concurrently");
        await client.query("COMMIT"); began = false;
        return { ok: true, claim: { approval, objectKey: document.object_key, claimId } };
      } catch {
        if (began) await rollback(client);
        return { ok: false, reason: "PERSISTENCE_FAILED" };
      } finally { client.release(); }
    },

    async recordDeletionOutcome(input) {
      const session = await trustedActor(options, input.actor);
      if (!session || input.claim.approval.organisationId !== session.organisationId ||
          input.claim.approval.actorUserId !== session.userId) return false;
      const client = await options.pool.connect();
      let began = false;
      try {
        await begin(client, session); began = true;
        const document = await loadLocked(client, session, input.claim.approval.documentId);
        if (!document || document.deletion_state !== "deleting" ||
            document.deletion_claim_id !== input.claim.claimId ||
            document.retention_approval_id !== input.claim.approval.approvalId) {
          await client.query("ROLLBACK"); began = false; return false;
        }
        const eventType = input.outcome === "deleted"
          ? "retention.storage_deleted" : "retention.storage_delete_failed";
        await client.query(
          `INSERT INTO document_retention_events
             (organisation_id, document_id, actor_user_id, event_type, approval_id, claim_id, detail, occurred_at)
           VALUES ($1::uuid,$2::uuid,$3::uuid,$4,$5,$6,$7,$8::timestamptz)`,
          [session.organisationId, document.id, session.userId, eventType,
           input.claim.approval.approvalId, input.claim.claimId, input.detail ?? null, input.occurredAt],
        );
        const state = input.outcome === "deleted" ? "deleted" : "delete_failed";
        const updated = await client.query(
          `UPDATE account_documents SET deletion_state=$3,
                  deleted_at=CASE WHEN $3='deleted' THEN $4::timestamptz ELSE NULL END
            WHERE organisation_id=$1::uuid AND id=$2::uuid
              AND deletion_state='deleting' AND deletion_claim_id=$5`,
          [session.organisationId, document.id, state, input.occurredAt, input.claim.claimId],
        );
        if (updated.rowCount !== 1) throw new Error("Retention outcome state changed concurrently");
        await client.query("COMMIT"); began = false;
        return true;
      } catch {
        if (began) await rollback(client);
        return false;
      } finally { client.release(); }
    },
  };
}
