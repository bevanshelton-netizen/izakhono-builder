import test from "node:test";
import assert from "node:assert/strict";
import {can,assertPermission,assertOwner,assertGateReviewer,canReviewGate,allowedRoles} from "./access.mjs";

test("ALLSPORT OWNER has all application permissions",()=>{
  assert.equal(can(["OWNER"],"supplier:appointment:approve"),true);
  assert.equal(can(["OWNER"],"packages:release"),true);
});
test("operations administrator cannot grant itself owner authority",()=>{
  assert.equal(can(["OPERATIONS_ADMIN"],"suppliers:create"),true);
  assert.equal(can(["OPERATIONS_ADMIN"],"supplier:appointment:approve"),false);
  assert.throws(()=>assertOwner(["OPERATIONS_ADMIN"]),{code:"OWNER_REQUIRED"});
});
test("supplier reviewer is limited to supplier evidence and rights review",()=>{
  assert.equal(can(["SUPPLIER_REVIEWER"],"suppliers:read"),true);
  assert.equal(can(["SUPPLIER_REVIEWER"],"suppliers:evidence:review"),true);
  assert.equal(can(["SUPPLIER_REVIEWER"],"finance:read"),false);
});
test("customer and group roles cannot enter internal operations",()=>{
  assert.equal(can(["CUSTOMER"],"customer:self:read"),true);
  assert.equal(can(["CUSTOMER"],"dashboard:read"),false);
  assert.equal(can(["GROUP_ORGANISER"],"group:self:write"),true);
  assert.equal(can(["GROUP_ORGANISER"],"groups:read"),false);
});
test("unknown and empty role sets fail closed",()=>{
  assert.equal(can([],"dashboard:read"),false);
  assert.equal(can(["UNKNOWN"],"dashboard:read"),false);
  assert.throws(()=>assertPermission([],"dashboard:read"),{code:"FORBIDDEN"});
  assert.deepEqual(allowedRoles(),["OWNER","OPERATIONS_ADMIN","TRAVEL_CONSULTANT","SUPPLIER_REVIEWER","FINANCE","CUSTOMER_SUPPORT","SAFETY_OFFICER","CONTENT_EDITOR","SUPPLIER_USER","CUSTOMER","GROUP_ORGANISER"]);
});

test("package release gates have separated reviewer authority",()=>{
  assert.equal(canReviewGate(["FINANCE"],"costing"),true);
  assert.equal(canReviewGate(["FINANCE"],"payment_rails"),true);
  assert.equal(canReviewGate(["SUPPLIER_REVIEWER"],"ticket_rights"),true);
  assert.equal(canReviewGate(["SUPPLIER_REVIEWER"],"costing"),false);
  assert.equal(canReviewGate(["OPERATIONS_ADMIN"],"owner_approval"),false);
  assert.throws(()=>assertGateReviewer(["OPERATIONS_ADMIN"],"owner_approval"),{code:"GATE_REVIEW_FORBIDDEN"});
  assert.doesNotThrow(()=>assertGateReviewer(["OWNER"],"owner_approval"));
});
