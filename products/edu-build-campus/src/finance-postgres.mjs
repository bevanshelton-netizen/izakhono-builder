import { EduBuildDataError } from './postgres.mjs';

function mapAttempt(row) {
  return {
    id: row.id,
    externalTransactionId: row.external_transaction_id,
    amountCents: Number(row.amount_cents),
    paymentStatus: row.payment_status,
    providerReference: row.provider_reference,
    checkoutUrl: row.checkout_reference,
  };
}

export class EduBuildFinancePostgres {
  constructor(database) {
    if (!database || typeof database.withTenantContext !== 'function') {
      throw new TypeError('The EDU-BUILD PostgreSQL transaction adapter is required.');
    }
    this.database = database;
  }

  async getStudentFinanceSummary({ tenantId, userId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const invoices = await client.query([
        "SELECT i.id, i.invoice_number, i.currency, i.invoice_status, i.issued_at, i.due_at, i.created_at,",
        "COALESCE(lines.total_cents, 0)::bigint AS total_cents,",
        "COALESCE(paid.paid_cents, 0)::bigint AS paid_cents,",
        "GREATEST(COALESCE(lines.total_cents, 0) - COALESCE(paid.paid_cents, 0), 0)::bigint AS outstanding_cents",
        "FROM edu_build.students s",
        "JOIN edu_build.student_invoices i ON i.tenant_id = s.tenant_id AND i.student_id = s.id",
        "LEFT JOIN LATERAL (SELECT round(COALESCE(sum(l.quantity * l.unit_amount_cents), 0))::bigint AS total_cents",
        "FROM edu_build.student_invoice_lines l WHERE l.tenant_id = i.tenant_id AND l.invoice_id = i.id) lines ON true",
        "LEFT JOIN LATERAL (SELECT COALESCE(sum(a.amount_cents), 0)::bigint AS paid_cents",
        "FROM edu_build.student_payment_allocations a",
        "JOIN edu_build.student_payment_attempts p ON p.tenant_id = a.tenant_id AND p.id = a.payment_attempt_id",
        "WHERE a.tenant_id = i.tenant_id AND a.invoice_id = i.id AND p.payment_status = 'succeeded') paid ON true",
        "WHERE s.tenant_id = $1 AND s.user_id = $2 ORDER BY i.created_at DESC",
      ].join(" "), [tenantId, userId]);
      const payments = await client.query([
        "SELECT p.id, p.invoice_id, p.amount_cents, p.currency, p.payment_status, p.initiated_at, p.settled_at",
        "FROM edu_build.students s",
        "JOIN edu_build.student_payment_attempts p ON p.tenant_id = s.tenant_id AND p.student_id = s.id",
        "WHERE s.tenant_id = $1 AND s.user_id = $2 ORDER BY p.initiated_at DESC LIMIT 100",
      ].join(" "), [tenantId, userId]);
      return {
        invoices: (invoices.rows ?? []).map((row) => ({
          id: row.id, invoice_number: row.invoice_number, currency: row.currency,
          invoice_status: row.invoice_status, issued_at: row.issued_at, due_at: row.due_at,
          total_cents: Number(row.total_cents), paid_cents: Number(row.paid_cents),
          outstanding_cents: Number(row.outstanding_cents),
        })),
        payments: (payments.rows ?? []).map((row) => ({
          id: row.id, invoice_id: row.invoice_id, amount_cents: Number(row.amount_cents),
          currency: row.currency, payment_status: row.payment_status,
          initiated_at: row.initiated_at, settled_at: row.settled_at,
        })),
      };
    });
  }

  async getInvoiceBalanceForStudent({ tenantId, userId, invoiceId }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query([
        "SELECT i.id, i.invoice_number, i.invoice_status, s.id AS student_id, s.user_id AS student_user_id,",
        "COALESCE(lines.total_cents, 0)::bigint AS total_cents, COALESCE(paid.paid_cents, 0)::bigint AS paid_cents,",
        "GREATEST(COALESCE(lines.total_cents, 0) - COALESCE(paid.paid_cents, 0), 0)::bigint AS outstanding_cents",
        "FROM edu_build.student_invoices i",
        "JOIN edu_build.students s ON s.tenant_id = i.tenant_id AND s.id = i.student_id",
        "LEFT JOIN LATERAL (SELECT round(COALESCE(sum(l.quantity * l.unit_amount_cents), 0))::bigint AS total_cents",
        "FROM edu_build.student_invoice_lines l WHERE l.tenant_id = i.tenant_id AND l.invoice_id = i.id) lines ON true",
        "LEFT JOIN LATERAL (SELECT COALESCE(sum(a.amount_cents), 0)::bigint AS paid_cents",
        "FROM edu_build.student_payment_allocations a",
        "JOIN edu_build.student_payment_attempts p ON p.tenant_id = a.tenant_id AND p.id = a.payment_attempt_id",
        "WHERE a.tenant_id = i.tenant_id AND a.invoice_id = i.id AND p.payment_status = 'succeeded') paid ON true",
        "WHERE i.tenant_id = $1 AND i.id = $2 AND s.user_id = $3 LIMIT 1",
      ].join(" "), [tenantId, invoiceId, userId]);
      const row = result.rows?.[0];
      return row ? {
        id: row.id, invoiceNumber: row.invoice_number, invoiceStatus: row.invoice_status,
        studentId: row.student_id, studentUserId: row.student_user_id,
        totalCents: Number(row.total_cents), paidCents: Number(row.paid_cents),
        outstandingCents: Number(row.outstanding_cents),
      } : null;
    });
  }

  async reservePaymentAttempt(input) {
    return this.database.withTenantContext({ tenantId: input.tenantId, userId: input.userId }, async (client) => {
      const existing = await client.query([
        "SELECT p.id, p.invoice_id, p.external_transaction_id, p.request_hash, p.amount_cents, p.payment_status, p.provider_reference, p.checkout_reference",
        "FROM edu_build.student_payment_attempts p",
        "JOIN edu_build.students s ON s.tenant_id = p.tenant_id AND s.id = p.student_id",
        "WHERE p.tenant_id = $1 AND p.idempotency_key = $2 AND s.user_id = $3 LIMIT 1",
      ].join(" "), [input.tenantId, input.idempotencyKey, input.userId]);
      let row = existing.rows?.[0];
      if (row) {
        await client.query(
          "SELECT id FROM edu_build.student_invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE",
          [input.tenantId, row.invoice_id],
        );
        const refreshed = await client.query([
          "SELECT p.id, p.external_transaction_id, p.request_hash, p.amount_cents, p.payment_status, p.provider_reference, p.checkout_reference",
          "FROM edu_build.student_payment_attempts p",
          "JOIN edu_build.students s ON s.tenant_id = p.tenant_id AND s.id = p.student_id",
          "WHERE p.tenant_id = $1 AND p.idempotency_key = $2 AND s.user_id = $3 FOR UPDATE OF p",
        ].join(" "), [input.tenantId, input.idempotencyKey, input.userId]);
        row = refreshed.rows?.[0];
        if (row) return { requestHashMismatch: row.request_hash !== input.requestHash, attempt: mapAttempt(row) };
      }

      const invoice = await client.query([
        "SELECT i.id, i.invoice_status, s.id AS student_id,",
        "round(COALESCE(lines.total_cents, 0) - COALESCE(paid.paid_cents, 0))::bigint AS outstanding_cents",
        "FROM edu_build.student_invoices i",
        "JOIN edu_build.students s ON s.tenant_id = i.tenant_id AND s.id = i.student_id",
        "LEFT JOIN LATERAL (SELECT COALESCE(sum(l.quantity * l.unit_amount_cents), 0)::numeric AS total_cents",
        "FROM edu_build.student_invoice_lines l WHERE l.tenant_id = i.tenant_id AND l.invoice_id = i.id) lines ON true",
        "LEFT JOIN LATERAL (SELECT COALESCE(sum(a.amount_cents), 0)::numeric AS paid_cents",
        "FROM edu_build.student_payment_allocations a",
        "JOIN edu_build.student_payment_attempts p ON p.tenant_id = a.tenant_id AND p.id = a.payment_attempt_id",
        "WHERE a.tenant_id = i.tenant_id AND a.invoice_id = i.id AND p.payment_status = 'succeeded') paid ON true",
        "WHERE i.tenant_id = $1 AND i.id = $2 AND s.id = $3 AND s.user_id = $4 FOR UPDATE OF i",
      ].join(" "), [input.tenantId, input.invoiceId, input.studentId, input.userId]);
      const invoiceRow = invoice.rows?.[0];
      if (!invoiceRow || !['issued','part_paid','overdue'].includes(invoiceRow.invoice_status)
        || Number(invoiceRow.outstanding_cents) !== Number(input.amountCents)) {
        throw new EduBuildDataError('Invoice balance changed or is not payable.', 409, 'INVOICE_BALANCE_CHANGED');
      }
      const inserted = await client.query([
        "INSERT INTO edu_build.student_payment_attempts",
        "(tenant_id, student_id, invoice_id, provider, idempotency_key, external_transaction_id, request_hash, amount_cents, currency, payment_status, initiated_at, updated_at)",
        "VALUES ($1,$2,$3,'ikhokha',$4,$5,$6,$7,'ZAR','created',$8,$8)",
        "ON CONFLICT (tenant_id, idempotency_key) DO NOTHING",
        "RETURNING id, external_transaction_id, request_hash, amount_cents, payment_status, provider_reference, checkout_reference",
      ].join(" "), [
        input.tenantId, input.studentId, input.invoiceId, input.idempotencyKey,
        input.externalTransactionId, input.requestHash, input.amountCents, input.initiatedAt,
      ]);
      row = inserted.rows?.[0];
      if (!row) {
        const conflict = await client.query([
          "SELECT p.id, p.external_transaction_id, p.request_hash, p.amount_cents, p.payment_status, p.provider_reference, p.checkout_reference",
          "FROM edu_build.student_payment_attempts p",
          "JOIN edu_build.students s ON s.tenant_id = p.tenant_id AND s.id = p.student_id",
          "WHERE p.tenant_id = $1 AND p.idempotency_key = $2 AND s.user_id = $3 FOR UPDATE OF p",
        ].join(" "), [input.tenantId, input.idempotencyKey, input.userId]);
        row = conflict.rows?.[0];
      }
      if (!row) throw new EduBuildDataError('Payment attempt reservation failed.', 503, 'PAYMENT_RESERVATION_FAILED');
      return { requestHashMismatch: row.request_hash !== input.requestHash, attempt: mapAttempt(row) };
    });
  }
  async attachPaymentLink({ tenantId, userId, attemptId, providerReference, checkoutReference, attachedAt }) {
    return this.database.withTenantContext({ tenantId, userId }, async (client) => {
      const result = await client.query([
        "UPDATE edu_build.student_payment_attempts",
        "SET provider_reference = $4, checkout_reference = $5, payment_status = 'pending', updated_at = $6",
        "WHERE tenant_id = $1 AND id = $2 AND student_id = (SELECT id FROM edu_build.students WHERE tenant_id = $1 AND user_id = $3)",
        "AND provider = 'ikhokha' AND payment_status IN ('created','pending')",
        "AND (provider_reference IS NULL OR provider_reference = $4)",
        "AND (checkout_reference IS NULL OR checkout_reference = $5)",
        "RETURNING id, provider_reference, checkout_reference, payment_status",
      ].join(" "), [tenantId, attemptId, userId, providerReference, checkoutReference, attachedAt]);
      const row = result.rows?.[0];
      if (!row) throw new EduBuildDataError('Payment link could not be attached to this student attempt.', 409, 'PAYMENT_LINK_ATTACH_FAILED');
      await client.query(
        "INSERT INTO edu_build.student_finance_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_reference, event_data) VALUES ($1,$2,'payment.link_created','payment_attempt',$3,$4,$5::jsonb) ON CONFLICT (tenant_id, event_reference) DO NOTHING",
        [tenantId, userId, attemptId, 'ikhokha:' + providerReference + ':LINK', JSON.stringify({ provider: 'ikhokha' })],
      );
      return { id: row.id, providerReference: row.provider_reference, checkoutUrl: row.checkout_reference, paymentStatus: row.payment_status };
    });
  }

  async markPaymentAttemptFailed({ tenantId, userId = null, attemptId, reasonCode, failedAt }) {
    return this.database.withTenantContext({ tenantId, userId: userId ?? '' }, async (client) => {
      const result = await client.query(
        "UPDATE edu_build.student_payment_attempts SET payment_status = 'failed', updated_at = $3 WHERE tenant_id = $1 AND id = $2 AND payment_status IN ('created','pending') RETURNING id, provider_reference",
        [tenantId, attemptId, failedAt],
      );
      const row = result.rows?.[0];
      if (!row) return null;
      await client.query(
        "INSERT INTO edu_build.student_finance_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_reference, event_data, occurred_at) VALUES ($1,$2,'payment.failed','payment_attempt',$3,$4,$5::jsonb,$6) ON CONFLICT (tenant_id, event_reference) DO NOTHING",
        [tenantId, userId, attemptId, 'ikhokha:' + (row.provider_reference ?? attemptId) + ':FAILURE', JSON.stringify({ reasonCode }), failedAt],
      );
      return { id: row.id, paymentStatus: 'failed' };
    });
  }

  async findPaymentAttemptByExternalTransactionId({ tenantId, externalTransactionId }) {
    return this.database.withTenantContext({ tenantId }, async (client) => {
      const result = await client.query(
        "SELECT id, provider, provider_reference, external_transaction_id, amount_cents, payment_status FROM edu_build.student_payment_attempts WHERE tenant_id = $1 AND external_transaction_id = $2 LIMIT 1",
        [tenantId, externalTransactionId],
      );
      const row = result.rows?.[0];
      return row ? {
        id: row.id, provider: row.provider, providerReference: row.provider_reference,
        externalTransactionId: row.external_transaction_id, amountCents: Number(row.amount_cents),
        paymentStatus: row.payment_status,
      } : null;
    });
  }

  async settlePaymentAttempt(input) {
    return this.database.withTenantContext({ tenantId: input.tenantId }, async (client) => {
      const attemptReference = await client.query(
        "SELECT invoice_id FROM edu_build.student_payment_attempts WHERE tenant_id = $1 AND id = $2 LIMIT 1",
        [input.tenantId, input.attemptId],
      );
      const invoiceId = attemptReference.rows?.[0]?.invoice_id;
      if (!invoiceId) throw new EduBuildDataError('Payment attempt not found.', 404, 'PAYMENT_ATTEMPT_NOT_FOUND');
      const invoiceLock = await client.query(
        "SELECT id FROM edu_build.student_invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE",
        [input.tenantId, invoiceId],
      );
      if (!invoiceLock.rows?.[0]) throw new EduBuildDataError('Invoice not found.', 404, 'INVOICE_NOT_FOUND');
      const locked = await client.query(
        "SELECT id, student_id, invoice_id, provider, provider_reference, external_transaction_id, amount_cents, payment_status FROM edu_build.student_payment_attempts WHERE tenant_id = $1 AND id = $2 FOR UPDATE",
        [input.tenantId, input.attemptId],
      );
      const attempt = locked.rows?.[0];
      if (!attempt) throw new EduBuildDataError('Payment attempt not found.', 404, 'PAYMENT_ATTEMPT_NOT_FOUND');
      if (attempt.provider !== 'ikhokha'
        || attempt.provider_reference !== input.providerReference
        || attempt.external_transaction_id !== input.externalTransactionId
        || Number(attempt.amount_cents) !== Number(input.amountCents)) {
        throw new EduBuildDataError('Provider payment does not match the reserved student attempt.', 409, 'PAYMENT_SETTLEMENT_MISMATCH');
      }
      if (attempt.payment_status === 'succeeded') return { duplicate: true };
      if (attempt.payment_status !== 'pending') {
        throw new EduBuildDataError('Payment attempt is not pending settlement.', 409, 'PAYMENT_ATTEMPT_NOT_PENDING');
      }
      const balance = await client.query([
        "SELECT i.invoice_status, round(COALESCE(lines.total_cents, 0) - COALESCE(paid.paid_cents, 0))::bigint AS outstanding_cents",
        "FROM edu_build.student_invoices i",
        "LEFT JOIN LATERAL (SELECT COALESCE(sum(l.quantity * l.unit_amount_cents), 0)::numeric AS total_cents FROM edu_build.student_invoice_lines l WHERE l.tenant_id = i.tenant_id AND l.invoice_id = i.id) lines ON true",
        "LEFT JOIN LATERAL (SELECT COALESCE(sum(a.amount_cents), 0)::numeric AS paid_cents FROM edu_build.student_payment_allocations a JOIN edu_build.student_payment_attempts p ON p.tenant_id = a.tenant_id AND p.id = a.payment_attempt_id WHERE a.tenant_id = i.tenant_id AND a.invoice_id = i.id AND p.payment_status = 'succeeded') paid ON true",
        "WHERE i.tenant_id = $1 AND i.id = $2 FOR UPDATE OF i",
      ].join(" "), [input.tenantId, attempt.invoice_id]);
      const invoice = balance.rows?.[0];
      if (!invoice || !['issued','part_paid','overdue'].includes(invoice.invoice_status)
        || Number(invoice.outstanding_cents) < Number(attempt.amount_cents)) {
        throw new EduBuildDataError('Invoice no longer has sufficient outstanding balance.', 409, 'INVOICE_BALANCE_CHANGED');
      }
      await client.query(
        "UPDATE edu_build.student_payment_attempts SET payment_status = 'succeeded', settled_at = $3, updated_at = $3 WHERE tenant_id = $1 AND id = $2",
        [input.tenantId, input.attemptId, input.settledAt],
      );
      await client.query(
        "INSERT INTO edu_build.student_payment_allocations (tenant_id, payment_attempt_id, invoice_id, amount_cents, allocated_at) VALUES ($1,$2,$3,$4,$5)",
        [input.tenantId, input.attemptId, attempt.invoice_id, input.amountCents, input.settledAt],
      );
      const totals = await client.query([
        "SELECT round(COALESCE(sum(l.quantity * l.unit_amount_cents), 0))::bigint AS total_cents,",
        "COALESCE((SELECT sum(a.amount_cents) FROM edu_build.student_payment_allocations a JOIN edu_build.student_payment_attempts p ON p.tenant_id = a.tenant_id AND p.id = a.payment_attempt_id WHERE a.tenant_id = i.tenant_id AND a.invoice_id = i.id AND p.payment_status = 'succeeded'), 0)::bigint AS paid_cents",
        "FROM edu_build.student_invoices i LEFT JOIN edu_build.student_invoice_lines l ON l.tenant_id = i.tenant_id AND l.invoice_id = i.id",
        "WHERE i.tenant_id = $1 AND i.id = $2 GROUP BY i.tenant_id, i.id",
      ].join(" "), [input.tenantId, attempt.invoice_id]);
      const totalCents = Number(totals.rows?.[0]?.total_cents ?? 0);
      const paidCents = Number(totals.rows?.[0]?.paid_cents ?? 0);
      if (!Number.isSafeInteger(totalCents) || totalCents <= 0 || !Number.isSafeInteger(paidCents) || paidCents > totalCents) {
        throw new EduBuildDataError('Payment would over-allocate the invoice.', 409, 'INVOICE_OVERPAYMENT');
      }
      const invoiceStatus = paidCents >= totalCents ? 'paid'
        : paidCents > 0 ? (invoice.invoice_status === 'overdue' ? 'overdue' : 'part_paid')
          : invoice.invoice_status;
      await client.query(
        "UPDATE edu_build.student_invoices SET invoice_status = $3, updated_at = $4 WHERE tenant_id = $1 AND id = $2",
        [input.tenantId, attempt.invoice_id, invoiceStatus, input.settledAt],
      );
      const eventData = JSON.stringify({ provider: 'ikhokha', amountCents: input.amountCents, invoiceId: attempt.invoice_id });
      await client.query(
        "INSERT INTO edu_build.student_finance_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_reference, occurred_at, event_data) VALUES ($1,NULL,'payment.succeeded','payment_attempt',$2,$3,$4,$5::jsonb) ON CONFLICT (tenant_id, event_reference) DO NOTHING",
        [input.tenantId, input.attemptId, input.eventReference, input.settledAt, eventData],
      );
      await client.query(
        "INSERT INTO edu_build.audit_events (tenant_id, actor_user_id, event_type, entity_type, entity_id, occurred_at, event_data) VALUES ($1,NULL,'finance.payment_succeeded','payment_attempt',$2,$3,$4::jsonb)",
        [input.tenantId, input.attemptId, input.settledAt, eventData],
      );
      return { duplicate: false, invoiceStatus, paidCents, outstandingCents: totalCents - paidCents };
    });
  }
}
