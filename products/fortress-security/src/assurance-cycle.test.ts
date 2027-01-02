import assert from "node:assert/strict";
import { AssuranceCycleError, FORTRESS_LAYERS, advanceCycle, applyGuardianSignal, createAssuranceCycle, cycleReadiness, reopenLayers, restartCycle, updateLayer } from "./assurance-cycle.js";
const now = "2026-12-28T12:00:00.000Z";
const ev = (id: string, kind: "retest" | "approval" | "inspection" | "test" = "retest") => ({ id, kind, digest: "a".repeat(64), recordedAt: now, summary: "pass" });
const fails = (fn: () => unknown, text: string) => assert.throws(fn, (e: unknown) => e instanceof AssuranceCycleError && e.message.includes(text));
let c = createAssuranceCycle({ tenantId: "izakhono", cycleId: "cycle-1", now });
assert.equal(c.layers.length, 12);
fails(() => updateLayer(c, 1, { status: "VERIFIED", now }), "inspection and test evidence");
fails(() => updateLayer(c, 1, { status: "VERIFIED", evidence:[
 ev("inspect-stale","inspection"),ev("test-stale","test"),
 {...ev("retest-stale"),recordedAt:"2026-12-28T11:00:00.000Z"}
],now }), "after the latest");
c = updateLayer(c, 1, { status: "VERIFIED", evidence: [ev("i1","inspection"), ev("t1","test"), ev("r1")], now });
c = advanceCycle(c, now); assert.equal(c.currentLayerId, 2);
c = updateLayer(c, 2, { status: "VERIFIED", evidence: [ev("i2","inspection"), ev("t2","test"), ev("r2")], now });
c = applyGuardianSignal(c, { id: "g1", summary: "Exposure changed", affectedLayerIds: [1,2,5], digest: "a".repeat(64), now });
assert.equal(c.currentLayerId, 1); assert.equal(c.layers[0].status, "NEEDS_REVISIT");
assert.equal(c.layers[4].status, "NEEDS_REVISIT"); assert.equal(c.events.at(-1)?.type, "GUARDIAN_SIGNAL");
assert.equal(c.layers[0].verifiedAt, undefined);
assert.equal(c.layers[0].evidence.some(item => item.kind === "retest"), false);
assert.equal(c.layers[0].evidence.some(item => item.kind === "inspection" || item.kind === "test"), false);
assert.throws(() => applyGuardianSignal(c,{id:"g1",summary:"duplicate",affectedLayerIds:[1],digest:"a".repeat(64),now}),/Duplicate GUARDIAN signal/);
c = updateLayer(c, 1, { status: "VERIFIED", evidence: [ev("r1b")], now }); c = advanceCycle(c, now);
fails(() => advanceCycle(c, now), "verified");
for (let id=2; id<=12; id++) { c = updateLayer(c,id,{status:"VERIFIED",evidence:[ev("i"+id,"inspection"),ev("t"+id,"test"),ev("r"+id)],now}); if(id<12)c=advanceCycle(c,now); }
c=advanceCycle(c,now); assert.equal(c.status,"COMPLETED"); assert.equal(cycleReadiness(c).completedLayers,FORTRESS_LAYERS.length);
const next=restartCycle(c,"cycle-2",now); assert.equal(next.cycleNumber,2); assert.equal(next.currentLayerId,1); assert.equal(next.layers[0].status,"PENDING");
fails(()=>advanceCycle(next,now),"verified");
let critical=createAssuranceCycle({tenantId:"izakhono",cycleId:"critical",now});
fails(()=>updateLayer(critical,1,{status:"VERIFIED",evidence:[ev("ic","inspection"),ev("tc","test"),ev("rc")],findings:[{id:"f",severity:"CRITICAL",state:"OPEN"}],now}),"All findings must be resolved");
fails(()=>reopenLayers(next,[99],"invalid",now),"valid impacted");
console.log("FORTRESS onion cycle tests passed.");
