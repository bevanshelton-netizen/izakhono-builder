import test from 'node:test';
import assert from 'node:assert/strict';
import { EduBuildFinancePostgres } from '../src/finance-postgres.mjs';

const TENANT = 'edu-build-tenant';
const USER = 'student-user';

function databaseWithResponses(responses) {
  const calls = [];
  const scopes = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql: String(sql), values });
      const next = responses.shift();
      if (!next) throw new Error('Unexpected SQL query: ' + sql);
      if (next.error) throw next.error;
      return next;
    },
  };
  return {
    calls,
    scopes,
    database: {
      async withTenantContext(scope, operation) {
        scopes.push(scope);
        return operation(client);
      },
    },
  };
}

test('finance repository scopes invoice balance lookup to the authenticated student', async () => {
  const f = databaseWithResponses([{ rows: [{
    id: 'invoice-1', invoice_number: 'EB-001', invoice_status: 'issued',
    student_id: 'student-record-1', student_user_id: USER,
    total_cents: '250000', paid_cents: '50000', outstanding_cents: '200000',
  }] }]);
  const repository = new EduBuildFinancePostgres(f.database);
  const result = await repository.getInvoiceBalanceForStudent({
    tenantId: TENANT, userId: USER, invoiceId: 'invoice-1',
  });
  assert.equal(f.scopes[0].tenantId, TENANT);
  assert.equal(f.scopes[0].userId, USER);
  assert.equal(result.studentUserId, USER);
  assert.equal(result.outstandingCents, 200000);
  assert.ok(f.calls[0].sql.includes('s.user_id = $3'));
});

test('finance reservation replays the existing idempotency record without requiring a still-open invoice', async () => {
  const f = databaseWithResponses([
    { rows: [{
      id: 'attempt-existing', invoice_id: 'invoice-1', external_transaction_id: 'EDU-existing',
      request_hash: 'same-hash', amount_cents: '250000', payment_status: 'succeeded',
      provider_reference: 'paylink-1', checkout_reference: 'https://securepay.ikhokha.red/pay-1',
    }] },
    { rows: [{ id: 'invoice-1' }] },
    { rows: [{
      id: 'attempt-existing', external_transaction_id: 'EDU-existing',
      request_hash: 'same-hash', amount_cents: '250000', payment_status: 'succeeded',
      provider_reference: 'paylink-1', checkout_reference: 'https://securepay.ikhokha.red/pay-1',
    }] },
  ]);
  const repository = new EduBuildFinancePostgres(f.database);
  const result = await repository.reservePaymentAttempt({
    tenantId: TENANT, userId: USER, studentId: 'student-1', invoiceId: 'invoice-1',
    idempotencyKey: 'student-payment-0001', requestHash: 'same-hash',
    externalTransactionId: 'EDU-new-random-id', amountCents: 250000,
    initiatedAt: '2026-12-30T00:00:00.000Z',
  });
  assert.equal(result.requestHashMismatch, false);
  assert.equal(result.attempt.paymentStatus, 'succeeded');
  assert.equal(result.attempt.externalTransactionId, 'EDU-existing');
  assert.equal(f.calls.length, 3);
});

test('new finance reservation locks the invoice before inserting the payment attempt', async () => {
  const f = databaseWithResponses([
    { rows: [] },
    { rows: [{ id: 'invoice-1', invoice_status: 'issued', student_id: 'student-1', outstanding_cents: '250000' }] },
    { rows: [{
      id: 'attempt-1', external_transaction_id: 'EDU-new',
      request_hash: 'hash-1', amount_cents: '250000', payment_status: 'created',
      provider_reference: null, checkout_reference: null,
    }] },
  ]);
  const repository = new EduBuildFinancePostgres(f.database);
  const result = await repository.reservePaymentAttempt({
    tenantId: TENANT, userId: USER, studentId: 'student-1', invoiceId: 'invoice-1',
    idempotencyKey: 'student-payment-0002', requestHash: 'hash-1',
    externalTransactionId: 'EDU-new', amountCents: 250000,
    initiatedAt: '2026-12-30T00:00:00.000Z',
  });
  assert.equal(result.attempt.id, 'attempt-1');
  assert.match(f.calls[1].sql, /FOR UPDATE OF i/);
  assert.match(f.calls[2].sql, /INSERT INTO edu_build\.student_payment_attempts/);
});

test('settlement locks invoice before attempt, allocates exact funds and records immutable events', async () => {
  const f = databaseWithResponses([
    { rows: [{ invoice_id: 'invoice-1' }] },
    { rows: [{ id: 'invoice-1' }] },
    { rows: [{
      id: 'attempt-1', student_id: 'student-1', invoice_id: 'invoice-1',
      provider: 'ikhokha', provider_reference: 'paylink-1',
      external_transaction_id: 'EDU-transaction-1', amount_cents: '250000',
      payment_status: 'pending',
    }] },
    { rows: [{ invoice_status: 'issued', outstanding_cents: '250000' }] },
    { rows: [] },
    { rows: [] },
    { rows: [{ total_cents: '250000', paid_cents: '250000' }] },
    { rows: [] },
    { rows: [] },
    { rows: [] },
  ]);
  const repository = new EduBuildFinancePostgres(f.database);
  const result = await repository.settlePaymentAttempt({
    tenantId: TENANT, attemptId: 'attempt-1', provider: 'ikhokha',
    providerReference: 'paylink-1', externalTransactionId: 'EDU-transaction-1',
    amountCents: 250000, eventReference: 'ikhokha:paylink-1:SUCCESS',
    settledAt: '2026-12-30T00:00:00.000Z',
  });
  assert.equal(result.duplicate, false);
  assert.equal(result.invoiceStatus, 'paid');
  assert.equal(result.outstandingCents, 0);
  assert.match(f.calls[1].sql, /FOR UPDATE/);
  assert.match(f.calls[2].sql, /FOR UPDATE/);
  assert.match(f.calls[5].sql, /student_payment_allocations/);
  assert.ok(f.calls.some((call) => call.sql.includes('student_finance_events')));
  assert.ok(f.calls.some((call) => call.sql.includes('audit_events')));
});

test('already-settled payment webhook is idempotent', async () => {
  const f = databaseWithResponses([
    { rows: [{ invoice_id: 'invoice-1' }] },
    { rows: [{ id: 'invoice-1' }] },
    { rows: [{
      id: 'attempt-1', student_id: 'student-1', invoice_id: 'invoice-1',
      provider: 'ikhokha', provider_reference: 'paylink-1',
      external_transaction_id: 'EDU-transaction-1', amount_cents: '250000',
      payment_status: 'succeeded',
    }] },
  ]);
  const repository = new EduBuildFinancePostgres(f.database);
  const result = await repository.settlePaymentAttempt({
    tenantId: TENANT, attemptId: 'attempt-1', providerReference: 'paylink-1',
    externalTransactionId: 'EDU-transaction-1', amountCents: 250000,
    eventReference: 'ikhokha:paylink-1:SUCCESS', settledAt: '2026-12-30T00:00:00.000Z',
  });
  assert.deepEqual(result, { duplicate: true });
  assert.equal(f.calls.length, 3);
});

test('provider amount or link mismatch cannot allocate money', async () => {
  const f = databaseWithResponses([
    { rows: [{ invoice_id: 'invoice-1' }] },
    { rows: [{ id: 'invoice-1' }] },
    { rows: [{
      id: 'attempt-1', student_id: 'student-1', invoice_id: 'invoice-1',
      provider: 'ikhokha', provider_reference: 'paylink-1',
      external_transaction_id: 'EDU-transaction-1', amount_cents: '250000',
      payment_status: 'pending',
    }] },
  ]);
  const repository = new EduBuildFinancePostgres(f.database);
  await assert.rejects(repository.settlePaymentAttempt({
    tenantId: TENANT, attemptId: 'attempt-1', providerReference: 'wrong-link',
    externalTransactionId: 'EDU-transaction-1', amountCents: 250000,
    eventReference: 'ikhokha:wrong:SUCCESS', settledAt: '2026-12-30T00:00:00.000Z',
  }), /does not match the reserved student attempt/);
  assert.equal(f.calls.length, 3);
});
