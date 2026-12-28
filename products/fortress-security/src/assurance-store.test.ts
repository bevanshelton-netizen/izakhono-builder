import assert from "node:assert/strict";
import { createAssuranceCycle, updateLayer } from "./assurance-cycle.js";
import { PostgresAssuranceStore } from "./assurance-store.js";

const at = "2026-12-28T12:00:00.000Z";
const cycle = updateLayer(createAssuranceCycle({tenantId:"tenant-a",cycleId:"cycle-a",now:at}),1,{
  status:"INSPECTING",now:at,evidence:[{id:"inspect-1",kind:"inspection",digest:"a".repeat(64),recordedAt:at,summary:"inspection recorded"}]
});
function fixture() {
  const sql: Array<{query:string;values:unknown[]}> = [];
  const snapshots: any[] = [];
  const events: any[] = [];
  const pool = { async connect() {
    return {
      async query(query:string, values:unknown[] = []) {
        sql.push({query,values});
        if(query.startsWith("SELECT cycle_number")) return {rows:[{cycle_number:1}]};
        if(query.startsWith("SELECT snapshot_number, snapshot_digest")) return {rows:snapshots.length?[{snapshot_number:snapshots.length,snapshot_digest:snapshots.at(-1).snapshot_digest}]:[]};
        if(query.startsWith("SELECT snapshot_number,previous_digest")) return {rows:snapshots.filter(s=>s.tenant_id===values[0]&&s.cycle_id===values[1]).map(s=>({...s}))};
        if(query.startsWith("INSERT INTO fortress_assurance_snapshots")) {
          snapshots.push({tenant_id:values[0],cycle_id:values[1],cycle_number:values[2],snapshot_number:values[3],previous_digest:values[4],snapshot_digest:values[5],state_json:JSON.parse(String(values[6]))});
          return {rows:[],rowCount:1};
        }
        if(query.startsWith("INSERT INTO fortress_assurance_events")) {events.push(values);return {rows:[],rowCount:1};}
        if(query.startsWith("SELECT state_json")) return {rows:snapshots.filter(s=>s.tenant_id===values[0]&&s.cycle_id===values[1]).slice(-1).map(s=>({state_json:s.state_json}))};
        
        return {rows:[],rowCount:0};
      },
      release() {}
    };
  }};
  return {store:new PostgresAssuranceStore(pool),sql,snapshots,events};
}
const f=fixture();
const first=await f.store.persist(cycle);
assert.equal(first.snapshotNumber,1);
assert.equal(await f.store.verifyLatestChain("tenant-a","cycle-a"),true);
const loaded=await f.store.loadLatest("tenant-a","cycle-a");
assert.equal(loaded?.tenantId,"tenant-a");
assert.equal(loaded?.cycleId,"cycle-a");
const second=await f.store.persist(cycle);
assert.equal(second.snapshotNumber,2);
assert.equal(await f.store.verifyLatestChain("tenant-a","cycle-a"),true);
assert.ok(f.sql.every(s=>s.query.includes("tenant_id=$1") || s.query.startsWith("BEGIN") || s.query.startsWith("SELECT set_config") || s.query==="COMMIT" || s.query==="ROLLBACK" || s.query.startsWith("INSERT INTO")));
assert.equal(await f.store.loadLatest("tenant-b","cycle-a"),null);
f.snapshots[0].snapshot_digest = "f".repeat(64);
assert.equal(await f.store.verifyLatestChain("tenant-a","cycle-a"),false);
await assert.rejects(() => f.store.loadLatest("tenant-a","cycle-a"), /snapshot chain is invalid/);
console.log("FORTRESS PostgreSQL assurance store tests passed.");
