import type { CreditorReportCase } from "./creditor-reporting";
import type {
  CreditorReportingRuntime,
  CreditorReportingTransaction,
} from "./creditor-reporting-runtime";
import type {
  ReportingAuditEvent,
  ReportingSession,
} from "./creditor-reporting-api";

export interface PgQueryResult<Row = Record<string, unknown>> {
  rows: Row[];
  rowCount: number | null;
}
export interface PgConnection {
  query<Row = Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[],
  ): Promise<PgQueryResult<Row>>;
  release(): void;
}
export interface PgPool {
  connect(): Promise<PgConnection>;
}
export interface PostgresCreditorReportingOptions {
  pool: PgPool;
  resolveSession(): Promise<ReportingSession | null>;
  createEventId(): string;
  now(): string;
}

interface ReportRow {
  id: string;
  organisation_id: string;
  opened_on: string;
  status: string;
  currency: string;
  outstanding_minor: string | null;
  paid_minor: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Concrete PostgreSQL adapter for the creditor aggregate dashboard.
 *
 * The caller must provide a restricted application pool whose role is
 * non-superuser, NOBYPASSRLS and not an owner of the protected tables.
 * Session resolution remains an injected trusted identity-provider adapter.
 */
export function createPostgresCreditorReportingRuntime(
  options: PostgresCreditorReportingOptions,
): CreditorReportingRuntime {
  return {
    resolveSession: options.resolveSession,
    createEventId: options.createEventId,
    now: options.now,

    async withTenantTransaction<T>(
      scope: { organisationId: string; actorUserId: string },
      work: (transaction: CreditorReportingTransaction) => Promise<T>,
    ): Promise<T> {
      if (!UUID.test(scope.organisationId) || !UUID.test(scope.actorUserId)) {
        throw new Error("Verified session identifiers must be UUIDs");
      }

      const client = await options.pool.connect();
      let began = false;
      try {
        await client.query("BEGIN");
        began = true;
        // set_config(..., true) is transaction-local and parameterised. It is
        // not an authentication mechanism; values come only from the verified session.
        await client.query(
          "SELECT set_config('app.tenant_id', $1, true), set_config('app.actor_id', $2, true)",
          [scope.organisationId, scope.actorUserId],
        );

        const transaction: CreditorReportingTransaction = {
          async queryCases(period) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(period.from) ||
                !/^\d{4}-\d{2}-\d{2}$/.test(period.to) ||
                period.from > period.to) {
              throw new Error("Invalid report period");
            }
            const result = await client.query<ReportRow>(
              `SELECT
                 c.id::text AS id,
                 c.organisation_id::text AS organisation_id,
                 to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS opened_on,
                 CASE
                   WHEN c.workflow_status IN ('resolved', 'closed') THEN 'settled'
                   ELSE 'open'
                 END AS status,
                 a.currency::text AS currency,
                 CASE
                   WHEN a.verified_balance IS NULL THEN NULL
                   ELSE ROUND(a.verified_balance * 100)::text
                 END AS outstanding_minor,
                 ROUND(COALESCE(payments.paid_amount, 0) * 100)::text AS paid_minor
               FROM cases AS c
               INNER JOIN accounts AS a
                 ON a.id = c.account_id
                AND a.organisation_id = c.organisation_id
               LEFT JOIN LATERAL (
                 SELECT SUM(le.amount) AS paid_amount
                 FROM ledger_entries AS le
                 WHERE le.account_id = a.id
                   AND le.organisation_id = c.organisation_id
                   AND le.entry_type = 'payment'
                   AND le.created_at >= $2::date
                   AND le.created_at < ($3::date + INTERVAL '1 day')
               ) AS payments ON true
               WHERE c.organisation_id = $1::uuid
                 AND c.created_at >= $2::date
                 AND c.created_at < ($3::date + INTERVAL '1 day')
               ORDER BY c.created_at, c.id`,
              [scope.organisationId, period.from, period.to],
            );

            return result.rows.map((row): CreditorReportCase => ({
              id: row.id,
              organisationId: row.organisation_id,
              openedOn: row.opened_on,
              status: row.status,
              currency: row.currency,
              // Missing verified balances deliberately become invalid report data;
              // do not silently turn an unknown balance into zero.
              outstandingMinor: row.outstanding_minor === null
                ? Number.NaN
                : Number(row.outstanding_minor),
              paidMinor: Number(row.paid_minor),
            }));
          },

          async appendAudit(event: ReportingAuditEvent): Promise<boolean> {
            if (event.organisationId !== scope.organisationId ||
                event.actorUserId !== scope.actorUserId ||
                event.action !== "creditor.report_generated" ||
                !event.eventId.trim() ||
                !Number.isFinite(Date.parse(event.occurredAt))) {
              throw new Error("Audit event does not match verified transaction scope");
            }
            const result = await client.query<{ id: string }>(
              `INSERT INTO audit_events
                 (organisation_id, actor_user_id, action, object_type, outcome, request_id, occurred_at)
               VALUES ($1::uuid, $2::uuid, $3, 'creditor_report', 'success', $4, $5::timestamptz)
               RETURNING id::text AS id`,
              [
                scope.organisationId,
                scope.actorUserId,
                event.action,
                event.eventId,
                event.occurredAt,
              ],
            );
            return result.rows.length === 1;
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
