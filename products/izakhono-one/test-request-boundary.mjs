import assert from "node:assert/strict";
import { readJsonBody, RequestBodyError } from "./supabase/functions/izakhono-one-api/_shared/request-boundary.mjs";

function request(body, headers = {}) {
  const bytes = new TextEncoder().encode(body);
  let sent = false;
  return {
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    body: {
      getReader() {
        return {
          async read() {
            if (sent) return { done: true };
            sent = true;
            return { done: false, value: bytes };
          },
          async cancel() {},
          releaseLock() {}
        };
      }
    }
  };
}

async function rejectsStatus(promise, status, code) {
  await assert.rejects(promise, error =>
    error instanceof RequestBodyError && error.status === status && error.code === code
  );
}

assert.deepEqual(
  await readJsonBody(request('{"action":"owner_session"}', { "content-type": "application/json; charset=utf-8" })),
  { action: "owner_session" }
);
await rejectsStatus(readJsonBody(request("{}", { "content-type": "text/plain" })), 415, "application_json_required");
await rejectsStatus(readJsonBody(request("{", { "content-type": "application/json" })), 400, "invalid_json");
await rejectsStatus(readJsonBody(request("[]", { "content-type": "application/json" })), 400, "json_object_required");
await rejectsStatus(readJsonBody(request("{}", { "content-type": "application/json", "content-length": "not-a-number" })), 400, "invalid_content_length");
await rejectsStatus(readJsonBody(request("{}", { "content-type": "application/json", "content-length": "2049" }), 1024), 413, "request_body_too_large");

const oversized = {
  headers: { get: name => name === "content-type" ? "application/json" : null },
  body: {
    getReader() {
      let sent = false;
      return {
        async read() {
          if (sent) return { done: true };
          sent = true;
          return { done: false, value: new Uint8Array(1025) };
        },
        async cancel() {},
        releaseLock() {}
      };
    }
  }
};
await rejectsStatus(readJsonBody(oversized, 1024), 413, "request_body_too_large");

const noBody = { headers: { get: name => name === "content-type" ? "application/json" : null }, body: null };
await rejectsStatus(readJsonBody(noBody), 400, "json_body_required");

console.log("IZAKHONO ONE request-boundary tests: PASS");
