import { EduBuildWorkplacePostgres } from './workplace-postgres.mjs';
import { uploadWorkplaceEvidence, createWorkplaceEvidenceRead } from './workplace-documents.mjs';
import {
  listStudentWorkplacePlacements,
  listStudentWorkplaceLogbook,
  submitWorkplaceLogbookEntry,
  listMentorWorkplacePlacements,
  listMentorWorkplaceLogbook,
  verifyWorkplaceLogbookEntry,
} from './workplace.mjs';

export function createEduBuildWorkplaceServices({ database, clock, objectStore, scanner }) {
  if (!database) throw new TypeError('EDU-BUILD workplace learning requires the institutional PostgreSQL adapter.');
  const repository = new EduBuildWorkplacePostgres(database);
  return Object.freeze({
    listStudentWorkplacePlacements: (input) => listStudentWorkplacePlacements({ ...input, repository }),
    listStudentWorkplaceLogbook: (input) => listStudentWorkplaceLogbook({ ...input, repository }),
    submitWorkplaceLogbookEntry: (input) => submitWorkplaceLogbookEntry({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
    listMentorWorkplacePlacements: (input) => listMentorWorkplacePlacements({ ...input, repository }),
    listMentorWorkplaceLogbook: (input) => listMentorWorkplaceLogbook({ ...input, repository }),
    verifyWorkplaceLogbookEntry: (input) => verifyWorkplaceLogbookEntry({
      ...input, repository, ...(clock ? { clock } : {}),
    }),
    uploadWorkplaceEvidence: (input) => uploadWorkplaceEvidence({
      ...input, repository, objectStore, scanner, ...(clock ? { clock } : {}),
    }),
    createWorkplaceEvidenceRead: (input) => createWorkplaceEvidenceRead({
      ...input, repository, objectStore, ...(clock ? { clock } : {}),
    }),
  });
}
