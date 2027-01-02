import {
  uploadApplicationDocument,
  createApplicationDocumentRead,
} from './private-documents.mjs';

export function createEduBuildPrivateDocumentServices({ database, objectStore, scanner, clock }) {
  if (!database) throw new TypeError('EDU-BUILD private documents require the institutional PostgreSQL adapter.');
  return Object.freeze({
    uploadApplicationDocument: (input) => uploadApplicationDocument({
      ...input, repository: database, objectStore, scanner, ...(clock ? { clock } : {}),
    }),
    createApplicationDocumentRead: (input) => createApplicationDocumentRead({
      ...input, repository: database, objectStore, ...(clock ? { clock } : {}),
    }),
  });
}
