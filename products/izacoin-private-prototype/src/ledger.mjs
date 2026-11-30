/**
 * IzaCoin private prototype ledger.
 * In-memory simulation only: no persistence, network, wallets, payments or token issuance.
 * All mutations are serialized to model atomic transactions in this test adapter.
 */
export class MockUtilityLedger {
  #accounts = new Map();
  #campaigns = new Map();
  #benefits = new Map();
  #events = [];
  #idempotency = new Map();
  #queue = Promise.resolve();
  #sequence = 0;

  async #atomic(operation) {
    const previous = this.#queue;
    let release;
    this.#queue = new Promise(resolve => { release = resolve; });
    await previous;
    try { return await operation(); } finally { release(); }
  }

  #nextId(prefix) { this.#sequence += 1; return prefix + "_" + this.#sequence; }
  #key(accountId, operation, key) { return accountId + ":" + operation + ":" + key; }
  #append(input) {
    const event = Object.freeze({ id: this.#nextId("evt"), createdAt: new Date().toISOString(), ...input });
    this.#events.push(event);
    return event;
  }
  #account(accountId) {
    const account = this.#accounts.get(accountId);
    if (!account) throw new Error("Unknown account");
    if (account.status !== "active") throw new Error("Account is not active");
    return account;
  }
  #balance(accountId) {
    return this.#events.filter(e => e.accountId === accountId).reduce((sum, e) => sum + e.delta, 0);
  }
  #campaign(campaignId) {
    const campaign = this.#campaigns.get(campaignId);
    if (!campaign) throw new Error("Unknown campaign");
    if (campaign.status !== "approved") throw new Error("Campaign is not approved");
    return campaign;
  }
  #idempotent(accountId, operation, key, fingerprint) {
    if (typeof key !== "string" || !key.trim()) throw new Error("Idempotency key is required");
    const prior = this.#idempotency.get(this.#key(accountId, operation, key));
    if (prior && prior.fingerprint !== fingerprint) throw new Error("Idempotency key was already used with different input");
    return prior?.event;
  }
  #remember(accountId, operation, key, fingerprint, event) {
    this.#idempotency.set(this.#key(accountId, operation, key), { fingerprint, event });
    return event;
  }

  async createAccount({ accountId, tenantId }) {
    return this.#atomic(() => {
      if (!accountId || !tenantId) throw new Error("Account and tenant IDs are required");
      if (this.#accounts.has(accountId)) throw new Error("Account already exists");
      this.#accounts.set(accountId, { accountId, tenantId, status: "active" });
      return { ...this.#accounts.get(accountId) };
    });
  }

  async createCampaign({ campaignId, approvedUnits, fundedUnits, benefitId }) {
    return this.#atomic(() => {
      if (!campaignId || !benefitId) throw new Error("Campaign and benefit IDs are required");
      if (!Number.isSafeInteger(approvedUnits) || approvedUnits <= 0 ||
          !Number.isSafeInteger(fundedUnits) || fundedUnits < approvedUnits) {
        throw new Error("Campaign must have positive approved units fully covered by mock funding");
      }
      if (this.#campaigns.has(campaignId) || this.#benefits.has(benefitId)) throw new Error("Duplicate campaign or benefit");
      const campaign = { campaignId, approvedUnits, fundedUnits, grantedUnits: 0, reservedUnits: 0, redeemedUnits: 0, status: "approved", benefitId };
      this.#campaigns.set(campaignId, campaign);
      this.#benefits.set(benefitId, { benefitId, campaignId, status: "active" });
      return { ...campaign };
    });
  }

  async grant({ accountId, campaignId, units, idempotencyKey, actor = "test-service" }) {
    return this.#atomic(() => {
      this.#account(accountId);
      const prior = this.#idempotent(accountId, "grant", idempotencyKey, JSON.stringify({ campaignId, units, actor }));
      if (prior) return prior;
      const campaign = this.#campaign(campaignId);
      if (actor !== "test-service") throw new Error("Grant requires the test service actor");
      if (!Number.isSafeInteger(units) || units <= 0) throw new Error("Units must be a positive integer");
      if (campaign.grantedUnits + units > campaign.approvedUnits || campaign.grantedUnits + units > campaign.fundedUnits) {
        throw new Error("Campaign funding or approved budget exceeded");
      }
      campaign.grantedUnits += units;
      return this.#remember(accountId, "grant", idempotencyKey, JSON.stringify({ campaignId, units, actor }), this.#append({ accountId, campaignId, type: "grant", delta: units, units }));
    });
  }

  async redeem({ accountId, benefitId, units, idempotencyKey }) {
    return this.#atomic(() => {
      const account = this.#account(accountId);
      const prior = this.#idempotent(accountId, "redeem", idempotencyKey, JSON.stringify({ benefitId, units }));
      if (prior) return prior;
      const benefit = this.#benefits.get(benefitId);
      if (!benefit || benefit.status !== "active") throw new Error("Benefit is not active");
      const campaign = this.#campaign(benefit.campaignId);
      if (!Number.isSafeInteger(units) || units <= 0) throw new Error("Units must be a positive integer");
      if (this.#balance(accountId) < units) throw new Error("Insufficient available balance");
      if (campaign.redeemedUnits + campaign.reservedUnits + units > campaign.grantedUnits) {
        throw new Error("Campaign benefit capacity exceeded");
      }
      campaign.reservedUnits += units;
      return this.#remember(accountId, "redeem", idempotencyKey, JSON.stringify({ benefitId, units }), this.#append({ accountId, tenantId: account.tenantId, campaignId: campaign.campaignId, benefitId, type: "redeem", delta: -units, units }));
    });
  }

  async release({ accountId, redemptionEventId, idempotencyKey }) {
    return this.#atomic(() => {
      this.#account(accountId);
      const prior = this.#idempotent(accountId, "release", idempotencyKey, JSON.stringify({ redemptionEventId }));
      if (prior) return prior;
      const original = this.#events.find(e => e.id === redemptionEventId && e.accountId === accountId && e.type === "redeem");
      if (!original) throw new Error("Unknown redemption reservation");
      if (this.#events.some(e => (e.type === "release" || e.type === "fulfil") && e.referenceEventId === redemptionEventId)) {
        throw new Error("Reservation is already closed");
      }
      const campaign = this.#campaigns.get(original.campaignId);
      if (campaign.reservedUnits < original.units) throw new Error("Campaign reservation state is inconsistent");
      campaign.reservedUnits -= original.units;
      return this.#remember(accountId, "release", idempotencyKey, JSON.stringify({ redemptionEventId }), this.#append({ accountId, campaignId: original.campaignId, type: "release", delta: original.units, units: original.units, referenceEventId: redemptionEventId }));
    });
  }

  async fulfil({ accountId, redemptionEventId }) {
    return this.#atomic(() => {
      this.#account(accountId);
      const original = this.#events.find(e => e.id === redemptionEventId && e.accountId === accountId && e.type === "redeem");
      if (!original) throw new Error("Unknown redemption reservation");
      if (this.#events.some(e => (e.type === "release" || e.type === "fulfil") && e.referenceEventId === redemptionEventId)) {
        throw new Error("Reservation is already closed");
      }
      const campaign = this.#campaigns.get(original.campaignId);
      if (campaign.reservedUnits < original.units) throw new Error("Campaign reservation state is inconsistent");
      campaign.reservedUnits -= original.units;
      campaign.redeemedUnits += original.units;
      return this.#append({ accountId, campaignId: original.campaignId, benefitId: original.benefitId, type: "fulfil", delta: 0, units: original.units, referenceEventId: redemptionEventId });
    });
  }

  async balance(accountId) {
    const account = this.#account(accountId);
    return { accountId, tenantId: account.tenantId, availableUnits: this.#balance(accountId) };
  }

  async history(accountId) {
    this.#account(accountId);
    return this.#events.filter(e => e.accountId === accountId).map(e => ({ ...e }));
  }

  async campaign(campaignId) {
    const campaign = this.#campaigns.get(campaignId);
    if (!campaign) throw new Error("Unknown campaign");
    return { ...campaign };
  }
}
