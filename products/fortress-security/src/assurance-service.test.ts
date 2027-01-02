import assert from "node:assert/strict";
import { createFortressAssuranceGate } from "./assurance-gate.js";
import { FortressAssuranceService } from "./assurance-service.js";
import type { AssuranceCycle } from "./assurance-cycle.js";
const at="2026-12-28T12:00:00.000Z";
const owner={id:"owner-1",tenantId:"tenant-a",role:"OWNER" as const,active:true};
const analyst={id:"analyst-1",tenantId:"tenant-a",role:"ANALYST" as const,active:true};
const guardian={id:"guardian-1",tenantId:"tenant-a",role:"GUARDIAN" as const,active:true};
const state=new Map<string,AssuranceCycle>();
const repository={
 async persist(cycle:AssuranceCycle){state.set(cycle.tenantId+":"+cycle.cycleId,cycle);},
 async loadLatest(tenantId:string,cycleId:string){return state.get(tenantId+":"+cycleId)??null;}
};
const audit:any[]=[];
const gate=createFortressAssuranceGate({append:async event=>{audit.push(event);}});
const service=new FortressAssuranceService(repository,gate,async ({signal})=>signal.signature==="signed",(completed)=>"cycle-next-"+completed.cycleNumber);
let cycle=await service.startCycle(owner,"tenant-a","cycle-1",at);
assert.equal(cycle.currentLayerId,1);
await assert.rejects(()=>service.startCycle(owner,"tenant-a","cycle-1",at),/already exists/);
await assert.rejects(()=>service.handleGuardianSignal(guardian,"tenant-a","cycle-1",{
 id:"bad",summary:"unsigned",affectedLayerIds:[1],digest:"x",signature:"invalid",now:at
}),/unauthenticated GUARDIAN/);
cycle=await service.handleGuardianSignal(guardian,"tenant-a","cycle-1",{
 id:"guardian-evt-1",summary:"New edge exposure",affectedLayerIds:[1,3],digest:"a".repeat(64),signature:"signed",now:at
});
assert.equal(cycle.currentLayerId,1);
assert.equal(cycle.layers[0].status,"NEEDS_REVISIT");
assert.equal(cycle.layers[2].status,"NEEDS_REVISIT");
await assert.rejects(()=>service.setLayer(analyst,cycle,1,{status:"RISK_ACCEPTED",evidence:[
 {id:"approval-denied",kind:"approval",digest:"b".repeat(64),recordedAt:at,summary:"approved"}
],now:at}),/lacks assurance:risk-accept/);
cycle=await service.setLayer(owner,cycle,1,{status:"RISK_ACCEPTED",riskAcceptedBy:owner.id,evidence:[
 {id:"inspect-risk",kind:"inspection",digest:"a".repeat(64),recordedAt:at,summary:"inspection complete"},
 {id:"test-risk",kind:"test",digest:"b".repeat(64),recordedAt:at,summary:"test complete"},
 {id:"approval-risk",kind:"approval",digest:"c".repeat(64),recordedAt:at,summary:"owner approved"}
],findings:[{id:"finding-risk",severity:"HIGH",state:"RISK_ACCEPTED"}],now:at});
assert.equal(cycle.layers[0].riskAcceptedBy,owner.id);
for(let id=1;id<=12;id++){
 cycle=await service.setLayer(owner,cycle,id,{status:"VERIFIED",evidence:[
  {id:"inspect-"+id,kind:"inspection",digest:"a".repeat(64),recordedAt:at,summary:"inspection complete"},
  {id:"test-"+id,kind:"test",digest:"b".repeat(64),recordedAt:at,summary:"test complete"},
  {id:"retest-"+id,kind:"retest",digest:String(id).padStart(64,"0"),recordedAt:at,summary:"pass"}
 ],...(id===1?{findings:[{id:"finding-risk",severity:"HIGH",state:"RESOLVED" as const}]}:{}),now:at});
}
let result:{completedCycle?:AssuranceCycle;activeCycle:AssuranceCycle}|undefined;
for(let id=1;id<=12;id++){result=await service.advance(owner,cycle,at);cycle=result.activeCycle;}
assert.equal(result?.completedCycle?.status,"COMPLETED");
assert.equal(result?.activeCycle.cycleNumber,2);
assert.equal(result?.activeCycle.currentLayerId,1);
assert.equal(result?.activeCycle.layers[0].status,"PENDING");
const retry=await service.advance(owner,result!.completedCycle!,at);
assert.equal(retry.activeCycle.cycleId,result!.activeCycle.cycleId);
assert.ok(audit.some(event=>event.action==="assurance:guardian_signal"&&event.outcome==="ALLOWED"));
assert.ok(audit.some(event=>event.action==="assurance:risk_accept"&&event.outcome==="DENIED"));
console.log("FORTRESS assurance service orchestration tests passed.");
