import { authoriseDocumentRead, type DocumentActor, type DocumentMetadata } from "./document-access-policy";

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function sniffDocumentContentType(bytes: Uint8Array): string | null {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return "application/pdf";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  return null;
}

export interface QuarantinedObject {
  objectKey: string;
  sha256: string;
  sizeBytes: number;
  contentType: string;
}
export interface PrivateDocumentStorage {
  putInQuarantine(input: { organisationId: string; uploadId: string; bytes: Uint8Array; declaredContentType: string }): Promise<QuarantinedObject>;
  scan(objectKey: string): Promise<"clean" | "infected" | "error">;
  promoteCleanObject(input: { organisationId: string; quarantineObjectKey: string; documentId: string }): Promise<{ objectKey: string }>;
  createShortLivedReadUrl(input: { objectKey: string; expiresInSeconds: number }): Promise<string>;
}
export interface DocumentRepository {
  findById(input: { organisationId: string; documentId: string }): Promise<DocumentMetadata | null>;
  insertQuarantined(input: { id: string; organisationId: string; subjectId: string; objectKey: string; sha256: string; contentType: string; sizeBytes: number; classification: "confidential" | "restricted" }): Promise<void>;
  markScanResult(input: { organisationId: string; documentId: string; result: "clean" | "infected" | "error"; promotedObjectKey?: string }): Promise<void>;
}
export interface DocumentAudit {
  append(input: { organisationId: string; actorUserId: string; event: "DOCUMENT_DOWNLOAD_AUTHORISED"; documentId: string; occurredAt: string }): Promise<void>;
}
export interface DocumentStorageDependencies {
  storage: PrivateDocumentStorage;
  documents: DocumentRepository;
  audit: DocumentAudit;
  now?: () => Date;
}
export type DocumentOperation =
  | { ok: true; documentId: string; scan: "clean" }
  | { ok: true; documentId: string; downloadUrl: string; expiresInSeconds: 60 }
  | { ok: false; reason: "INVALID_INPUT" | "DOCUMENT_UNAVAILABLE" | "ACTOR_NOT_AUTHORISED" | "TENANT_SCOPE_MISMATCH" | "SCAN_FAILED" | "AUDIT_FAILED" | "STORAGE_FAILED" };

/**
 * Stores only in a private quarantine area. A clean scan and successful promotion
 * are both required before the record becomes readable. This adapter never accepts
 * a browser-supplied object key or creates a public/permanent URL.
 */
export async function quarantineAndScanDocument(
  deps: DocumentStorageDependencies,
  input: { actor: DocumentActor; uploadId: string; documentId: string; subjectId: string; bytes: Uint8Array; contentType: string; classification: "confidential" | "restricted" },
): Promise<DocumentOperation> {
  const { actor } = input;
  if (!actor.active || !actor.mfaEnrolled || !actor.userId.trim() || !actor.organisationId.trim() ||
      !input.uploadId.trim() || !input.documentId.trim() || !input.subjectId.trim() ||
      !(input.bytes instanceof Uint8Array) || input.bytes.byteLength === 0 ||
      input.bytes.byteLength > MAX_DOCUMENT_BYTES ||
      !["application/pdf", "image/jpeg", "image/png"].includes(input.contentType) ||
      sniffDocumentContentType(input.bytes) !== input.contentType) {
    return { ok: false, reason: "INVALID_INPUT" };
  }
  let quarantined: QuarantinedObject;
  try {
    quarantined = await deps.storage.putInQuarantine({
      organisationId: actor.organisationId, uploadId: input.uploadId,
      bytes: input.bytes, declaredContentType: input.contentType,
    });
  } catch {
    return { ok: false, reason: "STORAGE_FAILED" };
  }
  const actualSha256 = await sha256Hex(input.bytes);
  if (!/^[a-f0-9]{64}$/i.test(quarantined.sha256) || quarantined.sha256.toLowerCase() !== actualSha256 ||
      !Number.isSafeInteger(quarantined.sizeBytes) || quarantined.sizeBytes !== input.bytes.byteLength ||
      quarantined.contentType !== input.contentType || !quarantined.objectKey.trim()) {
    return { ok: false, reason: "DOCUMENT_UNAVAILABLE" };
  }
  try {
    await deps.documents.insertQuarantined({
      id: input.documentId, organisationId: actor.organisationId, subjectId: input.subjectId,
      objectKey: quarantined.objectKey, sha256: quarantined.sha256.toLowerCase(),
      contentType: quarantined.contentType, sizeBytes: quarantined.sizeBytes,
      classification: input.classification,
    });
  } catch {
    return { ok: false, reason: "DOCUMENT_UNAVAILABLE" };
  }
  let result: "clean" | "infected" | "error";
  try { result = await deps.storage.scan(quarantined.objectKey); }
  catch { result = "error"; }
  if (result !== "clean") {
    try { await deps.documents.markScanResult({ organisationId: actor.organisationId, documentId: input.documentId, result }); } catch { /* remains quarantined */ }
    return { ok: false, reason: "SCAN_FAILED" };
  }
  try {
    const promoted = await deps.storage.promoteCleanObject({
      organisationId: actor.organisationId, quarantineObjectKey: quarantined.objectKey,
      documentId: input.documentId,
    });
    if (!promoted.objectKey.trim()) return { ok: false, reason: "STORAGE_FAILED" };
    await deps.documents.markScanResult({
      organisationId: actor.organisationId, documentId: input.documentId,
      result: "clean", promotedObjectKey: promoted.objectKey,
    });
  } catch {
    return { ok: false, reason: "STORAGE_FAILED" };
  }
  return { ok: true, documentId: input.documentId, scan: "clean" };
}

/** Audits before URL creation; URLs are single-object and capped at 60 seconds. */
export async function createDocumentDownload(
  deps: DocumentStorageDependencies,
  input: { actor: DocumentActor; documentId: string },
): Promise<DocumentOperation> {
  if (!input.documentId.trim() || !input.actor.organisationId.trim()) return { ok: false, reason: "INVALID_INPUT" };
  let document: DocumentMetadata | null;
  try {
    document = await deps.documents.findById({ organisationId: input.actor.organisationId, documentId: input.documentId });
  } catch {
    return { ok: false, reason: "DOCUMENT_UNAVAILABLE" };
  }
  if (!document) return { ok: false, reason: "DOCUMENT_UNAVAILABLE" };
  const decision = authoriseDocumentRead(input.actor, document);
  if (!decision.ok) return { ok: false, reason: decision.reason };
  try {
    await deps.audit.append({
      organisationId: input.actor.organisationId, actorUserId: input.actor.userId,
      event: "DOCUMENT_DOWNLOAD_AUTHORISED", documentId: document.id,
      occurredAt: (deps.now ?? (() => new Date()))().toISOString(),
    });
  } catch {
    return { ok: false, reason: "AUDIT_FAILED" };
  }
  try {
    const downloadUrl = await deps.storage.createShortLivedReadUrl({
      objectKey: decision.objectKey, expiresInSeconds: 60,
    });
    if (!/^https:\/\//i.test(downloadUrl)) return { ok: false, reason: "STORAGE_FAILED" };
    return { ok: true, documentId: document.id, downloadUrl, expiresInSeconds: 60 };
  } catch {
    return { ok: false, reason: "STORAGE_FAILED" };
  }
}
