import {
  IdentityError,
  assertAssignedToPrincipal,
  assertPermission,
  assertSelfOrPermission,
  assertTenantScope,
} from './identity.mjs';

const ALLOWED_TYPES = new Set([
  'identity_document',
  'proof_of_address',
  'academic_record',
  'workplace_logbook',
  'other_supporting_document',
]);
const ALLOWED_MEDIA = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const MAX_BYTES = 10 * 1024 * 1024;

export class PrivateDocumentError extends Error {
  constructor(message, status = 400, code = 'DOCUMENT_INVALID') {
    super(message);
    this.name = 'PrivateDocumentError';
    this.status = status;
    this.code = code;
  }
}

function matchesSignature(bytes, mediaType) {
  if (mediaType === 'application/pdf') {
    return bytes.length >= 5
      && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44
      && bytes[3] === 0x46 && bytes[4] === 0x2d;
  }
  if (mediaType === 'image/png') {
    return bytes.length >= 8
      && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e
      && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a
      && bytes[6] === 0x1a && bytes[7] === 0x0a;
  }
  if (mediaType === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  return false;
}

async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function requireDependencies({ repository, objectStore, scanner }) {
  if (!repository || typeof repository.withTenantTransaction !== 'function'
    || typeof repository.getApplicationForApplicant !== 'function'
    || typeof repository.getDocumentAccessContext !== 'function'
    || typeof repository.createApplicationDocument !== 'function'
    || typeof repository.appendAuditEvent !== 'function') {
    throw new PrivateDocumentError('Institutional document repository is unavailable.', 503, 'DOCUMENT_REPOSITORY_UNAVAILABLE');
  }
  if (!objectStore || typeof objectStore.putPrivate !== 'function'
    || typeof objectStore.createPrivateReadUrl !== 'function'
    || typeof objectStore.deletePrivate !== 'function') {
    throw new PrivateDocumentError('Private object storage is unavailable.', 503, 'PRIVATE_STORAGE_UNAVAILABLE');
  }
  if (!scanner || typeof scanner.scan !== 'function') {
    throw new PrivateDocumentError('Mandatory document scanning is unavailable.', 503, 'DOCUMENT_SCANNER_UNAVAILABLE');
  }
}

/**
 * Stores an applicant/student document in private object storage and records
 * only private object metadata in PostgreSQL. The institution repository must
 * re-check application ownership and state inside its tenant transaction.
 */
export async function uploadApplicationDocument({
  principal,
  tenantId,
  applicationId,
  documentType,
  mediaType,
  bytes,
  repository,
  objectStore,
  scanner,
  clock = () => new Date(),
}) {
  requireDependencies({ repository, objectStore, scanner });
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'document:upload:self');

  if (!applicationId || typeof applicationId !== 'string' || applicationId.length > 128) {
    throw new PrivateDocumentError('A valid application reference is required.');
  }
  if (!ALLOWED_TYPES.has(documentType)) throw new PrivateDocumentError('Document type is not allowed.');
  if (!ALLOWED_MEDIA.has(mediaType)) throw new PrivateDocumentError('File type is not allowed.');
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    throw new PrivateDocumentError('Document must be a non-empty file no larger than 10 MB.');
  }
  if (!matchesSignature(bytes, mediaType)) {
    throw new PrivateDocumentError('File content does not match the declared media type.');
  }

  const application = await repository.getApplicationForApplicant({
    tenantId,
    applicationId,
    applicantUserId: principal.userId,
  });
  if (!application || application.applicantUserId !== principal.userId) {
    throw new IdentityError('You may upload documents only to your own application.', 403, 'APPLICATION_OWNER_REQUIRED');
  }
  if (!['draft', 'documents_required'].includes(application.applicationStatus)) {
    throw new PrivateDocumentError('Documents cannot be added to this application at its current status.', 409, 'APPLICATION_NOT_EDITABLE');
  }
  if (!application.privacyNoticeVersion || !application.consentAt) {
    throw new PrivateDocumentError('A recorded privacy notice acknowledgement is required before document upload.', 403, 'PRIVACY_ACKNOWLEDGEMENT_REQUIRED');
  }

  const checksum = await sha256(bytes);
  const scan = await scanner.scan({ bytes, mediaType, sha256: checksum });
  if (!scan || scan.status !== 'clean') {
    throw new PrivateDocumentError('The document did not pass the required security scan.', 422, 'DOCUMENT_SCAN_REJECTED');
  }

  const objectKey = `edu-build/${tenantId}/${crypto.randomUUID()}`;
  let stored = false;
  try {
    await objectStore.putPrivate({
      key: objectKey,
      bytes,
      mediaType,
      sha256: checksum,
      metadata: { tenantId, documentType },
    });
    stored = true;

    const createdAt = clock().toISOString();
    const document = await repository.withTenantTransaction(
      { tenantId, userId: principal.userId },
      async (transaction) => {
        const created = await repository.createApplicationDocument(transaction, {
          tenantId,
          applicationId,
          documentType,
          objectKey,
          sha256: checksum,
          mediaType,
          fileSizeBytes: bytes.byteLength,
          verificationStatus: 'pending',
          createdAt,
        });
        await repository.appendAuditEvent(transaction, {
          tenantId,
          actorUserId: principal.userId,
          eventType: 'application.document.uploaded',
          entityType: 'application_document',
          entityId: created.id,
          occurredAt: createdAt,
          eventData: { applicationId, documentType, sha256: checksum, fileSizeBytes: bytes.byteLength },
        });
        return created;
      },
    );
    return {
      id: document.id,
      applicationId,
      documentType,
      sha256: checksum,
      fileSizeBytes: bytes.byteLength,
      verificationStatus: 'pending',
      createdAt,
    };
  } catch (error) {
    if (stored) {
      try { await objectStore.deletePrivate({ key: objectKey }); } catch { /* orphan cleanup is retried by storage reconciliation */ }
    }
    throw error;
  }
}

/**
 * Issues a short-lived private read URL only after ownership or assigned-staff
 * authorization. Permanent/public URLs are never created or persisted.
 */
export async function createApplicationDocumentRead({
  principal,
  tenantId,
  documentId,
  repository,
  objectStore,
  clock = () => new Date(),
  expiresInSeconds = 60,
}) {
  if (!repository || typeof repository.getDocumentAccessContext !== 'function'
    || typeof repository.appendAuditEvent !== 'function') {
    throw new PrivateDocumentError('Institutional document repository is unavailable.', 503, 'DOCUMENT_REPOSITORY_UNAVAILABLE');
  }
  if (!objectStore || typeof objectStore.createPrivateReadUrl !== 'function') {
    throw new PrivateDocumentError('Private object storage is unavailable.', 503, 'PRIVATE_STORAGE_UNAVAILABLE');
  }
  assertTenantScope(principal, tenantId);
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 15 || expiresInSeconds > 300) {
    throw new PrivateDocumentError('Private document links must expire within five minutes.');
  }

  const context = await repository.getDocumentAccessContext({ tenantId, documentId, userId: principal.userId });
  if (!context?.document || !context?.application) {
    throw new IdentityError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
  }
  if (principal.role === 'student' || principal.role === 'applicant') {
    assertPermission(principal, 'document:read:self');
    assertSelfOrPermission(principal, context.application.applicantUserId, 'document:verify');
  } else {
    assertAssignedToPrincipal(principal, context.assignedStaffUserIds, 'document:verify:assigned');
  }

  const signed = await objectStore.createPrivateReadUrl({
    key: context.document.objectKey,
    expiresInSeconds,
  });
  if (!signed?.url || !signed?.expiresAt) {
    throw new PrivateDocumentError('Private document link could not be created.', 503, 'PRIVATE_READ_URL_UNAVAILABLE');
  }

  const occurredAt = clock().toISOString();
  await repository.withTenantTransaction(
    { tenantId, userId: principal.userId },
    (transaction) => repository.appendAuditEvent(transaction, {
      tenantId,
      actorUserId: principal.userId,
      eventType: 'application.document.accessed',
      entityType: 'application_document',
      entityId: documentId,
      occurredAt,
      eventData: { purpose: 'authorised-private-read' },
    }),
  );

  return { url: signed.url, expiresAt: signed.expiresAt };
}

export { ALLOWED_TYPES, ALLOWED_MEDIA, MAX_BYTES };
