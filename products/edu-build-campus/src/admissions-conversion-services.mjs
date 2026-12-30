import { EduBuildAdmissionsConversionPostgres } from './admissions-conversion-postgres.mjs';
import { convertAcceptedApplication, listAdmissions } from './admissions-conversion.mjs';

export function createEduBuildAdmissionsConversionServices({ database, clock }) {
  if (!database) throw new TypeError('EDU-BUILD admissions conversion requires the institutional PostgreSQL adapter.');
  const repository = new EduBuildAdmissionsConversionPostgres(database);
  return Object.freeze({
    listAdmissions: (input) => listAdmissions({ ...input, repository }),
    convertAcceptedApplication: (input) => convertAcceptedApplication({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
  });
}
