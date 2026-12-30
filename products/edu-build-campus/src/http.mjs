import { PrivateDocumentError } from './private-documents.mjs';
import { EduBuildDataError } from './postgres.mjs';
import {
  IdentityError,
  assertPermission,
  resolveInstitutionPrincipal,
} from './identity.mjs';

const API_ROOT = '/api/edu-build/v1';
const APPLICATION_DECISIONS = new Set(['accepted', 'conditionally_accepted', 'declined', 'documents_required']);

function json(data, status = 200, headers = {}) {
  const result = new Headers(headers);
  result.set('content-type', 'application/json; charset=utf-8');
  result.set('cache-control', 'no-store');
  result.set('x-content-type-options', 'nosniff');
  result.set('referrer-policy', 'no-referrer');
  return new Response(JSON.stringify(data), { status, headers: result });
}

function sameOrigin(request, url) {
  const origin = request.headers.get('origin');
  return Boolean(origin && origin === url.origin && request.headers.get('sec-fetch-site') !== 'cross-site');
}

async function readJson(request, maxBytes = 8192) {
  if (!(request.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
    throw new IdentityError('A JSON request body is required.', 415, 'JSON_REQUIRED');
  }
  const declaredLength = Number(request.headers.get('content-length') || '0');
  if (declaredLength > maxBytes) throw new IdentityError('Request body is too large.', 413, 'BODY_TOO_LARGE');
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maxBytes) {
    throw new IdentityError('Request body is too large.', 413, 'BODY_TOO_LARGE');
  }
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Object required');
    return body;
  } catch {
    throw new IdentityError('Request body is not valid JSON.', 400, 'INVALID_JSON');
  }
}

async function readBytes(request, maxBytes = 10 * 1024 * 1024) {
  const declaredLength = Number(request.headers.get('content-length') || '0');
  if (declaredLength > maxBytes) {
    throw new IdentityError('Document exceeds the 10 MB limit.', 413, 'DOCUMENT_TOO_LARGE');
  }
  if (!request.body) throw new IdentityError('Document body is required.', 400, 'DOCUMENT_BODY_REQUIRED');
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new IdentityError('Document exceeds the 10 MB limit.', 413, 'DOCUMENT_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) throw new IdentityError('Document body is empty.', 400, 'DOCUMENT_BODY_REQUIRED');
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function principalFor(request, dependencies) {
  return resolveInstitutionPrincipal({
    request,
    expectedTenantId: dependencies.tenantId,
    verifier: dependencies.verifier,
    directory: dependencies.directory,
    now: dependencies.clock?.() ?? new Date(),
  });
}

/**
 * Framework-neutral EDU-BUILD API router. Production adapters are injected:
 * Registry/FORTRESS verifier, EDU-BUILD PostgreSQL directory/catalogue,
 * private object storage and audited application services.
 *
 * Public admissions stay disabled unless an approved privacy notice, limiter
 * and transactional application service are all configured.
 */
export function createEduBuildApi(dependencies) {
  if (!dependencies?.tenantId) throw new TypeError('Institution tenantId is required.');
  if (!dependencies.database) throw new TypeError('Institution database adapter is required.');

  return async function handleEduBuildRequest(request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(API_ROOT)) return null;

    try {
      if (request.method === 'GET' && url.pathname === API_ROOT + '/health') {
        return json({ ok: true, service: 'EDU-BUILD Digital Campus', mode: 'api-adapter' });
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/catalogue') {
        if (typeof dependencies.database.listPublicCatalogue !== 'function') {
          return json({ ok: false, error: 'Public programme directory is unavailable.' }, 503);
        }
        const programmes = await dependencies.database.listPublicCatalogue(dependencies.tenantId);
        return json({ ok: true, programmes: programmes ?? [] });
      }

      const programmeMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/catalogue/([^/]+)$'));
      if (request.method === 'GET' && programmeMatch) {
        if (typeof dependencies.database.getPublicProgramme !== 'function') {
          return json({ ok: false, error: 'Programme directory is unavailable.' }, 503);
        }
        const code = decodeURIComponent(programmeMatch[1]);
        const programme = await dependencies.database.getPublicProgramme(dependencies.tenantId, code);
        return programme
          ? json({ ok: true, programme })
          : json({ ok: false, error: 'Programme not found.' }, 404);
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/applications') {
        if (!dependencies.admissionsEnabled || !dependencies.privacyNoticeVersion
          || typeof dependencies.services?.createApplication !== 'function'
          || typeof dependencies.services?.rateLimit !== 'function') {
          return json({ ok: false, error: 'Digital admissions are not open yet.' }, 503);
        }
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
        if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
          return json({ ok: false, error: 'A valid Idempotency-Key header is required.' }, 400);
        }
        const body = await readJson(request);
        const applicantName = typeof body.applicant_name === 'string' ? body.applicant_name.trim() : '';
        const applicantEmail = typeof body.applicant_email === 'string' ? body.applicant_email.trim().toLowerCase() : '';
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const intakeCode = typeof body.intake_code === 'string' ? body.intake_code.trim() : '';
        if (!applicantName || applicantName.length > 160
          || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicantEmail) || applicantEmail.length > 254
          || !programmeCode || programmeCode.length > 80
          || !intakeCode || intakeCode.length > 40) {
          return json({ ok: false, error: 'Required application fields are invalid.' }, 400);
        }
        if (body.consent !== true || body.privacy_notice_version !== dependencies.privacyNoticeVersion) {
          return json({ ok: false, error: 'Current privacy notice acknowledgement is required.' }, 400);
        }
        const limited = await dependencies.services.rateLimit({ request, scope: 'public-admissions-intake' });
        if (!limited?.allowed) return json({ ok: false, error: 'Too many application attempts. Please try again later.' }, 429);
        const result = await dependencies.services.createApplication({
          tenantId: dependencies.tenantId,
          idempotencyKey,
          applicantName,
          applicantEmail,
          programmeCode,
          intakeCode,
          privacyNoticeVersion: dependencies.privacyNoticeVersion,
          consent: true,
        });
        return json({ ok: true, application: result }, 201);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/me') {
        const principal = await principalFor(request, dependencies);
        return json({
          ok: true,
          user: {
            id: principal.userId,
            role: principal.role,
            tenant_id: principal.tenantId,
          },
        });
      }

      const uploadMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents$'));
      if (request.method === 'POST' && uploadMatch) {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadApplicationDocument !== 'function') {
          return json({ ok: false, error: 'Private document upload is not connected.' }, 503);
        }
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const documentType = request.headers.get('x-document-type')?.trim() ?? '';
        const bytes = await readBytes(request);
        const document = await dependencies.services.uploadApplicationDocument({
          principal,
          tenantId: principal.tenantId,
          applicationId: decodeURIComponent(uploadMatch[1]),
          documentType,
          mediaType,
          bytes,
        });
        return json({ ok: true, document }, 201);
      }

      const documentReadMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/documents/([^/]+)$'));
      if (request.method === 'GET' && documentReadMatch) {
        const principal = await principalFor(request, dependencies);
        if (typeof dependencies.services?.createApplicationDocumentRead !== 'function') {
          return json({ ok: false, error: 'Private document access is not connected.' }, 503);
        }
        const access = await dependencies.services.createApplicationDocumentRead({
          principal,
          tenantId: principal.tenantId,
          documentId: decodeURIComponent(documentReadMatch[1]),
        });
        return json({ ok: true, document: access });
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/me/dashboard') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'profile:read:self');
        if (typeof dependencies.database.getStudentDashboard !== 'function') {
          return json({ ok: false, error: 'Student dashboard is not connected.' }, 503);
        }
        const dashboard = await dependencies.database.getStudentDashboard({
          tenantId: principal.tenantId,
          userId: principal.userId,
        });
        return dashboard
          ? json({ ok: true, dashboard })
          : json({ ok: false, error: 'Student record not found.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/me/enrolments') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'enrolment:read:self');
        if (typeof dependencies.database.listOwnEnrolments !== 'function') {
          return json({ ok: false, error: 'Student enrolments are not connected.' }, 503);
        }
        const enrolments = await dependencies.database.listOwnEnrolments({
          tenantId: principal.tenantId,
          userId: principal.userId,
        });
        return json({ ok: true, enrolments: enrolments ?? [] });
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/me/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.listStudentCourses !== 'function') {
          return json({ ok: false, error: 'Student course directory is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStudentCourses({
          tenantId: principal.tenantId,
          userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId,
          actorUserId: principal.userId,
        });
        return json({ ok: true, applications: result ?? [] });
      }

      const decisionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/applications/([^/]+)/decision$'));
      if (request.method === 'POST' && decisionMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:decide');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.decideApplication !== 'function') {
          return json({ ok: false, error: 'Admissions decision service is unavailable.' }, 503);
        }
        const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
        if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
          return json({ ok: false, error: 'A valid Idempotency-Key header is required.' }, 400);
        }
        const body = await readJson(request);
        const decision = typeof body.decision === 'string' ? body.decision : '';
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        if (!APPLICATION_DECISIONS.has(decision) || reason.length < 10 || reason.length > 2000) {
          return json({ ok: false, error: 'A valid decision and reason are required.' }, 400);
        }
        const result = await dependencies.services.decideApplication({
          tenantId: principal.tenantId,
          actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]),
          idempotencyKey,
          decision,
          reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId,
          userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal,
                tenantId: principal.tenantId,
                lessonId: lesson.id,
                objectKey: lesson.contentObjectKey,
              });
              lesson.resource = access ? { url: access.url, expiresAt: access.expiresAt } : null;
              lesson.resourceStatus = access ? 'available' : 'unavailable';
            } else {
              lesson.resource = null;
              lesson.resourceStatus = 'not_connected';
            }
            delete lesson.contentObjectKey;
          }
        }
        return json({ ok: true, course });
      }

      if (request.method === 'POST' && url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId,
          actorUserId: principal.userId,
        });
        return json({ ok: true, applications: result ?? [] });
      }

      const decisionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/applications/([^/]+)/decision$'));
      if (request.method === 'POST' && decisionMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:decide');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.decideApplication !== 'function') {
          return json({ ok: false, error: 'Admissions decision service is unavailable.' }, 503);
        }
        const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
        if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
          return json({ ok: false, error: 'A valid Idempotency-Key header is required.' }, 400);
        }
        const body = await readJson(request);
        const decision = typeof body.decision === 'string' ? body.decision : '';
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        if (!APPLICATION_DECISIONS.has(decision) || reason.length < 10 || reason.length > 2000) {
          return json({ ok: false, error: 'A valid decision and reason are required.' }, 400);
        }
        const result = await dependencies.services.decideApplication({
          tenantId: principal.tenantId,
          actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]),
          idempotencyKey,
          decision,
          reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
))) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const match = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId,
          actorUserId: principal.userId,
        });
        return json({ ok: true, applications: result ?? [] });
      }

      const decisionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/applications/([^/]+)/decision$'));
      if (request.method === 'POST' && decisionMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:decide');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.decideApplication !== 'function') {
          return json({ ok: false, error: 'Admissions decision service is unavailable.' }, 503);
        }
        const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
        if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
          return json({ ok: false, error: 'A valid Idempotency-Key header is required.' }, 400);
        }
        const body = await readJson(request);
        const decision = typeof body.decision === 'string' ? body.decision : '';
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        if (!APPLICATION_DECISIONS.has(decision) || reason.length < 10 || reason.length > 2000) {
          return json({ ok: false, error: 'A valid decision and reason are required.' }, 400);
        }
        const result = await dependencies.services.decideApplication({
          tenantId: principal.tenantId,
          actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]),
          idempotencyKey,
          decision,
          reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
));
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId,
          userId: principal.userId,
          lessonId: decodeURIComponent(match[1]),
          progressPercent,
          lastPositionSeconds,
        });
        return progress
          ? json({ ok: true, progress })
          : json({ ok: false, error: 'Lesson is not available to this student.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/me/assignments') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.listStudentAssignments !== 'function') {
          return json({ ok: false, error: 'Student assignments are not connected.' }, 503);
        }
        const assignments = await dependencies.database.listStudentAssignments({
          tenantId: principal.tenantId,
          userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:read:self');
        if (typeof dependencies.database.listStudentResults !== 'function') {
          return json({ ok: false, error: 'Student results are not connected.' }, 503);
        }
        const results = await dependencies.database.listStudentResults({
          tenantId: principal.tenantId,
          userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId,
          actorUserId: principal.userId,
        });
        return json({ ok: true, applications: result ?? [] });
      }

      const decisionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/applications/([^/]+)/decision$'));
      if (request.method === 'POST' && decisionMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:decide');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.decideApplication !== 'function') {
          return json({ ok: false, error: 'Admissions decision service is unavailable.' }, 503);
        }
        const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
        if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
          return json({ ok: false, error: 'A valid Idempotency-Key header is required.' }, 400);
        }
        const body = await readJson(request);
        const decision = typeof body.decision === 'string' ? body.decision : '';
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        if (!APPLICATION_DECISIONS.has(decision) || reason.length < 10 || reason.length > 2000) {
          return json({ ok: false, error: 'A valid decision and reason are required.' }, 400);
        }
        const result = await dependencies.services.decideApplication({
          tenantId: principal.tenantId,
          actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]),
          idempotencyKey,
          decision,
          reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
));
      if (request.method === 'POST' && submissionMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:submit');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.submitStudentAssignment !== 'function') {
          return json({ ok: false, error: 'Assessment submission service is not connected.' }, 503);
        }
        const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
        if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
          return json({ ok: false, error: 'A valid Idempotency-Key header is required.' }, 400);
        }
        const body = await readJson(request, 200000);
        const submission = await dependencies.database.submitStudentAssignment({
          tenantId: principal.tenantId,
          userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text,
          idempotencyKey,
        });
        if (!submission) return json({ ok: false, error: 'Assignment is not available to this student.' }, 404);
        return json({ ok: true, submission }, submission.replayed ? 200 : 201);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/me/results') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:read:self');
        if (typeof dependencies.database.listStudentResults !== 'function') {
          return json({ ok: false, error: 'Student results are not connected.' }, 503);
        }
        const results = await dependencies.database.listStudentResults({
          tenantId: principal.tenantId,
          userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId,
          actorUserId: principal.userId,
        });
        return json({ ok: true, applications: result ?? [] });
      }

      const decisionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/applications/([^/]+)/decision$'));
      if (request.method === 'POST' && decisionMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:decide');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.decideApplication !== 'function') {
          return json({ ok: false, error: 'Admissions decision service is unavailable.' }, 503);
        }
        const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
        if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
          return json({ ok: false, error: 'A valid Idempotency-Key header is required.' }, 400);
        }
        const body = await readJson(request);
        const decision = typeof body.decision === 'string' ? body.decision : '';
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        if (!APPLICATION_DECISIONS.has(decision) || reason.length < 10 || reason.length > 2000) {
          return json({ ok: false, error: 'A valid decision and reason are required.' }, 400);
        }
        const result = await dependencies.services.decideApplication({
          tenantId: principal.tenantId,
          actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]),
          idempotencyKey,
          decision,
          reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
