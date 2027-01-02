import test from "node:test";
import assert from "node:assert/strict";
import {
  authorizeLearnerRead,
  authorizeCompletionWrite,
  authorizePortfolioRead,
  authorizeConsentChange,
} from "./authorization.mjs";

const learner = {
  id: "learner-1",
  programmeId: "programme-1",
  cohortId: "cohort-1",
  ageBand: "9-12",
  status: "active",
};
const lesson = {
  id: "lesson-1",
  programmeId: "programme-1",
  ageBand: "9-12",
  status: "published",
};
const guardian = {
  sessionActive: true,
  principalId: "adult-guardian",
  programmeId: "programme-1",
  role: "GUARDIAN",
  guardianLinks: [{ learnerId: "learner-1", status: "verified", revokedAt: null }],
  consents: [
    { purpose: "programme_participation", status: "granted", verified: true, withdrawnAt: null },
    { purpose: "data_processing", status: "granted", verified: true, withdrawnAt: null },
    { purpose: "portfolio_storage", status: "granted", verified: true, withdrawnAt: null },
  ],
};
const educator = {
  sessionActive: true,
  principalId: "adult-educator",
  programmeId: "programme-1",
  role: "EDUCATOR",
  staffAssignments: [{ programmeId: "programme-1", cohortId: "cohort-1", status: "active", cohortStatus: "active" }],
  enrolments: [{ learnerId: "learner-1", cohortId: "cohort-1", status: "active" }],
  consents: [
    { purpose: "programme_participation", status: "granted", verified: true, withdrawnAt: null },
    { purpose: "data_processing", status: "granted", verified: true, withdrawnAt: null },
  ],
};

test("denies missing or inactive adult session", () => {
  assert.equal(authorizeLearnerRead({ ...guardian, sessionActive: false }, learner).allowed, false);
  assert.equal(authorizeLearnerRead({ ...guardian, principalId: null }, learner).allowed, false);
});

test("denies cross-programme learner access", () => {
  assert.equal(authorizeLearnerRead({ ...guardian, programmeId: "programme-2" }, learner).allowed, false);
});

test("guardian can read only a verified linked learner with current programme consent", () => {
  assert.equal(authorizeLearnerRead(guardian, learner).allowed, true);
  assert.equal(authorizeLearnerRead({ ...guardian, guardianLinks: [] }, learner).allowed, false);
  assert.equal(authorizeLearnerRead({
    ...guardian,
    consents: guardian.consents.map((c) => c.purpose === "data_processing" ? { ...c, withdrawnAt: "2026-12-22" } : c),
  }, learner).allowed, false);
});


test("older consent grants cannot override a later denial or withdrawal", () => {
  const history = [
    { purpose: "programme_participation", status: "granted", verified: true, withdrawnAt: null, recordedAt: "2026-01-01T00:00:00Z" },
    { purpose: "programme_participation", status: "denied", verified: true, withdrawnAt: null, recordedAt: "2026-02-01T00:00:00Z" },
    { purpose: "data_processing", status: "granted", verified: true, withdrawnAt: null, recordedAt: "2026-01-01T00:00:00Z" },
  ];
  assert.equal(authorizeLearnerRead({ ...guardian, consents: history }, learner).allowed, false);

  const withdrawn = [
    { purpose: "programme_participation", status: "granted", verified: true, withdrawnAt: null, recordedAt: "2026-01-01T00:00:00Z" },
    { purpose: "programme_participation", status: "withdrawn", verified: true, withdrawnAt: "2026-02-01T00:00:00Z", recordedAt: "2026-02-01T00:00:00Z" },
    { purpose: "data_processing", status: "granted", verified: true, withdrawnAt: null, recordedAt: "2026-01-01T00:00:00Z" },
  ];
  assert.equal(authorizeLearnerRead({ ...guardian, consents: withdrawn }, learner).allowed, false);
});

test("ambiguous consent history fails closed", () => {
  const consents = [
    { purpose: "programme_participation", status: "granted", verified: true, withdrawnAt: null, recordedAt: "2026-01-01T00:00:00Z" },
    { purpose: "programme_participation", status: "denied", verified: true, withdrawnAt: null, recordedAt: "2026-01-01T00:00:00Z" },
    { purpose: "data_processing", status: "granted", verified: true, withdrawnAt: null },
  ];
  assert.equal(authorizeLearnerRead({ ...guardian, consents }, learner).allowed, false);
});

test("denies revoked or unverified guardian links", () => {
  for (const link of [
    { learnerId: "learner-1", status: "pending", revokedAt: null },
    { learnerId: "learner-1", status: "verified", revokedAt: "2026-12-22" },
  ]) {
    assert.equal(authorizeLearnerRead({ ...guardian, guardianLinks: [link] }, learner).allowed, false);
  }
});

test("educator needs both active cohort assignment and active learner enrolment", () => {
  assert.equal(authorizeLearnerRead(educator, learner).allowed, true);
  assert.equal(authorizeLearnerRead({ ...educator, staffAssignments: [] }, learner).allowed, false);
  assert.equal(authorizeLearnerRead({ ...educator, enrolments: [] }, learner).allowed, false);
});


test("staff learner reads require an active cohort and current programme consent", () => {
  assert.equal(authorizeLearnerRead({
    ...educator,
    staffAssignments: [{ ...educator.staffAssignments[0], cohortStatus: "closed" }],
  }, learner).allowed, false);
  assert.equal(authorizeLearnerRead({
    ...educator,
    consents: educator.consents.filter((c) => c.purpose !== "data_processing"),
  }, learner).allowed, false);
});

test("only assigned adult educator/facilitator may record completion", () => {
  assert.equal(authorizeCompletionWrite(educator, learner, lesson).allowed, true);
  assert.equal(authorizeCompletionWrite(guardian, learner, lesson).allowed, false);
  assert.equal(authorizeCompletionWrite({ ...educator, role: "LEARNER" }, learner, lesson).allowed, false);
});

test("completion requires published lesson for same programme and age band", () => {
  assert.equal(authorizeCompletionWrite(educator, learner, { ...lesson, status: "draft" }).allowed, false);
  assert.equal(authorizeCompletionWrite(educator, learner, { ...lesson, programmeId: "programme-2" }).allowed, false);
  assert.equal(authorizeCompletionWrite(educator, learner, { ...lesson, ageBand: "13-15" }).allowed, false);
});

test("completion requires current programme-data consent", () => {
  assert.equal(authorizeCompletionWrite({
    ...educator,
    consents: [
      { purpose: "programme_participation", status: "granted", verified: true, withdrawnAt: null },
      { purpose: "data_processing", status: "granted", verified: true, withdrawnAt: "2026-12-22" },
    ],
  }, learner, lesson).allowed, false);
});

test("portfolio requires purpose-specific consent for guardian", () => {
  assert.equal(authorizePortfolioRead(guardian, learner).allowed, true);
  assert.equal(authorizePortfolioRead({
    ...guardian,
    consents: guardian.consents.filter((c) => c.purpose !== "portfolio_storage"),
  }, learner).allowed, false);
});

test("educator portfolio access requires documented supervised review purpose", () => {
  assert.equal(authorizePortfolioRead({
    ...educator,
    documentedPurpose: "supervised_learning_review",
  }, learner).allowed, true);
  assert.equal(authorizePortfolioRead(educator, learner).allowed, false);
});

test("consent change requires verified guardian and supported purpose", () => {
  assert.equal(authorizeConsentChange(guardian, learner, "media_publication").allowed, true);
  assert.equal(authorizeConsentChange(educator, learner, "media_publication").allowed, false);
  assert.equal(authorizeConsentChange(guardian, learner, "anything_else").allowed, false);
});

test("inactive learner is denied for all protected actions", () => {
  const inactive = { ...learner, status: "withdrawn" };
  assert.equal(authorizeLearnerRead(guardian, inactive).allowed, false);
  assert.equal(authorizeCompletionWrite(educator, inactive, lesson).allowed, false);
  assert.equal(authorizePortfolioRead(guardian, inactive).allowed, false);
});
