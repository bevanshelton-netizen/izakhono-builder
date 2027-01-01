import assert from "node:assert/strict";
import type { D1Database, D1Statement } from "./d1-store";
import {
  acquireWorkforceCapacityLease,
  heartbeatWorkforceCapacityLease,
  releaseWorkforceCapacityLease,
} from "./workforce-capacity";

type Row = { id:string; scope:string; worker_id:string; token_hash:string; acquired_at:string; heartbeat_at:string; expires_at:string };
class CapacityDb implements D1Database {
  rows = new Map<string, Row>();
  prepare(sql: string): D1Statement {
    let values: unknown[] = [];
    const thisDb = this;
    return {
      bind(...args: unknown[]) { values = args; return this; },
      async first<T>() { return null as T | null; },
      async all<T>() { return { results: [] as T[] }; },
      async run() {
        if (sql.includes("INSERT INTO workforce_capacity_leases")) {
          const [id,scope,worker,hash,acquired,heartbeat,expires,countScope,at,capacity] = values as [string,string,string,string,string,string,string,string,string,number];
          const active = [...thisDb.rows.values()].filter(row => row.scope===countScope && row.expires_at>at).length;
          if (active >= capacity) return { meta: { changes: 0 } };
          thisDb.rows.set(id,{id,scope,worker_id:worker,token_hash:hash,acquired_at:acquired,heartbeat_at:heartbeat,expires_at:expires});
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE workforce_capacity_leases")) {
          const [heartbeat,expires,id,scope,worker,hash,at] = values as string[];
          const row=thisDb.rows.get(id);
          if (!row || row.scope!==scope || row.worker_id!==worker || row.token_hash!==hash || row.expires_at<=at) return {meta:{changes:0}};
          row.heartbeat_at=heartbeat; row.expires_at=expires;
          return {meta:{changes:1}};
        }
        if (sql.includes("DELETE FROM workforce_capacity_leases")) {
          const [id,scope,worker,hash] = values as string[];
          const row=thisDb.rows.get(id);
          if (!row || row.scope!==scope || row.worker_id!==worker || row.token_hash!==hash) return {meta:{changes:0}};
          thisDb.rows.delete(id);
          return {meta:{changes:1}};
        }
        return { meta: { changes: 0 } };
      },
    } as D1Statement;
  }
}

const db = new CapacityDb();
const acquired = await Promise.all(Array.from({length:12},(_,i)=>
  acquireWorkforceCapacityLease(db,"izakhono-global","worker-"+i,3)
));
const leases = acquired.filter((lease): lease is NonNullable<typeof lease> => lease !== null);
assert.equal(leases.length,3,"concurrent callers must never exceed the shared capacity");
assert.equal(db.rows.size,3);
assert.equal(await releaseWorkforceCapacityLease(db,{...leases[0],token:"wrong-token"}),false,"wrong token must not release another worker's slot");
assert.equal(await heartbeatWorkforceCapacityLease(db,leases[1]),true,"the lease owner may renew its slot");
assert.equal(await releaseWorkforceCapacityLease(db,leases[0]),true);
const replacement = await acquireWorkforceCapacityLease(db,"izakhono-global","replacement-worker",3);
assert.ok(replacement,"a released slot must become available");
assert.equal(db.rows.size,3);
assert.equal(await releaseWorkforceCapacityLease(db,replacement),true);
console.log("[PASS] D1-backed workforce capacity leases enforce shared admission, owner-only heartbeat and release.");
