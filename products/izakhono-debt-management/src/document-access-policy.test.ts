import { strict as assert } from "node:assert";
import { authoriseDocumentRead, type DocumentActor, type DocumentMetadata } from "./document-access-policy";
const actor: DocumentActor = { userId: "u-1", organisationId: "tenant-a", role: "creditor_admin", active: true, mfaEnrolled: true };
const document: DocumentMetadata = {
  id: "doc-1", organisationId: "tenant-a", subjectId: "case-1", objectKey: "private/tenant-a/random-object",
  sha256: "a".repeat(64), contentType: "application/pdf", sizeBytes: 1024, classification: "restricted",
  quarantined: false, malwareScan: "clean", retentionUntil: null, legalHold: false,
};
async function main() {
  const allowed = authoriseDocumentRead(actor, document);
  assert.equal(allowed.ok, true);
  if (allowed.ok) assert.equal(allowed.objectKey, document.objectKey);

  assert.deepEqual(authoriseDocumentRead({ ...actor, active: false }, document),
    { ok: false, reason: "ACTOR_NOT_AUTHORISED" });
  assert.deepEqual(authoriseDocumentRead({ ...actor, mfaEnrolled: false }, document),
    { ok: false, reason: "ACTOR_NOT_AUTHORISED" });
  assert.deepEqual(authoriseDocumentRead(actor, { ...document, organisationId: "tenant-b" }),
    { ok: false, reason: "TENANT_SCOPE_MISMATCH" });
  assert.deepEqual(authoriseDocumentRead(actor, { ...document, quarantined: true }),
    { ok: false, reason: "DOCUMENT_UNAVAILABLE" });
  assert.deepEqual(authoriseDocumentRead(actor, { ...document, malwareScan: "pending" }),
    { ok: false, reason: "DOCUMENT_UNAVAILABLE" });
  assert.deepEqual(authoriseDocumentRead(actor, { ...document, malwareScan: "infected" }),
    { ok: false, reason: "DOCUMENT_UNAVAILABLE" });
  assert.deepEqual(authoriseDocumentRead(actor, { ...document, sha256: "bad" }),
    { ok: false, reason: "DOCUMENT_UNAVAILABLE" });
  assert.deepEqual(authoriseDocumentRead(actor, { ...document, sizeBytes: 0 }),
    { ok: false, reason: "DOCUMENT_UNAVAILABLE" });
  assert.deepEqual(authoriseDocumentRead(actor, { ...document, contentType: "text/html" }),
    { ok: false, reason: "DOCUMENT_UNAVAILABLE" });
  assert.equal(authoriseDocumentRead(actor, { ...document, legalHold: true }).ok, true);
  console.log("document-access-policy: 11 assertions passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
