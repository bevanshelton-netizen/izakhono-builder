import { strict as assert } from "node:assert";
import type { SupervisorJob } from "./supervisor-store";
import { createReferenceStudyWorkerHandler } from "./reference-rebuild-worker";

const job = (input: unknown): SupervisorJob => ({
  id: "reference:1", source: "test", sourceId: "1", title: "Study authorized reference",
  workerId: "reference-study-worker", priority: 1, risk: "medium", status: "running",
  dependencyIds: [], attempts: 1, input, evidence: {}, createdAt: "now", updatedAt: "now",
});

async function main() {
  let called = 0;
  const handler = createReferenceStudyWorkerHandler(async request => {
    called++;
    assert.equal(request.url, "https://example.com/");
    assert.equal(request.maxPages, 1);
    assert.deepEqual(request.viewport, { width: 1440, height: 900 });
    return {
      finalUrl: "https://example.com/",
      title: "Example",
      observedAt: "2026-11-30T12:00:00.000Z",
      screenshot: { artifactId: "capture:artifact-123", sha256: "a".repeat(64) },
      networkPolicy: { publicAddressesOnly: true, redirectsRevalidated: true, metadataBlocked: true },
    };
  });
  const result = await handler(job({ url: "https://example.com" }), { attempt: 1, idempotencyKey: "ref-1" });
  assert.equal(called, 1);
  assert.equal(result.checks[0].passed, true);
  assert.equal((result.artifact as any).kind, "reference-page-observation");

  await assert.rejects(() => handler(job({ url: "http://127.0.0.1" }), { attempt: 1, idempotencyKey: "ref-2" }), /url_rejected/);
  assert.equal(called, 1, "invalid URL must be rejected before provider invocation");

  const unsafeProvider = createReferenceStudyWorkerHandler(async () => ({
    finalUrl: "https://example.com/",
    title: "Example",
    observedAt: "2026-11-30T12:00:00.000Z",
    screenshot: { artifactId: "capture:artifact-123", sha256: "a".repeat(64) },
    networkPolicy: { publicAddressesOnly: true, redirectsRevalidated: false, metadataBlocked: true },
  }));
  await assert.rejects(() => unsafeProvider(job({ url: "https://example.com" }), { attempt: 1, idempotencyKey: "ref-3" }), /not_attested/);

  const invalidEvidence = createReferenceStudyWorkerHandler(async () => ({
    finalUrl: "https://example.com/",
    title: "Example",
    observedAt: "not-a-date",
    screenshot: { artifactId: "bad", sha256: "not-a-hash" },
    networkPolicy: { publicAddressesOnly: true, redirectsRevalidated: true, metadataBlocked: true },
  }));
  await assert.rejects(() => invalidEvidence(job({ url: "https://example.com" }), { attempt: 1, idempotencyKey: "ref-4" }), /evidence_invalid|metadata_invalid/);

  console.log("reference rebuild worker tests: ok (URL gate, isolated provider contract, SSRF attestations, evidence validation)");
}
void main();
