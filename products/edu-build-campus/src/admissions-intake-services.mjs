import {
  createPublicApplication,
  decideAdmissionsApplication,
} from './admissions-intake.mjs';
import { EduBuildAdmissionsIntakePostgres } from './admissions-intake-postgres.mjs';

export function createEduBuildAdmissionsIntakeServices({ database, clock }) {
  if (!database) throw new TypeError('EDU-BUILD admissions intake requires the institutional PostgreSQL adapter.');
  const repository = new EduBuildAdmissionsIntakePostgres(database);
  return Object.freeze({
    createApplication: (input) => createPublicApplication({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
    decideApplication: (input) => decideAdmissionsApplication({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
  });
}
