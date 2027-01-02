import { EduBuildPartnerPortalPostgres } from './partner-portal-postgres.mjs';
import {
  getPartnerDashboard,
  listPartnerPlacements,
  listPartnerSites,
  listPartnerMembers,
  proposePartnerSite,
  invitePartnerUser,
  revokePartnerInvitation,
  claimPartnerInvitation,
  listPendingPartnerMemberships,
  activatePartnerMembership,
  revokePartnerMembership,
  listInstitutionalPartners,
  registerInstitutionalPartner,
  transitionInstitutionalPartner,
  listInstitutionalPartnerSites,
  transitionInstitutionalPartnerSite,
} from './partner-portal.mjs';

export function createEduBuildPartnerPortalServices({ database, clock, notificationService, publicOrigin, sessionVerifier, registryDirectory, systemActorUserId, verifyAgreementEvidence }) {
  if (!database) throw new TypeError('EDU-BUILD partner portal requires the institutional PostgreSQL adapter.');
  const repository = new EduBuildPartnerPortalPostgres(database);
  return Object.freeze({
    getPartnerDashboard: (input) => getPartnerDashboard({ ...input, repository }),
    listPartnerPlacements: (input) => listPartnerPlacements({ ...input, repository }),
    listPartnerSites: (input) => listPartnerSites({ ...input, repository }),
    listPartnerMembers: (input) => listPartnerMembers({ ...input, repository }),
    proposePartnerSite: (input) => proposePartnerSite({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
    invitePartnerUser: (input) => invitePartnerUser({
      ...input, repository, publicOrigin,
      deliverInvitation: notificationService?.sendPartnerInvitation?.bind(notificationService),
      ...(clock ? { clock } : {}),
    }),
    revokePartnerInvitation: (input) => revokePartnerInvitation({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
    claimPartnerInvitation: (input) => claimPartnerInvitation({
      ...input, repository, sessionVerifier, registryDirectory, systemActorUserId,
      ...(clock ? { clock } : {}),
    }),
    listPendingPartnerMemberships: (input) => listPendingPartnerMemberships({ ...input, repository }),
    activatePartnerMembership: (input) => activatePartnerMembership({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
    revokePartnerMembership: (input) => revokePartnerMembership({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
    listInstitutionalPartners: (input) => listInstitutionalPartners({ ...input, repository }),
    registerInstitutionalPartner: (input) => registerInstitutionalPartner({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
    transitionInstitutionalPartner: (input) => transitionInstitutionalPartner({
      ...input, repository, verifyAgreementEvidence, ...(clock ? { clock } : {}),
    }),
    listInstitutionalPartnerSites: (input) => listInstitutionalPartnerSites({ ...input, repository }),
    transitionInstitutionalPartnerSite: (input) => transitionInstitutionalPartnerSite({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
  });
}
