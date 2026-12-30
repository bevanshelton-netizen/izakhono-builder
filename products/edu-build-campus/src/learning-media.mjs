import { assertAnyPermission, assertAssignedToPrincipal, assertPermission, assertSelfOrPermission, assertTenantScope } from './identity.mjs';
import { EduBuildDataError } from './postgres.mjs';

const STUDENT_MEDIA = new Set(['application/pdf','image/jpeg','image/png']);
const LESSON_MEDIA = new Set([...STUDENT_MEDIA,'video/mp4','audio/mpeg','audio/wav']);
const MAX_STUDENT_BYTES = 10 * 1024 * 1024;
const MAX_LESSON_BYTES = 100 * 1024 * 1024;

export class EduBuildLearningMediaError extends Error {
  constructor(message, status = 400, code = 'LEARNING_MEDIA_INVALID') {
    super(message);
    this.name = 'EduBuildLearningMediaError';
    this.status = status;
    this.code = code;
  }
}

async function checksum(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2,'0')).join('');
}

function matchesSignature(bytes, mediaType) {
  if (mediaType === 'application/pdf') return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
  if (mediaType === 'image/png') return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  if (mediaType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mediaType === 'video/mp4') return bytes.length >= 12 && String.fromCharCode(...bytes.slice(4,8)) === 'ftyp';
  if (mediaType === 'audio/wav') return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WAVE';
  if (mediaType === 'audio/mpeg') return bytes.length >= 3 && (
    String.fromCharCode(...bytes.slice(0,3)) === 'ID3'
    || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  );
  return false;
}

function requireStorage({ repository, objectStore, scanner, methods }) {
  if (!repository || methods.some((name) => typeof repository[name] !== 'function')) {
    throw new EduBuildLearningMediaError('Learning media repository is unavailable.',503,'LEARNING_MEDIA_REPOSITORY_UNAVAILABLE');
  }
  if (!objectStore || typeof objectStore.putPrivate !== 'function' || typeof objectStore.deletePrivate !== 'function'
    || typeof objectStore.createPrivateReadUrl !== 'function') {
    throw new EduBuildLearningMediaError('IZAKHONO private learning storage is unavailable.',503,'LEARNING_MEDIA_STORAGE_UNAVAILABLE');
  }
  if (!scanner || typeof scanner.scan !== 'function') {
    throw new EduBuildLearningMediaError('Mandatory learning media scanning is unavailable.',503,'LEARNING_MEDIA_SCANNER_UNAVAILABLE');
  }
}

async function storeScanned({ tenantId, namespace, bytes, mediaType, maxBytes, allowedTypes, objectStore, scanner }) {
  if (!allowedTypes.has(mediaType)) throw new EduBuildLearningMediaError('This learning file type is not allowed.',400,'LEARNING_MEDIA_TYPE_INVALID');
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > maxBytes) {
    throw new EduBuildLearningMediaError('The learning file is empty or exceeds the permitted size.',400,'LEARNING_MEDIA_SIZE_INVALID');
  }
  if (!matchesSignature(bytes,mediaType)) throw new EduBuildLearningMediaError('File content does not match the declared media type.',400,'LEARNING_MEDIA_SIGNATURE_INVALID');
  const sha256 = await checksum(bytes);
  const scan = await scanner.scan({ bytes, mediaType, sha256 });
  if (!scan || scan.status !== 'clean') throw new EduBuildLearningMediaError('The learning file did not pass the required security scan.',422,'LEARNING_MEDIA_SCAN_REJECTED');
  const key = 'edu-build/' + tenantId + '/' + namespace + '/' + crypto.randomUUID();
  await objectStore.putPrivate({ key, bytes, mediaType, sha256, metadata:{tenantId,namespace} });
  return { key, sha256 };
}

export async function uploadAssessmentSubmissionAttachment({
  principal, tenantId, submissionId, mediaType, bytes, repository, objectStore, scanner, clock=()=>new Date(),
}) {
  requireStorage({repository,objectStore,scanner,methods:['createAssessmentAttachment']});
  assertTenantScope(principal,tenantId);
  assertPermission(principal,'assessment:submit');
  if (typeof submissionId !== 'string' || !submissionId.trim() || submissionId.length > 128) {
    throw new EduBuildLearningMediaError('A valid assessment submission reference is required.');
  }
  const stored=await storeScanned({tenantId,namespace:'assessment',bytes,mediaType,maxBytes:MAX_STUDENT_BYTES,allowedTypes:STUDENT_MEDIA,objectStore,scanner});
  try {
    const uploadedAt=clock().toISOString();
    const attachment=await repository.createAssessmentAttachment({
      tenantId,userId:principal.userId,submissionId,objectKey:stored.key,
      sha256:stored.sha256,mediaType,fileSizeBytes:bytes.byteLength,uploadedAt,
    });
    return {id:attachment.id,submissionId,sha256:stored.sha256,mediaType,fileSizeBytes:bytes.byteLength,uploadedAt};
  } catch(error) {
    try { await objectStore.deletePrivate({key:stored.key}); } catch { /* orphan reconciliation retries */ }
    throw error;
  }
}

export async function createAssessmentSubmissionAttachmentRead({
  principal,tenantId,attachmentId,repository,objectStore,clock=()=>new Date(),expiresInSeconds=60,
}) {
  if(!repository||typeof repository.getAssessmentAttachmentAccessContext!=='function'||typeof repository.recordPrivateMediaAccess!=='function') {
    throw new EduBuildLearningMediaError('Assessment attachment access repository is unavailable.',503,'LEARNING_MEDIA_REPOSITORY_UNAVAILABLE');
  }
  if(!objectStore||typeof objectStore.createPrivateReadUrl!=='function') {
    throw new EduBuildLearningMediaError('IZAKHONO private storage is unavailable.',503,'LEARNING_MEDIA_STORAGE_UNAVAILABLE');
  }
  assertTenantScope(principal,tenantId);
  const context=await repository.getAssessmentAttachmentAccessContext({tenantId,attachmentId,userId:principal.userId});
  if(!context) throw new EduBuildDataError('Assessment attachment was not found.',404,'ASSESSMENT_ATTACHMENT_NOT_FOUND');
  if(principal.role==='student') {
    assertPermission(principal,'assessment:read:self');
    assertSelfOrPermission(principal,context.studentUserId,'assessment:read:assigned');
  } else {
    assertAssignedToPrincipal(principal,context.assignedStaffUserIds,'assessment:read:assigned');
  }
  if(!Number.isInteger(expiresInSeconds)||expiresInSeconds<15||expiresInSeconds>300) throw new EduBuildLearningMediaError('Private media links must expire within five minutes.');
  const signed=await objectStore.createPrivateReadUrl({key:context.objectKey,expiresInSeconds});
  if(!signed?.url||!signed?.expiresAt) throw new EduBuildLearningMediaError('Private assessment attachment link is unavailable.',503,'LEARNING_MEDIA_READ_UNAVAILABLE');
  await repository.recordPrivateMediaAccess({tenantId,userId:principal.userId,entityType:'assessment_submission_attachment',entityId:attachmentId,occurredAt:clock().toISOString()});
  return {url:signed.url,expiresAt:signed.expiresAt};
}

export async function uploadLessonMediaAsset({
  principal,tenantId,lessonId,mediaType,bytes,repository,objectStore,scanner,clock=()=>new Date(),
}) {
  requireStorage({repository,objectStore,scanner,methods:['createLessonMediaAsset']});
  assertTenantScope(principal,tenantId);
  assertAnyPermission(principal,['lesson:manage:assigned','course:manage']);
  if(typeof lessonId!=='string'||!lessonId.trim()||lessonId.length>128) throw new EduBuildLearningMediaError('A valid lesson reference is required.');
  const stored=await storeScanned({tenantId,namespace:'learning',bytes,mediaType,maxBytes:MAX_LESSON_BYTES,allowedTypes:LESSON_MEDIA,objectStore,scanner});
  try {
    const uploadedAt=clock().toISOString();
    const asset=await repository.createLessonMediaAsset({
      tenantId,userId:principal.userId,lessonId,objectKey:stored.key,
      sha256:stored.sha256,mediaType,fileSizeBytes:bytes.byteLength,uploadedAt,
    });
    return {id:asset.id,lessonId,sha256:stored.sha256,mediaType,fileSizeBytes:bytes.byteLength,uploadedAt};
  } catch(error) {
    try { await objectStore.deletePrivate({key:stored.key}); } catch { /* orphan reconciliation retries */ }
    throw error;
  }
}

export async function createLessonMediaRead({
  principal,tenantId,assetId,repository,objectStore,clock=()=>new Date(),expiresInSeconds=60,
}) {
  if(!repository||typeof repository.getLessonMediaAccessContext!=='function'||typeof repository.recordPrivateMediaAccess!=='function'||!objectStore||typeof objectStore.createPrivateReadUrl!=='function') {
    throw new EduBuildLearningMediaError('Lesson media read service is unavailable.',503,'LESSON_MEDIA_READ_UNAVAILABLE');
  }
  assertTenantScope(principal,tenantId);
  const context=await repository.getLessonMediaAccessContext({tenantId,assetId,userId:principal.userId});
  if(!context) throw new EduBuildDataError('Lesson media asset was not found.',404,'LESSON_MEDIA_NOT_FOUND');
  if(principal.role==='student') {
    assertPermission(principal,'learning:access');
    if(context.lessonStatus!=='published'||!context.studentHasAccess) throw new EduBuildDataError('Lesson media is not available to this student.',403,'LESSON_MEDIA_ACCESS_DENIED');
  } else if (['programme_manager','administrator'].includes(principal.role)) {
    assertPermission(principal,'course:manage');
  } else {
    assertAssignedToPrincipal(principal,context.assignedStaffUserIds,'course:manage:assigned');
  }
  if(!Number.isInteger(expiresInSeconds)||expiresInSeconds<15||expiresInSeconds>300) throw new EduBuildLearningMediaError('Private media links must expire within five minutes.');
  const signed=await objectStore.createPrivateReadUrl({key:context.objectKey,expiresInSeconds});
  if(!signed?.url||!signed?.expiresAt) throw new EduBuildLearningMediaError('Private lesson media link is unavailable.',503,'LESSON_MEDIA_READ_UNAVAILABLE');
  await repository.recordPrivateMediaAccess({tenantId,userId:principal.userId,entityType:'lesson_media_asset',entityId:assetId,occurredAt:clock().toISOString()});
  return {url:signed.url,expiresAt:signed.expiresAt};
}

export async function createLessonContentRead({
  principal,tenantId,lessonId,repository,objectStore,clock=()=>new Date(),expiresInSeconds=60,
}) {
  assertTenantScope(principal,tenantId);
  if(!repository||typeof repository.getLessonContentAccessContext!=='function'
    ||typeof repository.recordPrivateMediaAccess!=='function'
    ||!objectStore||typeof objectStore.createPrivateReadUrl!=='function') {
    throw new EduBuildLearningMediaError('Private lesson content access is unavailable.',503,'LESSON_CONTENT_ACCESS_UNAVAILABLE');
  }
  const context=await repository.getLessonContentAccessContext({
    tenantId,lessonId,userId:principal.userId,
  });
  if(!context?.objectKey) throw new EduBuildLearningMediaError('This lesson has no private legacy content resource.',404,'LESSON_CONTENT_NOT_FOUND');
  if(principal.role==='student') {
    assertPermission(principal,'learning:access');
    if(context.lessonStatus!=='published'||context.courseStatus!=='published'||context.studentHasAccess!==true) {
      throw new EduBuildLearningMediaError('This lesson content is not available to this student.',403,'LESSON_CONTENT_ACCESS_DENIED');
    }
  } else if(['programme_manager','administrator'].includes(principal.role)) {
    assertPermission(principal,'course:manage');
  } else {
    assertAssignedToPrincipal(principal,context.assignedStaffUserIds,'course:manage:assigned');
  }
  if(!Number.isInteger(expiresInSeconds)||expiresInSeconds<15||expiresInSeconds>300) {
    throw new EduBuildLearningMediaError('Private media links must expire within five minutes.');
  }
  const signed=await objectStore.createPrivateReadUrl({key:context.objectKey,expiresInSeconds});
  if(!signed?.url||!signed?.expiresAt) throw new EduBuildLearningMediaError('Private lesson content link is unavailable.',503,'LESSON_CONTENT_READ_UNAVAILABLE');
  await repository.recordPrivateMediaAccess({
    tenantId,userId:principal.userId,entityType:'lesson_content',entityId:lessonId,
    occurredAt:clock().toISOString(),
  });
  return {url:signed.url,expiresAt:signed.expiresAt};
}
