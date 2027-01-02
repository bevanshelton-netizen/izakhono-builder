import { EduBuildPostgres } from './postgres.mjs';
import { createEduBuildApi } from './http.mjs';
import { createEduBuildPrivateDocumentServices } from './private-document-services.mjs';
import { createEduBuildFinanceServices } from './finance-services.mjs';
import { createEduBuildSupportServices } from './support-services.mjs';
import { createEduBuildWorkplaceServices } from './workplace-services.mjs';
import { createEduBuildPartnerPortalServices } from './partner-portal-services.mjs';
import { createEduBuildAdmissionsConversionServices } from './admissions-conversion-services.mjs';
import { createEduBuildAdmissionsIntakeServices } from './admissions-intake-services.mjs';
import { createEduBuildLearningMediaServices } from './learning-media-services.mjs';
import { createEduBuildRateLimitServices } from './rate-limit-services.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireRuntimeAdapters({
  pool, verifier, objectStore, scanner, ikhokhaGateway, notificationService,
  registryDirectory, edgeRateLimiter, systemActorUserId, tenantId,
  privacyNoticeVersion, publicOrigin,
}) {
  if (!pool || typeof pool.connect !== 'function') throw new TypeError('IZAKHONO HOST PostgreSQL pool is required.');
  if (!verifier || typeof verifier.verifySession !== 'function') throw new TypeError('IZAKHONO Registry/FORTRESS session verifier is required.');
  if (!objectStore || typeof objectStore.putPrivate !== 'function'
    || typeof objectStore.deletePrivate !== 'function'
    || typeof objectStore.createPrivateReadUrl !== 'function') {
    throw new TypeError('IZAKHONO private object storage adapter is required.');
  }
  if (!scanner || typeof scanner.scan !== 'function') throw new TypeError('IZAKHONO malware scanning adapter is required.');
  if (!ikhokhaGateway || typeof ikhokhaGateway.createPaymentLink !== 'function'
    || typeof ikhokhaGateway.verifyWebhookSignature !== 'function'
    || typeof ikhokhaGateway.verifySuccessfulPayment !== 'function'
    || typeof ikhokhaGateway.fetchPaymentStatus !== 'function') {
    throw new TypeError('The approved iKhokha gateway adapter is required.');
  }
  if (!notificationService || typeof notificationService.sendPartnerInvitation !== 'function') {
    throw new TypeError('IZAKHONO notification delivery adapter is required.');
  }
  if (!registryDirectory || typeof registryDirectory.findVerifiedProfile !== 'function') {
    throw new TypeError('IZAKHONO Registry verified-profile directory adapter is required.');
  }
  if (!edgeRateLimiter || typeof edgeRateLimiter.consume !== 'function') {
    throw new TypeError('IZAKHONO EDGE rate-limiter adapter is required.');
  }
  if (!UUID.test(systemActorUserId || '')) throw new TypeError('A tenant-scoped IZAKHONO system actor UUID is required.');
  if (!UUID.test(tenantId || '')) throw new TypeError('A valid EDU-BUILD tenant UUID is required.');
  if (typeof privacyNoticeVersion !== 'string' || !privacyNoticeVersion.trim()) {
    throw new TypeError('The current EDU-BUILD privacy notice version is required.');
  }
  const origin = new URL(publicOrigin);
  if (origin.protocol !== 'https:' || origin.username || origin.password) {
    throw new TypeError('The EDU-BUILD public origin must be verified HTTPS.');
  }
}

/**
 * Compose every EDU-BUILD HTTP service against IZAKHONO-owned adapters.
 * This function deliberately refuses to start if a required security, storage,
 * rate-limit, notification or payment adapter is missing.
 */
export function createEduBuildCampusRuntime({
  pool, tenantId, verifier, objectStore, scanner, ikhokhaGateway,
  notificationService, registryDirectory, edgeRateLimiter,
  systemActorUserId, privacyNoticeVersion, publicOrigin, clock,
}) {
  requireRuntimeAdapters({
    pool, tenantId, verifier, objectStore, scanner, ikhokhaGateway,
    notificationService, registryDirectory, edgeRateLimiter,
    systemActorUserId, privacyNoticeVersion, publicOrigin,
  });

  const database = new EduBuildPostgres(pool);
  const services = Object.freeze({
    ...createEduBuildPrivateDocumentServices({ database, objectStore, scanner, clock }),
    ...createEduBuildFinanceServices({ database, gateway: ikhokhaGateway, clock }),
    ...createEduBuildSupportServices({ database }),
    ...createEduBuildWorkplaceServices({ database, clock, objectStore, scanner }),
    ...createEduBuildPartnerPortalServices({
      database, clock, notificationService, publicOrigin,
      sessionVerifier: verifier, registryDirectory, systemActorUserId,
    }),
    ...createEduBuildAdmissionsConversionServices({ database, clock }),
    ...createEduBuildAdmissionsIntakeServices({ database, clock }),
    ...createEduBuildLearningMediaServices({ database, objectStore, scanner, clock }),
    ...createEduBuildRateLimitServices({ edgeRateLimiter, tenantId }),
  });

  return Object.freeze({
    database,
    services,
    api: createEduBuildApi({
      tenantId, privacyNoticeVersion, admissionsEnabled: true,
      database, verifier, directory: database, services,
    }),
  });
}
