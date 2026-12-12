import test from "node:test";
import assert from "node:assert/strict";
import { resolvePinnedOrigin, createPinnedLookup } from "./origin-connector.mjs";

test("pins a public DNS answer for the socket lookup", async () => {
  let calls = 0;
  const pin = await resolvePinnedOrigin("https://origin.example.com/app", async (host, options) => {
    calls += 1;
    assert.equal(host, "origin.example.com");
    assert.equal(options.all, true);
    return [{ address: "8.8.8.8", family: 4 }, { address: "1.1.1.1", family: 4 }];
  });
  assert.equal(calls, 1);
  assert.equal(pin.address, "8.8.8.8");
  const lookup = createPinnedLookup(pin);
  const one = await new Promise((resolve, reject) => lookup("origin.example.com", {}, (error, address, family) => error ? reject(error) : resolve({ address, family })));
  assert.deepEqual(one, { address: "8.8.8.8", family: 4 });
  const all = await new Promise((resolve, reject) => lookup("origin.example.com", { all: true }, (error, addresses) => error ? reject(error) : resolve(addresses)));
  assert.deepEqual(all, [{ address: "8.8.8.8", family: 4 }]);
});

test("rejects mixed public and private DNS answers", async () => {
  await assert.rejects(
    resolvePinnedOrigin("https://origin.example.com", async () => [
      { address: "8.8.8.8", family: 4 },
      { address: "127.0.0.1", family: 4 }
    ]),
    /ORIGIN_DNS_NON_PUBLIC/
  );
});

test("rejects DNS answers in private IPv6 ranges", async () => {
  await assert.rejects(
    resolvePinnedOrigin("https://origin.example.com", async () => [{ address: "fd00::1", family: 6 }]),
    /ORIGIN_DNS_NON_PUBLIC/
  );
});

test("rejects empty DNS answers", async () => {
  await assert.rejects(
    resolvePinnedOrigin("https://origin.example.com", async () => []),
    /ORIGIN_DNS_EMPTY/
  );
});

test("rejects invalid and credential-bearing origin URLs before resolution", async () => {
  let called = false;
  const resolver = async () => { called = true; return [{ address: "8.8.8.8", family: 4 }]; };
  await assert.rejects(resolvePinnedOrigin("https://user:pass@origin.example.com", resolver), /ORIGIN_URL_INVALID/);
  assert.equal(called, false);
});
