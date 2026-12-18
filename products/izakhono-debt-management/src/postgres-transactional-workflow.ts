import type {
  WorkflowEvent,
  WorkflowState,
  WorkflowTransaction,
  WorkflowTransactionRunner,
} from "./transactional-workflow";

export interface WorkflowPgQueryResult<Row = Record<string, unknown>> {
  rows: Row[];
  rowCount: number | null;
}
export interface WorkflowPgConnection {
  query<Row = Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[],
  ): Promise<WorkflowPgQueryResult<Row>>;
  release(): void;
}
export interface WorkflowPgPool {
  connect(): Promise<WorkflowPgConnection>;
}
export interface VerifiedWorkflowSession {
  organisationId: string;
  actorUserId: string;
}
export interface PostgresWorkflowOptions {
  pool: WorkflowPgPool;
  /** Must resolve from a trusted identity provider/session, never request-body fields. */
  resolveSession(): Promise<VerifiedWorkflowSession | null>;
}

interface EventRow {
  event_id: string;
  organisation_id: string;
  subject_id: string;
  actor_user_id: string;
  action: string;
  from_status: string;
  to_status: string;
  occurred_at: string;
  reason: string | null;
}
interface StateRow {
  id: string;
  organisation_id: string;
  status: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function mapEvent(row: EventRow): WorkflowEvent {
  return {
    eventId: row.event_id,
    organisationId: row.organisation_id,
    subjectId: row.subject_id,
    actorUserId: row.actor_user_id,
    action: row.action,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    occurredAt: new Date(row.occurred_at).toISOString(),
    ...(row.reason === null ? {} : { reason: row.reason }),
  };
}

/**
 * PostgreSQL implementation of WorkflowTransactionRunner.
 *
 * Tenant and actor values come only from resolveSession(), which must validate
 * the authenticated server session and active organisation membership. The
 * transaction-local RLS settings are defense-in-depth, not authentication.
 * The connection role must be non-superuser, NOBYPASSRLS and not table owner.
 */
export function createPostgresWorkflowRunner(
  options: PostgresWorkflowOptions,
): WorkflowTransactionRunner {
  return {
    async run<T>(work: (tx: WorkflowTransaction) => Promise<T>): Promise<T> {
      const session = await options.resolveSession();
      if (!session || !UUID.test(session.organisationId) || !UUID.test(session.actorUserId)) {
        throw new Error("A verified workflow session is required");
      }

      const client = await options.pool.connect();
      let began = false;
      try {
        await client.query("BEGIN");
        began = true;
        await client.query(
          "SELECT set_config('app.tenant_id', $1, true), set_config('app.actor_id', $2, true)",
          [session.organisationId, session.actorUserId],
        );

        const transaction: WorkflowTransaction = {
          async findEvent(organisationId, eventId) {
            if (organisationId !== session.organisationId) {
              throw new Error("Workflow tenant does not match verified session");
            }
            const result = await client.query<EventRow>(
              `SELECT event_id, organisation_id::text, subject_id::text,
                      actor_user_id::text, action, from_status, to_status,
                      occurred_at::text, reason
                 FROM workflow_events
                WHERE organisation_id = $1::uuid AND event_id = $2
                LIMIT 1`,
              [session.organisationId, eventId],
            );
            return result.rows[0] ? mapEvent(result.rows[0]) : null;
          },

          async lockState(organisationId, subjectId): Promise<WorkflowState | null> {
            if (organisationId !== session.organisationId || !UUID.test(subjectId)) {
              throw new Error("Workflow state scope does not match verified session");
            }
            const result = await client.query<StateRow>(
              `SELECT subject_id::text AS id, organisation_id::text, status
                 FROM workflow_subject_states
                WHERE organisation_id = $1::uuid AND subject_id = $2::uuid
                FOR UPDATE`,
              [session.organisationId, subjectId],
            );
            const row = result.rows[0];
            return row ? {
              id: row.id,
              organisationId: row.organisation_id,
              status: row.status,
            } : null;
          },

          async compareAndSetState(input) {
            if (input.organisationId !== session.organisationId || !UUID.test(input.subjectId)) {
              throw new Error("Workflow update scope does not match verified session");
            }
            const result = await client.query(
              `UPDATE workflow_subject_states
                  SET status = $4, updated_at = now()
                WHERE organisation_id = $1::uuid
                  AND subject_id = $2::uuid
                  AND status = $3`,
              [session.organisationId, input.subjectId, input.expectedStatus, input.nextStatus],
            );
            return result.rowCount === 1;
          },

          async appendEvent(event: WorkflowEvent) {
            if (event.organisationId !== session.organisationId ||
                event.actorUserId !== session.actorUserId ||
                !event.eventId.trim() ||
                !Number.isFinite(Date.parse(event.occurredAt))) {
              throw new Error("Workflow event does not match verified session");
            }
            await client.query(
              `INSERT INTO workflow_events
                 (organisation_id, event_id, subject_id, actor_user_id, action,
                  from_status, to_status, reason, occurred_at)
               VALUES ($1::uuid, $2, $3::uuid, $4::uuid, $5, $6, $7, $8, $9::timestamptz)`,
              [
                session.organisationId,
                event.eventId,
                event.subjectId,
                session.actorUserId,
                event.action,
                event.fromStatus,
                event.toStatus,
                event.reason ?? null,
                event.occurredAt,
              ],
            );
          },
        };

        const value = await work(transaction);
        await client.query("COMMIT");
        began = false;
        return value;
      } catch (error) {
        if (began) {
          try { await client.query("ROLLBACK"); } catch { /* preserve original failure */ }
        }
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
