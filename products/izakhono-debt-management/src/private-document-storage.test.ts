import { strict as assert } from "node:assert";
import { createDocumentDownload, quarantineAndScanDocument, sha256Hex, type DocumentStorageDependencies } from "./private-document-storage";
import type { DocumentActor, DocumentMetadata } from "./document-access-policy";

const actor: DocumentActor = { userId: "user-a", organisationId: "tenant-a", role: "creditor_admin", active: true, mfaEnrolled: true };
const metadata: DocumentMetadata = {
  id: "doc-a", organisationId: "tenant-a", subjectId: "case-a", objectKey: "private/tenant-a/doc-a",
  sha256: "a".repeat(64), contentType: "application/pdf", sizeBytes: 4,
  classification: "restricted", quarantined: false, malwareScan: "clean",
  retentionUntil: null, legalHold: false,
};
async function main() {
  const events: string[] = [];
  let scan: "clean" | "infected" | "error" = "clean";
  const deps: DocumentStorageDependencies = {
    storage: {
      async putInQuarantine(input) { events.push("quarantine"); return { objectKey: "quarantine/key", sha256: await sha256Hex(input.bytes), sizeBytes: input.bytes.byteLength, contentType: input.declaredContentType }; },
      async scan() { events.push("scan"); return scan; },
      async promoteCleanObject() { events.push("promote"); return { objectKey: "private/tenant-a/doc-a" }; },
      async createShortLivedReadUrl(input) { events.push("url"); assert.equal(input.expiresInSeconds, 60); return "https://storage.example/signed"; },
    },
    documents: {
      async findById() { events.push("find"); return metadata; },
      async insertQuarantined() { events.push("insert-quarantine"); },
      async markScanResult(input) { events.push("mark-" + input.result); },
    },
    audit: { async append() { events.push("audit"); } },
    now: () => new Date("2026-12-17T00:00:00Z"),
  };
  const wrongSignature = await quarantineAndScanDocument(deps, { actor, uploadId: "upload-x", documentId: "doc-x", subjectId: "case-x", bytes: new Uint8Array([1,2,3]), contentType: "application/pdf", classification: "restricted" });
  assert.deepEqual(wrongSignature, { ok: false, reason: "INVALID_INPUT" });
  assert.equal(events.length, 0);
  const uploaded = await quarantineAndScanDocument(deps, { actor, uploadId: "upload-a", documentId: "doc-a", subjectId: "case-a", bytes: new Uint8Array([0x25,0x50,0x44,0x46,0x2d]), contentType: "application/pdf", classification: "restricted" });
  assert.deepEqual(uploaded, { ok: true, documentId: "doc-a", scan: "clean" });
  assert.deepEqual(events.slice(0, 4), ["quarantine", "insert-quarantine", "scan", "promote"]);
  events.length = 0;
  const downloaded = await createDocumentDownload(deps, { actor, documentId: "doc-a" });
  assert.equal(downloaded.ok, true);
  assert.deepEqual(events, ["find", "audit", "url"]);
  events.length = 0;
  const crossTenant = await createDocumentDownload(deps, { actor: { ...actor, organisationId: "tenant-b" }, documentId: "doc-a" });
  assert.deepEqual(crossTenant, { ok: false, reason: "TENANT_SCOPE_MISMATCH" });
  assert.deepEqual(events, ["find"]);
  events.length = 0;
  deps.audit.append = async () => { events.push("audit-failed"); throw new Error("audit unavailable"); };
  const noUrlOnAuditFailure = await createDocumentDownload(deps, { actor, documentId: "doc-a" });
  assert.deepEqual(noUrlOnAuditFailure, { ok: false, reason: "AUDIT_FAILED" });
  assert.deepEqual(events, ["find", "audit-failed"]);
  events.length = 0;
  scan = "infected";
  const infected = await quarantineAndScanDocument(deps, { actor, uploadId: "upload-b", documentId: "doc-b", subjectId: "case-b", bytes: new Uint8Array([0x25,0x50,0x44,0x46,0x2d]), contentType: "application/pdf", classification: "confidential" });
  assert.deepEqual(infected, { ok: false, reason: "SCAN_FAILED" });
  assert.equal(events.includes("promote"), false);
  console.log("private-document-storage: 6 scenarios passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
