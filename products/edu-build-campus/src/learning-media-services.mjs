import { EduBuildLearningMediaPostgres } from './learning-media-postgres.mjs';
import {
  uploadAssessmentSubmissionAttachment,
  createAssessmentSubmissionAttachmentRead,
  uploadLessonMediaAsset,
  createLessonMediaRead,
  createLessonContentRead,
} from './learning-media.mjs';

export function createEduBuildLearningMediaServices({ database, objectStore, scanner, clock }) {
  if (!database) throw new TypeError('EDU-BUILD learning media requires the institutional PostgreSQL adapter.');
  const repository = new EduBuildLearningMediaPostgres(database);
  return Object.freeze({
    uploadAssessmentSubmissionAttachment: (input) => uploadAssessmentSubmissionAttachment({
      ...input, repository, objectStore, scanner, ...(clock ? { clock } : {}),
    }),
    createAssessmentSubmissionAttachmentRead: (input) => createAssessmentSubmissionAttachmentRead({
      ...input, repository, objectStore, ...(clock ? { clock } : {}),
    }),
    uploadLessonMediaAsset: (input) => uploadLessonMediaAsset({
      ...input, repository, objectStore, scanner, ...(clock ? { clock } : {}),
    }),
    createLessonMediaRead: (input) => createLessonMediaRead({
      ...input, repository, objectStore, ...(clock ? { clock } : {}),
    }),
    createLessonContentRead: (input) => createLessonContentRead({
      ...input, repository, objectStore, ...(clock ? { clock } : {}),
    }),
  });
}
