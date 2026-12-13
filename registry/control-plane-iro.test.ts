import assert from "node:assert/strict";
import {controlPlaneStatus,CONTROL_PLANE_CAPABILITIES} from "./control-plane";
import {evaluateIroRecoveryStatus,validateIroDiagnosticsReport} from "./iro-status";

const now=new Date("2026-12-13T10:00:00.000Z");
const base=controlPlaneStatus();
assert.equal(base.recovery.status,"unconfigured");
assert.equal(base.capabilities.find(c=>c.id==="backup")?.status,"planned");
const report=validateIroDiagnosticsReport({
 schema:"izakhono.iro.diagnostics",version:1,status:"ready",checkedAt:"2026-12-13T09:59:00.000Z",
 summary:{total:1,passed:1,failed:0},checks:[{name:"storage:primary",status:"pass"}]
},now);
const ready=controlPlaneStatus(evaluateIroRecoveryStatus(report,now.toISOString(),now));
assert.equal(ready.capabilities.find(c=>c.id==="backup")?.status,"ready");
assert.equal(ready.counts.ready,1);
const blockedReport=validateIroDiagnosticsReport({
 schema:"izakhono.iro.diagnostics",version:1,status:"degraded",checkedAt:"2026-12-13T09:59:00.000Z",
 summary:{total:1,passed:0,failed:1},checks:[{name:"storage:replica",status:"fail"}]
},now);
const blocked=controlPlaneStatus(evaluateIroRecoveryStatus(blockedReport,now.toISOString(),now));
assert.equal(blocked.capabilities.find(c=>c.id==="backup")?.status,"blocked");
assert.equal(CONTROL_PLANE_CAPABILITIES.find(c=>c.id==="backup")?.status,"planned");
assert.equal(ready.noLiveClaimsWithoutEvidence,true);
console.log("IRO control-plane integration tests: PASS");
