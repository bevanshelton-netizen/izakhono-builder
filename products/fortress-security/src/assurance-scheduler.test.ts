import assert from "node:assert/strict";
import { createFortressAssuranceGate } from "./assurance-gate.js";
import { FortressAssuranceService } from "./assurance-service.js";
import { runFortressAssuranceScheduledJob } from "./assurance-scheduler.js";
import type { AssuranceCycle } from "./assurance-cycle.js";
const now="2026-12-28T12:00:00.000Z";
const store=new Map<string,AssuranceCycle>();
const repository={async persist(c:AssuranceCycle){store.set(c.tenantId+":"+c.cycleId,c);},async loadLatest(t:string,id:string){return store.get(t+":"+id)??null;}};
const gate=createFortressAssuranceGate({append:async()=>{}});
const service=new FortressAssuranceService(repository,gate,async()=>true);
let calls=0;
const blocked=await runFortressAssuranceScheduledJob(service,async()=>{calls++;return {
 evidence:[{id:"i1",kind:"inspection",digest:"a".repeat(64),recordedAt:now,summary:"inspect"},{id:"t1",kind:"test",digest:"b".repeat(64),recordedAt:now,summary:"test"}],
 findings:[{id:"f1",severity:"HIGH",state:"OPEN"}],summary:"Layer has unresolved high finding."
};}, {tenantId:"tenant-s",cycleId:"cycle-s",runId:"run-1",now}, async input=>({id:"scheduler-worker",tenantId:input.tenantId,role:"ASSURANCE_WORKER",active:true}));
assert.equal(blocked.blocked,true);assert.equal(blocked.advanced,false);assert.equal(blocked.layerStatus,"BLOCKED");
const passed=await runFortressAssuranceScheduledJob(service,async()=>{calls++;return {
 evidence:[{id:"i2",kind:"inspection",digest:"a".repeat(64),recordedAt:now,summary:"inspect"},{id:"t2",kind:"test",digest:"b".repeat(64),recordedAt:now,summary:"test"},{id:"r2",kind:"retest",digest:"c".repeat(64),recordedAt:now,summary:"pass"}],
 findings:[{id:"f1",severity:"HIGH",state:"RESOLVED"}],summary:"Layer retested successfully."
};}, {tenantId:"tenant-s",cycleId:"cycle-s",runId:"run-2",now}, async input=>({id:"scheduler-worker",tenantId:input.tenantId,role:"ASSURANCE_WORKER",active:true}));
assert.equal(passed.blocked,false);assert.equal(passed.advanced,true);assert.equal(passed.cycle.currentLayerId,2);
assert.equal(calls,2);
await assert.rejects(()=>runFortressAssuranceScheduledJob(service,async()=>({evidence:[],findings:[],summary:"x"}),{tenantId:"",cycleId:"x",runId:"x"},async()=>null),/requires tenantId/);
console.log("FORTRESS scheduled assurance adapter tests passed.");
