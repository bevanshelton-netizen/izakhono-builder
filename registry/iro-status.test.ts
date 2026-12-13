import assert from "node:assert/strict";
import {evaluateIroRecoveryStatus,validateIroDiagnosticsReport} from "./iro-status";

const now=new Date("2026-12-13T10:00:00.000Z");
const ready={schema:"izakhono.iro.diagnostics",version:1,status:"ready",checkedAt:"2026-12-13T09:59:00.000Z",summary:{total:2,passed:2,failed:0},checks:[{name:"storage:owned-a",status:"pass"},{name:"recovery-point:daily",status:"pass"}]};
const valid=validateIroDiagnosticsReport(ready,now);
assert.equal(valid.status,"ready");
assert.equal(evaluateIroRecoveryStatus(valid,"2026-12-13T10:00:00.000Z",now).status,"ready");
const stale=evaluateIroRecoveryStatus(valid,"2026-12-13T09:59:00.000Z",new Date("2026-12-13T10:20:00.000Z"));
assert.equal(stale.status,"degraded");
assert.equal(stale.stale,true);
const degraded={...ready,status:"degraded",summary:{total:2,passed:1,failed:1},checks:[ready.checks[0],{name:"kms",status:"fail",error:"not ready"}]};
assert.equal(validateIroDiagnosticsReport(degraded,now).status,"degraded");
assert.throws(()=>validateIroDiagnosticsReport({...ready,checkedAt:"2026-12-13T08:00:00.000Z"},now),/stale or future/);
assert.throws(()=>validateIroDiagnosticsReport({...ready,summary:{total:2,passed:1,failed:0}},now),/inconsistent/);
assert.throws(()=>validateIroDiagnosticsReport({...ready,status:"degraded"},now),/does not match/);
assert.equal(evaluateIroRecoveryStatus(null,undefined,now).status,"unconfigured");
assert.throws(()=>validateIroDiagnosticsReport({...ready,checks:[ready.checks[0],ready.checks[0]]},now),/duplicate/);
console.log("IRO control-plane status contract tests: PASS");
