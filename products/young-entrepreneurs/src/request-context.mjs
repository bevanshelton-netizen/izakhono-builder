/**
 * Server request-context boundary for Young Entrepreneurs.
 *
 * The caller must inject adapters backed by the real FORTRESS live-session
 * service binding and trusted programme database. This module deliberately
 * does not guess the FORTRESS wire protocol or database connection contract.
 * It never accepts roles, principal IDs, consent, or tenant scope from JSON.
 */

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

export async function resolveAdultRequestContext(request, route, adapters) {
  if (!(request instanceof Request) || !route || !adapters ||
      typeof adapters.authenticateFortress !== "function" ||
      typeof adapters.loadMembershipContext !== "function" ||
      typeof adapters.loadLearner !== "function") {
    return { ok: false, response: json(503, { error: "service_unavailable" }) };
  }

  let principal;
  try {
    // Adapter contract: validate signature AND live session with FORTRESS.
    // Must return null unless the session is current and the principal active.
    principal = await adapters.authenticateFortress(request);
  } catch {
    return { ok: false, response: json(503, { error: "identity_authority_unavailable" }) };
  }
  if (!principal || principal.active !== true ||
      typeof principal.id !== "string" || principal.id.length === 0) {
    return { ok: false, response: json(401, { error: "unauthorized" }) };
  }

  if (typeof route.programmeId !== "string" || route.programmeId.length === 0 ||
      typeof route.learnerId !== "string" || route.learnerId.length === 0) {
    return { ok: false, response: json(400, { error: "invalid_route_context" }) };
  }

  let membership, learner;
  try {
    // Both lookups are keyed from the authenticated principal and route IDs.
    // Returned role, programme scope, guardian links, assignments and consent
    // must come from authoritative server-side records, never request JSON.
    [membership, learner] = await Promise.all([
      adapters.loadMembershipContext({
        principalId: principal.id,
        programmeId: route.programmeId,
      }),
      adapters.loadLearner({
        programmeId: route.programmeId,
        learnerId: route.learnerId,
      }),
    ]);
  } catch {
    return { ok: false, response: json(503, { error: "programme_data_unavailable" }) };
  }

  if (!membership || !learner) {
    return { ok: false, response: json(404, { error: "not_found" }) };
  }
  if (membership.status !== "active") {
    return { ok: false, response: json(403, { error: "membership_inactive" }) };
  }
  if (typeof membership.id !== "string" || membership.id.length === 0 ||
      membership.principalId !== principal.id ||
      membership.programmeId !== route.programmeId ||
      learner.programmeId !== route.programmeId ||
      learner.id !== route.learnerId) {
    return { ok: false, response: json(404, { error: "not_found" }) };
  }

  return {
    ok: true,
    principal,
    learner,
    context: {
      ...membership,
      membershipId: membership.id,
      principalId: principal.id,
      sessionActive: true,
      programmeId: route.programmeId,
    },
  };
}

export function authorizationFailureResponse(result) {
  if (!result || result.allowed !== false) {
    throw new TypeError("Expected a denied authorization result");
  }
  const status = result.reason === "inactive_session" ? 401 : 403;
  return json(status, { error: "forbidden", reason: result.reason });
}
