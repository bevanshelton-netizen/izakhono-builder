import { assertPermission, assertTenantScope } from './identity.mjs';

const ALLOWED_MEDIA = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const MAX_BYTES = 10 * 1024 * 1024;

export class WorkplaceEvidenceError extends Error {
  constructor(message, status = 400, code = 'WORKPLACE_EVIDENCE_INVALID') {
    super(message);
    this.name = 'WorkplaceEvidenceError';
    this.status = status;
    this.code = code;
  }
}

function requireDependencies({ repository, objectStore, scanner }) {
  if (!repository || typeof repository.getStudentWorkplaceEvidenceContext !== 'function'
    || typeof repository.attachWorkplaceEvidence !== 'function'
    || typeof repository.getWorkplaceEvidenceAccessContext !== 'function'
    || typeof repository.appendWorkplaceEvidenceAudit !== 'function') {
    throw new WorkplaceEvidenceError('Workplace evidence repository is unavailable.', 503, 'WORKPLACE_EVIDENCE_REPOSITORY_UNAVAILABLE');
  }
  if (!objectStore || typeof objectStore.putPrivate !== 'function'
    || typeof objectStore.deletePrivate !== 'function'
    || typeof objectStore.createPrivateReadUrl !== 'function') {
    throw new WorkplaceEvidenceError('Private evidence storage is unavailable.', 503, 'PRIVATE_STORAGE_UNAVAILABLE');
  }
  if (!scanner || typeof scanner.scan !== 'function') {
    throw new WorkplaceEvidenceError('Mandatory evidence scanning is unavailable.', 503, 'EVIDENCE_SCANNER_UNAVAILABLE');
  }
}

function matchesSignature(bytes, mediaType) {
  if (mediaType === 'application/pdf') return bytes.length >= 5
    && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
  if (mediaType === 'image/png') return bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  if (mediaType === 'image/jpeg') return bytes.length >= 3
    && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return false;
}

async function checksum(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** A student may attach one scanned, private evidence file to their own submitted logbook entry. */
export async function uploadWorkplaceEvidence({
  principal, tenantId, entryId, mediaType, bytes, repository, objectStore, scanner,
  clock = () => new Date(),
}) {
  requireDependencies({ repository, objectStore, scanner });
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'logbook:submit:self');
  if (typeof entryId !== 'string' || !entryId.trim() || entryId.length > 128) {
    throw new WorkplaceEvidenceError('A valid logbook entry reference is required.');
  }
  if (!ALLOWED_MEDIA.has(mediaType)) throw new WorkplaceEvidenceError('Only PDF, JPEG and PNG evidence is accepted.');
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    throw new WorkplaceEvidenceError('Evidence must be a non-empty file no larger than 10 MB.', 413, 'EVIDENCE_SIZE_INVALID');
  }
  if (!matchesSignature(bytes, mediaType)) {
    throw new WorkplaceEvidenceError('Evidence content does not match its declared media type.', 415, 'EVIDENCE_SIGNATURE_INVALID');
  }
  const context = await repository.getStudentWorkplaceEvidenceContext({
    tenantId, entryId, studentUserId: principal.userId,
  });
  if (!context || context.studentUserId !== principal.userId) {
    throw new WorkplaceEvidenceError('Workplace logbook entry not found.', 404, 'LOGBOOK_ENTRY_NOT_FOUND');
  }
  if (context.entryStatus !== 'submitted') {
    throw new WorkplaceEvidenceError('Evidence can be attached only to a submitted logbook entry.', 409, 'LOGBOOK_ENTRY_NOT_SUBMITTED');
  }
  if (context.evidenceObjectKey) {
    throw new WorkplaceEvidenceError('This logbook entry already has evidence attached.', 409, 'EVIDENCE_ALREADY_ATTACHED');
  }

  const sha256 = await checksum(bytes);
  const scan = await scanner.scan({ bytes, mediaType, sha256 });
  if (!scan || scan.status !== 'clean') {
    throw new WorkplaceEvidenceError('The evidence did not pass the required security scan.', 422, 'EVIDENCE_SCAN_REJECTED');
  }
  const objectKey = 'edu-build/' + tenantId + '/workplace/' + crypto.randomUUID();
  let stored = false;
  const uploadedAt = clock().toISOString();
  try {
    await objectStore.putPrivate({
      key: objectKey, bytes, mediaType, sha256,
      metadata: { tenantId, documentType: 'workplace_logbook', entryId },
    });
    stored = true;
    await repository.attachWorkplaceEvidence({
      tenantId, studentUserId: principal.userId, entryId, objectKey, sha256,
      mediaType, fileSizeBytes: bytes.byteLength, uploadedAt,
    });
    return {
      entryId, sha256, mediaType, fileSizeBytes: bytes.byteLength,
      uploadedAt, hasEvidence: true,
    };
  } catch (error) {
    if (stored) {
      try { await objectStore.deletePrivate({ key: objectKey }); } catch { /* storage reconciliation retries orphan cleanup */ }
    }
    throw error;
  }
}

/** Students and the placement's assigned mentor receive short-lived audited reads only. */
export async function createWorkplaceEvidenceRead({
  principal, tenantId, entryId, repository, objectStore, clock = () => new Date(),
  expiresInSeconds = 60,
}) {
  if (!repository || typeof repository.getWorkplaceEvidenceAccessContext !== 'function'
    || typeof repository.appendWorkplaceEvidenceAudit !== 'function') {
    throw new WorkplaceEvidenceError('Workplace evidence repository is unavailable.', 503, 'WORKPLACE_EVIDENCE_REPOSITORY_UNAVAILABLE');
  }
  if (!objectStore || typeof objectStore.createPrivateReadUrl !== 'function') {
    throw new WorkplaceEvidenceError('Private evidence storage is unavailable.', 503, 'PRIVATE_STORAGE_UNAVAILABLE');
  }
  assertTenantScope(principal, tenantId);
  if (principal.role === 'student') assertPermission(principal, 'workplace:read:self');
  else if (principal.role === 'workplace_mentor') assertPermission(principal, 'placement:read:assigned');
  else throw new WorkplaceEvidenceError('This institutional role cannot view workplace evidence.', 403, 'EVIDENCE_ACCESS_DENIED');
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 15 || expiresInSeconds > 300) {
    throw new WorkplaceEvidenceError('Private evidence links must expire within five minutes.');
  }
  if (typeof entryId !== 'string' || !entryId.trim() || entryId.length > 128) {
    throw new WorkplaceEvidenceError('A valid logbook entry reference is required.');
  }
  const context = await repository.getWorkplaceEvidenceAccessContext({ tenantId, entryId, userId: principal.userId });
  if (!context || !context.evidenceObjectKey) {
    throw new WorkplaceEvidenceError('Private workplace evidence was not found.', 404, 'EVIDENCE_NOT_FOUND');
  }
  if (principal.role === 'student') {
    if (context.studentUserId !== principal.userId) {
      throw new WorkplaceEvidenceError('You may view only your own workplace evidence.', 403, 'EVIDENCE_OWNER_REQUIRED');
    }
  } else if (principal.role === 'workplace_mentor') {
    if (context.mentorUserId !== principal.userId) {
      throw new WorkplaceEvidenceError('Only the assigned workplace mentor may view this evidence.', 403, 'ASSIGNED_MENTOR_REQUIRED');
    }
  }
  const signed = await objectStore.createPrivateReadUrl({
    key: context.evidenceObjectKey, expiresInSeconds,
  });
  if (!signed?.url || !signed?.expiresAt) {
    throw new WorkplaceEvidenceError('A private evidence link could not be created.', 503, 'PRIVATE_READ_URL_UNAVAILABLE');
  }
  const accessedAt = clock().toISOString();
  await repository.appendWorkplaceEvidenceAudit({
    tenantId, actorUserId: principal.userId, entryId, eventType: 'workplace.evidence_accessed',
    occurredAt: accessedAt, eventData: { purpose: 'authorised-private-read' },
  });
  return { url: signed.url, expiresAt: signed.expiresAt };
}

export { ALLOWED_MEDIA as WORKPLACE_EVIDENCE_MEDIA, MAX_BYTES as MAX_WORKPLACE_EVIDENCE_BYTES };
