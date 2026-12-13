import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createS3CompatibleObjectStore } from "./s3-compatible-object-store.mjs";

const data = Buffer.from("signed minio adapter fixture");
const digest = createHash("sha256").update(data).digest("hex");
const objects = new Map();
const calls = [];
const clock = () => new Date("2026-12-13T08:00:00.000Z");
const fetchImpl = async (url, options) => {
  calls.push({ url: String(url), options });
  const key = new URL(url).pathname.split("/").slice(2).join("/");
  if (options.method === "PUT") {
    if (objects.has(key)) return new Response("", { status: 412 });
    objects.set(key, Buffer.from(options.body));
    return new Response("", { status: 200 });
  }
  if (options.method === "HEAD") {
    const value = objects.get(key);
    if (!value) return new Response("", { status: 404 });
    return new Response(null, { status: 200, headers: {
      "content-length": String(value.length),
      "x-amz-meta-sha256": createHash("sha256").update(value).digest("hex"),
      "x-amz-object-lock-mode": "COMPLIANCE",
      "x-amz-object-lock-retain-until-date": "2027-01-12T08:00:00Z",
    } });
  }
  if (options.method === "GET") {
    const value = objects.get(key);
    return value ? new Response(value, { status: 200 }) : new Response("", { status: 404 });
  }
  return new Response("", { status: 405 });
};
const attestor = async ({ providerId, failureDomainId }) => ({
  independent: true, providerId, failureDomainId,
  attestedAt: "2026-12-13T07:00:00.000Z",
  expiresAt: "2026-12-13T09:00:00.000Z",
});
const store = createS3CompatibleObjectStore({
  endpoint: "https://minio.owned.example",
  bucket: "izakhono-recovery",
  accessKey: "fixture-access",
  secretKey: "fixture-secret",
  providerId: "IZAKHONO-MINIO-A",
  failureDomainId: "owned-zone-a",
  attestStorage: attestor,
  retentionDays: 30,
  fetchImpl,
  clock,
});
assert.equal((await store.attest()).independent, true);
const receipt = await store.put("recovery/release.bin", data);
assert.equal(receipt.sha256, digest);
assert.equal(receipt.retentionMode, "COMPLIANCE");
assert.equal((await store.verify("recovery/release.bin", digest)).valid, true);
assert.deepEqual(await store.get("recovery/release.bin"), data);
const signedPut = calls.find(x => x.options.method === "PUT");
assert.match(signedPut.options.headers.authorization, /^AWS4-HMAC-SHA256 Credential=/);
assert.equal(signedPut.options.headers["x-amz-object-lock-mode"], "COMPLIANCE");
assert.equal(signedPut.options.headers["if-none-match"], "*");
await assert.rejects(store.put("../escape", data), /safe relative POSIX/);

const wrongAttestor = createS3CompatibleObjectStore({
  endpoint: "https://minio.owned.example",
  bucket: "izakhono-recovery",
  accessKey: "fixture-access",
  secretKey: "fixture-secret",
  providerId: "EXPECTED",
  failureDomainId: "zone-x",
  attestStorage: async () => ({ independent: true, providerId: "OTHER", failureDomainId: "zone-x", attestedAt: "2026-12-13T07:00:00Z", expiresAt: "2026-12-13T09:00:00Z" }),
  retentionDays: 30, fetchImpl, clock,
});
await assert.rejects(wrongAttestor.attest(), /does not match configured/);


const expiredAttestor = createS3CompatibleObjectStore({
  endpoint: "https://minio.owned.example",
  bucket: "izakhono-recovery",
  accessKey: "fixture-access",
  secretKey: "fixture-secret",
  providerId: "IZAKHONO-MINIO-A",
  failureDomainId: "owned-zone-a",
  attestStorage: async ({ providerId, failureDomainId }) => ({
    independent: true, providerId, failureDomainId,
    attestedAt: "2026-12-13T06:00:00.000Z",
    expiresAt: "2026-12-13T07:59:59.000Z",
  }),
  retentionDays: 30, fetchImpl, clock,
});
await assert.rejects(expiredAttestor.attest(), /invalid, expired/);

const futureAttestor = createS3CompatibleObjectStore({
  endpoint: "https://minio.owned.example",
  bucket: "izakhono-recovery",
  accessKey: "fixture-access",
  secretKey: "fixture-secret",
  providerId: "IZAKHONO-MINIO-A",
  failureDomainId: "owned-zone-a",
  attestStorage: async ({ providerId, failureDomainId }) => ({
    independent: true, providerId, failureDomainId,
    attestedAt: "2026-12-13T08:00:01.000Z",
    expiresAt: "2026-12-13T09:00:00.000Z",
  }),
  retentionDays: 30, fetchImpl, clock,
});
await assert.rejects(futureAttestor.attest(), /invalid, expired/);

console.log("S3-compatible object-store adapter tests: PASS");
