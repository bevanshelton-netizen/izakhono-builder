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
  async createPartnerInvitation({ tenantId, userId, email, partnerRole, tokenHash, expiresAt, createdAt }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      await client.query(
        `UPDATE edu_build.workplace_partner_invitations i
         SET invitation_status='expired'
         WHERE i.tenant_id=$1 AND lower(i.invited_email)=lower($3)
           AND i.partner_role=$4 AND i.invitation_status='pending' AND i.expires_at <= $5
           AND EXISTS (
             SELECT 1 FROM edu_build.workplace_partner_memberships m
             WHERE m.tenant_id=i.tenant_id AND m.partner_id=i.partner_id
               AND m.user_id=$2 AND m.partner_role='partner_admin'
               AND m.membership_status='active'
           )`,
        [tenantId,userId,email,partnerRole,createdAt],
      );
      const result = await client.query(
        `INSERT INTO edu_build.workplace_partner_invitations
           (tenant_id, partner_id, invited_email, partner_role, token_sha256,
            invitation_status, expires_at, created_by, created_at)
         SELECT $1, m.partner_id, $3, $4, $5, 'pending', $6, $2, $7
         FROM edu_build.workplace_partner_memberships m
         JOIN edu_build.workplace_partners p
           ON p.tenant_id = m.tenant_id AND p.id = m.partner_id
         WHERE m.tenant_id = $1 AND m.user_id = $2
           AND m.membership_status = 'active' AND m.partner_role = 'partner_admin'
           AND p.partner_status = 'approved'
         RETURNING id, partner_id, expires_at`,
        [tenantId, userId, email, partnerRole, tokenHash, expiresAt, createdAt],
      );
      const invitation = result.rows?.[0];
      if (!invitation) throw new EduBuildDataError('Only an active administrator of an approved partner may invite partner users.',403,'PARTNER_INVITATION_SCOPE_DENIED');
      const partner = await client.query(
        `SELECT legal_name FROM edu_build.workplace_partners
         WHERE tenant_id=$1 AND id=$2`,
        [tenantId, invitation.partner_id],
      );
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'workplace.partner_invitation_created','workplace_partner_invitation',$3,$4::jsonb,$5)`,
        [tenantId,userId,invitation.id,JSON.stringify({email,partnerRole}),createdAt],
      );
      return { ...invitation, partnerName: partner.rows?.[0]?.legal_name ?? 'EDU-BUILD workplace partner' };
    });
  }

  async revokePartnerInvitation({ tenantId, userId, invitationId, revokedAt }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query(
        `UPDATE edu_build.workplace_partner_invitations i
         SET invitation_status='revoked'
         WHERE i.tenant_id=$1 AND i.id=$3 AND i.invitation_status='pending'
           AND EXISTS (
             SELECT 1 FROM edu_build.workplace_partner_memberships m
             WHERE m.tenant_id=i.tenant_id AND m.partner_id=i.partner_id
               AND m.user_id=$2 AND m.partner_role='partner_admin'
               AND m.membership_status='active'
           )
         RETURNING i.id`,
        [tenantId,userId,invitationId],
      );
      if (!result.rows?.[0]) throw new EduBuildDataError('Pending partner invitation was not found in your organisation.',404,'PARTNER_INVITATION_NOT_FOUND');
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'workplace.partner_invitation_revoked','workplace_partner_invitation',$3,'{}'::jsonb,$4)`,
        [tenantId,userId,invitationId,revokedAt],
      );
      return { id: invitationId, invitationStatus: 'revoked' };
    });
  }

  async claimPartnerInvitation({
    tenantId, systemActorUserId, tokenHash, identitySubject, email, displayName, claimedAt,
  }) {
    return this.database.withTenantContext({ tenantId, userId: systemActorUserId }, async (client) => {
      const found = await client.query(
        `SELECT i.id, i.partner_id, i.invited_email, i.partner_role, i.created_by,
                i.expires_at, p.legal_name
         FROM edu_build.workplace_partner_invitations i
         JOIN edu_build.workplace_partners p ON p.tenant_id=i.tenant_id AND p.id=i.partner_id
         WHERE i.tenant_id=$1 AND i.token_sha256=$2
           AND i.invitation_status='pending' AND i.expires_at > $3
         FOR UPDATE OF i`,
        [tenantId,tokenHash,claimedAt],
      );
      const invitation = found.rows?.[0];
      if (!invitation) throw new EduBuildDataError('Partner invitation is invalid, expired or already used.',410,'PARTNER_INVITATION_UNAVAILABLE');
      if (invitation.invited_email.trim().toLowerCase() !== email.trim().toLowerCase()) {
        throw new EduBuildDataError('The verified Registry email does not match the invited address.',403,'PARTNER_INVITATION_EMAIL_MISMATCH');
      }
      const role = invitation.partner_role === 'partner_admin'
        ? 'workplace_partner_admin'
        : invitation.partner_role === 'placement_coordinator'
          ? 'workplace_partner_coordinator' : 'workplace_mentor';
      const existing = await client.query(
        `SELECT id, role, account_status, email FROM edu_build.users
         WHERE tenant_id=$1 AND identity_subject=$2 FOR UPDATE`,
        [tenantId,identitySubject],
      );
      let user = existing.rows?.[0];
      if (user) {
        if (user.role !== role || user.email.trim().toLowerCase() !== email.trim().toLowerCase()
          || !['invited','active'].includes(user.account_status)) {
          throw new EduBuildDataError('This Registry identity is already linked to a different institutional role or account.',409,'PARTNER_IDENTITY_CONFLICT');
        }
      } else {
        const created = await client.query(
          `INSERT INTO edu_build.users
             (tenant_id, identity_subject, email, display_name, role, account_status, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,'invited',$6,$6)
           RETURNING id, role, account_status, email`,
          [tenantId,identitySubject,email,displayName,role,claimedAt],
        );
        user = created.rows?.[0];
      }
      const membership = await client.query(
        `SELECT id, membership_status FROM edu_build.workplace_partner_memberships
         WHERE tenant_id=$1 AND partner_id=$2 AND user_id=$3 FOR UPDATE`,
        [tenantId,invitation.partner_id,user.id],
      );
      let membershipRecord = membership.rows?.[0];
      if (membershipRecord && membershipRecord.membership_status !== 'invited' && membershipRecord.membership_status !== 'active') {
        throw new EduBuildDataError('This partner membership is not eligible for invitation acceptance.',409,'PARTNER_MEMBERSHIP_NOT_ELIGIBLE');
      }
      if (!membershipRecord) {
        const createdMembership = await client.query(
          `INSERT INTO edu_build.workplace_partner_memberships
             (tenant_id,partner_id,user_id,partner_role,membership_status,invited_by)
           VALUES ($1,$2,$3,$4,'invited',$5)
           RETURNING id, membership_status`,
          [tenantId,invitation.partner_id,user.id,invitation.partner_role,invitation.created_by],
        );
        membershipRecord = createdMembership.rows?.[0];
      }
      await client.query(
        `UPDATE edu_build.workplace_partner_invitations
         SET invitation_status='accepted', accepted_by=$3, accepted_at=$4
         WHERE tenant_id=$1 AND id=$2`,
        [tenantId,invitation.id,user.id,claimedAt],
      );
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'workplace.partner_invitation_claimed','workplace_partner_membership',$3,$4::jsonb,$5)`,
        [tenantId,user.id,membershipRecord.id,JSON.stringify({partnerId:invitation.partner_id,partnerRole:invitation.partner_role}),claimedAt],
      );
      return {
        invitationId: invitation.id, membershipId: membershipRecord.id,
        membershipStatus: membershipRecord.membership_status,
        partnerName: invitation.legal_name, role: user.role,
        awaitingInstitutionalActivation: membershipRecord.membership_status === 'invited',
      };
    });
  }

  async listPendingPartnerMemberships({ tenantId, actorUserId }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `SELECT m.id AS membership_id, m.partner_id, p.legal_name AS partner_name,
                m.partner_role, m.created_at, u.display_name, u.email,
                u.account_status
         FROM edu_build.workplace_partner_memberships m
         JOIN edu_build.workplace_partners p
           ON p.tenant_id=m.tenant_id AND p.id=m.partner_id
         JOIN edu_build.users u ON u.tenant_id=m.tenant_id AND u.id=m.user_id
         WHERE m.tenant_id=$1 AND m.membership_status='invited'
         ORDER BY m.created_at, p.legal_name, u.display_name
         LIMIT 200`,
        [tenantId],
      );
      return result.rows ?? [];
    });
  }

  async revokePartnerMembership({ tenantId, actorUserId, membershipId, revokedAt, partnerScoped = false }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const found = await client.query(
        `SELECT m.id,m.partner_id,m.user_id,m.partner_role,m.membership_status,u.account_status
         FROM edu_build.workplace_partner_memberships m
         JOIN edu_build.users u ON u.tenant_id=m.tenant_id AND u.id=m.user_id
         WHERE m.tenant_id=$1 AND m.id=$2
           AND ($3::boolean = false OR EXISTS (
             SELECT 1 FROM edu_build.workplace_partner_memberships mine
             WHERE mine.tenant_id=m.tenant_id AND mine.partner_id=m.partner_id
               AND mine.user_id=$4 AND mine.partner_role='partner_admin'
               AND mine.membership_status='active'
           ))
         FOR UPDATE OF m,u`,
        [tenantId,membershipId,partnerScoped,actorUserId],
      );
      const membership = found.rows?.[0];
      if (!membership) throw new EduBuildDataError('Partner membership was not found in your authorised scope.',404,'PARTNER_MEMBERSHIP_NOT_FOUND');
      if (partnerScoped && membership.partner_role === 'partner_admin') {
        throw new EduBuildDataError('Partner administrators cannot revoke another partner administrator.',403,'PARTNER_ADMIN_REVOCATION_DENIED');
      }
      if (membership.membership_status === 'revoked') {
        return { id: membership.id, membershipStatus: 'revoked', alreadyRevoked: true };
      }
      await client.query(
        `UPDATE edu_build.workplace_partner_memberships
         SET membership_status='revoked', activated_by=null, activated_at=null, updated_at=$3
         WHERE tenant_id=$1 AND id=$2`,
        [tenantId,membershipId,revokedAt],
      );
      const remaining = await client.query(
        `SELECT count(*)::int AS active_memberships
         FROM edu_build.workplace_partner_memberships
         WHERE tenant_id=$1 AND user_id=$2 AND membership_status='active'`,
        [tenantId,membership.user_id],
      );
      const suspended = Number(remaining.rows?.[0]?.active_memberships ?? 0) === 0;
      if (suspended) {
        await client.query(
          `UPDATE edu_build.users SET account_status='suspended', updated_at=$3
           WHERE tenant_id=$1 AND id=$2 AND account_status IN ('active','invited')`,
          [tenantId,membership.user_id,revokedAt],
        );
      }
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'workplace.partner_membership_revoked','workplace_partner_membership',$3,$4::jsonb,$5)`,
        [tenantId,actorUserId,membershipId,JSON.stringify({partnerId:membership.partner_id,accountSuspended:suspended}),revokedAt],
      );
      return { id: membership.id, membershipStatus: 'revoked', accountSuspended: suspended, alreadyRevoked: false };
    });
  }

  async activatePartnerMembership({ tenantId, actorUserId, membershipId, activatedAt }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const found = await client.query(
        `SELECT m.id,m.user_id,m.partner_role,m.membership_status,u.account_status
         FROM edu_build.workplace_partner_memberships m
         JOIN edu_build.users u ON u.tenant_id=m.tenant_id AND u.id=m.user_id
         WHERE m.tenant_id=$1 AND m.id=$2 FOR UPDATE OF m,u`,
        [tenantId,membershipId],
      );
      const membership = found.rows?.[0];
      if (!membership) throw new EduBuildDataError('Partner membership was not found.',404,'PARTNER_MEMBERSHIP_NOT_FOUND');
      if (membership.membership_status === 'active' && membership.account_status === 'active') {
        return { id: membership.id, membershipStatus: 'active', alreadyActive: true };
      }
      if (membership.membership_status !== 'invited' || !['invited','active'].includes(membership.account_status)) {
        throw new EduBuildDataError('Only an invited partner membership can be activated.',409,'PARTNER_MEMBERSHIP_NOT_INVITED');
      }
      await client.query(
        `UPDATE edu_build.users SET account_status='active', updated_at=$3
         WHERE tenant_id=$1 AND id=$2`,
        [tenantId,membership.user_id,activatedAt],
      );
      await client.query(
        `UPDATE edu_build.workplace_partner_memberships
         SET membership_status='active', activated_by=$3, activated_at=$4, updated_at=$4
         WHERE tenant_id=$1 AND id=$2`,
        [tenantId,membershipId,actorUserId,activatedAt],
      );
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'workplace.partner_membership_activated','workplace_partner_membership',$3,'{}'::jsonb,$4)`,
        [tenantId,actorUserId,membershipId,activatedAt],
      );
      return { id: membershipId, membershipStatus: 'active', alreadyActive: false };
    });
  }


  async listInstitutionalPartners({ tenantId, actorUserId }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `SELECT p.id, p.partner_code, p.legal_name, p.industry, p.partner_status,
                p.agreement_reference, p.approved_at, p.created_at, p.updated_at,
                count(DISTINCT m.id)::int AS member_count,
                count(DISTINCT ps.id)::int AS site_count,
                count(DISTINCT wp.id)::int AS placement_count
         FROM edu_build.workplace_partners p
         LEFT JOIN edu_build.workplace_partner_memberships m
           ON m.tenant_id=p.tenant_id AND m.partner_id=p.id AND m.membership_status='active'
         LEFT JOIN edu_build.workplace_partner_sites ps
           ON ps.tenant_id=p.tenant_id AND ps.partner_id=p.id
         LEFT JOIN edu_build.workplace_placements wp
           ON wp.tenant_id=p.tenant_id AND wp.partner_id=p.id
         WHERE p.tenant_id=$1
         GROUP BY p.id
         ORDER BY p.created_at DESC, p.legal_name
         LIMIT 500`,
        [tenantId],
      );
      return result.rows ?? [];
    });
  }

  async registerInstitutionalPartner({ tenantId, actorUserId, partnerCode, legalName, industry, createdAt }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `INSERT INTO edu_build.workplace_partners
           (tenant_id, partner_code, legal_name, industry, partner_status, created_at, updated_at)
         VALUES ($1,$2,$3,$4,'prospective',$5,$5)
         RETURNING id, partner_code, legal_name, industry, partner_status, created_at`,
        [tenantId, partnerCode, legalName, industry, createdAt],
      );
      const partner = result.rows?.[0];
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'workplace.partner_registered','workplace_partner',$3,$4::jsonb,$5)`,
        [tenantId, actorUserId, partner.id, JSON.stringify({ partnerCode, legalName, industry }), createdAt],
      );
      return partner;
    });
  }


  async transitionInstitutionalPartner({
    tenantId, actorUserId, partnerId, nextStatus, reason,
    agreementReference, agreementEvidenceKey, transitionedAt, allowedPreviousStatuses,
  }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
        const current = await client.query(
          `SELECT id, partner_status FROM edu_build.workplace_partners
           WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,
          [tenantId, partnerId],
        );
        const partner = current.rows?.[0];
        if (!partner) throw new EduBuildDataError('Workplace partner was not found.', 404, 'PARTNER_NOT_FOUND');
        if (!allowedPreviousStatuses.includes(partner.partner_status)) {
          throw new EduBuildDataError('The workplace partner cannot move from its current status to the requested status.', 409, 'PARTNER_STATUS_TRANSITION_INVALID');
        }
        const result = await client.query(
          `UPDATE edu_build.workplace_partners
           SET partner_status=$3,
               agreement_reference=CASE WHEN $3='approved' THEN $4 ELSE agreement_reference END,
               agreement_evidence_key=CASE WHEN $3='approved' THEN $5 ELSE agreement_evidence_key END,
               approved_by=CASE WHEN $3='approved' THEN $6 ELSE approved_by END,
               approved_at=CASE WHEN $3='approved' THEN $7 ELSE approved_at END,
               updated_at=$7
           WHERE tenant_id=$1 AND id=$2
           RETURNING id, partner_code, legal_name, partner_status, agreement_reference, approved_by, approved_at, updated_at`,
          [tenantId, partnerId, nextStatus, agreementReference, agreementEvidenceKey, actorUserId, transitionedAt],
        );
        await client.query(
          `INSERT INTO edu_build.audit_events
             (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
           VALUES ($1,$2,$3,'workplace_partner',$4,$5::jsonb,$6)`,
          [tenantId, actorUserId, 'workplace.partner_status_changed', partnerId,
           JSON.stringify({ from: partner.partner_status, to: nextStatus, reason }), transitionedAt],
        );
      return result.rows?.[0];
    });
  }


  async listInstitutionalPartnerSites({ tenantId, actorUserId }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const result = await client.query(
        `SELECT s.id, s.partner_id, s.site_code, s.site_name, s.address_line,
                s.locality, s.province, s.postal_code, s.site_status,
                s.reviewed_by, s.reviewed_at, s.created_at,
                p.partner_code, p.legal_name AS partner_name, p.partner_status
         FROM edu_build.workplace_partner_sites s
         JOIN edu_build.workplace_partners p
           ON p.tenant_id=s.tenant_id AND p.id=s.partner_id
         WHERE s.tenant_id=$1
         ORDER BY CASE s.site_status WHEN 'proposed' THEN 0 WHEN 'under_review' THEN 1 ELSE 2 END,
                  s.created_at DESC
         LIMIT 500`,
        [tenantId],
      );
      return result.rows ?? [];
    });
  }

  async transitionInstitutionalPartnerSite({
    tenantId, actorUserId, siteId, nextStatus, reason, reviewedAt, allowedPreviousStatuses,
  }) {
    return this.database.withTenantContext({ tenantId, userId: actorUserId }, async (client) => {
      const current = await client.query(
        `SELECT id, partner_id, site_status FROM edu_build.workplace_partner_sites
         WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,
        [tenantId, siteId],
      );
      const site = current.rows?.[0];
      if (!site) throw new EduBuildDataError('Workplace site was not found.', 404, 'PARTNER_SITE_NOT_FOUND');
      if (!allowedPreviousStatuses.includes(site.site_status)) {
        throw new EduBuildDataError('The workplace site cannot move from its current status to the requested status.', 409, 'PARTNER_SITE_STATUS_TRANSITION_INVALID');
      }
      const result = await client.query(
        `UPDATE edu_build.workplace_partner_sites
         SET site_status=$3,
             reviewed_by=CASE WHEN $3='approved' THEN $4 ELSE reviewed_by END,
             reviewed_at=CASE WHEN $3='approved' THEN $5 ELSE reviewed_at END,
             updated_at=$5
         WHERE tenant_id=$1 AND id=$2
         RETURNING id, partner_id, site_code, site_name, site_status, reviewed_by, reviewed_at, updated_at`,
        [tenantId, siteId, nextStatus, actorUserId, reviewedAt],
      );
      await client.query(
        `INSERT INTO edu_build.audit_events
           (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at)
         VALUES ($1,$2,'workplace.partner_site_status_changed','workplace_partner_site',$3,$4::jsonb,$5)`,
        [tenantId, actorUserId, siteId, JSON.stringify({ from: site.site_status, to: nextStatus, reason }), reviewedAt],
      );
      return result.rows?.[0];
    });
  }

}
