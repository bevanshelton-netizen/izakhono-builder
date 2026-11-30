import test from "node:test";
import assert from "node:assert/strict";
import { MockUtilityLedger } from "../src/ledger.mjs";

async function fixture() {
  const ledger = new MockUtilityLedger();
  await ledger.createAccount({ accountId: "acct-a", tenantId: "tenant-a" });
  await ledger.createAccount({ accountId: "acct-b", tenantId: "tenant-b" });
  await ledger.createCampaign({ campaignId: "camp-a", approvedUnits: 100, fundedUnits: 100, benefitId: "benefit-a" });
  return ledger;
}

test("grants are integer-only, budget-limited and idempotent", async () => {
  const ledger = await fixture();
  const a = await ledger.grant({ accountId: "acct-a", campaignId: "camp-a", units: 60, idempotencyKey: "grant-1" });
  const retry = await ledger.grant({ accountId: "acct-a", campaignId: "camp-a", units: 60, idempotencyKey: "grant-1" });
  assert.equal(a.id, retry.id);
  await assert.rejects(() => ledger.grant({ accountId: "acct-a", campaignId: "camp-a", units: 59, idempotencyKey: "grant-1" }), /different input/);
  await assert.rejects(() => ledger.grant({ accountId: "acct-a", campaignId: "camp-a", units: 41, idempotencyKey: "grant-2" }), /budget exceeded/);
  await assert.rejects(() => ledger.grant({ accountId: "acct-a", campaignId: "camp-a", units: 1.5, idempotencyKey: "grant-3" }), /positive integer/);
  assert.equal((await ledger.balance("acct-a")).availableUnits, 60);
});

test("concurrent redemptions cannot overspend and retries are idempotent", async () => {
  const ledger = await fixture();
  await ledger.grant({ accountId: "acct-a", campaignId: "camp-a", units: 70, idempotencyKey: "g1" });
  const results = await Promise.allSettled([
    ledger.redeem({ accountId: "acct-a", benefitId: "benefit-a", units: 50, idempotencyKey: "r1" }),
    ledger.redeem({ accountId: "acct-a", benefitId: "benefit-a", units: 50, idempotencyKey: "r2" }),
  ]);
  assert.equal(results.filter(x => x.status === "fulfilled").length, 1);
  assert.equal((await ledger.balance("acct-a")).availableUnits, 20);
  const retry = await ledger.redeem({ accountId: "acct-a", benefitId: "benefit-a", units: 50, idempotencyKey: "r1" });
  assert.equal(retry.type, "redeem");
  assert.equal((await ledger.history("acct-a")).filter(e => e.type === "redeem").length, 1);
});

test("release restores balance once; fulfilled reservation cannot be released", async () => {
  const ledger = await fixture();
  await ledger.grant({ accountId: "acct-a", campaignId: "camp-a", units: 30, idempotencyKey: "g1" });
  const redemption = await ledger.redeem({ accountId: "acct-a", benefitId: "benefit-a", units: 20, idempotencyKey: "r1" });
  await ledger.release({ accountId: "acct-a", redemptionEventId: redemption.id, idempotencyKey: "release-1" });
  assert.equal((await ledger.balance("acct-a")).availableUnits, 30);
  await assert.rejects(() => ledger.release({ accountId: "acct-a", redemptionEventId: redemption.id, idempotencyKey: "release-2" }), /already closed/);

  const next = await ledger.redeem({ accountId: "acct-a", benefitId: "benefit-a", units: 10, idempotencyKey: "r2" });
  await ledger.fulfil({ accountId: "acct-a", redemptionEventId: next.id });
  await assert.rejects(() => ledger.release({ accountId: "acct-a", redemptionEventId: next.id, idempotencyKey: "release-3" }), /already closed/);
  assert.equal((await ledger.campaign("camp-a")).redeemedUnits, 10);
});

test("tenant isolation and unknown benefits fail closed", async () => {
  const ledger = await fixture();
  await ledger.grant({ accountId: "acct-a", campaignId: "camp-a", units: 10, idempotencyKey: "g1" });
  await assert.rejects(() => ledger.balance("acct-missing"), /Unknown account/);
  await assert.rejects(() => ledger.redeem({ accountId: "acct-b", benefitId: "benefit-unknown", units: 1, idempotencyKey: "r1" }), /not active/);
  assert.equal((await ledger.balance("acct-b")).availableUnits, 0);
});

test("campaign requires fully mock-funded capacity and never accepts unapproved campaign", async () => {
  const ledger = new MockUtilityLedger();
  await assert.rejects(() => ledger.createCampaign({ campaignId: "bad", approvedUnits: 20, fundedUnits: 10, benefitId: "bad-benefit" }), /fully covered/);
  await ledger.createAccount({ accountId: "acct", tenantId: "tenant" });
  await assert.rejects(() => ledger.grant({ accountId: "acct", campaignId: "missing", units: 1, idempotencyKey: "g" }), /Unknown campaign/);
});

test("idempotency keys are operation-scoped", async () => {
  const ledger = await fixture();
  await ledger.grant({ accountId: "acct-a", campaignId: "camp-a", units: 20, idempotencyKey: "shared-key" });
  const redemption = await ledger.redeem({ accountId: "acct-a", benefitId: "benefit-a", units: 5, idempotencyKey: "shared-key" });
  assert.equal(redemption.type, "redeem");
  assert.equal((await ledger.balance("acct-a")).availableUnits, 15);
});

test("high-contention redemptions preserve the balance and campaign budget", async () => {
  const ledger = await fixture();
  await ledger.grant({ accountId: "acct-a", campaignId: "camp-a", units: 100, idempotencyKey: "stress-grant" });
  const attempts = await Promise.allSettled(Array.from({ length: 100 }, (_, i) =>
    ledger.redeem({ accountId: "acct-a", benefitId: "benefit-a", units: 2, idempotencyKey: "stress-" + i })
  ));
  assert.equal(attempts.filter(x => x.status === "fulfilled").length, 50);
  assert.equal((await ledger.balance("acct-a")).availableUnits, 0);
  const campaign = await ledger.campaign("camp-a");
  assert.equal(campaign.reservedUnits, 100);
  assert.equal(campaign.redeemedUnits + campaign.reservedUnits, campaign.grantedUnits);
});
