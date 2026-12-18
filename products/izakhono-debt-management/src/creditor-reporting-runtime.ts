import {
  getCreditorDashboard,
  type CreditorDashboardApiResult,
  type CreditorReportingDependencies,
  type ReportingAuditEvent,
  type ReportingSession,
} from "./creditor-reporting-api";
import type { CreditorReportCase } from "./creditor-reporting";

export interface CreditorReportingTransaction {
  /** The adapter must set transaction-local tenant and actor context before invoking work. */
  queryCases(input: { from: string; to: string }): Promise<readonly CreditorReportCase[]>;
  appendAudit(event: ReportingAuditEvent): Promise<boolean>;
}

export interface CreditorReportingRuntime {
  /** Must return a server-verified session; never trust browser-supplied identity or tenant fields. */
  resolveSession(): Promise<ReportingSession | null>;
  /** Must begin a database transaction, set tenant/actor context locally, and commit only on success. */
  withTenantTransaction<T>(
    scope: { organisationId: string; actorUserId: string },
    work: (transaction: CreditorReportingTransaction) => Promise<T>,
  ): Promise<T>;
  createEventId(): string;
  now(): string;
}

/**
 * Trusted runtime entry point for the creditor dashboard.
 * Tenant and actor scope are derived only from the verified server session.
 * The report query and append-only audit write share one tenant-scoped transaction.
 */
export async function runCreditorDashboard(
  input: { from: string; to: string },
  runtime: CreditorReportingRuntime,
): Promise<CreditorDashboardApiResult> {
  let session: ReportingSession | null;
  try {
    session = await runtime.resolveSession();
  } catch {
    return { ok: false, status: 500, reason: "REPORT_FAILED" };
  }

  const dependencies: CreditorReportingDependencies = {
    resolveSession: async () => session,
    queryCases: async () => { throw new Error("A tenant transaction is required"); },
    appendAudit: async () => { throw new Error("A tenant transaction is required"); },
    createEventId: runtime.createEventId,
    now: runtime.now,
  };

  if (!session || !session.active || !session.mfaEnrolled ||
      !session.userId.trim() || !session.organisationId.trim() ||
      !["creditor_admin", "creditor_viewer", "auditor"].includes(session.role)) {
    return getCreditorDashboard(input, dependencies);
  }

  try {
    return await runtime.withTenantTransaction(
      { organisationId: session.organisationId, actorUserId: session.userId },
      async (transaction) => {
        const result = await getCreditorDashboard(input, {
          ...dependencies,
          queryCases: async (scope) => {
            if (scope.organisationId !== session!.organisationId) {
              throw new Error("Tenant scope mismatch");
            }
            return transaction.queryCases({ from: scope.from, to: scope.to });
          },
          appendAudit: transaction.appendAudit.bind(transaction),
        });
        // A transaction runner commits only when work resolves. Convert every
        // fail-closed API result into an abort so failed audits/reports roll back.
        if (!result.ok) throw new ReportingTransactionAbort(result);
        return result;
      },
    );
  } catch (error) {
    if (error instanceof ReportingTransactionAbort) return error.result;
    return { ok: false, status: 500, reason: "REPORT_FAILED" };
  }
}

class ReportingTransactionAbort extends Error {
  constructor(readonly result: CreditorDashboardApiResult) {
    super("Creditor reporting transaction must roll back");
    this.name = "ReportingTransactionAbort";
  }
}
