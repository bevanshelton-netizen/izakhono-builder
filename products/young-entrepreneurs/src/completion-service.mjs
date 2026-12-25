import { resolveAdultRequestContext } from "./request-context.mjs";
import { authorizeCompletionWrite } from "./authorization.mjs";

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  },
});

const MAX_BODY_BYTES = 16 * 1024;
const MAX_EVIDENCE_FIELDS = 12;
const MAX_TEXT_LENGTH = 1000;

async function readCompletionPayload(request) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) return { error: "payload_too_large" };

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return { error: "json_required" };
  }

  let raw;
  try {
    raw = await request.text();
  } catch {
    return { error: "invalid_payload" };
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return { error: "payload_too_large" };
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return { error: "invalid_json" };
  }
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      body.supervisionConfirmed !== true ||
      !body.evidence || typeof body.evidence !== "object" ||
      Array.isArray(body.evidence)) {
    return { error: "supervision_attestation_required" };
  }

  const entries = Object.entries(body.evidence);
  if (entries.length > MAX_EVIDENCE_FIELDS) return { error: "invalid_evidence" };

  const evidence = {};
  for (const [key, value] of entries) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) return { error: "invalid_evidence" };
    if (typeof value === "string") {
      if (value.length > MAX_TEXT_LENGTH) return { error: "invalid_evidence" };
      evidence[key] = value;
    } else if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
      evidence[key] = value;
    } else {
      return { error: "invalid_evidence" };
    }
  }
  return { evidence: { ...evidence, supervision_confirmed_by_staff: true } };
}

/**
 * Record a supervised lesson completion through trusted injected services.
 *
 * Required adapters:
 * - authenticateFortress(request): validate token AND live session
 * - loadMembershipContext({ principalId, programmeId })
 * - loadLearner({ programmeId, learnerId })
 * - loadLesson({ programmeId, lessonId })
 * - transaction(async tx => ...): one atomic DB transaction
 *   tx.recordCompletionOnce(...)
 *   tx.awardCompletionPointsOnce(...)
 *   tx.appendAuditEvent(...)
 *
 * The transaction adapter must enforce unique idempotency keys in the database.
 * This function does not claim a database adapter or route deployment exists.
 */
export async function recordLessonCompletion(request, route, adapters) {
  if (!route || typeof route.lessonId !== "string" ||
      typeof route.programmeId !== "string" ||
      typeof route.learnerId !== "string" ||
      !adapters || typeof adapters.loadLesson !== "function" ||
      typeof adapters.transaction !== "function") {
    return json(503, { error: "service_unavailable" });
  }

  const idempotencyKey = request.headers.get("idempotency-key");
  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 128 ||
      !/^[A-Za-z0-9._:-]+$/.test(idempotencyKey)) {
    return json(400, { error: "valid_idempotency_key_required" });
  }

  const parsed = await readCompletionPayload(request);
  if (parsed.error) {
    const status = parsed.error === "payload_too_large" ? 413 : 422;
    return json(status, { error: parsed.error });
  }

  const resolved = await resolveAdultRequestContext(request, route, adapters);
  if (!resolved.ok) return resolved.response;

  let lesson;
  try {
    lesson = await adapters.loadLesson({
      programmeId: route.programmeId,
      lessonId: route.lessonId,
      ageBand: resolved.learner.ageBand,
    });
  } catch {
    return json(503, { error: "lesson_service_unavailable" });
  }
  if (!lesson) return json(404, { error: "not_found" });

  const decision = authorizeCompletionWrite(resolved.context, resolved.learner, lesson);
  if (!decision.allowed) {
    return json(403, { error: "forbidden", reason: decision.reason });
  }

  try {
    const outcome = await adapters.transaction(async (tx) => {
      const completion = await tx.recordCompletionOnce({
        learnerId: resolved.learner.id,
        lessonId: lesson.id,
        lessonVersion: lesson.version,
        idempotencyKey,
        evidence: parsed.evidence,
        actorMembershipId: resolved.context.membershipId,
      });

      if (!completion || typeof completion.created !== "boolean" ||
          typeof completion.id !== "string") {
        throw new Error("invalid_completion_adapter_result");
      }

      let points = { awarded: false, total: null };
      if (completion.created) {
        points = await tx.awardCompletionPointsOnce({
          learnerId: resolved.learner.id,
          completionId: completion.id,
          actorMembershipId: resolved.context.membershipId,
        });
        if (!points || typeof points.awarded !== "boolean" ||
            !Number.isInteger(points.total) || points.total < 0) {
          throw new Error("invalid_points_adapter_result");
        }
        await tx.appendAuditEvent({
          programmeId: route.programmeId,
          actorMembershipId: resolved.context.membershipId,
          learnerId: resolved.learner.id,
          eventType: "lesson.completion_recorded",
          eventData: { lessonId: lesson.id, lessonVersion: lesson.version },
        });
      }
      return { completion, points };
    });

    return json(200, {
      completionId: outcome.completion.id,
      created: outcome.completion.created,
      pointsAwarded: outcome.points.awarded === true,
      pointsTotal: Number.isInteger(outcome.points.total) ? outcome.points.total : null,
    });
  } catch (error) {
    // Concrete adapters should normalize unique-key conflicts to this stable
    // code. Never expose database error text to the caller.
    if (error && error.code === "IDEMPOTENCY_CONFLICT") {
      return json(409, { error: "idempotency_conflict" });
    }
    return json(503, { error: "completion_transaction_failed" });
  }
}
