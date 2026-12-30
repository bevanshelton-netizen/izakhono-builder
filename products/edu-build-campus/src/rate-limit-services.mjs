export class EduBuildRateLimitError extends Error {
  constructor(message,status=503,code='EDGE_RATE_LIMIT_UNAVAILABLE') {
    super(message);
    this.name='EduBuildRateLimitError';
    this.status=status;
    this.code=code;
  }
}

export function createEduBuildRateLimitServices({ edgeRateLimiter, tenantId }) {
  return Object.freeze({
    rateLimit: async ({ request, scope }) => {
      if (!edgeRateLimiter || typeof edgeRateLimiter.consume !== 'function') {
        throw new EduBuildRateLimitError('IZAKHONO EDGE rate limiting is not connected. Public admissions intake is closed until it is.');
      }
      if (typeof tenantId !== 'string' || !tenantId.trim() || typeof scope !== 'string' || !scope.trim()) {
        throw new EduBuildRateLimitError('Rate-limit tenant and scope are required.',500,'EDGE_RATE_LIMIT_CONFIGURATION_INVALID');
      }
      const result = await edgeRateLimiter.consume({ request, tenantId, scope });
      if (!result || typeof result.allowed !== 'boolean') {
        throw new EduBuildRateLimitError('IZAKHONO EDGE returned an invalid rate-limit decision.');
      }
      return {
        allowed: result.allowed,
        ...(Number.isFinite(result.retryAfterSeconds) ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
        ...(Number.isFinite(result.remaining) ? { remaining: result.remaining } : {}),
      };
    },
  });
}
