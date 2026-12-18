export interface WorkflowState {
  id: string;
  organisationId: string;
  status: string;
}
export interface WorkflowEvent {
  eventId: string;
  organisationId: string;
  subjectId: string;
  actorUserId: string;
  action: string;
  fromStatus: string;
  toStatus: string;
  occurredAt: string;
  reason?: string;
}
export interface WorkflowTransaction {
  findEvent(organisationId: string, eventId: string): Promise<WorkflowEvent | null>;
  lockState(organisationId: string, subjectId: string): Promise<WorkflowState | null>;
  compareAndSetState(input: {
    organisationId: string;
    subjectId: string;
    expectedStatus: string;
    nextStatus: string;
  }): Promise<boolean>;
  appendEvent(event: WorkflowEvent): Promise<void>;
}
export interface WorkflowTransactionRunner {
  /** Must use one database transaction; any thrown error must roll back every write. */
  run<T>(work: (tx: WorkflowTransaction) => Promise<T>): Promise<T>;
}
function sameWorkflowEvent(left: WorkflowEvent, right: WorkflowEvent): boolean {
  return left.eventId === right.eventId &&
    left.organisationId === right.organisationId &&
    left.subjectId === right.subjectId &&
    left.actorUserId === right.actorUserId &&
    left.action === right.action &&
    left.fromStatus === right.fromStatus &&
    left.toStatus === right.toStatus &&
    Date.parse(left.occurredAt) === Date.parse(right.occurredAt) &&
    (left.reason ?? "") === (right.reason ?? "");
}
export type PersistWorkflowResult =
  | { ok: true; replayed: boolean; state: WorkflowState; event: WorkflowEvent }
  | { ok: false; reason: "INVALID_EVENT" | "TENANT_MISMATCH" | "STATE_NOT_FOUND" | "STATE_CONFLICT" | "IDEMPOTENCY_CONFLICT" | "PERSISTENCE_FAILED" };

/**
 * Persists a previously policy-approved transition.
 * The trusted API must derive tenant/actor from its authenticated session and
 * call this only after the relevant pure workflow policy returns ok:true.
 */
export async function persistWorkflowDecision(
  runner: WorkflowTransactionRunner,
  input: { expectedStatus: string; nextStatus: string; event: WorkflowEvent },
): Promise<PersistWorkflowResult> {
  const { event } = input;
  if (!event.eventId.trim() || !event.organisationId.trim() || !event.subjectId.trim() ||
      !event.actorUserId.trim() || !event.action.trim() ||
      !Number.isFinite(Date.parse(event.occurredAt)) ||
      !input.expectedStatus.trim() || !input.nextStatus.trim()) {
    return { ok: false, reason: "INVALID_EVENT" };
  }
  if (input.expectedStatus === input.nextStatus || event.fromStatus !== input.expectedStatus ||
      event.toStatus !== input.nextStatus) return { ok: false, reason: "INVALID_EVENT" };

  try {
    return await runner.run(async (tx) => {
      // Lock the subject before checking idempotency. Concurrent retries for the
      // same subject now serialize: the second transaction sees the committed
      // event and replays it instead of incorrectly returning STATE_CONFLICT.
      const current = await tx.lockState(event.organisationId, event.subjectId);
      if (!current) return { ok: false, reason: "STATE_NOT_FOUND" } as const;
      if (current.organisationId !== event.organisationId) return { ok: false, reason: "TENANT_MISMATCH" } as const;

      const prior = await tx.findEvent(event.organisationId, event.eventId);
      if (prior) {
        const same = sameWorkflowEvent(prior, event);
        if (!same) return { ok: false, reason: "IDEMPOTENCY_CONFLICT" } as const;
        return { ok: true, replayed: true, state: current, event: prior } as const;
      }

      if (current.status !== input.expectedStatus) return { ok: false, reason: "STATE_CONFLICT" } as const;

      const updated = await tx.compareAndSetState({
        organisationId: event.organisationId,
        subjectId: event.subjectId,
        expectedStatus: input.expectedStatus,
        nextStatus: input.nextStatus,
      });
      if (!updated) return { ok: false, reason: "STATE_CONFLICT" } as const;

      await tx.appendEvent(event);
      return {
        ok: true,
        replayed: false,
        state: { ...current, status: input.nextStatus },
        event,
      } as const;
    });
  } catch {
    return { ok: false, reason: "PERSISTENCE_FAILED" };
  }
}
