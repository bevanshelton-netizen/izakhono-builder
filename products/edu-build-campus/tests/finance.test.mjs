import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EduBuildFinanceError,
  createStudentPaymentIntent,
  processIkhokhaPaymentWebhook,
} from '../src/finance.mjs';

const TENANT = 'edu-build-institution';
const principal = { userId: 'student-1', tenantId: TENANT, role: 'student' };
const invoice = {
  id: 'invoice-1',
  invoiceNumber: 'EB-INV-001',
  studentId: 'student-record-1',
  studentUserId: 'student-1',
  invoiceStatus: 'issued',
  outstandingCents: 250000,
};

function paymentFixture(overrides = {}) {
  const calls = [];
  const attempt = {
    id: 'attempt-1',
    externalTransactionId: 'EDU-12345678-1234-4234-8234-123456789abc',
    paymentStatus: 'created',
    amountCents: 250000,
    checkoutUrl: null,
    providerReference: null,
  };
  const repository = {
    async getInvoiceBalanceForStudent(input) {
      calls.push(['invoice', input]);
      return overrides.invoice === undefined ? invoice : overrides.invoice;
    },
    async reservePaymentAttempt(input) {
      calls.push(['reserve', input]);
      return overrides.reservation ?? {
        attempt: overrides.attempt ?? attempt,
        requestHashMismatch: false,
      };
    },
    async attachPaymentLink(input) { calls.push(['attach', input]); },
    async markPaymentAttemptFailed(input) { calls.push(['failed', input]); },
    async findPaymentAttemptByExternalTransactionId(input) {
      calls.push(['find-attempt', input]);
      return overrides.webhookAttempt ?? {
        id: 'attempt-1',
        provider: 'ikhokha',
        providerReference: 'paylink-123',
        externalTransactionId: 'EDU-12345678-1234-4234-8234-123456789abc',
        amountCents: 250000,
      };
    },
    async settlePaymentAttempt(input) {
      calls.push(['settle', input]);
      return overrides.settlement ?? { duplicate: false };
    },
  };
  const gateway = {
    async createPaymentLink(input) {
      calls.push(['create-link', input]);
      return { provider: 'ikhokha', paylinkId: 'paylink-123', paymentUrl: 'https://securepay.ikhokha.red/paylink-123', externalTransactionId: input.externalTransactionId };
    },
    async verifyWebhookSignature() { calls.push(['verify-signature']); return overrides.signatureValid ?? true; },
    async verifySuccessfulPayment(input) {
      calls.push(['verify-success', input]);
      return overrides.providerVerified === false
        ? { verified: false, reason: 'provider_status_mismatch' }
        : { verified: true, reason: 'provider_confirmed' };
    },
    async fetchPaymentStatus(input) {
      calls.push(['provider-status', input]);
      return overrides.providerStatus ?? {
        paylinkID: 'paylink-123', status: 'FAILED', amount: 250000,
      };
    },
  };
  return { calls, repository, gateway, attempt };
}

test('student payment intent reserves an idempotent attempt and creates an iKhokha link for exact balance', async () => {
  const f = paymentFixture();
  const result = await createStudentPaymentIntent({
    principal, tenantId: TENANT, invoiceId: 'invoice-1',
    idempotencyKey: 'student-payment-0001',
    repository: f.repository, gateway: f.gateway,
    clock: () => new Date('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(result.status, 'pending');
  assert.equal(result.amountCents, 250000);
  assert.equal(result.currency, 'ZAR');
  assert.equal(new URL(result.paymentUrl).hostname, 'securepay.ikhokha.red');
  const reservation = f.calls.find((call) => call[0] === 'reserve')[1];
  assert.equal(reservation.provider, 'ikhokha');
  assert.equal(reservation.amountCents, 250000);
  assert.match(reservation.externalTransactionId, /^EDU-/);
  assert.equal(f.calls.find((call) => call[0] === 'attach')[1].providerReference, 'paylink-123');
});

test('payment intent rejects another student invoice and idempotency conflicts', async () => {
  const wrongOwner = paymentFixture({ invoice: { ...invoice, studentUserId: 'another-student' } });
  await assert.rejects(createStudentPaymentIntent({
    principal, tenantId: TENANT, invoiceId: 'invoice-1',
    idempotencyKey: 'student-payment-0002',
    repository: wrongOwner.repository, gateway: wrongOwner.gateway,
  }), /own institutional invoice/);

  const conflict = paymentFixture({ reservation: {
    attempt: { id: 'attempt-1', externalTransactionId: 'EDU-existing', paymentStatus: 'created' },
    requestHashMismatch: true,
  } });
  await assert.rejects(createStudentPaymentIntent({
    principal, tenantId: TENANT, invoiceId: 'invoice-1',
    idempotencyKey: 'student-payment-0003',
    repository: conflict.repository, gateway: conflict.gateway,
  }), (error) => error instanceof EduBuildFinanceError && error.code === 'IDEMPOTENCY_CONFLICT');
});

test('payment intent reuses an existing checkout link and never creates a second one', async () => {
  const f = paymentFixture({ attempt: {
    id: 'attempt-existing',
    externalTransactionId: 'EDU-existing-transaction',
    paymentStatus: 'pending',
    amountCents: 250000,
    checkoutUrl: 'https://securepay.ikhokha.red/existing',
  } });
  const result = await createStudentPaymentIntent({
    principal, tenantId: TENANT, invoiceId: 'invoice-1',
    idempotencyKey: 'student-payment-0004',
    repository: f.repository, gateway: f.gateway,
  });
  assert.equal(result.reused, true);
  assert.equal(result.paymentUrl, 'https://securepay.ikhokha.red/existing');
  assert.equal(f.calls.some((call) => call[0] === 'create-link'), false);
});

test('successful webhook settles only after provider confirmation and passes exact amount', async () => {
  const f = paymentFixture();
  const body = {
    paylinkID: 'paylink-123',
    status: 'SUCCESS',
    externalTransactionID: 'EDU-12345678-1234-4234-8234-123456789abc',
    responseCode: '00',
  };
  const result = await processIkhokhaPaymentWebhook({
    tenantId: TENANT, body, headers: { 'ik-appid': 'app', 'ik-sign': 'sig' },
    gateway: f.gateway, repository: f.repository,
    clock: () => new Date('2026-12-30T00:00:00.000Z'),
  });
  assert.deepEqual(result, { accepted: true, settled: true, duplicate: false });
  const settlement = f.calls.find((call) => call[0] === 'settle')[1];
  assert.equal(settlement.amountCents, 250000);
  assert.equal(settlement.provider, 'ikhokha');
  assert.equal(settlement.eventReference, 'ikhokha:paylink-123:SUCCESS');
});

test('invalid callbacks and unconfirmed provider payments never settle', async () => {
  const invalid = paymentFixture({ signatureValid: false });
  await assert.rejects(processIkhokhaPaymentWebhook({
    tenantId: TENANT,
    body: { paylinkID: 'paylink-123', status: 'SUCCESS', externalTransactionID: 'EDU-12345678-1234-4234-8234-123456789abc' },
    headers: {},
    gateway: invalid.gateway, repository: invalid.repository,
  }), /signature is invalid/);
  assert.equal(invalid.calls.some((call) => call[0] === 'settle'), false);

  const mismatch = paymentFixture({ providerVerified: false });
  const result = await processIkhokhaPaymentWebhook({
    tenantId: TENANT,
    body: { paylinkID: 'paylink-123', status: 'SUCCESS', responseCode: '00', externalTransactionID: 'EDU-12345678-1234-4234-8234-123456789abc' },
    headers: {},
    gateway: mismatch.gateway, repository: mismatch.repository,
  });
  assert.equal(result.settled, false);
  assert.equal(mismatch.calls.some((call) => call[0] === 'settle'), false);
});

test('verified failure callback is recorded only after provider confirms failure', async () => {
  const f = paymentFixture({ providerStatus: {
    paylinkID: 'paylink-123', status: 'FAILED', amount: 250000,
  } });
  const result = await processIkhokhaPaymentWebhook({
    tenantId: TENANT,
    body: { paylinkID: 'paylink-123', status: 'FAILURE', externalTransactionID: 'EDU-12345678-1234-4234-8234-123456789abc' },
    headers: {},
    gateway: f.gateway, repository: f.repository,
  });
  assert.equal(result.failed, true);
  assert.equal(f.calls.some((call) => call[0] === 'settle'), false);
  assert.equal(f.calls.some((call) => call[0] === 'failed'), true);
});


test('terminal payment attempts require a new idempotency key instead of creating another checkout', async () => {
  const f = paymentFixture({ attempt: {
    id: 'attempt-failed',
    externalTransactionId: 'EDU-failed-transaction',
    paymentStatus: 'failed',
    amountCents: 250000,
    checkoutUrl: null,
  } });
  await assert.rejects(createStudentPaymentIntent({
    principal, tenantId: TENANT, invoiceId: 'invoice-1',
    idempotencyKey: 'student-payment-0005',
    repository: f.repository, gateway: f.gateway,
  }), (error) => error instanceof EduBuildFinanceError && error.code === 'PAYMENT_ATTEMPT_TERMINAL');
  assert.equal(f.calls.some((call) => call[0] === 'create-link'), false);
});
