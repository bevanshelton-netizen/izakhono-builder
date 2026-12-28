import { createHash } from "node:crypto";
import type { AssuranceCycle } from "./assurance-cycle.js";

export interface PgResult<Row = Record<string, unknown>> { rows: Row[]; rowCount?: number | null; }
export interface PgClientLike {
  query<Row = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<PgResult<Row>>;
  release(): void;
}
export interface PgPoolLike { connect(): Promise<PgClientLike>; }
export interface AssuranceSnapshotRow {
  tenant_id: string; cycle_id: string; cycle_number: number; snapshot_number: number;
  previous_digest: string | null; snapshot_digest: string; state_json: AssuranceCycle; recorded_at: string;
}
export interface PersistResult { snapshotNumber: number; snapshotDigest: string; eventsInserted: number; }

function canonical(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const object = value as Record<string, unknown>;
  return "{" + Object.keys(object).filter(key => object[key] !== undefined).sort().map(key => JSON.stringify(key) + ":" + canonical(object[key])).join(",") + "}";
}
function digest(value: string): string { return createHash("sha256").update(value).digest("hex"); }
function verifyRows(tenantId: string, cycleId: string, rows: Array<{
  snapshot_number: number; previous_digest: string | null; snapshot_digest: string; state_json: AssuranceCycle;
}>): boolean {
  let previous: string | null = null;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (Number(row.snapshot_number) !== index + 1 || row.previous_digest !== previous) return false;
    const expected = digest([tenantId, cycleId, String(row.snapshot_number), previous ?? "", canonical(row.state_json)].join("|"));
    if (expected !== row.snapshot_digest) return false;
    previous = row.snapshot_digest;
  }
  return true;
}

/** Append-only, tenant-scoped PostgreSQL snapshot repository. Supply an authenticated,
 * least-privilege application pool; this adapter does not create or elevate DB roles. */
export class PostgresAssuranceStore {
  constructor(private readonly pool: PgPoolLike) {}

  async persist(cycle: AssuranceCycle): Promise<PersistResult> {
    if (!cycle.tenantId.trim() || !cycle.cycleId.trim()) throw new Error("Tenant and cycle IDs are required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('izakhono.tenant_id',$1,true)", [cycle.tenantId]);
      await client.query(
        "INSERT INTO fortress_assurance_cycles (tenant_id,cycle_id,cycle_number,started_at) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,cycle_id) DO NOTHING",
        [cycle.tenantId, cycle.cycleId, cycle.cycleNumber, cycle.startedAt],
      );
      const registered = await client.query<{ cycle_number: number }>(
        "SELECT cycle_number FROM fortress_assurance_cycles WHERE tenant_id=$1 AND cycle_id=$2",
        [cycle.tenantId, cycle.cycleId],
      );
      if (!registered.rows[0] || Number(registered.rows[0].cycle_number) !== cycle.cycleNumber) {
        throw new Error("FORTRESS assurance cycle identity conflicts with its tenant registry.");
      }
      const latest = await client.query<{ snapshot_number: number; snapshot_digest: string }>(
        "SELECT snapshot_number, snapshot_digest FROM fortress_assurance_snapshots WHERE tenant_id=$1 AND cycle_id=$2 ORDER BY snapshot_number DESC LIMIT 1 FOR UPDATE",
        [cycle.tenantId, cycle.cycleId],
      );
      const previous = latest.rows[0] ?? null;
      const snapshotNumber = Number(previous?.snapshot_number ?? 0) + 1;
      const previousDigest = previous?.snapshot_digest ?? null;
      const stateJson = canonical(cycle);
      const snapshotDigest = digest([cycle.tenantId, cycle.cycleId, String(snapshotNumber), previousDigest ?? "", stateJson].join("|"));
      await client.query(
        "INSERT INTO fortress_assurance_snapshots (tenant_id,cycle_id,cycle_number,snapshot_number,previous_digest,snapshot_digest,state_json,recorded_at) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)",
        [cycle.tenantId, cycle.cycleId, cycle.cycleNumber, snapshotNumber, previousDigest, snapshotDigest, stateJson, new Date().toISOString()],
      );
      let eventsInserted = 0;
      for (const event of cycle.events) {
        const inserted = await client.query(
          "INSERT INTO fortress_assurance_events (tenant_id,cycle_id,event_id,event_type,layer_id,occurred_at,detail) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (tenant_id,cycle_id,event_id) DO NOTHING",
          [cycle.tenantId, cycle.cycleId, event.id, event.type, event.layerId ?? null, event.at, event.detail],
        );
        eventsInserted += inserted.rowCount ?? 0;
      }
      await client.query("COMMIT");
      return { snapshotNumber, snapshotDigest, eventsInserted };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async loadLatest(tenantId: string, cycleId: string): Promise<AssuranceCycle | null> {
    if (!tenantId.trim() || !cycleId.trim()) throw new Error("Tenant and cycle IDs are required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await client.query("SELECT set_config('izakhono.tenant_id',$1,true)", [tenantId]);
      const result = await client.query<{
        snapshot_number: number; previous_digest: string | null;
        snapshot_digest: string; state_json: AssuranceCycle;
      }>(
        "SELECT snapshot_number,previous_digest,snapshot_digest,state_json FROM fortress_assurance_snapshots WHERE tenant_id=$1 AND cycle_id=$2 ORDER BY snapshot_number ASC",
        [tenantId, cycleId],
      );
      if (!verifyRows(tenantId, cycleId, result.rows)) {
        throw new Error("FORTRESS assurance snapshot chain is invalid.");
      }
      await client.query("COMMIT");
      return result.rows.at(-1)?.state_json ?? null;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  async verifyLatestChain(tenantId: string, cycleId: string): Promise<boolean> {
    if (!tenantId.trim() || !cycleId.trim()) throw new Error("Tenant and cycle IDs are required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await client.query("SELECT set_config('izakhono.tenant_id',$1,true)", [tenantId]);
      const result = await client.query<{
        snapshot_number: number; previous_digest: string | null;
        snapshot_digest: string; state_json: AssuranceCycle;
      }>(
        "SELECT snapshot_number,previous_digest,snapshot_digest,state_json FROM fortress_assurance_snapshots WHERE tenant_id=$1 AND cycle_id=$2 ORDER BY snapshot_number ASC",
        [tenantId, cycleId],
      );
      await client.query("COMMIT");
      return verifyRows(tenantId, cycleId, result.rows);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
}
