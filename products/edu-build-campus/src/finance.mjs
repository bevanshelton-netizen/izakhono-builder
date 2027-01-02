import {
  IdentityError,
  assertPermission,
  assertTenantScope,
} from './identity.mjs';

export class EduBuildFinanceError extends Error {
  constructor(message, status = 409, code = 'FINANCE_CONFLICT') {
    super(message);
    this.name = 'EduBuildFinanceError';
    this.status = status;
    this.code = code;
  }
}

async function hashRequest(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function requireRepository(repository, methods) {
  if (!repository || methods.some((name) => typeof repository[name] !== 'function')) {
    throw new EduBuildFinanceError('Student finance repository is unavailable.', 503, 'FINANCE_REPOSITORY_UNAVAILABLE');
  }
}

/**
 * Creates a student-owned payment attempt for the exact outstanding invoice
 * balance. The repository must reserve idempotency and persist the external
 * transaction ID before the provider call.
 */
export async function createStudentPaymentIntent({
  principal,
  tenantId,
  invoiceId,
  idempotencyKey,
  repository,
  gateway,
  clock = () => new Date(),
}) {
  assertTenantScope(principal, tenantId);
  assertPermission(principal, 'finance:pay:self');
  requireRepository(repository, [
    'getInvoiceBalanceForStudent',
    'reservePaymentAttempt',
    'attachPaymentLink',
    'markPaymentAttemptFailed',
  ]);
  if (!gateway || typeof gateway.createPaymentLink !== 'function') {
    throw new EduBuildFinanceError('iKhokha payment gateway is unavailable.', 503, 'PAYMENT_GATEWAY_UNAVAILABLE');
  }
  if (typeof invoiceId !== 'string' || !invoiceId.trim() || invoiceId.length > 128) {
    throw new EduBuildFinanceError('A valid invoice reference is required.', 400, 'INVOICE_REFERENCE_REQUIRED');
  }
  if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
    throw new EduBuildFinanceError('A valid idempotency key is required.', 400, 'IDEMPOTENCY_KEY_INVALID');
  }

  const invoice = await repository.getInvoiceBalanceForStudent({
    tenantId, userId: principal.userId, invoiceId,
  });
  if (!invoice || invoice.studentUserId !== principal.userId) {
    throw new IdentityError('You may pay only your own institutional invoice.', 404, 'INVOICE_NOT_FOUND');
  }
  if (!['issued', 'part_paid', 'overdue'].includes(invoice.invoiceStatus)) {
    throw new EduBuildFinanceError('This invoice is not currently payable.', 409, 'INVOICE_NOT_PAYABLE');
  }
  if (!Number.isSafeInteger(invoice.outstandingCents) || invoice.outstandingCents <= 0) {
    throw new EduBuildFinanceError('This invoice has no outstanding balance.', 409, 'NO_OUTSTANDING_BALANCE');
  }

  const amountCents = invoice.outstandingCents;
  const requestHash = await hashRequest({
    tenantId, userId: principal.userId, invoiceId, amountCents, currency: 'ZAR',
  });
  const externalTransactionId = 'EDU-' + crypto.randomUUID();
  const reservation = await repository.reservePaymentAttempt({
    tenantId,
    userId: principal.userId,
    studentId: invoice.studentId,
    invoiceId,
    provider: 'ikhokha',
    idempotencyKey,
    requestHash,
    externalTransactionId,
    amountCents,
    currency: 'ZAR',
    initiatedAt: clock().toISOString(),
  });
  if (!reservation?.attempt?.id || !reservation.attempt.externalTransactionId) {
    throw new EduBuildFinanceError('Payment attempt could not be reserved.', 503, 'PAYMENT_RESERVATION_FAILED');
  }
  if (reservation.requestHashMismatch) {
    throw new EduBuildFinanceError('This idempotency key was already used for a different payment request.', 409, 'IDEMPOTENCY_CONFLICT');
  }
  if (reservation.attempt.paymentStatus === 'succeeded') {
    return { status: 'paid', attemptId: reservation.attempt.id, alreadySettled: true };
  }
  if (['failed','cancelled','reversed'].includes(reservation.attempt.paymentStatus)) {
    throw new EduBuildFinanceError('This payment attempt has ended. Start a new attempt with a new idempotency key.', 409, 'PAYMENT_ATTEMPT_TERMINAL');
  }
  if (reservation.attempt.checkoutUrl) {
    return {
      status: reservation.attempt.paymentStatus,
      attemptId: reservation.attempt.id,
      paymentUrl: reservation.attempt.checkoutUrl,
      externalTransactionId: reservation.attempt.externalTransactionId,
      amountCents: reservation.attempt.amountCents,
      currency: 'ZAR',
      reused: true,
    };
  }

  try {
    const link = await gateway.createPaymentLink({
      amountCents,
      externalTransactionId: reservation.attempt.externalTransactionId,
      paymentReference: invoice.invoiceNumber,
      description: 'EDU-BUILD invoice ' + invoice.invoiceNumber,
    });
    await repository.attachPaymentLink({
      tenantId,
      userId: principal.userId,
      attemptId: reservation.attempt.id,
      providerReference: link.paylinkId,
      checkoutReference: link.paymentUrl,
      attachedAt: clock().toISOString(),
    });
    return {
      status: 'pending',
      attemptId: reservation.attempt.id,
      paymentUrl: link.paymentUrl,
      externalTransactionId: link.externalTransactionId,
      amountCents,
      currency: 'ZAR',
      reused: false,
    };
  } catch (error) {
    await repository.markPaymentAttemptFailed({
      tenantId,
      userId: principal.userId,
      attemptId: reservation.attempt.id,
      reasonCode: 'PAYMENT_LINK_CREATION_FAILED',
      failedAt: clock().toISOString(),
    }).catch(() => null);
    throw new EduBuildFinanceError('The payment link could not be created. No invoice has been marked as paid.', 502, 'PAYMENT_LINK_CREATION_FAILED');
  }
}

/**
 * Callback processing is server-to-server only. The signed callback is checked
 * and the iKhokha status API is queried before the repository may settle funds.
 * settlePaymentAttempt must lock the attempt and atomically update allocation,
 * invoice status and append-only finance event under a transaction.
 */
export async function processIkhokhaPaymentWebhook({
  tenantId,
  body,
  headers,
  gateway,
  repository,
  clock = () => new Date(),
}) {
  requireRepository(repository, [
    'findPaymentAttemptByExternalTransactionId',
    'settlePaymentAttempt',
    'markPaymentAttemptFailed',
  ]);
  if (!gateway || typeof gateway.verifyWebhookSignature !== 'function'
    || typeof gateway.verifySuccessfulPayment !== 'function'
    || typeof gateway.fetchPaymentStatus !== 'function') {
    throw new EduBuildFinanceError('iKhokha verification adapter is unavailable.', 503, 'PAYMENT_GATEWAY_UNAVAILABLE');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || typeof body.externalTransactionID !== 'string'
    || typeof body.paylinkID !== 'string') {
    throw new EduBuildFinanceError('The iKhokha callback is malformed.', 400, 'WEBHOOK_INVALID');
  }
  if (!(await gateway.verifyWebhookSignature({ body, headers }))) {
    throw new EduBuildFinanceError('The iKhokha callback signature is invalid.', 403, 'WEBHOOK_SIGNATURE_INVALID');
  }
  const attempt = await repository.findPaymentAttemptByExternalTransactionId({
    tenantId,
    externalTransactionId: body.externalTransactionID,
  });
  if (!attempt || attempt.provider !== 'ikhokha') {
    throw new EduBuildFinanceError('Payment attempt was not found.', 404, 'PAYMENT_ATTEMPT_NOT_FOUND');
  }
  const expected = {
    paylinkId: attempt.providerReference,
    externalTransactionId: attempt.externalTransactionId,
    amountCents: Number(attempt.amountCents),
  };
  if (!expected.paylinkId || body.paylinkID !== expected.paylinkId) {
    throw new EduBuildFinanceError('The callback does not match the reserved payment link.', 409, 'PAYMENT_LINK_MISMATCH');
  }

  if (body.status === 'SUCCESS' && body.responseCode === '00') {
    const verification = await gateway.verifySuccessfulPayment({ body, headers, expected });
    if (!verification.verified) {
      return { accepted: true, settled: false, reason: verification.reason || 'provider_not_confirmed' };
    }
    const result = await repository.settlePaymentAttempt({
      tenantId,
      attemptId: attempt.id,
      provider: 'ikhokha',
      providerReference: expected.paylinkId,
      externalTransactionId: expected.externalTransactionId,
      amountCents: expected.amountCents,
      eventReference: 'ikhokha:' + expected.paylinkId + ':SUCCESS',
      settledAt: clock().toISOString(),
    });
    return { accepted: true, settled: true, duplicate: Boolean(result?.duplicate) };
  }

  if (body.status === 'FAILURE') {
    const providerStatus = await gateway.fetchPaymentStatus({
      externalTransactionId: expected.externalTransactionId,
    });
    if (providerStatus.paylinkID !== expected.paylinkId
      || !['FAILED', 'FAILURE'].includes(providerStatus.status)
      || Number(providerStatus.amount) !== expected.amountCents) {
      return { accepted: true, settled: false, reason: 'provider_failure_not_confirmed' };
    }
    await repository.markPaymentAttemptFailed({
      tenantId,
      userId: null,
      attemptId: attempt.id,
      reasonCode: 'PROVIDER_PAYMENT_FAILED',
      failedAt: clock().toISOString(),
    });
    return { accepted: true, settled: false, failed: true };
  }

  return { accepted: true, settled: false, reason: 'unrecognised_provider_status' };
}
