export type InternalWorkerAuthorizationDecision = {
  status: 401 | 503;
  error: 'internal_worker_auth_required' | 'internal_worker_auth_not_configured';
};

export declare const MIN_INTERNAL_WORKER_TOKEN_BYTES: number;
export declare function checkInternalWorkerAuthorization(
  expectedToken: string | undefined | null,
  authorizationHeader: string | undefined | null,
): InternalWorkerAuthorizationDecision | null;
