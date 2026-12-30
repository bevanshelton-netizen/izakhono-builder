import { EduBuildAdmissionsConversionPostgres } from './admissions-conversion-postgres.mjs';
import { convertAcceptedApplication } from './admissions-conversion.mjs';

export function createEduBuildAdmissionsConversionServices({ database, clock }) {
  if (!database) throw new TypeError('EDU-BUILD admissions conversion requires the institutional PostgreSQL adapter.');
  const repository = new EduBuildAdmissionsConversionPostgres(database);
  return Object.freeze({
    convertAcceptedApplication: (input) => convertAcceptedApplication({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
  });
}
