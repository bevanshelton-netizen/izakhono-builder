import { createHash } from "node:crypto";
import type { AuditEvent } from "./audit-log.js";
import { createFortressRecoveryGate, type RecoveryAuditStore } from "./recovery-gate.js";

export interface FortressPgResult<Row = Record<string, unknown>> {
  rows: Row[];
  rowCount: number | null;
}
export interface FortressPgConnection {
  query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<FortressPgResult<Row>>;
  release(): void;
}
export interface FortressPgPool {
  connect(): Promise<FortressPgConnection>;
}

const HEX_ID = /^[a-f0-9]{24}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;
const MAX_FIELD = 2048;

function nonBlank(value: unknown, max = MAX_FIELD): value is string {
  return typeof value === "string" && value.trim().length > 0 && value === value.trim() && value.length <= max;
}

function validateAuditEvent(event: AuditEvent): void {
  if (!event || typeof event !== "object" ||
      !HEX_ID.test(event.id) ||
      !nonBlank(event.principalId, 256) ||
      !nonBlank(event.tenantId, 256) ||
      !nonBlank(event.action, 128) ||
      !nonBlank(event.resource, 1024) ||
      !["ALLOWED", "DENIED"].includes(event.outcome) ||
      !Number.isFinite(Date.parse(event.occurredAt))) {
    throw new TypeError("Invalid FORTRESS recovery audit event");
  }
  const { id, occurredAt, ...payload } = event;
  const expectedId = createHash("sha256")
    .update(JSON.stringify({ ...payload, occurredAt }))
    .digest("hex")
    .slice(0, 24);
  if (id !== expectedId) {
    throw new TypeError("FORTRESS audit event integrity check failed");
  }
  if (event.reason !== undefined && !nonBlank(event.reason, 1000)) {
    throw new TypeError("Invalid FORTRESS audit reason");
  }
  if (event.evidenceDigest !== undefined && !SHA256.test(event.evidenceDigest)) {
    throw new TypeError("Invalid FORTRESS evidence digest");
  }
  for (const value of [event.requestId, event.requesterId, event.approverId]) {
    if (value !== undefined && !nonBlank(value, 256)) {
      throw new TypeError("Invalid FORTRESS recovery approval metadata");
    }
  }
  if (event.action === "recovery:request" && event.outcome === "ALLOWED") {
    if (!event.requestId || !event.requesterId || event.requesterId !== event.principalId) {
      throw new TypeError("Allowed recovery request must bind its authenticated requester");
    }
  }
  if (event.action === "recovery:approve" && event.outcome === "ALLOWED") {
    if (!event.requestId || !event.requesterId || !event.approverId ||
        event.approverId !== event.principalId || event.requesterId === event.approverId) {
      throw new TypeError("Allowed recovery approval must bind distinct requester and authenticated approver");
    }
  }
}

function validateApprovalQuery(input: {
  requestId: string; tenantId: string; resource: string; requesterId: string; approverId: string;
}): void {
  if (!input || !nonBlank(input.requestId, 256) || !nonBlank(input.tenantId, 256) ||
      !nonBlank(input.resource, 1024) || !nonBlank(input.requesterId, 256) ||
      !nonBlank(input.approverId, 256) || input.requesterId === input.approverId) {
    throw new TypeError("Invalid FORTRESS recovery approval lookup");
  }
}

/**
 * IZAKHONO-owned PostgreSQL adapter. Tenant context is established inside each
 * transaction; database RLS remains an independent enforcement boundary.
 * The pool must use a least-privilege application role without BYPASSRLS.
 */
export function createPostgresRecoveryAuditStore(pool: FortressPgPool): RecoveryAuditStore {
  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool is required");
  }

  async function withTenant<T>(tenantId: string, work: (client: FortressPgConnection) => Promise<T>): Promise<T> {
    if (!nonBlank(tenantId, 256)) throw new TypeError("A valid tenant ID is required");
    const client = await pool.connect();
    let transactionOpen = false;
    try {
      await client.query("BEGIN");
      transactionOpen = true;
      await client.query(
        "SELECT set_config('app.fortress_tenant_id', $1, true)",
        [tenantId],
      );
      const result = await work(client);
      await client.query("COMMIT");
      transactionOpen = false;
      return result;
    } catch (error) {
      if (transactionOpen) {
        try { await client.query("ROLLBACK"); } catch { /* preserve original failure */ }
      }
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    async append(event: AuditEvent): Promise<void> {
      validateAuditEvent(event);
      await withTenant(event.tenantId, async client => {
        await client.query(
          "INSERT INTO fortress_recovery_audit_events " +
          "(id, occurred_at, principal_id, tenant_id, action, resource, outcome, reason, " +
          "evidence_digest, request_id, requester_id, approver_id) " +
          "VALUES ($1, $2::timestamptz, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
          [event.id, event.occurredAt, event.principalId, event.tenantId, event.action,
           event.resource, event.outcome, event.reason ?? null, event.evidenceDigest ?? null,
           event.requestId ?? null, event.requesterId ?? null, event.approverId ?? null],
        );
      });
    },

    async hasRequestedRecovery(input): Promise<boolean> {
      if (!input || !nonBlank(input.requestId, 256) || !nonBlank(input.tenantId, 256) ||
          !nonBlank(input.resource, 1024) || !nonBlank(input.requesterId, 256)) {
        throw new TypeError("Invalid FORTRESS recovery request lookup");
      }
      return withTenant(input.tenantId, async client => {
        const result = await client.query<{ requested: boolean }>(
          "SELECT EXISTS (" +
          "SELECT 1 FROM fortress_recovery_audit_events " +
          "WHERE tenant_id = $1 AND request_id = $2 AND resource = $3 " +
          "AND requester_id = $4 AND principal_id = $4 " +
          "AND action = 'recovery:request' AND outcome = 'ALLOWED'" +
          ") AS requested",
          [input.tenantId, input.requestId, input.resource, input.requesterId],
        );
        return result.rows[0]?.requested === true;
      });
    },

    async consumeApprovedRequest(input): Promise<boolean> {
      validateApprovalQuery(input);
      return withTenant(input.tenantId, async client => {
        const result = await client.query<{ approval_event_id: string }>(
          "INSERT INTO fortress_recovery_approval_consumptions " +
          "(approval_event_id, tenant_id, request_id, resource, requester_id, approver_id) " +
          "SELECT id, tenant_id, request_id, resource, requester_id, approver_id " +
          "FROM fortress_recovery_audit_events " +
          "WHERE tenant_id = $1 AND request_id = $2 AND resource = $3 " +
          "AND requester_id = $4 AND approver_id = $5 AND principal_id = $5 " +
          "AND action = 'recovery:approve' AND outcome = 'ALLOWED' " +
          "ORDER BY occurred_at DESC LIMIT 1 " +
          "ON CONFLICT (tenant_id, request_id, resource, requester_id) DO NOTHING " +
          "RETURNING approval_event_id",
          [input.tenantId, input.requestId, input.resource, input.requesterId, input.approverId],
        );
        return result.rowCount === 1 && typeof result.rows[0]?.approval_event_id === "string";
      });
    },
  };
}

/** Compose the FORTRESS recovery gate with the IZAKHONO PostgreSQL audit store. */
export function createPostgresFortressRecoveryGate(pool: FortressPgPool) {
  return createFortressRecoveryGate(createPostgresRecoveryAuditStore(pool));
}
