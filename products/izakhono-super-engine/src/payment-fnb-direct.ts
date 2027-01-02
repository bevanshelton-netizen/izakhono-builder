import type { PaymentIntent, PaymentStore } from './payment-core.js';
import type { ServiceBus } from './service-bus.js';
import { createPaymentPaidMessage } from './payment-fulfillment.js';
import type { ReconciliationStore } from './payment-reconciliation.js';

export const FNB_DIRECT_PROVIDER = 'fnb_direct_transfer' as const;

export interface FnbDirectAccountConfig {
  accountHolder: string;
  accountNumber: string;
  branchCode: string;
  accountType: string;
  destinationAccountId: string;
}

export interface FnbPaymentInstruction {
  bankName: 'First National Bank';
  accountHolder: string;
  accountNumber: string;
  branchCode: string;
  accountType: string;
  amountMinor: number;
  currency: 'ZAR';
  paymentReference: string;
  instruction: string;
}

/**
 * Normalised transaction returned by the server-side FNB Transaction History adapter.
 * This is an internal contract, not a claim about FNB's raw JSON field names.
 * The adapter must obtain the record from an authenticated, approved FNB API session.
 */
export interface FnbTransactionHistoryRecord {
  transactionId: string;
  accountId: string;
  bookingDate: string;
  valueDate: string;
  details: string;
  reference: string;
  amountMinor: number;
  currency: string;
  direction: 'credit' | 'debit';
  settlementStatus: 'cleared' | 'pending' | 'reversed';
}

export interface FnbDirectPaidPaymentProcessor {
  /** Must durably post the payment to the merchant ledger and payment event store. */
  recordPaid(payment: PaymentIntent): Promise<void>;
}

export interface FnbTransactionHistoryReader {
  readTransactions(input: {
    accountId: string;
    fromDate: string;
    toDate: string;
  }): Promise<FnbTransactionHistoryRecord[]>;
}

export interface FnbReconciliationWindow {
  fromDate: string;
  toDate: string;
}

export interface FnbReconciliationResult {
  scanned: number;
  verified: FnbCreditResult[];
  ignored: number;
  manualReview: Array<{ transactionId: string; reason: string }>;
}

export type FnbCreditResult =
  | { status: 'verified'; payment: PaymentIntent; bankTransactionId: string }
  | { status: 'already_paid'; payment: PaymentIntent; bankTransactionId: string };

/**
 * Direct-to-FNB collection only. Customer instructions are created here.
 * Reconciliation accepts transactions only through a server-side reader supplied
 * by the authenticated FNB adapter; callers cannot submit an "authoritative: true"
 * object or call the internal credit-confirmation method directly.
 */
function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export class FnbDirectCollection {
  constructor(
    private readonly store: PaymentStore,
    private readonly account: FnbDirectAccountConfig,
    private readonly transactionReader?: FnbTransactionHistoryReader,
    private readonly reconciliationStore?: ReconciliationStore,
    private readonly paidPaymentProcessor?: FnbDirectPaidPaymentProcessor,
  ) {
    for (const [name, value] of Object.entries(account)) {
      if (typeof value !== 'string' || !value.trim()) throw new Error(`FNB account configuration is missing ${name}`);
    }
    if (!/^\d{6,20}$/.test(account.accountNumber)) throw new Error('FNB account number configuration is invalid');
    if (!/^\d{6}$/.test(account.branchCode)) throw new Error('FNB branch code must contain six digits');
  }

  async createInstruction(input: {
    externalTransactionId: string;
    amountMinor: number;
    currency: string;
    description?: string;
    paymentReference: string;
  }): Promise<{ payment: PaymentIntent; instruction: FnbPaymentInstruction }> {
    const externalTransactionId = input.externalTransactionId.trim().toUpperCase();
    if (!/^[A-Z0-9-]{6,20}$/.test(externalTransactionId)) throw new Error('Order transaction ID must be 6–20 letters, digits or hyphens');
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new Error('Payment amount must be a positive integer in minor currency units');
    if (input.currency !== 'ZAR') throw new Error('FNB direct-transfer collection currently supports ZAR only');
    const reference = input.paymentReference.trim().toUpperCase();
    if (!/^[A-Z0-9-]{6,20}$/.test(reference)) throw new Error('Payment reference must be 6–20 letters, digits or hyphens');
    if (reference !== externalTransactionId) throw new Error('Payment reference must exactly match the unique order transaction ID');
    if (await this.store.getByExternalTransactionId(externalTransactionId)) throw new Error('Duplicate external transaction ID');

    const now = new Date().toISOString();
    const payment: PaymentIntent = {
      id: `pay_${crypto.randomUUID()}`,
      externalTransactionId,
      amountMinor: input.amountMinor,
      currency: 'ZAR',
      description: input.description,
      status: 'pending',
      provider: FNB_DIRECT_PROVIDER,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.save(payment);
    return {
      payment,
      instruction: {
        bankName: 'First National Bank',
        accountHolder: this.account.accountHolder,
        accountNumber: this.account.accountNumber,
        branchCode: this.account.branchCode,
        accountType: this.account.accountType,
        amountMinor: input.amountMinor,
        currency: 'ZAR',
        paymentReference: reference,
        instruction: 'Pay by EFT directly to this FNB business account. Use the exact payment reference. The order is fulfilled only after the cleared credit is verified against authoritative FNB transaction evidence.',
      },
    };
  }

  /**
   * Reconcile and publish a deterministic internal payment.paid event.
   * Already-matched transactions are republished too, allowing safe recovery
   * when a prior bus delivery failed after the bank credit was committed.
   */
  async reconcileAndPublish(
    window: FnbReconciliationWindow,
    bus: ServiceBus,
  ): Promise<FnbReconciliationResult> {
    if (!this.reconciliationStore) throw new Error('Durable FNB reconciliation audit store is not configured');
    if (!this.paidPaymentProcessor) throw new Error('Trusted FNB paid-payment processor is not configured');
    const result = await this.reconcileFromBank(window);
    for (const item of result.verified) {
      // The processor writes the durable merchant journal and event marker first.
      // Both verified and already-paid results are retried safely after partial failure.
      await this.paidPaymentProcessor.recordPaid(item.payment);
      await bus.publish(createPaymentPaidMessage(item.payment));
    }
    return result;
  }

  /**
   * The reader must be constructed in trusted server composition from FNB-approved
   * credentials in the IZAKHONO vault. Never accept a reader or transaction data
   * supplied by a browser, customer, uploaded proof-of-payment, or public API caller.
   */
  async reconcileFromBank(
    window: FnbReconciliationWindow,
  ): Promise<FnbReconciliationResult> {
    if (!this.transactionReader) throw new Error('Trusted server-side FNB transaction reader is not configured');
    if (!isValidIsoDate(window.fromDate) || !isValidIsoDate(window.toDate) || window.fromDate > window.toDate) {
      throw new Error('FNB transaction-history date window is invalid');
    }
    const records = await this.transactionReader.readTransactions({
      accountId: this.account.destinationAccountId,
      fromDate: window.fromDate,
      toDate: window.toDate,
    });
    const result: FnbReconciliationResult = { scanned: records.length, verified: [], ignored: 0, manualReview: [] };
    for (const record of records) {
      const transactionId = typeof record.transactionId === 'string' ? record.transactionId.trim() : '';
      if (!transactionId) {
        result.manualReview.push({ transactionId: 'unknown', reason: 'FNB transaction record has no transaction ID' });
        continue;
      }
      if (record.accountId !== this.account.destinationAccountId) {
        result.manualReview.push({ transactionId, reason: 'Transaction belongs to a different account' });
        continue;
      }
      if (!isValidIsoDate(record.bookingDate) || !isValidIsoDate(record.valueDate)) {
        result.manualReview.push({ transactionId, reason: 'FNB transaction record has an invalid booking or value date' });
        continue;
      }
      if (record.bookingDate < window.fromDate || record.bookingDate > window.toDate) {
        result.manualReview.push({ transactionId, reason: 'FNB transaction booking date is outside the requested reconciliation window' });
        continue;
      }
      if (record.settlementStatus === 'reversed') {
        result.manualReview.push({ transactionId, reason: 'FNB transaction is reversed; review any prior fulfillment' });
        continue;
      }
      if (record.direction !== 'credit' || record.settlementStatus !== 'cleared') {
        result.ignored++;
        continue;
      }
      let payment: FnbCreditResult;
      try {
        payment = await this.confirmCredit({
          bankTransactionId: transactionId,
          paymentReference: record.reference,
          amountMinor: record.amountMinor,
          currency: record.currency,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Unknown reconciliation error';
        try {
          const reference = typeof record.reference === 'string' ? record.reference.trim().toUpperCase() : '';
          const expected = /^[A-Z0-9-]{6,20}$/.test(reference)
            ? await this.store.getByExternalTransactionId(reference)
            : undefined;
          if (expected?.provider === FNB_DIRECT_PROVIDER && Number.isSafeInteger(record.amountMinor) && record.amountMinor > 0 && record.currency === 'ZAR') {
            await this.auditCredit(record, expected.amountMinor, false, reason);
          }
        } catch (auditError) {
          result.manualReview.push({
            transactionId,
            reason: `Reconciliation audit persistence failed: ${auditError instanceof Error ? auditError.message : 'unknown audit error'}`,
          });
          continue;
        }
        result.manualReview.push({ transactionId, reason });
        continue;
      }

      try {
        await this.auditCredit(record, payment.payment.amountMinor, true);
      } catch (auditError) {
        result.manualReview.push({
          transactionId,
          reason: `Verified credit audit persistence failed; paid event withheld for safe replay: ${auditError instanceof Error ? auditError.message : 'unknown audit error'}`,
        });
        continue;
      }
      result.verified.push(payment);
    }
    return result;
  }

  /** Persist only the minimum reconciliation fields supported by the existing durable audit table. */
  private async auditCredit(
    record: FnbTransactionHistoryRecord,
    expectedAmountMinor: number,
    matched: boolean,
    reason?: string,
  ): Promise<void> {
    if (!this.reconciliationStore) return;
    const existing = await this.reconciliationStore.getByExternalTransactionId(record.transactionId);
    if (existing) return;
    await this.reconciliationStore.save({
      id: `recon_${crypto.randomUUID()}`,
      provider: FNB_DIRECT_PROVIDER,
      externalTransactionId: record.transactionId,
      expectedAmountMinor,
      observedAmountMinor: record.amountMinor,
      currency: record.currency,
      matched,
      reason,
      createdAt: new Date().toISOString(),
    });
  }

  private async confirmCredit(evidence: {
    bankTransactionId: string;
    paymentReference: string;
    amountMinor: number;
    currency: string;
  }): Promise<FnbCreditResult> {
    if (!evidence.bankTransactionId.trim()) throw new Error('FNB bank transaction ID is required');
    if (!Number.isSafeInteger(evidence.amountMinor) || evidence.amountMinor <= 0 || evidence.currency !== 'ZAR') {
      throw new Error('FNB credit amount or currency is invalid');
    }
    const reference = evidence.paymentReference.trim().toUpperCase();
    if (!/^[A-Z0-9-]{6,20}$/.test(reference)) throw new Error('FNB payment reference is invalid');

    const payment = await this.store.getByExternalTransactionId(reference);
    if (!payment) throw new Error('No order exists for this FNB payment reference');
    if (payment.provider !== FNB_DIRECT_PROVIDER) throw new Error('Order is not configured for direct FNB collection');
    if (payment.amountMinor !== evidence.amountMinor || payment.currency !== evidence.currency) {
      throw new Error('FNB credit amount does not match the order; manual review required');
    }
    if (payment.status === 'paid') {
      if (payment.providerPaymentId === evidence.bankTransactionId) return { status: 'already_paid', payment, bankTransactionId: evidence.bankTransactionId };
      throw new Error('Order is already matched to a different FNB bank transaction; manual review required');
    }
    if (payment.status !== 'pending') throw new Error(`Order cannot be paid from its current state: ${payment.status}`);
    if (!this.store.updateIfStatus) throw new Error('Payment store must support atomic conditional updates before FNB credit confirmation');
    const updated = await this.store.updateIfStatus(payment.id, 'pending', {
      status: 'paid',
      providerPaymentId: evidence.bankTransactionId,
    });
    if (updated) return { status: 'verified', payment: updated, bankTransactionId: evidence.bankTransactionId };
    const latest = await this.store.getByExternalTransactionId(reference);
    if (latest?.status === 'paid' && latest.providerPaymentId === evidence.bankTransactionId) {
      return { status: 'already_paid', payment: latest, bankTransactionId: evidence.bankTransactionId };
    }
    if (latest?.status === 'paid') {
      throw new Error('Order was concurrently matched to a different FNB bank transaction; manual review required');
    }
    throw new Error('Payment state changed during FNB reconciliation; manual review required');
  }
}
