import { EduBuildDataError } from './postgres.mjs';

export class EduBuildSupportPostgres {
  constructor(database) {
    if (!database || typeof database.withTenantContext !== 'function') {
      throw new TypeError('The EDU-BUILD PostgreSQL transaction adapter is required.');
    }
    this.database = database;
  }

  async listStudentSupportCases({ tenantId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        "SELECT c.id, c.case_number, c.category, c.priority, c.case_status, c.subject, (c.assigned_to IS NOT NULL) AS has_assigned_advisor, c.created_at, c.updated_at, c.resolved_at FROM edu_build.student_support_cases c JOIN edu_build.students s ON s.tenant_id = c.tenant_id AND s.id = c.student_id WHERE c.tenant_id = $1 AND s.user_id = $2 ORDER BY c.created_at DESC",
        [tenantId, userId],
      );
      return result.rows ?? [];
    });
  }

  async createStudentSupportCase({ tenantId, userId, category, subject, caseNumber }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const student = await client.query(
        "SELECT id FROM edu_build.students WHERE tenant_id = $1 AND user_id = $2 LIMIT 1",
        [tenantId, userId],
      );
      const studentId = student.rows?.[0]?.id;
      if (!studentId) throw new EduBuildDataError('Student record not found.', 404, 'STUDENT_NOT_FOUND');
      const created = await client.query(
        "INSERT INTO edu_build.student_support_cases (tenant_id, student_id, case_number, category, subject) VALUES ($1,$2,$3,$4,$5) RETURNING id, case_number, category, priority, case_status, subject, created_at",
        [tenantId, studentId, caseNumber, category, subject],
      );
      const row = created.rows?.[0];
      await client.query(
        "INSERT INTO edu_build.audit_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1,$2,'support.case_created','support_case',$3,$4::jsonb)",
        [tenantId, userId, row.id, JSON.stringify({ category })],
      );
      return row;
    });
  }

  async listStudentSupportMessages({ tenantId, userId, caseId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const owned = await client.query(
        "SELECT c.id FROM edu_build.student_support_cases c JOIN edu_build.students s ON s.tenant_id = c.tenant_id AND s.id = c.student_id WHERE c.tenant_id = $1 AND c.id = $2 AND s.user_id = $3 LIMIT 1",
        [tenantId, caseId, userId],
      );
      if (!owned.rows?.[0]) throw new EduBuildDataError('Support case not found.', 404, 'CASE_NOT_FOUND');
      const result = await client.query(
        "SELECT m.id, CASE WHEN u.role = 'student' THEN 'student' ELSE 'staff' END AS author_type, m.message_body, m.created_at FROM edu_build.student_support_messages m JOIN edu_build.users u ON u.tenant_id = m.tenant_id AND u.id = m.author_user_id WHERE m.tenant_id = $1 AND m.case_id = $2 AND m.visibility = 'student_and_staff' ORDER BY m.created_at ASC",
        [tenantId, caseId],
      );
      return result.rows ?? [];
    });
  }

  async postStudentSupportMessage({ tenantId, userId, caseId, messageBody, visibility }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const owned = await client.query(
        "SELECT c.id FROM edu_build.student_support_cases c JOIN edu_build.students s ON s.tenant_id = c.tenant_id AND s.id = c.student_id WHERE c.tenant_id = $1 AND c.id = $2 AND s.user_id = $3 AND c.case_status NOT IN ('resolved','closed') FOR UPDATE OF c",
        [tenantId, caseId, userId],
      );
      if (!owned.rows?.[0]) throw new EduBuildDataError('Open support case not found.', 404, 'CASE_NOT_FOUND');
      const result = await client.query(
        "INSERT INTO edu_build.student_support_messages (tenant_id, case_id, author_user_id, message_body, visibility) VALUES ($1,$2,$3,$4,$5) RETURNING id, message_body, visibility, created_at",
        [tenantId, caseId, userId, messageBody, visibility],
      );
      await client.query(
        "UPDATE edu_build.student_support_cases SET case_status = 'waiting_internal', updated_at = now() WHERE tenant_id = $1 AND id = $2",
        [tenantId, caseId],
      );
      await client.query(
        "INSERT INTO edu_build.audit_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1,$2,'support.student_message_added','support_case',$3,'{}'::jsonb)",
        [tenantId, userId, caseId],
      );
      return result.rows?.[0];
    });
  }

  async listAssignedSupportCases({ tenantId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        "SELECT id, case_number, student_id, category, priority, case_status, subject, created_at, updated_at FROM edu_build.student_support_cases WHERE tenant_id = $1 AND assigned_to = $2 ORDER BY CASE priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END, created_at ASC",
        [tenantId, userId],
      );
      return result.rows ?? [];
    });
  }

  async listUnassignedSupportCases({ tenantId }) {
    return this.database.withTenantContext({ tenantId }, async (client) => {
      const result = await client.query(
        "SELECT id, case_number, student_id, category, priority, case_status, subject, created_at FROM edu_build.student_support_cases WHERE tenant_id = $1 AND assigned_to IS NULL AND case_status NOT IN ('resolved','closed') ORDER BY created_at ASC",
        [tenantId],
      );
      return result.rows ?? [];
    });
  }

  async assignSupportCase({ tenantId, actorUserId, caseId, assigneeUserId }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const assignee = await client.query(
        "SELECT id FROM edu_build.users WHERE tenant_id = $1 AND id = $2 AND role IN ('academic_advisor','administrator') AND account_status = 'active' LIMIT 1",
        [tenantId, assigneeUserId],
      );
      if (!assignee.rows?.[0]) throw new EduBuildDataError('Assignee must be an active academic advisor or administrator.', 400, 'ASSIGNEE_INVALID');
      const result = await client.query(
        "UPDATE edu_build.student_support_cases SET assigned_to = $3, case_status = 'assigned', updated_at = now() WHERE tenant_id = $1 AND id = $2 AND case_status NOT IN ('resolved','closed') RETURNING id, case_number, assigned_to, case_status",
        [tenantId, caseId, assigneeUserId],
      );
      const row = result.rows?.[0];
      if (!row) throw new EduBuildDataError('Support case not found or closed.', 404, 'CASE_NOT_ASSIGNABLE');
      await client.query(
        "INSERT INTO edu_build.audit_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1,$2,'support.case_assigned','support_case',$3,$4::jsonb)",
        [tenantId, actorUserId, caseId, JSON.stringify({ assigneeUserId })],
      );
      return row;
    });
  }

  async listStaffSupportMessages({ tenantId, userId, caseId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const assigned = await client.query(
        "SELECT id FROM edu_build.student_support_cases WHERE tenant_id = $1 AND id = $2 AND assigned_to = $3 LIMIT 1",
        [tenantId, caseId, userId],
      );
      if (!assigned.rows?.[0]) throw new EduBuildDataError('Assigned support case not found.', 404, 'CASE_NOT_FOUND');
      const result = await client.query(
        "SELECT m.id, CASE WHEN u.role = 'student' THEN 'student' ELSE 'staff' END AS author_type, m.message_body, m.visibility, m.created_at FROM edu_build.student_support_messages m JOIN edu_build.users u ON u.tenant_id = m.tenant_id AND u.id = m.author_user_id WHERE m.tenant_id = $1 AND m.case_id = $2 ORDER BY m.created_at ASC",
        [tenantId, caseId],
      );
      return result.rows ?? [];
    });
  }

  async postStaffSupportMessage({ tenantId, userId, caseId, messageBody, visibility }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const assigned = await client.query(
        "SELECT id FROM edu_build.student_support_cases WHERE tenant_id = $1 AND id = $2 AND assigned_to = $3 AND case_status NOT IN ('resolved','closed') FOR UPDATE",
        [tenantId, caseId, userId],
      );
      if (!assigned.rows?.[0]) throw new EduBuildDataError('Assigned open support case not found.', 404, 'CASE_NOT_FOUND');
      const result = await client.query(
        "INSERT INTO edu_build.student_support_messages (tenant_id, case_id, author_user_id, message_body, visibility) VALUES ($1,$2,$3,$4,$5) RETURNING id, author_user_id, message_body, visibility, created_at",
        [tenantId, caseId, userId, messageBody, visibility],
      );
      const nextStatus = visibility === 'student_and_staff' ? 'waiting_for_student' : 'waiting_internal';
      await client.query(
        "UPDATE edu_build.student_support_cases SET case_status = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2",
        [tenantId, caseId, nextStatus],
      );
      await client.query(
        "INSERT INTO edu_build.audit_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1,$2,'support.staff_message_added','support_case',$3,$4::jsonb)",
        [tenantId, userId, caseId, JSON.stringify({ visibility })],
      );
      return result.rows?.[0];
    });
  }

  async resolveAssignedSupportCase({ tenantId, userId, caseId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        "UPDATE edu_build.student_support_cases SET case_status = 'resolved', resolved_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2 AND assigned_to = $3 AND case_status NOT IN ('resolved','closed') RETURNING id, case_number, case_status, resolved_at",
        [tenantId, caseId, userId],
      );
      const row = result.rows?.[0];
      if (!row) throw new EduBuildDataError('Assigned open support case not found.', 404, 'CASE_NOT_FOUND');
      await client.query(
        "INSERT INTO edu_build.audit_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1,$2,'support.case_resolved','support_case',$3,'{}'::jsonb)",
        [tenantId, userId, caseId],
      );
      return row;
    });
  }
}
