import { EduBuildFinancePostgres } from './finance-postgres.mjs';
import {
  createStudentPaymentIntent,
  processIkhokhaPaymentWebhook,
} from './finance.mjs';

/**
 * Compose the institution's PostgreSQL finance repository, iKhokha gateway
 * and student-finance orchestration into the service interface consumed by
 * createEduBuildApi(). Secrets and the database pool remain runtime injected.
 */
export function createEduBuildFinanceServices({ database, gateway, clock }) {
  if (!database || !gateway) {
    throw new TypeError('EDU-BUILD finance requires its PostgreSQL adapter and iKhokha gateway.');
  }
  const repository = new EduBuildFinancePostgres(database);
  return Object.freeze({
    getStudentFinanceSummary({ principal, tenantId }) {
      return repository.getStudentFinanceSummary({
        tenantId,
        userId: principal.userId,
      });
    },
    createStudentPaymentIntent(input) {
      return createStudentPaymentIntent({
        ...input,
        repository,
        gateway,
        ...(clock ? { clock } : {}),
      });
    },
    processIkhokhaPaymentWebhook(input) {
      return processIkhokhaPaymentWebhook({
        ...input,
        repository,
        gateway,
        ...(clock ? { clock } : {}),
      });
    },
  });
}
