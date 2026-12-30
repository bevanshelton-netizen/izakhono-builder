import { PrivateDocumentError } from './private-documents.mjs';
import { EduBuildDataError } from './postgres.mjs';
import { EduBuildFinanceError } from './finance.mjs';
import { EduBuildSupportError } from './support.mjs';
import { EduBuildWorkplaceError } from './workplace.mjs';
import {
  IdentityError,
  assertPermission,
  assertAnyPermission,
  resolveInstitutionPrincipal,
} from './identity.mjs';

const API_ROOT = '/api/edu-build/v1';
const APPLICATION_DECISIONS = new Set(['accepted', 'conditionally_accepted', 'declined', 'documents_required']);

const DATABASE_POLICY_MESSAGES = new Set([
  'Course cannot be published until its programme is published.',
  'Lesson cannot be published until its course is published.',
  'Assignment cannot be published until its course is published.',
  'A class group cannot open until its course is published.',
  'Class membership requires an active or completed enrolment.',
  'Class membership student and programme must match the enrolment and course.',
  'Lesson progress requires published content and an active course membership.',
  'Assessment submission requires an active course membership.',
  'Assessment score cannot exceed the assignment maximum.',
  'This assessment requires moderation before result release.',
  'Rubric points cannot exceed the criterion maximum.',
  'Only an authorised lecturer or programme manager can be assigned as course lecturer.',
  'Only an authorised assessor or lecturer can be assigned as assessor.',
  'Only quality assurance or an authorised assessor can be assigned as moderator.',
]);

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
          user: { id: principal.userId, role: principal.role, tenant_id: principal.tenantId },
        });
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/me/finance') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'finance:read:self');
        if (typeof dependencies.services?.getStudentFinanceSummary !== 'function') {
          return json({ ok: false, error: 'Student finance is not connected.' }, 503);
        }
        const finance = await dependencies.services.getStudentFinanceSummary({
          principal, tenantId: principal.tenantId,
        });
        return json({ ok: true, finance: finance ?? { invoices: [], payments: [] } });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/me/finance/payment-intents') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'finance:pay:self');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.createStudentPaymentIntent !== 'function') {
          return json({ ok: false, error: 'iKhokha payment initiation is not connected.' }, 503);
        }
        const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
        if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
          return json({ ok: false, error: 'A valid Idempotency-Key header is required.' }, 400);
        }
        const body = await readJson(request, 2048);
        if (Object.keys(body).some((key) => key !== 'invoice_id')
          || typeof body.invoice_id !== 'string' || !body.invoice_id.trim()) {
          return json({ ok: false, error: 'Only a valid invoice_id may be supplied; amount and settlement state are server-controlled.' }, 400);
        }
        const paymentIntent = await dependencies.services.createStudentPaymentIntent({
          principal, tenantId: principal.tenantId,
          invoiceId: body.invoice_id, idempotencyKey,
        });
        return json({ ok: true, paymentIntent }, paymentIntent?.reused ? 200 : 201);
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/webhooks/ikhokha') {
        if (typeof dependencies.services?.processIkhokhaPaymentWebhook !== 'function') {
          return json({ ok: false, error: 'iKhokha callback verification is not connected.' }, 503);
        }
        const body = await readJson(request, 16384);
        const outcome = await dependencies.services.processIkhokhaPaymentWebhook({
          tenantId: dependencies.tenantId,
          body,
          headers: request.headers,
        });
        return json({ ok: true, outcome }, 200);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/me/support-cases') {
        const principal = await principalFor(request, dependencies);
        if (typeof dependencies.services?.listStudentSupportCases !== 'function') {
          return json({ ok: false, error: 'Student support is not connected.' }, 503);
        }
        const cases = await dependencies.services.listStudentSupportCases({ principal, tenantId: principal.tenantId });
        return json({ ok: true, cases });
      }
      if (request.method === 'POST' && url.pathname === API_ROOT + '/me/support-cases') {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.createStudentSupportCase !== 'function') {
          return json({ ok: false, error: 'Student support is not connected.' }, 503);
        }
        const body = await readJson(request, 4096);
        if (Object.keys(body).some((key) => !['category','subject'].includes(key))
          || typeof body.category !== 'string' || typeof body.subject !== 'string') {
          return json({ ok: false, error: 'Only category and subject may be supplied.' }, 400);
        }
        const supportCase = await dependencies.services.createStudentSupportCase({
          principal, tenantId: principal.tenantId, category: body.category, subject: body.subject,
        });
        return json({ ok: true, supportCase }, 201);
      }

      const studentSupportMessages = url.pathname.match(/^\/api\/edu-build\/v1\/me\/support-cases\/([^/]+)\/messages$/);
      if (studentSupportMessages && request.method === 'GET') {
        const principal = await principalFor(request, dependencies);
        if (typeof dependencies.services?.listStudentSupportMessages !== 'function') {
          return json({ ok: false, error: 'Student support messages are not connected.' }, 503);
        }
        const messages = await dependencies.services.listStudentSupportMessages({
          principal, tenantId: principal.tenantId, caseId: decodeURIComponent(studentSupportMessages[1]),
        });
        return json({ ok: true, messages });
      }
      if (studentSupportMessages && request.method === 'POST') {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.postStudentSupportMessage !== 'function') {
          return json({ ok: false, error: 'Student support messages are not connected.' }, 503);
        }
        const body = await readJson(request, 24000);
        if (Object.keys(body).some((key) => key !== 'message_body') || typeof body.message_body !== 'string') {
          return json({ ok: false, error: 'Only message_body may be supplied.' }, 400);
        }
        const message = await dependencies.services.postStudentSupportMessage({
          principal, tenantId: principal.tenantId,
          caseId: decodeURIComponent(studentSupportMessages[1]), messageBody: body.message_body,
        });
        return json({ ok: true, message }, 201);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/support-cases') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'support:manage:assigned');
        if (typeof dependencies.services?.listAssignedSupportCases !== 'function') {
          return json({ ok: false, error: 'Staff support workspace is not connected.' }, 503);
        }
        const cases = await dependencies.services.listAssignedSupportCases({ principal, tenantId: principal.tenantId });
        return json({ ok: true, cases });
      }
      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/support-cases/unassigned') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'support:assign');
        if (typeof dependencies.services?.listUnassignedSupportCases !== 'function') {
          return json({ ok: false, error: 'Support assignment queue is not connected.' }, 503);
        }
        const cases = await dependencies.services.listUnassignedSupportCases({ principal, tenantId: principal.tenantId });
        return json({ ok: true, cases });
      }
      const staffSupportAssignment = url.pathname.match(/^\/api\/edu-build\/v1\/staff\/support-cases\/([^/]+)\/assign$/);
      if (staffSupportAssignment && request.method === 'POST') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'support:assign');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.assignSupportCase !== 'function') {
          return json({ ok: false, error: 'Support assignment is not connected.' }, 503);
        }
        const body = await readJson(request, 2048);
        if (Object.keys(body).some((key) => key !== 'assignee_user_id') || typeof body.assignee_user_id !== 'string') {
          return json({ ok: false, error: 'Only assignee_user_id may be supplied.' }, 400);
        }
        const assigned = await dependencies.services.assignSupportCase({
          principal, tenantId: principal.tenantId,
          caseId: decodeURIComponent(staffSupportAssignment[1]), assigneeUserId: body.assignee_user_id,
        });
        return json({ ok: true, supportCase: assigned });
      }
      const staffSupportMessages = url.pathname.match(/^\/api\/edu-build\/v1\/staff\/support-cases\/([^/]+)\/messages$/);
      if (staffSupportMessages && request.method === 'GET') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'support:manage:assigned');
        if (typeof dependencies.services?.listStaffSupportMessages !== 'function') {
          return json({ ok: false, error: 'Staff support messages are not connected.' }, 503);
        }
        const messages = await dependencies.services.listStaffSupportMessages({
          principal, tenantId: principal.tenantId, caseId: decodeURIComponent(staffSupportMessages[1]),
        });
        return json({ ok: true, messages });
      }
      if (staffSupportMessages && request.method === 'POST') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'support:manage:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.postStaffSupportMessage !== 'function') {
          return json({ ok: false, error: 'Staff support messages are not connected.' }, 503);
        }
        const body = await readJson(request, 24000);
        if (Object.keys(body).some((key) => !['message_body','visibility'].includes(key))
          || typeof body.message_body !== 'string') {
          return json({ ok: false, error: 'Only message_body and visibility may be supplied.' }, 400);
        }
        const message = await dependencies.services.postStaffSupportMessage({
          principal, tenantId: principal.tenantId, caseId: decodeURIComponent(staffSupportMessages[1]),
          messageBody: body.message_body, visibility: body.visibility ?? 'student_and_staff',
        });
        return json({ ok: true, message }, 201);
      }
      const supportResolution = url.pathname.match(/^\/api\/edu-build\/v1\/staff\/support-cases\/([^/]+)\/resolve$/);
      if (supportResolution && request.method === 'POST') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'support:manage:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.resolveAssignedSupportCase !== 'function') {
          return json({ ok: false, error: 'Support case resolution is not connected.' }, 503);
        }
        const resolved = await dependencies.services.resolveAssignedSupportCase({
          principal, tenantId: principal.tenantId, caseId: decodeURIComponent(supportResolution[1]),
        });
        return json({ ok: true, supportCase: resolved });
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/me/workplace-placements') {
        const principal = await principalFor(request, dependencies);
        if (typeof dependencies.services?.listStudentWorkplacePlacements !== 'function') {
          return json({ ok: false, error: 'Student workplace placements are not connected.' }, 503);
        }
        const placements = await dependencies.services.listStudentWorkplacePlacements({
          principal, tenantId: principal.tenantId,
        });
        return json({ ok: true, placements });
      }
      const studentWorkplaceLogbook = url.pathname.match(/^\/api\/edu-build\/v1\/me\/workplace-placements\/([^/]+)\/logbook$/);
      if (studentWorkplaceLogbook && request.method === 'GET') {
        const principal = await principalFor(request, dependencies);
        if (typeof dependencies.services?.listStudentWorkplaceLogbook !== 'function') {
          return json({ ok: false, error: 'Student workplace logbook is not connected.' }, 503);
        }
        const entries = await dependencies.services.listStudentWorkplaceLogbook({
          principal, tenantId: principal.tenantId, placementId: decodeURIComponent(studentWorkplaceLogbook[1]),
        });
        return json({ ok: true, entries });
      }
      if (studentWorkplaceLogbook && request.method === 'POST') {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.submitWorkplaceLogbookEntry !== 'function') {
          return json({ ok: false, error: 'Workplace logbook submission is not connected.' }, 503);
        }
        const body = await readJson(request, 12000);
        if (Object.keys(body).some((key) => !['entry_date','activity_summary','hours_claimed'].includes(key))
          || typeof body.entry_date !== 'string' || typeof body.activity_summary !== 'string'
          || typeof body.hours_claimed !== 'number') {
          return json({ ok: false, error: 'Only entry_date, activity_summary and hours_claimed may be supplied.' }, 400);
        }
        const entry = await dependencies.services.submitWorkplaceLogbookEntry({
          principal, tenantId: principal.tenantId,
          placementId: decodeURIComponent(studentWorkplaceLogbook[1]),
          entryDate: body.entry_date, activitySummary: body.activity_summary,
          hoursClaimed: body.hours_claimed,
        });
        return json({ ok: true, entry }, 201);
      }
      if (request.method === 'GET' && url.pathname === API_ROOT + '/mentor/placements') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'placement:read:assigned');
        if (typeof dependencies.services?.listMentorWorkplacePlacements !== 'function') {
          return json({ ok: false, error: 'Mentor placement workspace is not connected.' }, 503);
        }
        const placements = await dependencies.services.listMentorWorkplacePlacements({
          principal, tenantId: principal.tenantId,
        });
        return json({ ok: true, placements });
      }
      const mentorWorkplaceLogbook = url.pathname.match(/^\/api\/edu-build\/v1\/mentor\/placements\/([^/]+)\/logbook$/);
      if (mentorWorkplaceLogbook && request.method === 'GET') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'placement:read:assigned');
        if (typeof dependencies.services?.listMentorWorkplaceLogbook !== 'function') {
          return json({ ok: false, error: 'Mentor logbook workspace is not connected.' }, 503);
        }
        const entries = await dependencies.services.listMentorWorkplaceLogbook({
          principal, tenantId: principal.tenantId, placementId: decodeURIComponent(mentorWorkplaceLogbook[1]),
        });
        return json({ ok: true, entries });
      }
      const mentorLogbookVerification = url.pathname.match(/^\/api\/edu-build\/v1\/mentor\/logbook\/([^/]+)\/verify$/);
      if (mentorLogbookVerification && request.method === 'POST') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'logbook:verify:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.verifyWorkplaceLogbookEntry !== 'function') {
          return json({ ok: false, error: 'Mentor verification is not connected.' }, 503);
        }
        const body = await readJson(request, 4096);
        if (Object.keys(body).some((key) => key !== 'mentor_comment')
          || (body.mentor_comment !== undefined && typeof body.mentor_comment !== 'string')) {
          return json({ ok: false, error: 'Only mentor_comment may be supplied.' }, 400);
        }
        const entry = await dependencies.services.verifyWorkplaceLogbookEntry({
          principal, tenantId: principal.tenantId,
          entryId: decodeURIComponent(mentorLogbookVerification[1]),
          mentorComment: body.mentor_comment ?? '',
        });
        return json({ ok: true, entry }, 200);
      }

      const workplaceEvidenceUpload = url.pathname.match(new RegExp('^' + API_ROOT + '/me/workplace-logbook/([^/]+)/evidence
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadApplicationDocument !== 'function') {
          return json({ ok: false, error: 'Private document upload is not connected.' }, 503);
        }
        const match = url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents$'));
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const documentType = request.headers.get('x-document-type')?.trim() ?? '';
        const bytes = await readBytes(request);
        const document = await dependencies.services.uploadApplicationDocument({
          principal, tenantId: principal.tenantId,
          applicationId: decodeURIComponent(match[1]), documentType, mediaType, bytes,
        });
        return json({ ok: true, document }, 201);
      }

      const studentWorkplaceEvidenceRead = url.pathname.match(new RegExp('^' + API_ROOT + '/me/workplace-logbook/([^/]+)/evidence
      if (request.method === 'GET' && documentReadMatch) {
        const principal = await principalFor(request, dependencies);
        if (typeof dependencies.services?.createApplicationDocumentRead !== 'function') {
          return json({ ok: false, error: 'Private document access is not connected.' }, 503);
        }
        const access = await dependencies.services.createApplicationDocumentRead({
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
));
      if (workplaceEvidenceUpload && request.method === 'POST') {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadWorkplaceEvidence !== 'function') {
          return json({ ok: false, error: 'Private workplace evidence upload is not connected.' }, 503);
        }
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const bytes = await readBytes(request);
        const evidence = await dependencies.services.uploadWorkplaceEvidence({
          principal, tenantId: principal.tenantId,
          entryId: decodeURIComponent(workplaceEvidenceUpload[1]), mediaType, bytes,
        });
        return json({ ok: true, evidence }, 201);
      }

      if (request.method === 'POST' && url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadApplicationDocument !== 'function') {
          return json({ ok: false, error: 'Private document upload is not connected.' }, 503);
        }
        const match = url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents$'));
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const documentType = request.headers.get('x-document-type')?.trim() ?? '';
        const bytes = await readBytes(request);
        const document = await dependencies.services.uploadApplicationDocument({
          principal, tenantId: principal.tenantId,
          applicationId: decodeURIComponent(match[1]), documentType, mediaType, bytes,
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
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
))) {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadApplicationDocument !== 'function') {
          return json({ ok: false, error: 'Private document upload is not connected.' }, 503);
        }
        const match = url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents$'));
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const documentType = request.headers.get('x-document-type')?.trim() ?? '';
        const bytes = await readBytes(request);
        const document = await dependencies.services.uploadApplicationDocument({
          principal, tenantId: principal.tenantId,
          applicationId: decodeURIComponent(match[1]), documentType, mediaType, bytes,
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
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
));
      const mentorWorkplaceEvidenceRead = url.pathname.match(new RegExp('^' + API_ROOT + '/mentor/logbook/([^/]+)/evidence
      if (request.method === 'GET' && documentReadMatch) {
        const principal = await principalFor(request, dependencies);
        if (typeof dependencies.services?.createApplicationDocumentRead !== 'function') {
          return json({ ok: false, error: 'Private document access is not connected.' }, 503);
        }
        const access = await dependencies.services.createApplicationDocumentRead({
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
));
      if (workplaceEvidenceUpload && request.method === 'POST') {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadWorkplaceEvidence !== 'function') {
          return json({ ok: false, error: 'Private workplace evidence upload is not connected.' }, 503);
        }
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const bytes = await readBytes(request);
        const evidence = await dependencies.services.uploadWorkplaceEvidence({
          principal, tenantId: principal.tenantId,
          entryId: decodeURIComponent(workplaceEvidenceUpload[1]), mediaType, bytes,
        });
        return json({ ok: true, evidence }, 201);
      }

      if (request.method === 'POST' && url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadApplicationDocument !== 'function') {
          return json({ ok: false, error: 'Private document upload is not connected.' }, 503);
        }
        const match = url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents$'));
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const documentType = request.headers.get('x-document-type')?.trim() ?? '';
        const bytes = await readBytes(request);
        const document = await dependencies.services.uploadApplicationDocument({
          principal, tenantId: principal.tenantId,
          applicationId: decodeURIComponent(match[1]), documentType, mediaType, bytes,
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
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
))) {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadApplicationDocument !== 'function') {
          return json({ ok: false, error: 'Private document upload is not connected.' }, 503);
        }
        const match = url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents$'));
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const documentType = request.headers.get('x-document-type')?.trim() ?? '';
        const bytes = await readBytes(request);
        const document = await dependencies.services.uploadApplicationDocument({
          principal, tenantId: principal.tenantId,
          applicationId: decodeURIComponent(match[1]), documentType, mediaType, bytes,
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
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
));
      if (request.method === 'GET' && (studentWorkplaceEvidenceRead || mentorWorkplaceEvidenceRead)) {
        const principal = await principalFor(request, dependencies);
        if (typeof dependencies.services?.createWorkplaceEvidenceRead !== 'function') {
          return json({ ok: false, error: 'Private workplace evidence access is not connected.' }, 503);
        }
        const match = studentWorkplaceEvidenceRead || mentorWorkplaceEvidenceRead;
        const access = await dependencies.services.createWorkplaceEvidenceRead({
          principal, tenantId: principal.tenantId, entryId: decodeURIComponent(match[1]),
        });
        return json({ ok: true, document: access });
      }

      const documentReadMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/documents/([^/]+)
      if (request.method === 'GET' && documentReadMatch) {
        const principal = await principalFor(request, dependencies);
        if (typeof dependencies.services?.createApplicationDocumentRead !== 'function') {
          return json({ ok: false, error: 'Private document access is not connected.' }, 503);
        }
        const access = await dependencies.services.createApplicationDocumentRead({
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
));
      if (workplaceEvidenceUpload && request.method === 'POST') {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadWorkplaceEvidence !== 'function') {
          return json({ ok: false, error: 'Private workplace evidence upload is not connected.' }, 503);
        }
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const bytes = await readBytes(request);
        const evidence = await dependencies.services.uploadWorkplaceEvidence({
          principal, tenantId: principal.tenantId,
          entryId: decodeURIComponent(workplaceEvidenceUpload[1]), mediaType, bytes,
        });
        return json({ ok: true, evidence }, 201);
      }

      if (request.method === 'POST' && url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadApplicationDocument !== 'function') {
          return json({ ok: false, error: 'Private document upload is not connected.' }, 503);
        }
        const match = url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents$'));
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const documentType = request.headers.get('x-document-type')?.trim() ?? '';
        const bytes = await readBytes(request);
        const document = await dependencies.services.uploadApplicationDocument({
          principal, tenantId: principal.tenantId,
          applicationId: decodeURIComponent(match[1]), documentType, mediaType, bytes,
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
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
))) {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadApplicationDocument !== 'function') {
          return json({ ok: false, error: 'Private document upload is not connected.' }, 503);
        }
        const match = url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents$'));
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const documentType = request.headers.get('x-document-type')?.trim() ?? '';
        const bytes = await readBytes(request);
        const document = await dependencies.services.uploadApplicationDocument({
          principal, tenantId: principal.tenantId,
          applicationId: decodeURIComponent(match[1]), documentType, mediaType, bytes,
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
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
));
      if (request.method === 'GET' && documentReadMatch) {
        const principal = await principalFor(request, dependencies);
        if (typeof dependencies.services?.createApplicationDocumentRead !== 'function') {
          return json({ ok: false, error: 'Private document access is not connected.' }, 503);
        }
        const access = await dependencies.services.createApplicationDocumentRead({
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
));
      if (workplaceEvidenceUpload && request.method === 'POST') {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadWorkplaceEvidence !== 'function') {
          return json({ ok: false, error: 'Private workplace evidence upload is not connected.' }, 503);
        }
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const bytes = await readBytes(request);
        const evidence = await dependencies.services.uploadWorkplaceEvidence({
          principal, tenantId: principal.tenantId,
          entryId: decodeURIComponent(workplaceEvidenceUpload[1]), mediaType, bytes,
        });
        return json({ ok: true, evidence }, 201);
      }

      if (request.method === 'POST' && url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadApplicationDocument !== 'function') {
          return json({ ok: false, error: 'Private document upload is not connected.' }, 503);
        }
        const match = url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents$'));
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const documentType = request.headers.get('x-document-type')?.trim() ?? '';
        const bytes = await readBytes(request);
        const document = await dependencies.services.uploadApplicationDocument({
          principal, tenantId: principal.tenantId,
          applicationId: decodeURIComponent(match[1]), documentType, mediaType, bytes,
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
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
))) {
        const principal = await principalFor(request, dependencies);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.services?.uploadApplicationDocument !== 'function') {
          return json({ ok: false, error: 'Private document upload is not connected.' }, 503);
        }
        const match = url.pathname.match(new RegExp('^' + API_ROOT + '/me/applications/([^/]+)/documents$'));
        const mediaType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const documentType = request.headers.get('x-document-type')?.trim() ?? '';
        const bytes = await readBytes(request);
        const document = await dependencies.services.uploadApplicationDocument({
          principal, tenantId: principal.tenantId,
          applicationId: decodeURIComponent(match[1]), documentType, mediaType, bytes,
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
          principal, tenantId: principal.tenantId, documentId: decodeURIComponent(documentReadMatch[1]),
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      const courseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/courses/([^/]+)$'));
      if (request.method === 'GET' && courseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (typeof dependencies.database.getStudentCourseContent !== 'function') {
          return json({ ok: false, error: 'Student course content is not connected.' }, 503);
        }
        const course = await dependencies.database.getStudentCourseContent({
          tenantId: principal.tenantId, userId: principal.userId,
          courseCode: decodeURIComponent(courseMatch[1]),
        });
        if (!course) return json({ ok: false, error: 'Course not found for this student.' }, 404);
        for (const module of course.modules ?? []) {
          for (const lesson of module.lessons ?? []) {
            if (!lesson.contentObjectKey) continue;
            if (typeof dependencies.services?.createLessonContentRead === 'function') {
              const access = await dependencies.services.createLessonContentRead({
                principal, tenantId: principal.tenantId,
                lessonId: lesson.id, objectKey: lesson.contentObjectKey,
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

      const lessonProgressMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/lessons/([^/]+)/progress$'));
      if (request.method === 'POST' && lessonProgressMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'learning:access');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.updateStudentLessonProgress !== 'function') {
          return json({ ok: false, error: 'Lesson progress service is not connected.' }, 503);
        }
        const body = await readJson(request);
        const progressPercent = body.progress_percent;
        const lastPositionSeconds = body.last_position_seconds ?? 0;
        if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)
          || progressPercent < 0 || progressPercent > 100
          || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
          return json({ ok: false, error: 'Lesson progress values are invalid.' }, 400);
        }
        const progress = await dependencies.database.updateStudentLessonProgress({
          tenantId: principal.tenantId, userId: principal.userId,
          lessonId: decodeURIComponent(lessonProgressMatch[1]),
          progressPercent, lastPositionSeconds,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, assignments: assignments ?? [] });
      }

      const submissionMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/me/assignments/([^/]+)/submissions$'));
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
          tenantId: principal.tenantId, userId: principal.userId,
          assignmentId: decodeURIComponent(submissionMatch[1]),
          submissionText: body.submission_text, idempotencyKey,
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
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, results: results ?? [] });
      }

      const staffCourseStructureMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/structure$'));
      if (request.method === 'GET' && staffCourseStructureMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.getStaffCourseStructure !== 'function') {
          return json({ ok: false, error: 'Staff course structure is not connected.' }, 503);
        }
        const structure = await dependencies.database.getStaffCourseStructure({
          tenantId: principal.tenantId, userId: principal.userId,
          courseId: decodeURIComponent(staffCourseStructureMatch[1]),
        });
        return structure ? json({ ok: true, ...structure }) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 404);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned', 'assessment:read:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffCourses !== 'function') {
          return json({ ok: false, error: 'Staff course workspace is not connected.' }, 503);
        }
        const courses = await dependencies.database.listStaffCourses({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, courses: courses ?? [] });
      }

      if (request.method === 'POST' && url.pathname === API_ROOT + '/staff/courses') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourse !== 'function') return json({ ok: false, error: 'Course authoring is not connected.' }, 503);
        const body = await readJson(request);
        const programmeCode = typeof body.programme_code === 'string' ? body.programme_code.trim() : '';
        const courseCode = typeof body.course_code === 'string' ? body.course_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : null;
        const deliveryMode = body.delivery_mode ?? 'online';
        if (!programmeCode || programmeCode.length > 80 || !courseCode || courseCode.length > 80
          || !title || title.length > 200 || (description && description.length > 4000)
          || !['online','blended','workplace','in_person'].includes(deliveryMode)) {
          return json({ ok: false, error: 'Course details are invalid.' }, 400);
        }
        const course = await dependencies.database.createCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          programmeCode, courseCode, title, description, deliveryMode,
        });
        return course ? json({ ok: true, course }, 201) : json({ ok: false, error: 'Course could not be created for this programme.' }, 403);
      }

      const courseStaffMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/staff$'));
      if (request.method === 'POST' && courseStaffMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:manage');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.assignCourseStaff !== 'function') return json({ ok: false, error: 'Course staff assignment service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.staff_user_id !== 'string'
          || !['lecturer','assessor','moderator'].includes(body.assignment_role)) {
          return json({ ok: false, error: 'Course staff assignment details are invalid.' }, 400);
        }
        const assignment = await dependencies.database.assignCourseStaff({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(courseStaffMatch[1]),
          staffUserId: body.staff_user_id, assignmentRole: body.assignment_role,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course or staff assignment not found.' }, 404);
      }

      const moduleMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/modules$'));
      if (request.method === 'POST' && moduleMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['course:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createCourseModule !== 'function') return json({ ok: false, error: 'Course module service is not connected.' }, 503);
        const body = await readJson(request);
        const moduleCode = typeof body.module_code === 'string' ? body.module_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const sortOrder = body.sort_order ?? 0;
        if (!moduleCode || moduleCode.length > 80 || !title || title.length > 200
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Course module details are invalid.' }, 400);
        }
        const module = await dependencies.database.createCourseModule({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(moduleMatch[1]), moduleCode, title,
          summary: typeof body.summary === 'string' ? body.summary.slice(0, 2000) : null,
          sortOrder,
        });
        return module ? json({ ok: true, module }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member.' }, 403);
      }

      const lessonCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/modules/([^/]+)/lessons$'));
      if (request.method === 'POST' && lessonCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['lesson:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createLesson !== 'function') return json({ ok: false, error: 'Lesson authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const lessonCode = typeof body.lesson_code === 'string' ? body.lesson_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const lessonType = body.lesson_type;
        const contentJson = body.content_json;
        const durationSeconds = body.duration_seconds ?? null;
        const sortOrder = body.sort_order ?? 0;
        if (!lessonCode || lessonCode.length > 80 || !title || title.length > 200
          || !['article','interactive','live_session'].includes(lessonType)
          || !contentJson || typeof contentJson !== 'object' || Array.isArray(contentJson)
          || (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
          || !Number.isInteger(sortOrder) || sortOrder < 0) {
          return json({ ok: false, error: 'Lesson details are invalid. Private media lessons require the media-upload connector.' }, 400);
        }
        const lesson = await dependencies.database.createLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          moduleId: decodeURIComponent(lessonCreateMatch[1]), lessonCode, title,
          lessonType, contentJson, durationSeconds, sortOrder,
          isRequired: body.is_required !== false,
        });
        return lesson ? json({ ok: true, lesson }, 201) : json({ ok: false, error: 'Course module is not assigned to this staff member.' }, 403);
      }

      const coursePublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/publish$'));
      if (request.method === 'POST' && coursePublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishCourse !== 'function') return json({ ok: false, error: 'Course publication service is not connected.' }, 503);
        const course = await dependencies.database.publishCourse({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(coursePublishMatch[1]),
        });
        return course ? json({ ok: true, course }) : json({ ok: false, error: 'Course could not be published. Verify the programme approval state.' }, 409);
      }

      const lessonPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/lessons/([^/]+)/publish$'));
      if (request.method === 'POST' && lessonPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'course:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishLesson !== 'function') return json({ ok: false, error: 'Lesson publication service is not connected.' }, 503);
        const lesson = await dependencies.database.publishLesson({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          lessonId: decodeURIComponent(lessonPublishMatch[1]),
        });
        return lesson ? json({ ok: true, lesson }) : json({ ok: false, error: 'Lesson could not be published. Verify its course is published.' }, 409);
      }

      const assignmentCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/assignments$'));
      if (request.method === 'POST' && assignmentCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assignment:manage:assigned', 'course:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createAssignment !== 'function') return json({ ok: false, error: 'Assignment authoring service is not connected.' }, 503);
        const body = await readJson(request);
        const assignmentCode = typeof body.assignment_code === 'string' ? body.assignment_code.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const maxScore = body.max_score;
        const maxAttempts = body.max_attempts ?? 1;
        const allowLate = body.allow_late_submissions === true;
        const dueAt = body.due_at ?? null;
        const lateDeadline = body.late_deadline ?? null;
        const validDateOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
        if (!assignmentCode || assignmentCode.length > 80 || !title || title.length > 200
          || typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0
          || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10
          || !validDateOrNull(dueAt) || !validDateOrNull(lateDeadline)
          || (allowLate && (!dueAt || !lateDeadline || Date.parse(lateDeadline) < Date.parse(dueAt)))
          || (!allowLate && lateDeadline !== null)) {
          return json({ ok: false, error: 'Assignment details or submission policy are invalid.' }, 400);
        }
        const assignment = await dependencies.database.createAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(assignmentCreateMatch[1]), assignmentCode, title,
          instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : null,
          dueAt, maxScore, maxAttempts, allowLateSubmissions: allowLate, lateDeadline,
          moderationRequired: body.moderation_required !== false,
        });
        return assignment ? json({ ok: true, assignment }, 201) : json({ ok: false, error: 'Course is not assigned to this staff member or is not published.' }, 403);
      }

      const assignmentPublishMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assignments/([^/]+)/publish$'));
      if (request.method === 'POST' && assignmentPublishMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assignment:publish');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.publishAssignment !== 'function') return json({ ok: false, error: 'Assignment publication service is not connected.' }, 503);
        const assignment = await dependencies.database.publishAssignment({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          assignmentId: decodeURIComponent(assignmentPublishMatch[1]),
        });
        return assignment ? json({ ok: true, assignment }) : json({ ok: false, error: 'Assignment could not be published. Verify its course is published.' }, 409);
      }

      const cohortCreateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/courses/([^/]+)/cohorts$'));
      if (request.method === 'POST' && cohortCreateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.createClassGroup !== 'function') return json({ ok: false, error: 'Cohort service is not connected.' }, 503);
        const body = await readJson(request);
        const groupCode = typeof body.group_code === 'string' ? body.group_code.trim() : '';
        if (!groupCode || groupCode.length > 80 || typeof body.lead_lecturer_user_id !== 'string') {
          return json({ ok: false, error: 'Cohort details are invalid.' }, 400);
        }
        const group = await dependencies.database.createClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          courseId: decodeURIComponent(cohortCreateMatch[1]), groupCode,
          leadLecturerUserId: body.lead_lecturer_user_id,
          startDate: body.start_date ?? null, endDate: body.end_date ?? null,
        });
        return group ? json({ ok: true, cohort: group }, 201) : json({ ok: false, error: 'Cohort could not be created.' }, 403);
      }

      const cohortOpenMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/open$'));
      if (request.method === 'POST' && cohortOpenMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'course:manage:assigned']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassGroup !== 'function') return json({ ok: false, error: 'Cohort activation service is not connected.' }, 503);
        const group = await dependencies.database.activateClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortOpenMatch[1]),
        });
        return group ? json({ ok: true, cohort: group }) : json({ ok: false, error: 'Cohort cannot be opened until its course is published and the actor is assigned.' }, 409);
      }

      const cohortMembershipMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships$'));
      if (request.method === 'POST' && cohortMembershipMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.addStudentToClassGroup !== 'function') return json({ ok: false, error: 'Cohort membership service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.student_id !== 'string' || typeof body.enrolment_id !== 'string') {
          return json({ ok: false, error: 'Student and enrolment IDs are required.' }, 400);
        }
        const membership = await dependencies.database.addStudentToClassGroup({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(cohortMembershipMatch[1]),
          studentId: body.student_id, enrolmentId: body.enrolment_id,
        });
        return membership ? json({ ok: true, membership }, 201) : json({ ok: false, error: 'Student enrolment or cohort could not be matched.' }, 409);
      }

      const membershipActivateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/cohorts/([^/]+)/memberships/([^/]+)/activate$'));
      if (request.method === 'POST' && membershipActivateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['cohort:manage', 'enrolment:manage']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.activateClassMembership !== 'function') return json({ ok: false, error: 'Cohort membership activation is not connected.' }, 503);
        const membership = await dependencies.database.activateClassMembership({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          classGroupId: decodeURIComponent(membershipActivateMatch[1]),
          membershipId: decodeURIComponent(membershipActivateMatch[2]),
        });
        return membership ? json({ ok: true, membership }) : json({ ok: false, error: 'Membership requires an open cohort and a valid active enrolment.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/assessments/submissions') {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:read:assigned', 'assessment:moderate:assigned', 'assessment:moderate']);
        if (typeof dependencies.database.listStaffSubmissions !== 'function') return json({ ok: false, error: 'Assessment workspace is not connected.' }, 503);
        const submissions = await dependencies.database.listStaffSubmissions({
          tenantId: principal.tenantId, userId: principal.userId,
        });
        return json({ ok: true, submissions: submissions ?? [] });
      }

      const markMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/mark$'));
      if (request.method === 'POST' && markMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:grade:assigned');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.markAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment marking service is not connected.' }, 503);
        const body = await readJson(request);
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0
          || (body.feedback !== undefined && (typeof body.feedback !== 'string' || body.feedback.length > 4000))) {
          return json({ ok: false, error: 'Mark and feedback values are invalid.' }, 400);
        }
        const submission = await dependencies.database.markAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(markMatch[1]), score: body.score,
          feedback: body.feedback ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned to this assessor or is not ready to mark.' }, 409);
      }

      const moderateMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/moderate$'));
      if (request.method === 'POST' && moderateMatch) {
        const principal = await principalFor(request, dependencies);
        assertAnyPermission(principal, ['assessment:moderate:assigned', 'assessment:moderate']);
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.moderateAssessmentSubmission !== 'function') return json({ ok: false, error: 'Assessment moderation service is not connected.' }, 503);
        const body = await readJson(request);
        const decision = body.decision;
        if (!['approved','returned'].includes(decision)
          || (body.comments !== undefined && (typeof body.comments !== 'string' || body.comments.length > 4000))) {
          return json({ ok: false, error: 'Moderation decision or comments are invalid.' }, 400);
        }
        const submission = await dependencies.database.moderateAssessmentSubmission({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(moderateMatch[1]), decision,
          comments: body.comments ?? null,
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Submission is not assigned for moderation or is not marked.' }, 409);
      }

      const releaseMatch = url.pathname.match(new RegExp('^' + API_ROOT + '/staff/assessments/([^/]+)/release$'));
      if (request.method === 'POST' && releaseMatch) {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'assessment:release');
        if (!sameOrigin(request, url)) return json({ ok: false, error: 'Same-origin request required.' }, 403);
        if (typeof dependencies.database.releaseAssessmentResult !== 'function') return json({ ok: false, error: 'Assessment result release service is not connected.' }, 503);
        const submission = await dependencies.database.releaseAssessmentResult({
          tenantId: principal.tenantId, actorUserId: principal.userId,
          submissionId: decodeURIComponent(releaseMatch[1]),
        });
        return submission ? json({ ok: true, submission }) : json({ ok: false, error: 'Result is not ready or moderation is required.' }, 409);
      }

      if (request.method === 'GET' && url.pathname === API_ROOT + '/staff/admissions') {
        const principal = await principalFor(request, dependencies);
        assertPermission(principal, 'application:read');
        if (typeof dependencies.services?.listAdmissions !== 'function') {
          return json({ ok: false, error: 'Admissions workspace is not connected.' }, 503);
        }
        const result = await dependencies.services.listAdmissions({
          tenantId: principal.tenantId, actorUserId: principal.userId,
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
          tenantId: principal.tenantId, actorUserId: principal.userId,
          applicationId: decodeURIComponent(decisionMatch[1]), idempotencyKey, decision, reason,
        });
        return json({ ok: true, application: result });
      }

      return json({ ok: false, error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof IdentityError || error instanceof PrivateDocumentError || error instanceof EduBuildDataError || error instanceof EduBuildFinanceError || error instanceof EduBuildSupportError || error instanceof EduBuildWorkplaceError) {
        return json({ ok: false, error: error.message, code: error.code }, error.status);
      }
      if (error?.code === 'P0001' && DATABASE_POLICY_MESSAGES.has(error.message)) {
        return json({ ok: false, error: error.message, code: 'POLICY_CONSTRAINT' }, 409);
      }
      if (error?.code === '23505' || error?.code === '23503' || error?.code === '23514') {
        return json({ ok: false, error: 'The requested institutional change conflicts with an existing record or rule.', code: 'DATA_CONSTRAINT' }, 409);
      }
      return json({ ok: false, error: 'The institutional service could not complete the request.' }, 500);
    }
  };
}
