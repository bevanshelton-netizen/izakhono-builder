import { EduBuildDataError } from './postgres.mjs';

export class EduBuildLearningMediaPostgres {
  constructor(database) {
    if (!database || typeof database.withTenantContext !== 'function') {
      throw new TypeError('The EDU-BUILD PostgreSQL transaction adapter is required.');
    }
    this.database = database;
  }

  async createAssessmentAttachment({ tenantId, userId, submissionId, objectKey, sha256, mediaType, fileSizeBytes, uploadedAt }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.assessment_submission_attachments
           (tenant_id, submission_id, object_key, sha256, media_type, file_size_bytes, uploaded_by, uploaded_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id, submission_id, sha256, media_type, file_size_bytes, uploaded_at`,
        [tenantId, submissionId, objectKey, sha256, mediaType, fileSizeBytes, userId, uploadedAt],
      );
      const attachment = result.rows?.[0];
      if (!attachment) throw new EduBuildDataError('Assessment attachment was not recorded.', 500, 'ASSESSMENT_ATTACHMENT_NOT_RECORDED');
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'assessment.attachment_uploaded','assessment_submission_attachment',$3,$4::jsonb,$5)`,
        [tenantId, userId, attachment.id, JSON.stringify({ submissionId, sha256, mediaType, fileSizeBytes }), uploadedAt],
      );
      return attachment;
    });
  }

  async getAssessmentAttachmentAccessContext({ tenantId, attachmentId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT a.object_key, st.user_id AS student_user_id,
                array_remove(array_agg(DISTINCT csa.staff_user_id), null) AS assigned_staff_user_ids
         FROM edu_build.assessment_submission_attachments a
         JOIN edu_build.assessment_submissions sub
           ON sub.tenant_id = a.tenant_id AND sub.id = a.submission_id
         JOIN edu_build.students st
           ON st.tenant_id = sub.tenant_id AND st.id = sub.student_id
         JOIN edu_build.assignments asn
           ON asn.tenant_id = sub.tenant_id AND asn.id = sub.assignment_id
         JOIN edu_build.courses c
           ON c.tenant_id = asn.tenant_id AND c.id = asn.course_id
         LEFT JOIN edu_build.course_staff_assignments csa
           ON csa.tenant_id = c.tenant_id AND csa.course_id = c.id
         WHERE a.tenant_id = $1 AND a.id = $2
         GROUP BY a.object_key, st.user_id
         LIMIT 1`,
        [tenantId, attachmentId],
      );
      const row = result.rows?.[0];
      return row ? {
        objectKey: row.object_key,
        studentUserId: row.student_user_id,
        assignedStaffUserIds: row.assigned_staff_user_ids ?? [],
      } : null;
    });
  }

  async getLessonContentAccessContext({ tenantId, lessonId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT l.content_object_key, l.lesson_status, c.course_status,
                coalesce(array_remove(array_agg(distinct csa.staff_user_id),null),'{}') AS assigned_staff_user_ids,
                coalesce(bool_or(cm.student_id=st.id AND cm.membership_status='active'
                  AND st.student_status='active' AND e.enrolment_status='active'
                  AND c.course_status='published'
                  AND g.group_status IN ('open','active','completed')),false) AS student_has_access
         FROM edu_build.lessons l
         JOIN edu_build.course_modules m ON m.tenant_id=l.tenant_id AND m.id=l.module_id
         JOIN edu_build.courses c ON c.tenant_id=m.tenant_id AND c.id=m.course_id
         LEFT JOIN edu_build.course_staff_assignments csa
           ON csa.tenant_id=c.tenant_id AND csa.course_id=c.id
         LEFT JOIN edu_build.class_groups g
           ON g.tenant_id=c.tenant_id AND g.course_id=c.id
         LEFT JOIN edu_build.class_memberships cm
           ON cm.tenant_id=g.tenant_id AND cm.class_group_id=g.id
         LEFT JOIN edu_build.enrolments e
           ON e.tenant_id=cm.tenant_id AND e.id=cm.enrolment_id
         LEFT JOIN edu_build.students st
           ON st.tenant_id=cm.tenant_id AND st.id=cm.student_id AND st.user_id=$3
         WHERE l.tenant_id=$1 AND l.id=$2
         GROUP BY l.content_object_key,l.lesson_status,c.course_status
         LIMIT 1`,
        [tenantId,lessonId,userId],
      );
      const row=result.rows?.[0];
      return row ? {
        objectKey: row.content_object_key,
        lessonStatus: row.lesson_status,
        courseStatus: row.course_status,
        assignedStaffUserIds: row.assigned_staff_user_ids ?? [],
        studentHasAccess: row.student_has_access === true,
      } : null;
    });
  }

  async recordPrivateMediaAccess({ tenantId, userId, entityType, entityId, occurredAt }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'private_media.accessed',$3,$4,'{"purpose":"authorised-private-read"}'::jsonb,$5)`,
        [tenantId, userId, entityType, entityId, occurredAt],
      );
    });
  }

  async createLessonMediaAsset({ tenantId, userId, lessonId, objectKey, sha256, mediaType, fileSizeBytes, uploadedAt }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.lesson_media_assets
           (tenant_id, lesson_id, object_key, sha256, media_type, file_size_bytes, uploaded_by, uploaded_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id, lesson_id, sha256, media_type, file_size_bytes, uploaded_at`,
        [tenantId, lessonId, objectKey, sha256, mediaType, fileSizeBytes, userId, uploadedAt],
      );
      const asset = result.rows?.[0];
      if (!asset) throw new EduBuildDataError('Lesson media asset was not recorded.', 500, 'LESSON_MEDIA_NOT_RECORDED');
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'learning.lesson_media_uploaded','lesson_media_asset',$3,$4::jsonb,$5)`,
        [tenantId, userId, asset.id, JSON.stringify({ lessonId, sha256, mediaType, fileSizeBytes }), uploadedAt],
      );
      return asset;
    });
  }

  async getLessonMediaAccessContext({ tenantId, assetId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT a.object_key, l.lesson_status,
                array_remove(array_agg(DISTINCT csa.staff_user_id), null) AS assigned_staff_user_ids,
                bool_or(cm.student_id = st.id AND cm.membership_status = 'active'
                  AND st.student_status = 'active' AND e.enrolment_status = 'active'
                  AND c.course_status = 'published'
                  AND g.group_status IN ('open','active','completed')) AS student_has_access,
                st.user_id AS student_user_id
         FROM edu_build.lesson_media_assets a
         JOIN edu_build.lessons l ON l.tenant_id = a.tenant_id AND l.id = a.lesson_id
         JOIN edu_build.course_modules m ON m.tenant_id = l.tenant_id AND m.id = l.module_id
         JOIN edu_build.courses c ON c.tenant_id = m.tenant_id AND c.id = m.course_id
         LEFT JOIN edu_build.course_staff_assignments csa
           ON csa.tenant_id = c.tenant_id AND csa.course_id = c.id
         LEFT JOIN edu_build.class_groups g
           ON g.tenant_id = c.tenant_id AND g.course_id = c.id
         LEFT JOIN edu_build.class_memberships cm
           ON cm.tenant_id = g.tenant_id AND cm.class_group_id = g.id
         LEFT JOIN edu_build.enrolments e
           ON e.tenant_id = cm.tenant_id AND e.id = cm.enrolment_id
         LEFT JOIN edu_build.students st
           ON st.tenant_id = cm.tenant_id AND st.id = cm.student_id AND st.user_id = $3
         WHERE a.tenant_id = $1 AND a.id = $2
         GROUP BY a.object_key, l.lesson_status, st.user_id
         LIMIT 1`,
        [tenantId, assetId, userId],
      );
      const row = result.rows?.[0];
      return row ? {
        objectKey: row.object_key,
        lessonStatus: row.lesson_status,
        assignedStaffUserIds: row.assigned_staff_user_ids ?? [],
        studentHasAccess: row.student_has_access === true,
        studentUserId: row.student_user_id,
      } : null;
    });
  }
}
