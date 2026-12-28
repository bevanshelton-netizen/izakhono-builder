import assert from "node:assert/strict";
import { PostgresAssuranceAuditStore } from "./assurance-audit-store.js";
import type { AuditEvent } from "./audit-log.js";
const event:AuditEvent={id:"a".repeat(24),occurredAt:"2026-12-28T12:00:00.000Z",principalId:"owner-1",tenantId:"tenant-a",action:"assurance:manage",resource:"cycle-1",outcome:"ALLOWED",evidenceDigest:"a".repeat(64)};
const calls:any[]=[];
const pool={async connect(){
 return {async query(query:string,values:unknown[]=[]){
  calls.push({query,values});
  if(query.startsWith("SELECT occurred_at"))return {rows:[{occurred_at:event.occurredAt,principal_id:event.principalId,action:event.action,resource:event.resource,outcome:event.outcome,reason:null,evidence_digest:event.evidenceDigest}]};
  return {rows:[],rowCount:1};
 },release(){}};
}};
const store=new PostgresAssuranceAuditStore(pool);
await store.append(event);
assert.ok(calls.some(x=>x.query.includes("set_config('izakhono.tenant_id'")));
assert.ok(calls.some(x=>x.query.includes("WHERE tenant_id=$1 AND event_id=$2")&&x.values[0]==="tenant-a"));
await assert.rejects(()=>store.append({...event,evidenceDigest:"bad"}),/SHA-256/);
const conflictPool={async connect(){return {async query(query:string){if(query.startsWith("SELECT occurred_at"))return {rows:[{occurred_at:event.occurredAt,principal_id:"attacker",action:event.action,resource:event.resource,outcome:event.outcome,reason:null,evidence_digest:event.evidenceDigest}]};return {rows:[],rowCount:0};},release(){}};}};
await assert.rejects(()=>new PostgresAssuranceAuditStore(conflictPool).append(event),/conflicts with persisted evidence/);
console.log("FORTRESS PostgreSQL assurance audit tests passed.");
