import { EduBuildSupportPostgres } from './support-postgres.mjs';
import {
  listStudentSupportCases,
  createStudentSupportCase,
  listStudentSupportMessages,
  postStudentSupportMessage,
  listAssignedSupportCases,
  listUnassignedSupportCases,
  assignSupportCase,
  postStaffSupportMessage,
} from './support.mjs';

export function createEduBuildSupportServices({ database }) {
  if (!database) throw new TypeError('EDU-BUILD support requires the institutional PostgreSQL adapter.');
  const repository = new EduBuildSupportPostgres(database);
  return Object.freeze({
    listStudentSupportCases: (input) => listStudentSupportCases({ ...input, repository }),
    createStudentSupportCase: (input) => createStudentSupportCase({ ...input, repository }),
    listStudentSupportMessages: (input) => listStudentSupportMessages({ ...input, repository }),
    postStudentSupportMessage: (input) => postStudentSupportMessage({ ...input, repository }),
    listAssignedSupportCases: (input) => listAssignedSupportCases({ ...input, repository }),
    listUnassignedSupportCases: (input) => listUnassignedSupportCases({ ...input, repository }),
    assignSupportCase: (input) => assignSupportCase({ ...input, repository }),
    postStaffSupportMessage: (input) => postStaffSupportMessage({ ...input, repository }),
    listStaffSupportMessages: ({ principal, tenantId, caseId }) => {
      return repository.listStaffSupportMessages({ tenantId, userId: principal.userId, caseId });
    },
  });
}
