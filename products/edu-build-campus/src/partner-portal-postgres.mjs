import { EduBuildDataError } from './postgres.mjs';

export class EduBuildPartnerPortalPostgres {
  constructor(database) {
    if (!database || typeof database.withTenantContext !== 'function') {
      throw new TypeError('The EDU-BUILD PostgreSQL transaction adapter is required.');
    }
    this.database = database;
  }

  async getPartnerDashboard({ tenantId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT p.id AS partner_id, p.partner_code, p.legal_name, p.industry,
                p.partner_status, m.partner_role, m.membership_status,
                count(DISTINCT wp.id) FILTER (WHERE wp.placement_status IN ('approved','active'))::int AS active_placements,
                count(DISTINCT wp.id) FILTER (WHERE wp.placement_status = 'proposed')::int AS proposed_placements,
                count(DISTINCT le.id) FILTER (WHERE le.entry_status = 'submitted')::int AS pending_logbooks,
                count(DISTINCT ps.id) FILTER (WHERE ps.site_status = 'approved')::int AS approved_sites
         FROM edu_build.workplace_partner_memberships m
         JOIN edu_build.workplace_partners p ON p.tenant_id = m.tenant_id AND p.id = m.partner_id
         LEFT JOIN edu_build.workplace_placements wp
           ON wp.tenant_id = p.tenant_id AND wp.partner_id = p.id
           AND (m.partner_role IN ('partner_admin','placement_coordinator') OR wp.mentor_user_id = m.user_id)
         LEFT JOIN edu_build.workplace_logbook_entries le
           ON le.tenant_id = wp.tenant_id AND le.placement_id = wp.id
         LEFT JOIN edu_build.workplace_partner_sites ps
           ON ps.tenant_id = p.tenant_id AND ps.partner_id = p.id
         WHERE m.tenant_id = $1 AND m.user_id = $2 AND m.membership_status = 'active'
         GROUP BY p.id, p.partner_code, p.legal_name, p.industry, p.partner_status, m.partner_role, m.membership_status
         ORDER BY p.legal_name`,
        [tenantId, userId],
      );
      return result.rows ?? [];
    });
  }

  async listPartnerPlacements({ tenantId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT p.id, p.placement_code, p.placement_status, p.starts_on, p.ends_on,
                p.required_hours, p.workplace_site_label, ps.site_name,
                w.id AS partner_id, w.legal_name AS partner_name,
                s.student_number, u.display_name AS student_name,
                p.mentor_user_id
         FROM edu_build.workplace_partner_memberships m
         JOIN edu_build.workplace_partners w ON w.tenant_id = m.tenant_id AND w.id = m.partner_id
         JOIN edu_build.workplace_placements p ON p.tenant_id = w.tenant_id AND p.partner_id = w.id
         JOIN edu_build.students s ON s.tenant_id = p.tenant_id AND s.id = p.student_id
         JOIN edu_build.users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
         LEFT JOIN edu_build.workplace_partner_sites ps
           ON ps.tenant_id = p.tenant_id AND ps.id = p.partner_site_id
         WHERE m.tenant_id = $1 AND m.user_id = $2 AND m.membership_status = 'active'
           AND (m.partner_role IN ('partner_admin','placement_coordinator') OR p.mentor_user_id = $2)
         ORDER BY p.starts_on DESC NULLS LAST, p.created_at DESC`,
        [tenantId, userId],
      );
      return result.rows ?? [];
    });
  }

  async listPartnerSites({ tenantId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT s.id, s.site_code, s.site_name, s.address_line, s.locality,
                s.province, s.postal_code, s.site_status, s.created_at, p.legal_name AS partner_name
         FROM edu_build.workplace_partner_memberships m
         JOIN edu_build.workplace_partner_sites s
           ON s.tenant_id = m.tenant_id AND s.partner_id = m.partner_id
         JOIN edu_build.workplace_partners p
           ON p.tenant_id = s.tenant_id AND p.id = s.partner_id
         WHERE m.tenant_id = $1 AND m.user_id = $2 AND m.membership_status = 'active'
           AND m.partner_role IN ('partner_admin','placement_coordinator')
         ORDER BY s.site_name`,
        [tenantId, userId],
      );
      return result.rows ?? [];
    });
  }

  async listPartnerMembers({ tenantId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `SELECT m.id, m.partner_role, m.membership_status, m.created_at,
                m.activated_at, u.id AS user_id, u.display_name, u.email
         FROM edu_build.workplace_partner_memberships mine
         JOIN edu_build.workplace_partner_memberships m
           ON m.tenant_id = mine.tenant_id AND m.partner_id = mine.partner_id
         JOIN edu_build.users u ON u.tenant_id = m.tenant_id AND u.id = m.user_id
         WHERE mine.tenant_id = $1 AND mine.user_id = $2
           AND mine.membership_status = 'active' AND mine.partner_role = 'partner_admin'
         ORDER BY m.created_at, u.display_name`,
        [tenantId, userId],
      );
      return result.rows ?? [];
    });
  }

  async proposePartnerSite({ tenantId, userId, siteCode, siteName, addressLine, locality, province, postalCode, createdAt }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.workplace_partner_sites
           (tenant_id, partner_id, site_code, site_name, address_line, locality,
            province, postal_code, site_status, created_by, created_at, updated_at)
         SELECT $1, m.partner_id, $3, $4, $5, $6, $7, $8, 'proposed', $2, $9, $9
         FROM edu_build.workplace_partner_memberships m
         JOIN edu_build.workplace_partners p ON p.tenant_id = m.tenant_id AND p.id = m.partner_id
         WHERE m.tenant_id = $1 AND m.user_id = $2 AND m.membership_status = 'active'
           AND m.partner_role IN ('partner_admin','placement_coordinator')
           AND p.partner_status = 'approved'
         RETURNING id, site_code, site_name, address_line, locality, province, postal_code, site_status, created_at`,
        [tenantId, userId, siteCode, siteName, addressLine, locality, province, postalCode, createdAt],
      );
      if (!result.rows?.[0]) throw new EduBuildDataError('No approved partner organisation membership is available for site registration.', 403, 'PARTNER_SITE_SCOPE_DENIED');
      const site = result.rows[0];
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'workplace.partner_site_proposed','workplace_partner_site',$3,$4::jsonb,$5)`,
        [tenantId, userId, site.id, JSON.stringify({ siteCode, siteName }), createdAt],
      );
      return site;
    });
  }
}
