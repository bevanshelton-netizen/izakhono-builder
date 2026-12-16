import { strict as assert } from "node:assert";
import { assessAccess, type AccessRequest } from "./access-policy";

const base: AccessRequest = {
  authenticated: true,
  userStatus: "active",
  mfaEnrolled: true,
  role: "collector",
  userOrganisationId: "tenant-a",
  resourceOrganisationId: "tenant-a",
  action: "account.read",
};
assert.deepEqual(assessAccess(base), { allowed: true });
assert.equal(assessAccess({ ...base, authenticated: false }).allowed, false);
assert.equal(assessAccess({ ...base, userStatus: "suspended" }).allowed, false);
assert.equal(assessAccess({ ...base, mfaEnrolled: false }).allowed, false);
assert.equal(assessAccess({ ...base, resourceOrganisationId: "tenant-b" }).allowed, false);
assert.equal(assessAccess({ ...base, userOrganisationId: null }).allowed, false);
assert.equal(assessAccess({ ...base, action: "payment.reconcile" }).allowed, false);
assert.equal(assessAccess({ ...base, role: "finance", action: "payment.reconcile" }).allowed, true);
assert.equal(assessAccess({ ...base, role: "creditor_admin", action: "mandate.approve" }).allowed, false);
assert.equal(assessAccess({ ...base, role: "compliance_officer", action: "mandate.approve" }).allowed, true);
console.log("access-policy: 10 assertions passed");
