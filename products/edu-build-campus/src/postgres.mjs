export class EduBuildDataError extends Error {
  constructor(message, status = 409, code = 'DATA_CONFLICT') {
    super(message);
    this.name = 'EduBuildDataError';
    this.status = status;
    this.code = code;
  }
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const REGULATED_OFFERINGS = new Set([
  'formal_qualification',
  'occupational_qualification',
  'skills_programme',
]);

const PUBLIC_PROGRAMME_SELECT = `
  SELECT id, programme_code, title, description, offering_type, nqf_level,
         credits, duration_months, delivery_mode, approval_state,
         approval_authority, approval_reference, approval_valid_from,
         approval_valid_until, accreditation_disclosure
  FROM edu_build.programmes
  WHERE tenant_id = $1
    AND public_status = 'published'
    AND publication_evidence_key IS NOT NULL
    AND publication_verified_by IS NOT NULL
    AND publication_verified_at IS NOT NULL
    AND (
      offering_type NOT IN ('formal_qualification','occupational_qualification','skills_programme')
      OR (
        approval_state = 'verified_approved'
        AND approval_authority IS NOT NULL
        AND approval_reference IS NOT NULL
        AND approval_evidence_key IS NOT NULL
        AND (approval_valid_until IS NULL OR approval_valid_until >= CURRENT_DATE)
      )
    )
`;

export class EduBuildPostgres {
  constructor(pool) {
    if (!pool || typeof pool.connect !== 'function') {
      throw new TypeError('A PostgreSQL pool with connect() is required.');
    }
    this.pool = pool;
  }

  /**
   * All institution queries run inside a transaction with transaction-local
   * tenant and user context. The caller must pass only server-verified IDs.
   * Values are parameterised; request JSON is never accepted here.
   */
  async withTenantContext({ tenantId, userId = '' }, operation) {
    if (typeof tenantId !== 'string' || !tenantId.trim()) {
      throw new TypeError('A trusted institution tenant ID is required.');
    }
    if (typeof operation !== 'function') {
      throw new TypeError('A database operation callback is required.');
    }

    const client = await this.pool.connect();
    let transactionOpen = false;
    try {
      await client.query('BEGIN');
      transactionOpen = true;
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      await client.query("SELECT set_config('app.user_id', $1, true)", [userId || '']);
      const result = await operation(client);
      await client.query('COMMIT');
      transactionOpen = false;
      return result;
    } catch (error) {
      if (transactionOpen) {
        try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
      }
      throw error;
    } finally {
      client.release?.();
    }
  }

  async findByIdentity({ tenantId, identitySubject }) {
    if (typeof identitySubject !== 'string' || !identitySubject.trim()) return null;
    return this.withTenantContext({ tenantId }, async (client) => {
      const result = await client.query(
        `SELECT id, tenant_id, identity_subject, role, account_status
         FROM edu_build.users
         WHERE tenant_id = $1 AND identity_subject = $2
         LIMIT 1`,
        [tenantId, identitySubject],
      );
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        id: row.id,
        tenantId: row.tenant_id,
        identitySubject: row.identity_subject,
        role: row.role,
        accountStatus: row.account_status,
      };
    });
  }

  async withTenantTransaction(scope, operation) {
    return this.withTenantContext(scope, operation);
  }

  async getApplicationForApplicant({ tenantId, applicationId, applicantUserId }) {
    return this.withTenantContext({ tenantId, userId: applicantUserId }, async (client) => {
      const result = await client.query(
        `SELECT id, applicant_user_id, application_status,
                privacy_notice_version, privacy_acknowledged_at
         FROM edu_build.applications
         WHERE tenant_id = $1 AND id = $2 AND applicant_user_id = $3
         LIMIT 1`,
        [tenantId, applicationId, applicantUserId],
      );
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        id: row.id,
        applicantUserId: row.applicant_user_id,
        applicationStatus: row.application_status,
        privacyNoticeVersion: row.privacy_notice_version,
        consentAt: row.privacy_acknowledged_at,
      };
    });
  }

  async createApplicationDocument(transaction, input) {
    const result = await transaction.query(
      `INSERT INTO edu_build.application_documents
       (tenant_id, application_id, document_type, object_key, sha256,
        media_type, file_size_bytes, verification_status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [
        input.tenantId, input.applicationId, input.documentType, input.objectKey,
        input.sha256, input.mediaType, input.fileSizeBytes,
        input.verificationStatus, input.createdAt,
      ],
    );
    if (!result.rows?.[0]?.id) throw new Error('Application document record was not created.');
    return { id: result.rows[0].id };
  }

  async appendAuditEvent(transaction, event) {
    await transaction.query(
      `INSERT INTO edu_build.audit_events
       (tenant_id, actor_user_id, event_type, entity_type, entity_id, occurred_at, event_data)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [
        event.tenantId, event.actorUserId ?? null, event.eventType,
        event.entityType, event.entityId, event.occurredAt,
        JSON.stringify(event.eventData ?? {}),
      ],
    );
  }

  async getDocumentAccessContext({ tenantId, documentId, userId }) {
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT d.id AS document_id, d.object_key, d.verification_status,
                a.id AS application_id, a.applicant_user_id,
                a.assigned_admissions_user_id
         FROM edu_build.application_documents d
         JOIN edu_build.applications a
           ON a.tenant_id = d.tenant_id AND a.id = d.application_id
         WHERE d.tenant_id = $1 AND d.id = $2
         LIMIT 1`,
        [tenantId, documentId],
      );
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        document: {
          id: row.document_id,
          objectKey: row.object_key,
          verificationStatus: row.verification_status,
        },
        application: {
          id: row.application_id,
          applicantUserId: row.applicant_user_id,
        },
        assignedStaffUserIds: row.assigned_admissions_user_id ? [row.assigned_admissions_user_id] : [],
      };
    });
  }

  async listOwnEnrolments({ tenantId, userId }) {
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const studentResult = await client.query(
        `SELECT id FROM edu_build.students
         WHERE tenant_id = $1 AND user_id = $2 AND student_status IN ('active','completed')
         LIMIT 1`,
        [tenantId, userId],
      );
      const studentId = studentResult.rows?.[0]?.id;
      if (!studentId) return [];
      const result = await client.query(
        `SELECT e.id, e.intake_code, e.enrolment_status, e.start_date,
                e.expected_end_date, e.actual_end_date,
                p.programme_code, p.title AS programme_title, p.offering_type,
                p.nqf_level, p.credits
         FROM edu_build.enrolments e
         JOIN edu_build.programmes p
           ON p.tenant_id = e.tenant_id AND p.id = e.programme_id
         WHERE e.tenant_id = $1 AND e.student_id = $2
         ORDER BY e.created_at DESC`,
        [tenantId, studentId],
      );
      return result.rows ?? [];
    });
  }

  async getStudentDashboard({ tenantId, userId }) {
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const studentResult = await client.query(
        `SELECT id, student_number, student_status, admission_date
         FROM edu_build.students
         WHERE tenant_id = $1 AND user_id = $2 AND student_status IN ('active','completed')
         LIMIT 1`,
        [tenantId, userId],
      );
      const student = studentResult.rows?.[0];
      if (!student) return null;
      const studentId = student.id;

      const enrolmentsResult = await client.query(
        `SELECT e.id, e.intake_code, e.enrolment_status, e.start_date,
                e.expected_end_date, e.actual_end_date,
                p.programme_code, p.title AS programme_title, p.offering_type,
                p.nqf_level, p.credits
         FROM edu_build.enrolments e
         JOIN edu_build.programmes p
           ON p.tenant_id = e.tenant_id AND p.id = e.programme_id
         WHERE e.tenant_id = $1 AND e.student_id = $2
         ORDER BY e.created_at DESC`,
        [tenantId, studentId],
      );

      const coursesResult = await client.query(
        `SELECT c.id, c.course_code, c.title, c.description, c.delivery_mode,
                g.group_code,
                count(DISTINCT l.id) FILTER (WHERE l.lesson_status = 'published') AS total_lessons,
                count(DISTINCT lp.lesson_id) FILTER (WHERE lp.progress_state = 'completed') AS completed_lessons
         FROM edu_build.class_memberships cm
         JOIN edu_build.class_groups g
           ON g.tenant_id = cm.tenant_id AND g.id = cm.class_group_id
         JOIN edu_build.courses c
           ON c.tenant_id = g.tenant_id AND c.id = g.course_id
         LEFT JOIN edu_build.course_modules m
           ON m.tenant_id = c.tenant_id AND m.course_id = c.id
         LEFT JOIN edu_build.lessons l
           ON l.tenant_id = m.tenant_id AND l.module_id = m.id
         LEFT JOIN edu_build.lesson_progress lp
           ON lp.tenant_id = l.tenant_id AND lp.lesson_id = l.id AND lp.student_id = cm.student_id
         WHERE cm.tenant_id = $1 AND cm.student_id = $2
           AND cm.membership_status = 'active'
           AND g.group_status IN ('open','active','completed')
           AND c.course_status = 'published'
         GROUP BY c.id, g.group_code
         ORDER BY c.title, g.group_code`,
        [tenantId, studentId],
      );

      const assignmentsResult = await client.query(
        `SELECT DISTINCT ON (a.id)
                a.id, a.assignment_code, a.title, a.due_at, a.max_score,
                a.max_attempts, coalesce(latest.attempt_number, 0) AS attempts_used,
                latest.submission_id AS latest_submission_id,
                coalesce(latest.attachments, '[]'::json) AS attachments,
                c.course_code, c.title AS course_title,
                coalesce(latest.submission_status, 'not_submitted') AS submission_status
         FROM edu_build.assignments a
         JOIN edu_build.courses c
           ON c.tenant_id = a.tenant_id AND c.id = a.course_id
         JOIN edu_build.class_groups g
           ON g.tenant_id = c.tenant_id AND g.course_id = c.id
         JOIN edu_build.class_memberships cm
           ON cm.tenant_id = g.tenant_id AND cm.class_group_id = g.id
         LEFT JOIN LATERAL (
           SELECT s.id AS submission_id, s.submission_status, s.attempt_number,
                  (SELECT json_agg(json_build_object('id', att.id, 'mediaType', att.media_type)
                                   ORDER BY att.uploaded_at)
                   FROM edu_build.assessment_submission_attachments att
                   WHERE att.tenant_id = s.tenant_id AND att.submission_id = s.id) AS attachments
           FROM edu_build.assessment_submissions s
           WHERE s.tenant_id = a.tenant_id AND s.assignment_id = a.id AND s.student_id = $2
           ORDER BY s.attempt_number DESC
           LIMIT 1
         ) latest ON true
         WHERE a.tenant_id = $1 AND cm.student_id = $2
           AND cm.membership_status = 'active'
           AND a.assignment_status = 'published'
           AND c.course_status = 'published'
           AND coalesce(latest.submission_status, '') <> 'released'
         ORDER BY a.id, a.due_at NULLS LAST
         LIMIT 20`,
        [tenantId, studentId],
      );

      const resultsResult = await client.query(
        `SELECT s.id, a.assignment_code, a.title AS assignment_title,
                c.course_code, c.title AS course_title, s.score, a.max_score,
                s.feedback, s.released_at
         FROM edu_build.assessment_submissions s
         JOIN edu_build.assignments a
           ON a.tenant_id = s.tenant_id AND a.id = s.assignment_id
         JOIN edu_build.courses c
           ON c.tenant_id = a.tenant_id AND c.id = a.course_id
         WHERE s.tenant_id = $1 AND s.student_id = $2
           AND s.submission_status = 'released'
         ORDER BY s.released_at DESC
         LIMIT 10`,
        [tenantId, studentId],
      );

      const announcementsResult = await client.query(
        `SELECT DISTINCT a.id, a.title, a.body, a.published_at
         FROM edu_build.course_announcements a
         WHERE a.tenant_id = $1 AND a.announcement_status = 'published'
           AND (
             EXISTS (
               SELECT 1 FROM edu_build.class_memberships cm
               JOIN edu_build.class_groups g
                 ON g.tenant_id = cm.tenant_id AND g.id = cm.class_group_id
               WHERE cm.tenant_id = a.tenant_id AND cm.student_id = $2
                 AND cm.membership_status = 'active'
                 AND ((a.class_group_id IS NOT NULL AND a.class_group_id = g.id)
                   OR (a.course_id IS NOT NULL AND a.course_id = g.course_id))
             )
           )
         ORDER BY a.published_at DESC
         LIMIT 10`,
        [tenantId, studentId],
      );

      return {
        student: {
          id: student.id,
          studentNumber: student.student_number,
          status: student.student_status,
          admissionDate: student.admission_date,
        },
        enrolments: enrolmentsResult.rows ?? [],
        courses: coursesResult.rows ?? [],
        upcomingAssignments: assignmentsResult.rows ?? [],
        releasedResults: resultsResult.rows ?? [],
        announcements: announcementsResult.rows ?? [],
      };
    });
  }

  async listStudentCourses({ tenantId, userId }) {
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const studentResult = await client.query(
        `SELECT id FROM edu_build.students
         WHERE tenant_id = $1 AND user_id = $2 AND student_status = 'active'
         LIMIT 1`,
        [tenantId, userId],
      );
      const studentId = studentResult.rows?.[0]?.id;
      if (!studentId) return [];
      const result = await client.query(
        `SELECT c.id, c.course_code, c.title, c.description,
                c.delivery_mode, g.group_code,
                count(DISTINCT l.id) FILTER (WHERE l.lesson_status = 'published') AS total_lessons,
                count(DISTINCT lp.lesson_id) FILTER (WHERE lp.progress_state = 'completed') AS completed_lessons
         FROM edu_build.class_memberships cm
         JOIN edu_build.class_groups g
           ON g.tenant_id = cm.tenant_id AND g.id = cm.class_group_id
         JOIN edu_build.courses c
           ON c.tenant_id = g.tenant_id AND c.id = g.course_id
         LEFT JOIN edu_build.course_modules m
           ON m.tenant_id = c.tenant_id AND m.course_id = c.id
         LEFT JOIN edu_build.lessons l
           ON l.tenant_id = m.tenant_id AND l.module_id = m.id
         LEFT JOIN edu_build.lesson_progress lp
           ON lp.tenant_id = l.tenant_id AND lp.lesson_id = l.id AND lp.student_id = cm.student_id
         WHERE cm.tenant_id = $1 AND cm.student_id = $2
           AND cm.membership_status = 'active'
           AND g.group_status IN ('open','active','completed')
           AND c.course_status = 'published'
         GROUP BY c.id, g.group_code
         ORDER BY c.title, g.group_code`,
        [tenantId, studentId],
      );
      return result.rows ?? [];
    });
  }

  async getStudentCourseContent({ tenantId, userId, courseCode }) {
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const studentResult = await client.query(
        `SELECT id FROM edu_build.students
         WHERE tenant_id = $1 AND user_id = $2 AND student_status = 'active'
         LIMIT 1`,
        [tenantId, userId],
      );
      const studentId = studentResult.rows?.[0]?.id;
      if (!studentId) return null;
      const result = await client.query(
        `SELECT c.id AS course_id, c.course_code, c.title AS course_title,
                c.description AS course_description, c.delivery_mode,
                g.group_code,
                m.id AS module_id, m.module_code, m.title AS module_title,
                m.summary AS module_summary, m.sort_order AS module_order,
                l.id AS lesson_id, l.lesson_code, l.title AS lesson_title,
                l.lesson_type, l.content_json,
                (l.content_object_key IS NOT NULL) AS has_legacy_content,
                coalesce(media.media_assets, '[]'::json) AS media_assets,
                l.duration_seconds, l.sort_order AS lesson_order, l.is_required,
                lp.progress_state, lp.progress_percent, lp.last_position_seconds
         FROM edu_build.courses c
         JOIN edu_build.class_groups g
           ON g.tenant_id = c.tenant_id AND g.course_id = c.id
         JOIN edu_build.class_memberships cm
           ON cm.tenant_id = g.tenant_id AND cm.class_group_id = g.id
         LEFT JOIN edu_build.course_modules m
           ON m.tenant_id = c.tenant_id AND m.course_id = c.id
         LEFT JOIN edu_build.lessons l
           ON l.tenant_id = m.tenant_id AND l.module_id = m.id AND l.lesson_status = 'published'
         LEFT JOIN edu_build.lesson_progress lp
           ON lp.tenant_id = l.tenant_id AND lp.lesson_id = l.id AND lp.student_id = cm.student_id
         LEFT JOIN LATERAL (
           SELECT json_agg(json_build_object('id', ma.id, 'mediaType', ma.media_type, 'fileSizeBytes', ma.file_size_bytes)
                           ORDER BY ma.uploaded_at) AS media_assets
           FROM edu_build.lesson_media_assets ma
           WHERE ma.tenant_id = l.tenant_id AND ma.lesson_id = l.id
         ) media ON true
         LEFT JOIN edu_build.enrolments e
           ON e.tenant_id = cm.tenant_id AND e.id = cm.enrolment_id AND e.enrolment_status = 'active'
         WHERE c.tenant_id = $1 AND c.course_code = $3
           AND c.course_status = 'published'
           AND cm.student_id = $2 AND cm.membership_status = 'active' AND e.id IS NOT NULL
           AND g.group_status IN ('open','active','completed')
         ORDER BY m.sort_order, l.sort_order`,
        [tenantId, studentId, courseCode],
      );
      const rows = result.rows ?? [];
      if (rows.length === 0) return null;
      const first = rows[0];
      const course = {
        id: first.course_id,
        courseCode: first.course_code,
        title: first.course_title,
        description: first.course_description,
        deliveryMode: first.delivery_mode,
        groups: [],
        modules: [],
      };
      const groups = new Set();
      const modules = new Map();
      for (const row of rows) {
        if (row.group_code) groups.add(row.group_code);
        if (!row.module_id) continue;
        if (!modules.has(row.module_id)) {
          const module = {
            id: row.module_id,
            moduleCode: row.module_code,
            title: row.module_title,
            summary: row.module_summary,
            sortOrder: row.module_order,
            lessons: [],
          };
          modules.set(row.module_id, module);
          course.modules.push(module);
        }
        if (!row.lesson_id) continue;
        const module = modules.get(row.module_id);
        if (module.lessons.some((lesson) => lesson.id === row.lesson_id)) continue;
        module.lessons.push({
          id: row.lesson_id,
          lessonCode: row.lesson_code,
          title: row.lesson_title,
          lessonType: row.lesson_type,
          content: row.content_json,
          mediaAssets: row.media_assets ?? [],
          hasLegacyContent: row.has_legacy_content === true,
          durationSeconds: row.duration_seconds,
          sortOrder: row.lesson_order,
          required: row.is_required,
          progress: row.progress_state ? {
            state: row.progress_state,
            percent: row.progress_percent,
            lastPositionSeconds: row.last_position_seconds,
          } : { state: 'not_started', percent: 0, lastPositionSeconds: 0 },
        });
      }
      course.groups = [...groups];
      return course;
    });
  }

  async updateStudentLessonProgress({
    tenantId, userId, lessonId, progressPercent, lastPositionSeconds = 0,
  }) {
    if (!Number.isFinite(progressPercent) || progressPercent < 0 || progressPercent > 100
      || !Number.isInteger(lastPositionSeconds) || lastPositionSeconds < 0) {
      throw new TypeError('Lesson progress values are invalid.');
    }
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const studentResult = await client.query(
        `SELECT id FROM edu_build.students
         WHERE tenant_id = $1 AND user_id = $2 AND student_status = 'active'
         LIMIT 1`,
        [tenantId, userId],
      );
      const studentId = studentResult.rows?.[0]?.id;
      if (!studentId) return null;
      const state = progressPercent >= 100 ? 'completed' : progressPercent > 0 ? 'in_progress' : 'not_started';
      const result = await client.query(
        `INSERT INTO edu_build.lesson_progress
           (tenant_id, student_id, lesson_id, progress_state, progress_percent,
            last_position_seconds, started_at, completed_at)
         SELECT $1, $2, l.id, $4, $5, $6,
                CASE WHEN $5 > 0 THEN now() ELSE null END,
                CASE WHEN $5 >= 100 THEN now() ELSE null END
         FROM edu_build.lessons l
         JOIN edu_build.course_modules m
           ON m.tenant_id = l.tenant_id AND m.id = l.module_id
         JOIN edu_build.courses c
           ON c.tenant_id = m.tenant_id AND c.id = m.course_id
         WHERE l.tenant_id = $1 AND l.id = $3
           AND l.lesson_status = 'published' AND c.course_status = 'published'
           AND ($6 <= coalesce(l.duration_seconds, 2147483647))
           AND EXISTS (
             SELECT 1
             FROM edu_build.class_groups g
             JOIN edu_build.class_memberships cm
               ON cm.tenant_id = g.tenant_id AND cm.class_group_id = g.id
             WHERE g.tenant_id = c.tenant_id AND g.course_id = c.id
               AND g.group_status IN ('open','active','completed')
               AND cm.student_id = $2 AND cm.membership_status = 'active'
           )
         ON CONFLICT (tenant_id, student_id, lesson_id)
         DO UPDATE SET
           progress_state = CASE
             WHEN edu_build.lesson_progress.progress_state = 'completed'
               OR EXCLUDED.progress_state = 'completed' THEN 'completed'
             ELSE EXCLUDED.progress_state
           END,
           progress_percent = greatest(edu_build.lesson_progress.progress_percent, EXCLUDED.progress_percent),
           last_position_seconds = EXCLUDED.last_position_seconds,
           started_at = coalesce(edu_build.lesson_progress.started_at, EXCLUDED.started_at),
           completed_at = coalesce(edu_build.lesson_progress.completed_at, EXCLUDED.completed_at),
           updated_at = now()
         RETURNING id, progress_state, progress_percent, last_position_seconds, started_at, completed_at`,
        [tenantId, studentId, lessonId, state, progressPercent, lastPositionSeconds],
      );
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        id: row.id,
        state: row.progress_state,
        percent: row.progress_percent,
        lastPositionSeconds: row.last_position_seconds,
        startedAt: row.started_at,
        completedAt: row.completed_at,
      };
    });
  }

  async submitStudentAssignment({
    tenantId, userId, assignmentId, submissionText, idempotencyKey,
    clock = () => new Date(),
  }) {
    if (typeof submissionText !== 'string' || !submissionText.trim() || submissionText.length > 50000) {
      throw new EduBuildDataError('Submission text must contain 1 to 50,000 characters.', 400, 'SUBMISSION_TEXT_INVALID');
    }
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw new EduBuildDataError('A valid idempotency key is required.', 400, 'IDEMPOTENCY_KEY_INVALID');
    }
    const requestHash = await sha256Hex(assignmentId + '\n' + submissionText);
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const studentResult = await client.query(
        `SELECT id FROM edu_build.students
         WHERE tenant_id = $1 AND user_id = $2 AND student_status = 'active'
         FOR UPDATE`,
        [tenantId, userId],
      );
      const studentId = studentResult.rows?.[0]?.id;
      if (!studentId) return null;

      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [idempotencyKey]);
      const existingResult = await client.query(
        `SELECT id, assignment_id, student_id, attempt_number, submission_status,
                submitted_at, request_hash
         FROM edu_build.assessment_submissions
         WHERE tenant_id = $1 AND idempotency_key = $2
         LIMIT 1`,
        [tenantId, idempotencyKey],
      );
      const existing = existingResult.rows?.[0];
      if (existing) {
        if (existing.assignment_id !== assignmentId || existing.student_id !== studentId || existing.request_hash !== requestHash) {
          throw new EduBuildDataError('Idempotency key was already used for a different submission.', 409, 'IDEMPOTENCY_CONFLICT');
        }
        return {
          id: existing.id,
          assignmentId: existing.assignment_id,
          attemptNumber: existing.attempt_number,
          status: existing.submission_status,
          submittedAt: existing.submitted_at,
          replayed: true,
        };
      }

      const assignmentResult = await client.query(
        `SELECT a.id, a.max_attempts, a.due_at, a.allow_late_submissions, a.late_deadline
         FROM edu_build.assignments a
         WHERE a.tenant_id = $1 AND a.id = $2 AND a.assignment_status = 'published'
           AND EXISTS (
             SELECT 1
             FROM edu_build.class_groups g
             JOIN edu_build.class_memberships cm
               ON cm.tenant_id = g.tenant_id AND cm.class_group_id = g.id
             WHERE g.tenant_id = a.tenant_id AND g.course_id = a.course_id
               AND g.group_status IN ('open','active','completed')
               AND cm.student_id = $3 AND cm.membership_status = 'active'
           )
         LIMIT 1`,
        [tenantId, assignmentId, studentId],
      );
      const assignment = assignmentResult.rows?.[0];
      if (!assignment) return null;

      const now = clock();
      if (assignment.due_at && now.getTime() > new Date(assignment.due_at).getTime()) {
        if (!assignment.allow_late_submissions || !assignment.late_deadline
          || now.getTime() > new Date(assignment.late_deadline).getTime()) {
          throw new EduBuildDataError('The assignment submission window has closed.', 409, 'ASSIGNMENT_CLOSED');
        }
      }

      const attemptsResult = await client.query(
        `SELECT coalesce(max(attempt_number), 0) AS last_attempt
         FROM edu_build.assessment_submissions
         WHERE tenant_id = $1 AND assignment_id = $2 AND student_id = $3`,
        [tenantId, assignmentId, studentId],
      );
      const attemptNumber = Number(attemptsResult.rows?.[0]?.last_attempt ?? 0) + 1;
      if (attemptNumber > assignment.max_attempts) {
        throw new EduBuildDataError('The maximum number of attempts has been reached.', 409, 'ATTEMPTS_EXHAUSTED');
      }

      const submittedAt = now.toISOString();
      const createdResult = await client.query(
        `INSERT INTO edu_build.assessment_submissions
           (tenant_id, assignment_id, student_id, attempt_number,
            idempotency_key, request_hash, submission_text, submitted_at, submission_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'submitted')
         RETURNING id, assignment_id, attempt_number, submission_status, submitted_at`,
        [tenantId, assignmentId, studentId, attemptNumber, idempotencyKey, requestHash, submissionText.trim(), submittedAt],
      );
      const created = createdResult.rows?.[0];
      if (!created) throw new Error('Assessment submission was not recorded.');

      await client.query(
        `INSERT INTO edu_build.audit_events
         (tenant_id, actor_user_id, event_type, entity_type, entity_id, occurred_at, event_data)
         VALUES ($1,$2,'assessment.submitted','assessment_submission',$3,$4,$5::jsonb)`,
        [tenantId, userId, created.id, submittedAt, JSON.stringify({ assignmentId, attemptNumber })],
      );

      return {
        id: created.id,
        assignmentId: created.assignment_id,
        attemptNumber: created.attempt_number,
        status: created.submission_status,
        submittedAt: created.submitted_at,
        replayed: false,
      };
    });
  }

  async listStudentAssignments({ tenantId, userId }) {
    const dashboard = await this.getStudentDashboard({ tenantId, userId });
    return dashboard?.upcomingAssignments ?? [];
  }

  async listStudentResults({ tenantId, userId }) {
    const dashboard = await this.getStudentDashboard({ tenantId, userId });
    return dashboard?.releasedResults ?? [];
  }

  async listStaffCourses({ tenantId, userId }) {
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT c.id, c.course_code, c.title, c.description, c.course_status,
                p.programme_code, p.title AS programme_title,
                array_agg(DISTINCT csa.assignment_role) FILTER (WHERE csa.assignment_role IS NOT NULL) AS assigned_roles
         FROM edu_build.courses c
         JOIN edu_build.programmes p
           ON p.tenant_id = c.tenant_id AND p.id = c.programme_id
         LEFT JOIN edu_build.course_staff_assignments csa
           ON csa.tenant_id = c.tenant_id AND csa.course_id = c.id AND csa.staff_user_id = $2
         LEFT JOIN edu_build.class_groups g
           ON g.tenant_id = c.tenant_id AND g.course_id = c.id AND g.lead_lecturer_user_id = $2
         WHERE c.tenant_id = $1 AND (csa.id IS NOT NULL OR g.id IS NOT NULL OR EXISTS (
             SELECT 1 FROM edu_build.users actor
             WHERE actor.tenant_id = c.tenant_id AND actor.id = $2
               AND actor.role IN ('programme_manager','quality_assurance','administrator')
           ))
         GROUP BY c.id, p.programme_code, p.title
         ORDER BY c.title`,
        [tenantId, userId],
      );
      return result.rows ?? [];
    });
  }

  async getStaffCourseStructure({ tenantId, userId, courseId }) {
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const courseResult = await client.query(
        `SELECT c.id, c.course_code, c.title, c.description, c.course_status,
                c.delivery_mode, p.programme_code, p.title AS programme_title
         FROM edu_build.courses c
         JOIN edu_build.programmes p ON p.tenant_id = c.tenant_id AND p.id = c.programme_id
         JOIN edu_build.users actor ON actor.tenant_id = c.tenant_id AND actor.id = $2
         WHERE c.tenant_id = $1 AND c.id = $3
           AND (
             actor.role IN ('programme_manager','quality_assurance','administrator')
             OR EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments a
               WHERE a.tenant_id = c.tenant_id AND a.course_id = c.id AND a.staff_user_id = $2
             )
             OR EXISTS (
               SELECT 1 FROM edu_build.class_groups g
               WHERE g.tenant_id = c.tenant_id AND g.course_id = c.id AND g.lead_lecturer_user_id = $2
             )
           )
         LIMIT 1`,
        [tenantId, userId, courseId],
      );
      const course = courseResult.rows?.[0];
      if (!course) return null;
      const [modulesResult, lessonsResult, assignmentsResult, groupsResult, membershipsResult] = await Promise.all([
        client.query(
          `SELECT id, module_code, title, summary, sort_order
           FROM edu_build.course_modules
           WHERE tenant_id = $1 AND course_id = $2
           ORDER BY sort_order, module_code`,
          [tenantId, courseId],
        ),
        client.query(
          `SELECT l.id, l.module_id, l.lesson_code, l.title, l.lesson_type,
                  l.lesson_status, l.duration_seconds, l.sort_order, l.is_required
           FROM edu_build.lessons l
           JOIN edu_build.course_modules m ON m.tenant_id = l.tenant_id AND m.id = l.module_id
           WHERE l.tenant_id = $1 AND m.course_id = $2
           ORDER BY m.sort_order, l.sort_order, l.lesson_code`,
          [tenantId, courseId],
        ),
        client.query(
          `SELECT a.id, a.assignment_code, a.title, a.assignment_status, a.due_at,
                  a.max_score, a.max_attempts, a.moderation_required,
                  COALESCE((
                    SELECT json_agg(json_build_object(
                      'id', rc.id, 'criterion_code', rc.criterion_code, 'title', rc.title,
                      'description', rc.description, 'max_points', rc.max_points,
                      'sort_order', rc.sort_order
                    ) ORDER BY rc.sort_order, rc.criterion_code)
                    FROM edu_build.assessment_rubric_criteria rc
                    WHERE rc.tenant_id = a.tenant_id AND rc.assignment_id = a.id
                  ), '[]'::json) AS rubric_criteria
           FROM edu_build.assignments a
           WHERE a.tenant_id = $1 AND a.course_id = $2
           ORDER BY a.assignment_code`,
          [tenantId, courseId],
        ),
        client.query(
          `SELECT id, group_code, group_status, start_date, end_date, lead_lecturer_user_id
           FROM edu_build.class_groups
           WHERE tenant_id = $1 AND course_id = $2
           ORDER BY group_code`,
          [tenantId, courseId],
        ),
        client.query(
          `SELECT cm.id, cm.class_group_id, cm.student_id, cm.enrolment_id,
                  cm.membership_status, cm.joined_at, cm.activated_at,
                  st.student_number, u.display_name AS student_name
           FROM edu_build.class_memberships cm
           JOIN edu_build.class_groups g
             ON g.tenant_id = cm.tenant_id AND g.id = cm.class_group_id
           JOIN edu_build.students st
             ON st.tenant_id = cm.tenant_id AND st.id = cm.student_id
           JOIN edu_build.users u
             ON u.tenant_id = st.tenant_id AND u.id = st.user_id
           WHERE cm.tenant_id = $1 AND g.course_id = $2
           ORDER BY g.group_code, st.student_number`,
          [tenantId, courseId],
        ),
      ]);
      const modules = (modulesResult.rows ?? []).map((module) => ({
        ...module,
        lessons: (lessonsResult.rows ?? []).filter((lesson) => lesson.module_id === module.id),
      }));
      const cohorts = (groupsResult.rows ?? []).map((group) => ({
        ...group,
        memberships: (membershipsResult.rows ?? []).filter((membership) => membership.class_group_id === group.id),
      }));
      return {
        course,
        modules,
        assignments: assignmentsResult.rows ?? [],
        cohorts,
      };
    });
  }

  async createCourse({ tenantId, actorUserId, programmeCode, courseCode, title, description = null, deliveryMode = 'online' }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.courses
           (tenant_id, programme_id, course_code, title, description, delivery_mode, created_by)
         SELECT $1, p.id, $3, $4, $5, $6, $2
         FROM edu_build.programmes p
         JOIN edu_build.users actor
           ON actor.tenant_id = p.tenant_id AND actor.id = $2
         WHERE p.tenant_id = $1 AND p.programme_code = $7
           AND actor.role IN ('programme_manager','administrator')
         RETURNING id, programme_id, course_code, title, course_status, delivery_mode`,
        [tenantId, actorUserId, courseCode, title, description, deliveryMode, programmeCode],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async assignCourseStaff({ tenantId, actorUserId, courseId, staffUserId, assignmentRole }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.course_staff_assignments
           (tenant_id, course_id, staff_user_id, assignment_role, assigned_by)
         SELECT $1, c.id, staff.id, $4, $2
         FROM edu_build.courses c
         JOIN edu_build.users actor
           ON actor.tenant_id = c.tenant_id AND actor.id = $2
         JOIN edu_build.users staff
           ON staff.tenant_id = c.tenant_id AND staff.id = $3 AND staff.account_status = 'active'
         WHERE c.tenant_id = $1 AND c.id = $5
           AND actor.role IN ('programme_manager','administrator')
         ON CONFLICT (tenant_id, course_id, staff_user_id, assignment_role) DO NOTHING
         RETURNING id, course_id, staff_user_id, assignment_role, assigned_at`,
        [tenantId, actorUserId, staffUserId, assignmentRole, courseId],
      );
      if (result.rows?.[0]) return result.rows[0];
      const existing = await client.query(
        `SELECT id, course_id, staff_user_id, assignment_role, assigned_at
         FROM edu_build.course_staff_assignments
         WHERE tenant_id = $1 AND course_id = $2 AND staff_user_id = $3 AND assignment_role = $4
           AND EXISTS (
             SELECT 1 FROM edu_build.users actor
             WHERE actor.tenant_id = $1 AND actor.id = $5
               AND actor.role IN ('programme_manager','administrator')
           )`,
        [tenantId, courseId, staffUserId, assignmentRole, actorUserId],
      );
      return existing.rows?.[0] ?? null;
    });
  }

  async createCourseModule({ tenantId, actorUserId, courseId, moduleCode, title, summary = null, sortOrder = 0 }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.course_modules
           (tenant_id, course_id, module_code, title, summary, sort_order, created_by)
         SELECT $1, c.id, $4, $5, $6, $7, $2
         FROM edu_build.courses c
         JOIN edu_build.users actor ON actor.tenant_id = c.tenant_id AND actor.id = $2
         WHERE c.tenant_id = $1 AND c.id = $3
           AND (
             actor.role IN ('programme_manager','administrator')
             OR EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments a
               WHERE a.tenant_id = c.tenant_id AND a.course_id = c.id
                 AND a.staff_user_id = $2 AND a.assignment_role = 'lecturer'
             )
             OR EXISTS (
               SELECT 1 FROM edu_build.class_groups g
               WHERE g.tenant_id = c.tenant_id AND g.course_id = c.id AND g.lead_lecturer_user_id = $2
             )
           )
         RETURNING id, course_id, module_code, title, summary, sort_order`,
        [tenantId, actorUserId, courseId, moduleCode, title, summary, sortOrder],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async createLesson({
    tenantId, actorUserId, moduleId, lessonCode, title, lessonType,
    contentJson = null, contentObjectKey = null, durationSeconds = null,
    sortOrder = 0, isRequired = true,
  }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.lessons
           (tenant_id, module_id, lesson_code, title, lesson_type, content_json,
            content_object_key, duration_seconds, sort_order, is_required, created_by)
         SELECT $1, m.id, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $2
         FROM edu_build.course_modules m
         JOIN edu_build.courses c ON c.tenant_id = m.tenant_id AND c.id = m.course_id
         JOIN edu_build.users actor ON actor.tenant_id = c.tenant_id AND actor.id = $2
         WHERE m.tenant_id = $1 AND m.id = $3
           AND (
             actor.role IN ('programme_manager','administrator')
             OR EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments a
               WHERE a.tenant_id = c.tenant_id AND a.course_id = c.id
                 AND a.staff_user_id = $2 AND a.assignment_role = 'lecturer'
             )
             OR EXISTS (
               SELECT 1 FROM edu_build.class_groups g
               WHERE g.tenant_id = c.tenant_id AND g.course_id = c.id AND g.lead_lecturer_user_id = $2
             )
           )
         RETURNING id, module_id, lesson_code, title, lesson_type, lesson_status`,
        [tenantId, actorUserId, moduleId, lessonCode, title, lessonType,
          contentJson === null ? null : JSON.stringify(contentJson), contentObjectKey,
          durationSeconds, sortOrder, isRequired],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async publishCourse({ tenantId, actorUserId, courseId }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `UPDATE edu_build.courses c
         SET course_status = 'published', quality_approved_by = $2,
             quality_approved_at = now(), published_at = now(), updated_at = now()
         FROM edu_build.users actor
         WHERE c.tenant_id = $1 AND c.id = $3
           AND actor.tenant_id = c.tenant_id AND actor.id = $2
           AND actor.role IN ('quality_assurance','administrator')
           AND c.course_status IN ('draft','review')
         RETURNING c.id, c.course_code, c.course_status, c.published_at`,
        [tenantId, actorUserId, courseId],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async publishLesson({ tenantId, actorUserId, lessonId }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `UPDATE edu_build.lessons l
         SET lesson_status = 'published', published_by = $2, published_at = now(), updated_at = now()
         FROM edu_build.users actor
         WHERE l.tenant_id = $1 AND l.id = $3
           AND actor.tenant_id = l.tenant_id AND actor.id = $2
           AND actor.role IN ('quality_assurance','administrator')
           AND l.lesson_status IN ('draft','review')
         RETURNING l.id, l.lesson_code, l.lesson_status, l.published_at`,
        [tenantId, actorUserId, lessonId],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async createAssignment({
    tenantId, actorUserId, courseId, assignmentCode, title, instructions = null,
    instructionsObjectKey = null, dueAt = null, maxScore, maxAttempts = 1,
    allowLateSubmissions = false, lateDeadline = null, moderationRequired = true,
  }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.assignments
           (tenant_id, course_id, assignment_code, title, instructions,
            instructions_object_key, due_at, max_score, max_attempts,
            allow_late_submissions, late_deadline, moderation_required, created_by)
         SELECT $1, c.id, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $2
         FROM edu_build.courses c
         JOIN edu_build.users actor ON actor.tenant_id = c.tenant_id AND actor.id = $2
         WHERE c.tenant_id = $1 AND c.id = $3 AND c.course_status = 'published'
           AND (
             actor.role IN ('programme_manager','administrator')
             OR EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments a
               WHERE a.tenant_id = c.tenant_id AND a.course_id = c.id
                 AND a.staff_user_id = $2 AND a.assignment_role = 'lecturer'
             )
             OR EXISTS (
               SELECT 1 FROM edu_build.class_groups g
               WHERE g.tenant_id = c.tenant_id AND g.course_id = c.id AND g.lead_lecturer_user_id = $2
             )
           )
         RETURNING id, course_id, assignment_code, title, assignment_status, max_score, max_attempts`,
        [tenantId, actorUserId, courseId, assignmentCode, title, instructions,
          instructionsObjectKey, dueAt, maxScore, maxAttempts, allowLateSubmissions,
          lateDeadline, moderationRequired],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async publishAssignment({ tenantId, actorUserId, assignmentId }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `UPDATE edu_build.assignments a
         SET assignment_status = 'published', approved_by = $2,
             approved_at = now(), published_at = now(), updated_at = now()
         FROM edu_build.users actor
         WHERE a.tenant_id = $1 AND a.id = $3
           AND actor.tenant_id = a.tenant_id AND actor.id = $2
           AND actor.role IN ('quality_assurance','administrator')
           AND a.assignment_status IN ('draft','review')
         RETURNING a.id, a.assignment_code, a.assignment_status, a.published_at`,
        [tenantId, actorUserId, assignmentId],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async createClassGroup({ tenantId, actorUserId, courseId, groupCode, leadLecturerUserId, startDate = null, endDate = null }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.class_groups
           (tenant_id, course_id, group_code, lead_lecturer_user_id, start_date, end_date)
         SELECT $1, c.id, $4, lead.id, $5, $6
         FROM edu_build.courses c
         JOIN edu_build.users actor ON actor.tenant_id = c.tenant_id AND actor.id = $2
         JOIN edu_build.users lead ON lead.tenant_id = c.tenant_id AND lead.id = $3 AND lead.role IN ('lecturer','programme_manager','administrator')
         WHERE c.tenant_id = $1 AND c.id = $7
           AND (actor.role IN ('programme_manager','administrator')
             OR EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments a
               WHERE a.tenant_id = c.tenant_id AND a.course_id = c.id
                 AND a.staff_user_id = $2 AND a.assignment_role = 'lecturer'
             ))
         RETURNING id, course_id, group_code, lead_lecturer_user_id, group_status`,
        [tenantId, actorUserId, leadLecturerUserId, groupCode, startDate, endDate, courseId],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async activateClassGroup({ tenantId, actorUserId, classGroupId }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `UPDATE edu_build.class_groups g
         SET group_status = 'open', updated_at = now()
         FROM edu_build.courses c, edu_build.users actor
         WHERE g.tenant_id = $1 AND g.id = $3 AND c.tenant_id = g.tenant_id AND c.id = g.course_id
           AND c.course_status = 'published'
           AND actor.tenant_id = g.tenant_id AND actor.id = $2
           AND g.group_status = 'planned'
           AND (
             actor.role IN ('programme_manager','administrator')
             OR EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments a
               WHERE a.tenant_id = c.tenant_id AND a.course_id = c.id
                 AND a.staff_user_id = $2 AND a.assignment_role = 'lecturer'
             )
             OR g.lead_lecturer_user_id = $2
           )
         RETURNING g.id, g.group_code, g.group_status, g.updated_at`,
        [tenantId, actorUserId, classGroupId],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async activateClassMembership({ tenantId, actorUserId, classGroupId, membershipId }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `UPDATE edu_build.class_memberships cm
         SET membership_status = 'active', activated_by = $2,
             activated_at = now(), joined_at = coalesce(cm.joined_at, now()), updated_at = now()
         FROM edu_build.class_groups g
         JOIN edu_build.courses c ON c.tenant_id = g.tenant_id AND c.id = g.course_id
         , edu_build.enrolments e,
              edu_build.users actor
         WHERE cm.tenant_id = $1 AND cm.id = $4 AND cm.class_group_id = $3
           AND g.tenant_id = cm.tenant_id AND g.id = cm.class_group_id
           AND g.group_status IN ('open','active')
           AND c.course_status = 'published'
           AND e.tenant_id = cm.tenant_id AND e.id = cm.enrolment_id
           AND e.student_id = cm.student_id AND e.enrolment_status IN ('active','completed')
           AND EXISTS (
             SELECT 1 FROM edu_build.students st
             WHERE st.tenant_id = cm.tenant_id AND st.id = cm.student_id AND st.student_status = 'active'
           )
           AND e.programme_id = c.programme_id
           AND actor.tenant_id = cm.tenant_id AND actor.id = $2
           AND actor.role IN ('programme_manager','registrar','administrator')
           AND cm.membership_status IN ('invited','paused')
         RETURNING cm.id, cm.class_group_id, cm.student_id, cm.membership_status,
                   cm.activated_at, cm.joined_at`,
        [tenantId, actorUserId, classGroupId, membershipId],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async addStudentToClassGroup({ tenantId, actorUserId, classGroupId, studentId, enrolmentId }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.class_memberships
           (tenant_id, class_group_id, student_id, enrolment_id, membership_status, added_by)
         SELECT $1, g.id, s.id, e.id, 'invited', $2
         FROM edu_build.class_groups g
         JOIN edu_build.students s ON s.tenant_id = g.tenant_id AND s.id = $4 AND s.student_status = 'active'
         JOIN edu_build.enrolments e ON e.tenant_id = g.tenant_id AND e.id = $5 AND e.student_id = s.id
         JOIN edu_build.users actor ON actor.tenant_id = g.tenant_id AND actor.id = $2
         WHERE g.tenant_id = $1 AND g.id = $3
           AND actor.role IN ('programme_manager','registrar','administrator')
         ON CONFLICT (tenant_id, class_group_id, student_id) DO NOTHING
         RETURNING id, class_group_id, student_id, enrolment_id, membership_status`,
        [tenantId, actorUserId, classGroupId, studentId, enrolmentId],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async listStaffSubmissions({ tenantId, userId }) {
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT s.id, s.assignment_id, s.attempt_number, s.submission_text,
                s.submission_status, s.submitted_at, s.score, s.feedback,
                a.assignment_code, a.title AS assignment_title, a.max_score, a.moderation_required,
                COALESCE((
                  SELECT json_agg(json_build_object(
                    'id', rc.id, 'criterion_code', rc.criterion_code, 'title', rc.title,
                    'description', rc.description, 'max_points', rc.max_points,
                    'points_awarded', rm.points_awarded, 'criterion_feedback', rm.feedback
                  ) ORDER BY rc.sort_order, rc.criterion_code)
                  FROM edu_build.assessment_rubric_criteria rc
                  LEFT JOIN edu_build.assessment_rubric_marks rm
                    ON rm.tenant_id = rc.tenant_id AND rm.criterion_id = rc.id
                   AND rm.submission_id = s.id
                  WHERE rc.tenant_id = s.tenant_id AND rc.assignment_id = s.assignment_id
                ), '[]'::json) AS rubric,
                c.course_code, c.title AS course_title,
                st.student_number, u.display_name AS student_name
         FROM edu_build.assessment_submissions s
         JOIN edu_build.assignments a ON a.tenant_id = s.tenant_id AND a.id = s.assignment_id
         JOIN edu_build.courses c ON c.tenant_id = a.tenant_id AND c.id = a.course_id
         JOIN edu_build.students st ON st.tenant_id = s.tenant_id AND st.id = s.student_id
         JOIN edu_build.users u ON u.tenant_id = st.tenant_id AND u.id = st.user_id
         WHERE s.tenant_id = $1
           AND s.submission_status IN ('submitted','under_review','marked','moderated','returned')
           AND (
             EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments a2
               WHERE a2.tenant_id = c.tenant_id AND a2.course_id = c.id
                 AND a2.staff_user_id = $2 AND a2.assignment_role IN ('lecturer','assessor','moderator')
             )
             OR EXISTS (
               SELECT 1 FROM edu_build.class_groups g
               WHERE g.tenant_id = c.tenant_id AND g.course_id = c.id AND g.lead_lecturer_user_id = $2
             )
             OR EXISTS (
               SELECT 1 FROM edu_build.users actor
               WHERE actor.tenant_id = c.tenant_id AND actor.id = $2
                 AND actor.role IN ('quality_assurance','registrar','administrator')
             )
           )
         ORDER BY s.submitted_at DESC
         LIMIT 100`,
        [tenantId, userId],
      );
      return result.rows ?? [];
    });
  }

  async listAssessmentRubric({ tenantId, userId, assignmentId }) {
    return this.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT a.id AS assignment_id, a.title AS assignment_title, a.max_score,
                a.assignment_status, rc.id, rc.criterion_code, rc.title,
                rc.description, rc.max_points, rc.sort_order
         FROM edu_build.assignments a
         JOIN edu_build.courses c ON c.tenant_id = a.tenant_id AND c.id = a.course_id
         JOIN edu_build.users actor ON actor.tenant_id = a.tenant_id AND actor.id = $2
         LEFT JOIN edu_build.assessment_rubric_criteria rc
           ON rc.tenant_id = a.tenant_id AND rc.assignment_id = a.id
         WHERE a.tenant_id = $1 AND a.id = $3
           AND (
             actor.role IN ('programme_manager','quality_assurance','registrar','administrator')
             OR EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments csa
               WHERE csa.tenant_id = c.tenant_id AND csa.course_id = c.id
                 AND csa.staff_user_id = $2 AND csa.assignment_role IN ('lecturer','assessor','moderator')
             )
           )
         ORDER BY rc.sort_order, rc.criterion_code`,
        [tenantId, userId, assignmentId],
      );
      if (!result.rows?.length) return null;
      const first = result.rows[0];
      return {
        assignment: {
          id: first.assignment_id, title: first.assignment_title,
          max_score: first.max_score, assignment_status: first.assignment_status,
        },
        criteria: result.rows.filter((row) => row.id).map(({ id, criterion_code, title, description, max_points, sort_order }) => ({
          id, criterion_code, title, description, max_points, sort_order,
        })),
      };
    });
  }

  async createAssessmentRubricCriterion({
    tenantId, actorUserId, assignmentId, criterionCode, title,
    description = null, maxPoints, sortOrder = 0,
  }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const assignment = await client.query(
        `SELECT a.id, a.max_score, a.assignment_status
         FROM edu_build.assignments a
         JOIN edu_build.courses c ON c.tenant_id = a.tenant_id AND c.id = a.course_id
         JOIN edu_build.users actor ON actor.tenant_id = a.tenant_id AND actor.id = $2
         WHERE a.tenant_id = $1 AND a.id = $3
           AND a.assignment_status IN ('draft','review')
           AND (
             actor.role IN ('programme_manager','administrator')
             OR EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments csa
               WHERE csa.tenant_id = c.tenant_id AND csa.course_id = c.id
                 AND csa.staff_user_id = $2 AND csa.assignment_role = 'lecturer'
             )
             OR EXISTS (
               SELECT 1 FROM edu_build.class_groups g
               WHERE g.tenant_id = c.tenant_id AND g.course_id = c.id AND g.lead_lecturer_user_id = $2
             )
           )
         FOR UPDATE OF a`,
        [tenantId, actorUserId, assignmentId],
      );
      const target = assignment.rows?.[0];
      if (!target) return null;
      const totals = await client.query(
        `SELECT COALESCE(SUM(max_points), 0) AS total
         FROM edu_build.assessment_rubric_criteria
         WHERE tenant_id = $1 AND assignment_id = $2`,
        [tenantId, assignmentId],
      );
      const nextTotal = Number(totals.rows?.[0]?.total ?? 0) + maxPoints;
      if (nextTotal > Number(target.max_score)) {
        throw new EduBuildDataError('Rubric maximum points cannot exceed the assignment maximum.', 400, 'RUBRIC_MAXIMUM_EXCEEDED');
      }
      const result = await client.query(
        `INSERT INTO edu_build.assessment_rubric_criteria
           (tenant_id, assignment_id, criterion_code, title, description, max_points, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING id, criterion_code, title, description, max_points, sort_order`,
        [tenantId, assignmentId, criterionCode, title, description, maxPoints, sortOrder],
      );
      return result.rows?.[0] ?? null;
    });
  }

  async markAssessmentSubmission({
    tenantId, actorUserId, submissionId, score, feedback = null, rubricMarks = null,
  }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const target = await client.query(
        `SELECT s.id, s.assignment_id, a.max_score
         FROM edu_build.assessment_submissions s
         JOIN edu_build.assignments a ON a.tenant_id = s.tenant_id AND a.id = s.assignment_id
         JOIN edu_build.users actor ON actor.tenant_id = s.tenant_id AND actor.id = $2
         WHERE s.tenant_id = $1 AND s.id = $3
           AND s.submission_status IN ('submitted','under_review','returned')
           AND (
             actor.role = 'administrator'
             OR EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments csa
               WHERE csa.tenant_id = a.tenant_id AND csa.course_id = a.course_id
                 AND csa.staff_user_id = $2 AND csa.assignment_role IN ('lecturer','assessor')
             )
             OR EXISTS (
               SELECT 1 FROM edu_build.class_groups g
               WHERE g.tenant_id = a.tenant_id AND g.course_id = a.course_id AND g.lead_lecturer_user_id = $2
             )
           )
         FOR UPDATE OF s`,
        [tenantId, actorUserId, submissionId],
      );
      const submission = target.rows?.[0];
      if (!submission) return null;
      const criteria = await client.query(
        `SELECT id, max_points FROM edu_build.assessment_rubric_criteria
         WHERE tenant_id = $1 AND assignment_id = $2 ORDER BY sort_order, criterion_code`,
        [tenantId, submission.assignment_id],
      );
      let finalScore = score;
      let byId = new Map();
      if (criteria.rows?.length) {
        if (!Array.isArray(rubricMarks) || rubricMarks.length !== criteria.rows.length) {
          throw new EduBuildDataError('Every rubric criterion must be marked exactly once.', 400, 'RUBRIC_MARKS_REQUIRED');
        }
        byId = new Map(rubricMarks.map((mark) => [mark.criterionId, mark]));
        if (byId.size !== criteria.rows.length || criteria.rows.some((criterion) => !byId.has(criterion.id))) {
          throw new EduBuildDataError('Rubric marks do not match the assignment criteria.', 400, 'RUBRIC_MARKS_INVALID');
        }
        finalScore = 0;
        for (const criterion of criteria.rows) {
          const mark = byId.get(criterion.id);
          const points = Number(mark.pointsAwarded);
          if (!Number.isFinite(points) || points < 0 || points > Number(criterion.max_points)
            || (mark.feedback !== null && mark.feedback !== undefined
              && (typeof mark.feedback !== 'string' || mark.feedback.length > 2000))) {
            throw new EduBuildDataError('Rubric mark is outside the criterion limit.', 400, 'RUBRIC_MARK_INVALID');
          }
          finalScore += points;
        }
        if (Math.abs(finalScore - score) > 0.001) {
          throw new EduBuildDataError('Overall score must equal the sum of rubric marks.', 400, 'RUBRIC_TOTAL_MISMATCH');
        }
      } else if (Array.isArray(rubricMarks) && rubricMarks.length) {
        throw new EduBuildDataError('This assignment has no rubric criteria.', 400, 'RUBRIC_NOT_CONFIGURED');
      }
      if (finalScore > Number(submission.max_score)) {
        throw new EduBuildDataError('Assessment score cannot exceed the assignment maximum.', 400, 'ASSESSMENT_SCORE_INVALID');
      }
      if (criteria.rows?.length) {
        await client.query(
          `DELETE FROM edu_build.assessment_rubric_marks
           WHERE tenant_id = $1 AND submission_id = $2`,
          [tenantId, submissionId],
        );
        for (const criterion of criteria.rows) {
          const mark = byId.get(criterion.id);
          await client.query(
            `INSERT INTO edu_build.assessment_rubric_marks
               (tenant_id, submission_id, criterion_id, points_awarded, feedback, marked_by)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [tenantId, submissionId, criterion.id, Number(mark.pointsAwarded), mark.feedback ?? null, actorUserId],
          );
        }
      }
      const result = await client.query(
        `UPDATE edu_build.assessment_submissions
         SET submission_status = 'marked', score = $4, feedback = $5,
             marked_by = $2, marked_at = now(), updated_at = now()
         WHERE tenant_id = $1 AND id = $3
         RETURNING id, submission_status, score, feedback, marked_at`,
        [tenantId, actorUserId, submissionId, finalScore, feedback],
      );
      const row = result.rows?.[0];
      if (row) {
        await client.query(
          `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, occurred_at, event_data)
           VALUES ($1,$2,'assessment.marked','assessment_submission',$3,now(),$4::jsonb)`,
          [tenantId, actorUserId, row.id, JSON.stringify({ score: finalScore, rubricCriteria: criteria.rows?.length ?? 0 })],
        );
      }
      return row ?? null;
    });
  }

  async moderateAssessmentSubmission({ tenantId, actorUserId, submissionId, decision, comments = null }) {
    if (!['approved','returned'].includes(decision)) {
      throw new EduBuildDataError('Moderation decision is invalid.', 400, 'MODERATION_DECISION_INVALID');
    }
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const target = await client.query(
        `SELECT s.id FROM edu_build.assessment_submissions s
         JOIN edu_build.assignments a ON a.tenant_id = s.tenant_id AND a.id = s.assignment_id
         JOIN edu_build.users actor ON actor.tenant_id = s.tenant_id AND actor.id = $2
         WHERE s.tenant_id = $1 AND s.id = $3 AND s.submission_status = 'marked'
           AND (
             actor.role IN ('quality_assurance','administrator')
             OR EXISTS (
               SELECT 1 FROM edu_build.course_staff_assignments csa
               WHERE csa.tenant_id = a.tenant_id AND csa.course_id = a.course_id
                 AND csa.staff_user_id = $2 AND csa.assignment_role = 'moderator'
             )
           )`,
        [tenantId, actorUserId, submissionId],
      );
      if (!target.rows?.[0]) return null;
      const status = decision === 'approved' ? 'moderated' : 'returned';
      const updated = await client.query(
        `UPDATE edu_build.assessment_submissions
         SET submission_status = $4, moderated_by = $2, moderated_at = now(), updated_at = now()
         WHERE tenant_id = $1 AND id = $3 AND submission_status = 'marked'
         RETURNING id, submission_status, score, moderated_at`,
        [tenantId, actorUserId, submissionId, status],
      );
      const row = updated.rows?.[0];
      if (!row) return null;
      await client.query(
        `INSERT INTO edu_build.assessment_moderation_events
         (tenant_id, submission_id, moderator_user_id, moderation_decision, comments)
         VALUES ($1,$2,$3,$4,$5)`,
        [tenantId, submissionId, actorUserId, decision, comments],
      );
      await client.query(
        `INSERT INTO edu_build.audit_events
         (tenant_id, actor_user_id, event_type, entity_type, entity_id, occurred_at, event_data)
         VALUES ($1,$2,'assessment.moderated','assessment_submission',$3,now(),$4::jsonb)`,
        [tenantId, actorUserId, submissionId, JSON.stringify({ decision })],
      );
      return row;
    });
  }

  async releaseAssessmentResult({ tenantId, actorUserId, submissionId }) {
    return this.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `UPDATE edu_build.assessment_submissions s
         SET submission_status = 'released', released_at = now(), updated_at = now()
         FROM edu_build.assignments a, edu_build.users actor
         WHERE s.tenant_id = $1 AND s.id = $3 AND s.assignment_id = a.id
           AND a.tenant_id = s.tenant_id
           AND actor.tenant_id = s.tenant_id AND actor.id = $2
           AND actor.role IN ('quality_assurance','registrar','administrator')
           AND s.submission_status IN ('marked','moderated')
           AND (a.moderation_required = false OR s.submission_status = 'moderated')
         RETURNING s.id, s.submission_status, s.score, s.released_at`,
        [tenantId, actorUserId, submissionId],
      );
      const row = result.rows?.[0];
      if (row) {
        await client.query(
          `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, occurred_at, event_data)
           VALUES ($1,$2,'assessment.result_released','assessment_submission',$3,now(),'{}'::jsonb)`,
          [tenantId, actorUserId, row.id],
        );
      }
      return row ?? null;
    });
  }

  async listPublicCatalogue(tenantId) {
    return this.withTenantContext({ tenantId }, async (client) => {
      const result = await client.query(
        PUBLIC_PROGRAMME_SELECT + ' ORDER BY title, programme_code',
        [tenantId],
      );
      return (result.rows ?? []).map((row) => ({
        id: row.id,
        programme_code: row.programme_code,
        title: row.title,
        description: row.description,
        offering_type: row.offering_type,
        nqf_level: row.nqf_level,
        credits: row.credits,
        duration_months: row.duration_months,
        delivery_mode: row.delivery_mode,
        approval_state: row.approval_state,
        approval_authority: row.approval_authority,
        approval_reference: row.approval_reference,
        approval_valid_from: row.approval_valid_from,
        approval_valid_until: row.approval_valid_until,
        accreditation_disclosure: row.accreditation_disclosure,
        publication_verified: true,
      }));
    });
  }

  async getPublicProgramme(tenantId, programmeCode) {
    if (typeof programmeCode !== 'string' || !programmeCode.trim()) return null;
    return this.withTenantContext({ tenantId }, async (client) => {
      const result = await client.query(
        PUBLIC_PROGRAMME_SELECT + ' AND programme_code = $2 LIMIT 1',
        [tenantId, programmeCode],
      );
      const row = result.rows?.[0];
      if (!row) return null;
      return {
        id: row.id,
        programme_code: row.programme_code,
        title: row.title,
        description: row.description,
        offering_type: row.offering_type,
        nqf_level: row.nqf_level,
        credits: row.credits,
        duration_months: row.duration_months,
        delivery_mode: row.delivery_mode,
        approval_state: row.approval_state,
        approval_authority: row.approval_authority,
        approval_reference: row.approval_reference,
        approval_valid_from: row.approval_valid_from,
        approval_valid_until: row.approval_valid_until,
        accreditation_disclosure: row.accreditation_disclosure,
        publication_verified: true,
      };
    });
  }
}

export { REGULATED_OFFERINGS };