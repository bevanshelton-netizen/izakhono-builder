import { EduBuildPartnerPortalPostgres } from './partner-portal-postgres.mjs';
import {
  getPartnerDashboard,
  listPartnerPlacements,
  listPartnerSites,
  listPartnerMembers,
  proposePartnerSite,
} from './partner-portal.mjs';

export function createEduBuildPartnerPortalServices({ database, clock }) {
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
  });
}
