import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { withTenantTransaction } from "./control-plane-auth.mjs";

const WRITE_ROLES = new Set(["owner", "admin", "operator"]);
const OWNER_ROLES = new Set(["owner", "admin"]);

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function safeDigestEqual(left, right) {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === 32 && b.length === 32 && timingSafeEqual(a, b);
}

/**
 * Create a one-time DNS TXT challenge. The caller must publish the returned
 * TXT value with their DNS provider; this service does not write DNS records.
 */
export async function issueZoneOwnershipChallenge({
  pool, tenantContext, zoneId, ttlSeconds = 3600
}) {
  if (!tenantContext || !WRITE_ROLES.has(tenantContext.role)) fail("FORBIDDEN");
  if (typeof zoneId !== "string" || !Number.isInteger(ttlSeconds) ||
      ttlSeconds < 300 || ttlSeconds > 86400) fail("INVALID_INPUT");

  const token = randomBytes(32).toString("base64url");
  const txtValue = "izakhono-edge-verification=" + token;
  const tokenHash = sha256(txtValue);

  return withTenantTransaction({ pool, tenantContext }, async (db, context) => {
    const zoneResult = await db.query(
      `SELECT fqdn, status FROM edge.zones
       WHERE tenant_id = $1::uuid AND id = $2::uuid
       FOR UPDATE`,
      [context.tenantId, zoneId]
    );
    const zone = zoneResult.rows[0];
    if (!zone || zone.status !== "pending") {
      fail("ZONE_NOT_CHALLENGEABLE", "only a pending zone can receive an ownership challenge");
    }

    await db.query(
      `UPDATE edge.zone_ownership_challenges
       SET status = 'superseded'
       WHERE tenant_id = $1::uuid AND zone_id = $2::uuid AND status = 'pending'`,
      [context.tenantId, zoneId]
    );

    const recordName = "_izakhono-verification." + zone.fqdn;
    const result = await db.query(
      `INSERT INTO edge.zone_ownership_challenges
        (tenant_id, zone_id, record_name, token_sha256, expires_at)
       VALUES ($1::uuid, $2::uuid, $3, $4,
         now() + ($5::integer * interval '1 second'))
       RETURNING id, expires_at`,
      [context.tenantId, zoneId, recordName, tokenHash, ttlSeconds]
    );

    await db.query(
      `INSERT INTO edge.audit_events
        (tenant_id, actor_id, action, target_type, target_id, event_data)
       VALUES ($1::uuid, $2, 'zone.ownership.challenge_issued', 'zone', $3,
         $4::jsonb)`,
      [context.tenantId, context.subject, zoneId,
        JSON.stringify({ challengeId: result.rows[0].id, recordName, ttlSeconds })]
    );

    return {
      challengeId: result.rows[0].id,
      recordType: "TXT",
      recordName,
      recordValue: txtValue,
      expiresAt: result.rows[0].expires_at,
      instructions: "Publish this exact TXT record with your DNS provider, then request verification. IZAKHONO EDGE will only read DNS; it will not change your records."
    };
  });
}

/**
 * Verify ownership using a trusted DNS TXT resolver adapter. DNS lookup occurs
 * outside the database transaction; the challenge is then re-locked and
 * revalidated before its single-use state transition is committed.
 */
export async function verifyZoneOwnership({
  pool, tenantContext, zoneId, challengeId, resolveTxt
}) {
  if (!tenantContext || !WRITE_ROLES.has(tenantContext.role)) fail("FORBIDDEN");
  if (typeof zoneId !== "string" || typeof challengeId !== "string" ||
      typeof resolveTxt !== "function") fail("INVALID_INPUT");

  const challenge = await withTenantTransaction({ pool, tenantContext }, async (db, context) => {
    const result = await db.query(
      `SELECT c.id, c.record_name, c.token_sha256, c.expires_at, c.status, z.fqdn, z.status AS zone_status
       FROM edge.zone_ownership_challenges c
       JOIN edge.zones z ON z.tenant_id = c.tenant_id AND z.id = c.zone_id
       WHERE c.tenant_id = $1::uuid AND c.zone_id = $2::uuid AND c.id = $3::uuid`,
      [context.tenantId, zoneId, challengeId]
    );
    const row = result.rows[0];
    if (!row || row.status !== "pending" || row.zone_status !== "pending") {
      fail("CHALLENGE_NOT_PENDING");
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) fail("CHALLENGE_EXPIRED");
    return row;
  });

  let records;
  try {
    records = await resolveTxt(challenge.record_name);
  } catch {
    fail("DNS_LOOKUP_FAILED", "DNS TXT lookup could not be completed");
  }
  if (!Array.isArray(records) || records.some((record) => typeof record !== "string")) {
    fail("DNS_LOOKUP_INVALID");
  }
  const matchingRecord = records.find((record) =>
    safeDigestEqual(sha256(record), challenge.token_sha256)
  );
  if (!matchingRecord) fail("DNS_PROOF_NOT_FOUND", "the expected TXT proof was not found");

  return withTenantTransaction({ pool, tenantContext }, async (db, context) => {
    const locked = await db.query(
      `SELECT c.id, c.record_name, c.token_sha256, c.expires_at, c.status, z.status AS zone_status
       FROM edge.zone_ownership_challenges c
       JOIN edge.zones z ON z.tenant_id = c.tenant_id AND z.id = c.zone_id
       WHERE c.tenant_id = $1::uuid AND c.zone_id = $2::uuid AND c.id = $3::uuid
       FOR UPDATE OF c, z`,
      [context.tenantId, zoneId, challengeId]
    );
    const current = locked.rows[0];
    if (!current || current.status !== "pending" || current.zone_status !== "pending") {
      fail("CHALLENGE_ALREADY_USED");
    }
    if (new Date(current.expires_at).getTime() <= Date.now()) fail("CHALLENGE_EXPIRED");
    if (!safeDigestEqual(sha256(matchingRecord), current.token_sha256)) {
      fail("DNS_PROOF_CHANGED");
    }

    await db.query(
      `UPDATE edge.zone_ownership_challenges
       SET status = 'verified', verified_at = now()
       WHERE tenant_id = $1::uuid AND zone_id = $2::uuid AND id = $3::uuid AND status = 'pending'`,
      [context.tenantId, zoneId, challengeId]
    );
    await db.query(
      `UPDATE edge.zones SET status = 'verified', ownership_verified_at = now(), updated_at = now()
       WHERE tenant_id = $1::uuid AND id = $2::uuid AND status = 'pending'`,
      [context.tenantId, zoneId]
    );
    await db.query(
      `INSERT INTO edge.audit_events
        (tenant_id, actor_id, action, target_type, target_id, event_data)
       VALUES ($1::uuid, $2, 'zone.ownership.verified', 'zone', $3, $4::jsonb)`,
      [context.tenantId, context.subject, zoneId,
        JSON.stringify({ challengeId, recordName: current.record_name })]
    );
    return { verified: true, zoneId, challengeId, recordName: current.record_name };
  });
}
