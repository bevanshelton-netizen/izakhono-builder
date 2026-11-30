// Append-only tenant audit writer for a separately provisioned HOST PostgreSQL database.
// The principal must be created by trusted authentication middleware; never build it from request fields.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EVENT_TYPE = /^[a-z][a-z0-9_.:-]{0,119}$/;
const OUTCOMES = new Set(["allowed", "denied", "success", "failure", "recorded"]);
const MAX_DETAILS_BYTES = 16 * 1024;

function invalid(code) {
  const error = new Error(code.toLowerCase().replaceAll("_", "-"));
  error.code = code;
  return error;
}

function validateUuid(value, code) {
  if (typeof value !== "string" || !UUID.test(value)) throw invalid(code);
}

function serializeDetails(details) {
  if (details === undefined) return "{}";
  if (details === null || typeof details !== "object" || Array.isArray(details)) {
    throw invalid("HOST_AUDIT_DETAILS_INVALID");
  }
  let serialized;
  try { serialized = JSON.stringify(details); } catch { throw invalid("HOST_AUDIT_DETAILS_INVALID"); }
  if (typeof serialized !== "string" || Buffer.byteLength(serialized, "utf8") > MAX_DETAILS_BYTES) {
    throw invalid("HOST_AUDIT_DETAILS_TOO_LARGE");
  }
  return serialized;
}

export function createAuditWriter(pool) {
  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL-compatible pool with connect() is required");
  }

  return Object.freeze({
    async record({ principal, tenantId, projectId = null, eventType, outcome, requestId = null, details = {} } = {}) {
      const actorUserId = principal?.userId;
      validateUuid(actorUserId, "HOST_IDENTITY_REQUIRED");
      validateUuid(tenantId, "HOST_TENANT_ID_INVALID");
      if (projectId !== null) validateUuid(projectId, "HOST_PROJECT_ID_INVALID");
      if (typeof eventType !== "string" || !EVENT_TYPE.test(eventType)) throw invalid("HOST_AUDIT_EVENT_TYPE_INVALID");
      if (!OUTCOMES.has(outcome)) throw invalid("HOST_AUDIT_OUTCOME_INVALID");
      if (requestId !== null && (typeof requestId !== "string" || requestId.length < 1 || requestId.length > 128 || /[\r\n\0]/.test(requestId))) {
        throw invalid("HOST_AUDIT_REQUEST_ID_INVALID");
      }
      const serializedDetails = serializeDetails(details);

      const client = await pool.connect();
      let transactionOpen = false;
      try {
        await client.query("BEGIN");
        transactionOpen = true;
        await client.query("SELECT set_config('app.izakhono.user_id', $1, true)", [actorUserId]);
        const result = await client.query(
          "INSERT INTO izakhono_host.audit_events " +
          "(tenant_id, project_id, actor_user_id, event_type, outcome, request_id, details) " +
          "VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::jsonb) " +
          "RETURNING id, tenant_id, project_id, actor_user_id, event_type, outcome, request_id, details, occurred_at",
          [tenantId, projectId, actorUserId, eventType, outcome, requestId, serializedDetails]
        );
        await client.query("COMMIT");
        transactionOpen = false;
        return result.rows[0] ?? null;
      } catch (error) {
        if (transactionOpen) {
          try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
        }
        throw error;
      } finally {
        client.release();
      }
    }
  });
}
