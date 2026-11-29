import assert from "node:assert/strict";
import { authorizeCloudAction } from "./authorization";
import type { VerifiedCloudIdentity } from "./authorization";

const identity: VerifiedCloudIdentity = {
  subjectId: "usr_approved",
  issuer: "https://identity.example.test",
  audience: "izakhono-cloud-api",
  verifiedAt: "2026-11-29T06:00:00.000Z",
  memberships: [{ tenantId: "ten_1", projectIds: ["prj_1"], role: "reader" }]
};
const request = { tenantId: "ten_1", projectId: "prj_1", action: "resource:read" as const };
assert.equal(authorizeCloudAction(identity, request, { now: "2026-11-29T06:01:00.000Z" }).allowed, true);
assert.equal(authorizeCloudAction(identity, { ...request, action: "resource:delete" }, { now: "2026-11-29T06:01:00.000Z" }).code, "ROLE_FORBIDDEN");
assert.equal(authorizeCloudAction(identity, { ...request, tenantId: "ten_other" }, { now: "2026-11-29T06:01:00.000Z" }).code, "MEMBERSHIP_REQUIRED");
assert.equal(authorizeCloudAction(identity, { ...request, projectId: "prj_other" }, { now: "2026-11-29T06:01:00.000Z" }).code, "PROJECT_SCOPE_REQUIRED");
assert.equal(authorizeCloudAction(null, request, { now: "2026-11-29T06:01:00.000Z" }).code, "IDENTITY_UNVERIFIED");
assert.equal(
  authorizeCloudAction({ ...identity, memberships: [{ tenantId: "ten_1", projectIds: ["prj_1"], role: "reader" }] }, { ...request, action: "billing:read" }, { now: "2026-11-29T06:01:00.000Z" }).allowed,
  false
);

assert.equal(
  authorizeCloudAction({ ...identity, memberships: [{ tenantId: "ten_1", projectIds: ["prj_1"], role: "superuser" as never }] }, request, { now: "2026-11-29T06:01:00.000Z" }).allowed,
  false,
  "unknown role claims must not grant access"
);
assert.equal(
  authorizeCloudAction({ ...identity, memberships: null } as unknown as VerifiedCloudIdentity, request, { now: "2026-11-29T06:01:00.000Z" }).code,
  "IDENTITY_UNVERIFIED",
  "malformed membership claims must fail closed"
);

assert.equal(
  authorizeCloudAction(identity, request, { now: "2026-11-29T06:10:00.000Z" }).code,
  "IDENTITY_UNVERIFIED",
  "stale upstream verification must fail closed"
);
assert.equal(
  authorizeCloudAction(identity, request, { now: "2026-11-29T05:59:00.000Z" }).code,
  "IDENTITY_UNVERIFIED",
  "future-dated verification must fail closed"
);
assert.equal(
  authorizeCloudAction(identity, { ...request, action: "root:everything" as never }, { now: "2026-11-29T06:01:00.000Z" }).code,
  "INVALID_REQUEST",
  "unknown actions must fail closed"
);

console.log("IZAKHONO CLOUD authorization contract tests: PASS");
