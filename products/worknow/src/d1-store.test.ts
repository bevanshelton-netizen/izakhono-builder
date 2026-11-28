import { strict as assert } from "node:assert";
import { D1WorknowStore, type D1PreparedStatement, type WorknowD1Database } from "./d1-store.js";

type Call = { sql: string; values: unknown[] };
class Statement implements D1PreparedStatement {
  constructor(private readonly call: Call, private readonly db: FakeD1) {}
  bind(...values: unknown[]): D1PreparedStatement { this.call.values = values; return this; }
  async first<T>(): Promise<T | null> {
    this.db.calls.push(this.call);
    if (this.call.sql.includes("FROM worknow_applications")) {
      return {
        id: "app-1", tenant_id: "tenant-b", vacancy_id: "vac-1", employer_id: "emp-1",
        applicant_subject_id: "candidate-1", status: this.db.status, direct_employer_consent: 1,
        privacy_notice_version: "notice-v1", consented_at: "2026-11-28T10:00:00Z",
        submitted_at: "2026-11-28T10:01:00Z",
      } as T;
    }
    return null;
  }
  async all<T>(): Promise<{ results?: T[] }> { this.db.calls.push(this.call); return { results: [] }; }
  async run(): Promise<{ success: boolean }> { this.db.calls.push(this.call); return { success: true }; }
}
class FakeD1 implements WorknowD1Database {
  status = "submitted";
  calls: Call[] = [];
  batches: Call[][] = [];
  prepare(sql: string): D1PreparedStatement { return new Statement({ sql, values: [] }, this); }
  async batch<T>(statements: D1PreparedStatement[]): Promise<Array<{ success: boolean }>> {
    const calls = statements.map(s => (s as Statement)["call"]);
    if (calls[0]?.sql.includes("SET status='employer_received'")) this.status = "employer_received";
    if (calls[0]?.sql.includes("SET status='withdrawn'")) this.status = "withdrawn";
    this.batches.push(calls);
    return calls.map(() => ({ success: true }));
  }
}

async function main() {
  const db = new FakeD1();
  const store = new D1WorknowStore(db, () => "2026-11-28T10:02:00Z");
  const applicant = await store.getApplicationForApplicant({ subjectId: "candidate-1" }, "app-1");
  assert.equal(applicant?.applicantId, "candidate-1");
  const applicantQuery = db.calls.at(-1)!;
  assert.match(applicantQuery.sql, /id=\? AND applicant_subject_id=\?/);
  assert.deepEqual(applicantQuery.values, ["app-1", "candidate-1"]);

  const employer = await store.getApplicationForEmployer({ subjectId: "recruiter-1", tenantId: "tenant-a" }, "app-1");
  assert.equal(employer?.tenantId, "tenant-b");
  const employerQuery = db.calls.at(-1)!;
  assert.match(employerQuery.sql, /tenant_id=\? AND id=\?/);
  assert.deepEqual(employerQuery.values, ["tenant-a", "app-1"]);

  const app = {
    id: "app-new", vacancyId: "vac-1", applicantId: "candidate-1", employerId: "emp-1",
    status: "submitted" as const,
    consent: { directEmployerApplication: true, privacyNoticeVersion: "notice-v1", consentedAt: "2026-11-28T10:00:00Z" },
    submittedAt: "2026-11-28T10:01:00Z",
  };
  await store.createApplicationWithAudit({ tenantId: "tenant-a", application: app, requestId: "req-submit", actorSubjectId: "candidate-1" });
  assert.equal(db.batches.length, 1);
  assert.equal(db.batches[0].length, 2);
  assert.match(db.batches[0][0].sql, /v\.tenant_id=\?/);
  assert.deepEqual(db.batches[0][0].values.slice(-2), ["vac-1", "tenant-a"]);
  assert.match(db.batches[0][1].sql, /WHERE changes\(\)=1/);

  await store.acknowledgeWithAudit({ tenantId: "tenant-a", application: { ...app, status: "employer_received" }, requestId: "req-ack", actorSubjectId: "recruiter-1", receivedAt: "2026-11-28T10:03:00Z" });
  assert.equal(db.batches.length, 2);
  assert.match(db.batches[1][0].sql, /tenant_id=\? AND id=\? AND employer_id=\? AND status='submitted'/);
  assert.match(db.batches[1][1].sql, /WHERE changes\(\)=1/);

  await store.withdrawApplicationWithAudit({ tenantId: "tenant-b", applicationId: "app-1", requestId: "req-withdraw", actorSubjectId: "candidate-1", withdrawnAt: "2026-11-28T10:04:00Z" });
  assert.equal(db.batches.length, 3);
  assert.match(db.batches[2][0].sql, /tenant_id=\? AND id=\? AND applicant_subject_id=\? AND status IN/);
  assert.match(db.batches[2][1].sql, /WHERE changes\(\)=1/);
  console.log("WORKNOW D1 store boundary and atomic-batch contract tests passed");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
