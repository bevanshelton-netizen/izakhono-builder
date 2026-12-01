const ACTIONS = new Set([
  'workload:create',
  'workload:read',
  'workload:stop',
  'workload:cancel',
  'workload:logs',
  'plan:read'
]);

const ROLE_ACTIONS = Object.freeze({
  OWNER: ACTIONS,
  SECURITY_ADMIN: ACTIONS,
  ANALYST: new Set(['workload:create','workload:read','workload:logs','plan:read']),
  VIEWER: new Set(['workload:read','workload:logs','plan:read'])
});

function bearer(request) {
  const value = typeof request?.headers?.get === 'function'
    ? request.headers.get('authorization') || ''
    : typeof request?.headers?.authorization === 'string' ? request.headers.authorization : '';
  const match = value.match(/^Bearer\s+([^\s]+)$/i);
  return match && match[1].length <= 8192 ? match[1] : null;
}

function validPrincipal(identity, expectedIssuer, expectedAudience, nowSeconds) {
  const principal = identity?.principal;
  return identity?.valid === true &&
    identity?.verified === true &&
    identity?.issuer === expectedIssuer &&
    identity?.audience === expectedAudience &&
    Number.isInteger(identity?.expiresAt) &&
    identity.expiresAt > nowSeconds &&
    typeof principal?.id === 'string' && principal.id.length > 0 &&
    typeof principal?.tenantId === 'string' && principal.tenantId.length > 0 &&
    principal.active === true &&
    Object.hasOwn(ROLE_ACTIONS, principal.role);
}

/**
 * Tenant policy boundary for the Super Cloud gateway.
 *
 * resolveIdentity MUST call the trusted FORTRESS/session authority and return
 * a verified, live principal. It must not merely decode a JWT or trust claims
 * supplied by the request. Resource records must be loaded from trusted
 * persistence before authorizeResource is called.
 */
export function createTenantAuthorization({
  resolveIdentity,
  appendAudit,
  issuer,
  audience,
  now = () => Date.now()
} = {}) {
  if (typeof resolveIdentity !== 'function' || typeof appendAudit !== 'function' ||
      typeof issuer !== 'string' || !issuer || typeof audience !== 'string' || !audience) {
    throw new Error('tenant_authorization_dependencies_required');
  }

  async function audit(event) {
    try {
      await appendAudit({
        at: new Date(now()).toISOString(),
        actorId: event.actorId || null,
        tenantId: event.tenantId || null,
        action: event.action,
        resourceId: event.resourceId || null,
        outcome: event.outcome,
        reason: event.reason
      });
      return true;
    } catch {
      return false;
    }
  }

  async function authenticate(request) {
    const token = bearer(request);
    if (!token) {
      const recorded = await audit({ action:'identity:authenticate', outcome:'denied', reason:'missing_or_malformed_bearer' });
      return { ok:false, status:recorded ? 401 : 503, error:recorded ? 'tenant_authentication_required' : 'tenant_audit_unavailable' };
    }

    let identity;
    try { identity = await resolveIdentity(token); }
    catch { identity = null; }

    if (!validPrincipal(identity, issuer, audience, Math.floor(now()/1000))) {
      const recorded = await audit({ action:'identity:authenticate', outcome:'denied', reason:'identity_not_verified' });
      return { ok:false, status:recorded ? 401 : 503, error:recorded ? 'tenant_identity_invalid' : 'tenant_audit_unavailable' };
    }

    return { ok:true, principal:identity.principal };
  }

  async function authorizeCreate(request) {
    const result = await authenticate(request);
    if (!result.ok) return result;
    const { principal } = result;
    const allowed = ROLE_ACTIONS[principal.role].has('workload:create');
    const recorded = await audit({
      actorId:principal.id, tenantId:principal.tenantId, action:'workload:create',
      outcome:allowed ? 'allowed' : 'denied', reason:allowed ? 'role_permitted' : 'role_forbidden'
    });
    if (!recorded) return { ok:false, status:503, error:'tenant_audit_unavailable' };
    return allowed
      ? { ok:true, principal, tenantId:principal.tenantId }
      : { ok:false, status:403, error:'tenant_action_forbidden' };
  }

  async function authorizeResource(request, { action, resource } = {}) {
    const result = await authenticate(request);
    if (!result.ok) return result;
    const { principal } = result;
    if (!ACTIONS.has(action) || action === 'workload:create') {
      return { ok:false, status:400, error:'tenant_action_invalid' };
    }
    if (!resource || typeof resource.id !== 'string' ||
        typeof resource.tenantId !== 'string' || !resource.tenantId) {
      return { ok:false, status:404, error:'tenant_resource_not_found' };
    }
    const sameTenant = resource.tenantId === principal.tenantId;
    const roleAllowed = ROLE_ACTIONS[principal.role].has(action);
    const allowed = sameTenant && roleAllowed;
    const reason = !sameTenant ? 'cross_tenant_access_denied' : !roleAllowed ? 'role_forbidden' : 'tenant_resource_owned';
    const recorded = await audit({
      actorId:principal.id, tenantId:principal.tenantId, action,
      resourceId:resource.id, outcome:allowed ? 'allowed' : 'denied', reason
    });
    if (!recorded) return { ok:false, status:503, error:'tenant_audit_unavailable' };
    if (!sameTenant) return { ok:false, status:404, error:'tenant_resource_not_found' };
    if (!roleAllowed) return { ok:false, status:403, error:'tenant_action_forbidden' };
    return { ok:true, principal, resource };
  }

  return { authenticate, authorizeCreate, authorizeResource };
}
