import type { PaymentIntent, PaymentStore } from './payment-core.js';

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

export interface FnbBankCreditEvidence {
  source: 'fnb_api' | 'fnb_statement';
  authoritative: true;
  bankTransactionId: string;
  destinationAccountId: string;
  direction: 'credit' | 'debit';
  settlementStatus: 'cleared' | 'pending' | 'reversed';
  paymentReference: string;
  amountMinor: number;
  currency: string;
}

export type FnbCreditResult =
  | { status: 'verified'; payment: PaymentIntent; bankTransactionId: string }
  | { status: 'already_paid'; payment: PaymentIntent; bankTransactionId: string };

/**
 * Direct-to-FNB collection only. This module creates customer EFT instructions
 * and accepts only authoritative FNB-originated cleared-credit evidence.
 * It does not log in to online banking, initiate transfers, or handle credentials.
 */
export class FnbDirectCollection {
  constructor(
    private readonly store: PaymentStore,
    private readonly account: FnbDirectAccountConfig,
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

  async confirmCredit(evidence: FnbBankCreditEvidence): Promise<FnbCreditResult> {
    if (evidence.authoritative !== true || !['fnb_api', 'fnb_statement'].includes(evidence.source)) {
      throw new Error('Payment evidence is not an authorised FNB source');
    }
    if (!evidence.bankTransactionId.trim()) throw new Error('FNB bank transaction ID is required');
    if (evidence.destinationAccountId !== this.account.destinationAccountId) throw new Error('FNB credit is for a different destination account');
    if (evidence.direction !== 'credit' || evidence.settlementStatus !== 'cleared') throw new Error('Only cleared incoming FNB credits can confirm payment');
    if (!Number.isSafeInteger(evidence.amountMinor) || evidence.amountMinor <= 0 || evidence.currency !== 'ZAR') {
      throw new Error('FNB credit amount or currency is invalid');
    }

    const reference = evidence.paymentReference.trim().toUpperCase();
    if (!/^[A-Z0-9-]{6,20}$/.test(reference)) throw new Error('FNB payment reference is invalid');

    // References are unique per order and are the only customer-supplied matching key.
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
