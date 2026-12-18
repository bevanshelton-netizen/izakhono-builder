import { strict as assert } from "node:assert";
import { webcrypto } from "node:crypto";
import { generateOneTimeToken, hashOneTimeToken, isOneTimeTokenUsable } from "./auth-token";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });
if (!globalThis.btoa) Object.defineProperty(globalThis, "btoa", { value: (value: string) => Buffer.from(value, "binary").toString("base64") });

const run = async (): Promise<void> => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  const invite = await generateOneTimeToken("invitation", now);
  const reset = await generateOneTimeToken("password_reset", now);
  assert.match(invite.token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(invite.tokenHash, /^[a-f0-9]{64}$/);
  assert.notEqual(invite.token, invite.tokenHash);
  assert.equal(invite.tokenHash, await hashOneTimeToken(invite.token));
  assert.notEqual(invite.tokenHash, reset.tokenHash);
  assert.equal(Date.parse(invite.expiresAt) - now.getTime(), 24 * 60 * 60 * 1000);
  assert.equal(Date.parse(reset.expiresAt) - now.getTime(), 30 * 60 * 1000);
  assert.equal(isOneTimeTokenUsable({ purpose:"invitation", issuedAt:invite.issuedAt, expiresAt:invite.expiresAt, consumedAt:null }, now), true);
  assert.equal(isOneTimeTokenUsable({ purpose:"invitation", issuedAt:invite.issuedAt, expiresAt:invite.expiresAt, consumedAt:now.toISOString() }, now), false);
  assert.equal(isOneTimeTokenUsable({ purpose:"password_reset", issuedAt:reset.issuedAt, expiresAt:reset.expiresAt, consumedAt:null }, new Date(reset.expiresAt)), false);
  assert.equal(isOneTimeTokenUsable({ purpose:"password_reset", issuedAt:reset.issuedAt, expiresAt:reset.expiresAt, consumedAt:null }, new Date(now.getTime()-1)), false);
  assert.equal(isOneTimeTokenUsable({ purpose:"invitation", issuedAt:invite.issuedAt, expiresAt:new Date(now.getTime()+48*60*60*1000).toISOString(), consumedAt:null }, now), false);
  await assert.rejects(() => hashOneTimeToken("not-a-token"), /format/);
  await assert.rejects(() => generateOneTimeToken("other" as "invitation", now), /purpose/);
  await assert.rejects(() => generateOneTimeToken("invitation", new Date("invalid")), /issue time/);
  console.log("auth-token: random token generation, hash-only persistence, purpose TTL and expiry checks passed");
};

run().catch(error => { console.error(error); process.exitCode = 1; });
