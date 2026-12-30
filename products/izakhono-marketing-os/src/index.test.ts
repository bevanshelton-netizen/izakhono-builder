import { strict as assert } from "node:assert";
import { buildCampaign, ownedMarketingConfig } from "./index";

const result = buildCampaign({
  brand: "IZAKHONO",
  product: "AD MAKER",
  audience: "South African business owners",
  offer: "Get your campaign built and launched",
  objective: "sales",
  channel: "Facebook + Instagram",
  voice: "bold, direct and premium"
});

assert.equal(result.level, "Campaign Engine");
assert.ok(result.adStrength >= 0 && result.adStrength <= 100);
assert.ok(result.funnel.includes("PAYMENT"));
const config = ownedMarketingConfig();
assert.equal(config.provider, "izakhono-owned");
assert.equal(config.mode, "native-default");
assert.deepEqual(config.externalInfrastructureDependencies, []);
console.log("IZAKHONO MARKETING OS native runtime tests passed");
