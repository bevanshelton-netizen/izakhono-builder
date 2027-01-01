import type { D1Database } from "./d1-store";

export type WorkforceCapacityLease = {
  id: string;
  scope: string;
  workerId: string;
  token: string;
  expiresAt: string;
};

async function tokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function ensureWorkforceCapacitySchema(db: D1Database): Promise<void> {
  await db.prepare(`CREATE TABLE IF NOT EXISTS workforce_capacity_leases (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL,
    worker_id TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    acquired_at TEXT NOT NULL,
    heartbeat_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_workforce_capacity_scope_expiry ON workforce_capacity_leases(scope, expires_at)").run();
}

/**
 * Atomically reserve one slot in a D1-backed shared capacity pool.
 * All participating runtimes must use the same D1 database and scope.
 */
export async function acquireWorkforceCapacityLease(
  db: D1Database,
  scope: string,
  workerId: string,
  capacity: number,
  leaseSeconds = 120,
): Promise<WorkforceCapacityLease | null> {
  if (!scope.trim() || scope.length > 128) throw new Error("Workforce capacity scope is invalid");
  if (!workerId.trim() || workerId.length > 128) throw new Error("Workforce worker ID is invalid");
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 256) throw new Error("Workforce capacity must be between 1 and 256");
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 15 || leaseSeconds > 900) throw new Error("Workforce lease must be between 15 and 900 seconds");
  await ensureWorkforceCapacitySchema(db);

  const now = new Date();
  const acquiredAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + leaseSeconds * 1000).toISOString();
  const id = crypto.randomUUID();
  const token = crypto.randomUUID() + crypto.randomUUID();
  const hash = await tokenHash(token);

  // The count predicate and insert are one SQL statement. Concurrent callers
  // sharing this D1 database cannot both consume the same final capacity slot.
  const result = await db.prepare(`
    INSERT INTO workforce_capacity_leases(id,scope,worker_id,token_hash,acquired_at,heartbeat_at,expires_at)
    SELECT ?,?,?,?,?,?,?
    WHERE (SELECT COUNT(*) FROM workforce_capacity_leases WHERE scope=? AND expires_at>?) < ?
  `).bind(id, scope, workerId, hash, acquiredAt, acquiredAt, expiresAt, scope, acquiredAt, capacity).run() as { meta?: { changes?: number } };

  if (result.meta?.changes !== 1) return null;
  return { id, scope, workerId, token, expiresAt };
}

export async function heartbeatWorkforceCapacityLease(
  db: D1Database,
  lease: WorkforceCapacityLease,
  leaseSeconds = 120,
): Promise<boolean> {
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 15 || leaseSeconds > 900) throw new Error("Workforce lease must be between 15 and 900 seconds");
  const now = new Date();
  const at = now.toISOString();
  const expiresAt = new Date(now.getTime() + leaseSeconds * 1000).toISOString();
  const hash = await tokenHash(lease.token);
  const result = await db.prepare(`
    UPDATE workforce_capacity_leases SET heartbeat_at=?,expires_at=?
    WHERE id=? AND scope=? AND worker_id=? AND token_hash=? AND expires_at>?
  `).bind(at, expiresAt, lease.id, lease.scope, lease.workerId, hash, at).run() as { meta?: { changes?: number } };
  return result.meta?.changes === 1;
}

export async function releaseWorkforceCapacityLease(
  db: D1Database,
  lease: WorkforceCapacityLease,
): Promise<boolean> {
  const at = new Date().toISOString();
  const hash = await tokenHash(lease.token);
  const result = await db.prepare(`
    DELETE FROM workforce_capacity_leases
    WHERE id=? AND scope=? AND worker_id=? AND token_hash=?
  `).bind(lease.id, lease.scope, lease.workerId, hash).run() as { meta?: { changes?: number } };
  return result.meta?.changes === 1;
}

export async function reapExpiredWorkforceCapacityLeases(db: D1Database, scope?: string): Promise<number> {
  const at = new Date().toISOString();
  const result = scope
    ? await db.prepare("DELETE FROM workforce_capacity_leases WHERE scope=? AND expires_at<=?").bind(scope, at).run() as { meta?: { changes?: number } }
    : await db.prepare("DELETE FROM workforce_capacity_leases WHERE expires_at<=?").bind(at).run() as { meta?: { changes?: number } };
  return Number(result.meta?.changes || 0);
}
