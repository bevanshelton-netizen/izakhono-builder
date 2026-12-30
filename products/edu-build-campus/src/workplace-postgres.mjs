import { EduBuildDataError } from './postgres.mjs';

export class EduBuildWorkplacePostgres {
  constructor(database) {
    if (!database || typeof database.withTenantContext !== 'function') {
      throw new TypeError('The EDU-BUILD PostgreSQL transaction adapter is required.');
    }
    this.database = database;
  }

  async listStudentWorkplacePlacements({ tenantId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        "SELECT p.id, p.placement_code, p.placement_status, p.workplace_site_label, p.starts_on, p.ends_on, p.required_hours, w.legal_name AS partner_name, p.mentor_user_id FROM edu_build.workplace_placements p JOIN edu_build.students s ON s.tenant_id = p.tenant_id AND s.id = p.student_id JOIN edu_build.workplace_partners w ON w.tenant_id = p.tenant_id AND w.id = p.partner_id WHERE p.tenant_id = $1 AND s.user_id = $2 ORDER BY p.starts_on DESC NULLS LAST",
        [tenantId, userId],
      );
      return result.rows ?? [];
    });
  }

  async listStudentWorkplaceLogbook({ tenantId, userId, placementId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const owned = await client.query(
        "SELECT p.id FROM edu_build.workplace_placements p JOIN edu_build.students s ON s.tenant_id = p.tenant_id AND s.id = p.student_id WHERE p.tenant_id = $1 AND p.id = $2 AND s.user_id = $3 LIMIT 1",
        [tenantId, placementId, userId],
      );
      if (!owned.rows?.[0]) throw new EduBuildDataError('Workplace placement not found.', 404, 'PLACEMENT_NOT_FOUND');
      const result = await client.query(
        "SELECT id, entry_date, activity_summary, hours_claimed, (evidence_object_key IS NOT NULL) AS has_evidence, entry_status, submitted_at, verified_at, mentor_comment FROM edu_build.workplace_logbook_entries WHERE tenant_id = $1 AND placement_id = $2 ORDER BY entry_date DESC, created_at DESC",
        [tenantId, placementId],
      );
      return result.rows ?? [];
    });
  }

  async submitWorkplaceLogbookEntry({
    tenantId, userId, placementId, entryDate, activitySummary, hoursClaimed,
    evidenceObjectKey, submittedAt,
  }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const placement = await client.query(
        "SELECT p.id, p.student_id, p.placement_status, e.enrolment_status FROM edu_build.workplace_placements p JOIN edu_build.students s ON s.tenant_id = p.tenant_id AND s.id = p.student_id JOIN edu_build.enrolments e ON e.tenant_id = p.tenant_id AND e.id = p.enrolment_id WHERE p.tenant_id = $1 AND p.id = $2 AND s.user_id = $3 AND p.placement_status IN ('approved','active') AND e.enrolment_status = 'active' FOR UPDATE OF p",
        [tenantId, placementId, userId],
      );
      if (!placement.rows?.[0]) throw new EduBuildDataError('An active approved workplace placement was not found.', 404, 'PLACEMENT_NOT_ACTIVE');
      const result = await client.query(
        "INSERT INTO edu_build.workplace_logbook_entries (tenant_id, placement_id, student_id, entry_date, activity_summary, hours_claimed, evidence_object_key, entry_status, submitted_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'submitted',$8) RETURNING id, placement_id, entry_date, activity_summary, hours_claimed, entry_status, submitted_at",
        [tenantId, placementId, placement.rows[0].student_id, entryDate, activitySummary, hoursClaimed, evidenceObjectKey, submittedAt],
      );
      const row = result.rows?.[0];
      await client.query(
        "INSERT INTO edu_build.audit_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1,$2,'workplace.logbook_submitted','workplace_logbook_entry',$3,$4::jsonb,$5)",
        [tenantId, userId, row.id, JSON.stringify({ placementId, hoursClaimed }), submittedAt],
      );
      return row;
    });
  }

  async listMentorWorkplacePlacements({ tenantId, mentorUserId }) {
    return this.database.withTenantContext({ tenantId, userId: mentorUserId }, async (client) => {
      const result = await client.query(
        "SELECT p.id, p.placement_code, p.placement_status, p.student_id, p.workplace_site_label, p.starts_on, p.ends_on, p.required_hours, w.legal_name AS partner_name FROM edu_build.workplace_placements p JOIN edu_build.workplace_partners w ON w.tenant_id = p.tenant_id AND w.id = p.partner_id WHERE p.tenant_id = $1 AND p.mentor_user_id = $2 ORDER BY p.starts_on DESC NULLS LAST",
        [tenantId, mentorUserId],
      );
      return result.rows ?? [];
    });
  }

  async listMentorWorkplaceLogbook({ tenantId, mentorUserId, placementId }) {
    return this.database.withTenantContext({ tenantId, userId: mentorUserId }, async (client) => {
      const assigned = await client.query(
        "SELECT id FROM edu_build.workplace_placements WHERE tenant_id = $1 AND id = $2 AND mentor_user_id = $3 LIMIT 1",
        [tenantId, placementId, mentorUserId],
      );
      if (!assigned.rows?.[0]) throw new EduBuildDataError('Assigned workplace placement not found.', 404, 'PLACEMENT_NOT_FOUND');
      const result = await client.query(
        "SELECT id, student_id, entry_date, activity_summary, hours_claimed, (evidence_object_key IS NOT NULL) AS has_evidence, entry_status, submitted_at, verified_at, mentor_comment FROM edu_build.workplace_logbook_entries WHERE tenant_id = $1 AND placement_id = $2 ORDER BY entry_date DESC, created_at DESC",
        [tenantId, placementId],
      );
      return result.rows ?? [];
    });
  }

  async verifyWorkplaceLogbookEntry({ tenantId, mentorUserId, entryId, mentorComment, verifiedAt }) {
    return this.database.withTenantContext({ tenantId, userId: mentorUserId }, async (client) => {
      const result = await client.query(
        "UPDATE edu_build.workplace_logbook_entries e SET entry_status = 'verified', verified_by = $3, verified_at = $4, mentor_comment = $5, updated_at = $4 FROM edu_build.workplace_placements p WHERE e.tenant_id = $1 AND e.id = $2 AND p.tenant_id = e.tenant_id AND p.id = e.placement_id AND p.mentor_user_id = $3 AND e.entry_status = 'submitted' RETURNING e.id, e.placement_id, e.entry_status, e.verified_by, e.verified_at, e.mentor_comment",
        [tenantId, entryId, mentorUserId, verifiedAt, mentorComment],
      );
      const row = result.rows?.[0];
      if (!row) throw new EduBuildDataError('Submitted logbook entry is not assigned to this mentor.', 404, 'LOGBOOK_ENTRY_NOT_ASSIGNED');
      await client.query(
        "INSERT INTO edu_build.audit_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1,$2,'workplace.logbook_verified','workplace_logbook_entry',$3,$4::jsonb,$5)",
        [tenantId, mentorUserId, entryId, JSON.stringify({ placementId: row.placement_id }), verifiedAt],
      );
      return row;
    });
  }
}
