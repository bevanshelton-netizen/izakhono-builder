import assert from "node:assert/strict";
import { approveVentureStage, completeVentureStage, createVenturePlan } from "./venture-workflow";

const plan = createVenturePlan({
  ventureName: "Test Venture",
  jurisdiction: "ZA",
  description: "A test venture for lifecycle verification.",
  ownerId: "owner-test",
  paymentProvider: "ikhokha",
});
assert.equal(plan.tasks.length, 9);
assert.equal(plan.tasks[0].state, "ready");
assert.throws(() => approveVentureStage(plan, "identity"), /Prerequisites are not complete/);
assert.throws(() => completeVentureStage(plan, "brief", ""), /Evidence reference is required/);
const briefDone = completeVentureStage(plan, "brief", "evidence:brief-001");
assert.equal(briefDone.tasks.find(t => t.id === "identity")?.state, "ready");
const identityApproved = approveVentureStage(briefDone, "identity");
assert.equal(identityApproved.tasks.find(t => t.id === "identity")?.state, "approved");
const identityDone = completeVentureStage(identityApproved, "identity", "evidence:identity-001");
assert.equal(identityDone.tasks.find(t => t.id === "compliance")?.state, "ready");
assert.throws(() => approveVentureStage(identityDone, "website"), /Prerequisites are not complete/);
assert.throws(() => createVenturePlan({ ventureName: "", jurisdiction: "ZA", description: "x", ownerId: "x" }), /ventureName/);
assert.throws(() => createVenturePlan({ ventureName: "Bad Payment", jurisdiction: "ZA", description: "x", ownerId: "x", paymentProvider: "ikhokha" as "ikhokha" | undefined }), /never/ as never);
console.log("IZAKHONO venture workflow tests: PASS");
