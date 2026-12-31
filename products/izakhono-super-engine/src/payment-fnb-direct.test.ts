import assert from 'node:assert/strict';
import { MemoryPaymentStore } from './payment-core.js';
import { FNB_DIRECT_PROVIDER, FnbDirectCollection } from './payment-fnb-direct.js';

const store = new MemoryPaymentStore();
const collection = new FnbDirectCollection(store, {
  accountHolder: 'IZAKHONO AFRICA (PTY) LTD',
  accountNumber: '1234567890',
  branchCode: '250655',
  accountType: 'Business Cheque',
  destinationAccountId: 'fnb-account-token-1',
});

const created = await collection.createInstruction({
  externalTransactionId: 'ORDER-FNB-1001',
  amountMinor: 14900,
  currency: 'ZAR',
  description: 'Digital product',
  paymentReference: 'ORDER-FNB-1001',
});
assert.equal(created.payment.provider, FNB_DIRECT_PROVIDER);
assert.equal(created.payment.status, 'pending');
assert.equal(created.instruction.bankName, 'First National Bank');
assert.equal(created.instruction.amountMinor, 14900);
assert.equal(created.instruction.paymentReference, 'ORDER-FNB-1001');
await assert.rejects(
  () => collection.createInstruction({ externalTransactionId: 'ORDER-FNB-1002', amountMinor: 100, currency: 'ZAR', paymentReference: 'ORDER-FNB-OTHER' }),
  /exactly match/,
);

const evidence = {
  source: 'fnb_api' as const,
  authoritative: true as const,
  bankTransactionId: 'FNB-TXN-001',
  destinationAccountId: 'fnb-account-token-1',
  direction: 'credit' as const,
  settlementStatus: 'cleared' as const,
  paymentReference: 'ORDER-FNB-1001',
  amountMinor: 14900,
  currency: 'ZAR',
};
const confirmed = await collection.confirmCredit(evidence);
assert.equal(confirmed.status, 'verified');
assert.equal(confirmed.payment.status, 'paid');
const duplicate = await collection.confirmCredit(evidence);
assert.equal(duplicate.status, 'already_paid');
await assert.rejects(
  () => collection.confirmCredit({ ...evidence, bankTransactionId: 'FNB-TXN-SECOND' }),
  /already matched to a different FNB bank transaction/,
);

await assert.rejects(
  () => collection.confirmCredit({ ...evidence, destinationAccountId: 'wrong-account' }),
  /different destination account/,
);
await assert.rejects(
  () => collection.confirmCredit({ ...evidence, settlementStatus: 'pending' }),
  /cleared incoming/,
);
await assert.rejects(
  () => collection.confirmCredit({ ...evidence, amountMinor: 14899 }),
  /does not match/,
);
await assert.rejects(
  () => collection.confirmCredit({ ...evidence, source: 'fnb_statement', authoritative: false as unknown as true }),
  /not an authorised FNB source/,
);
await assert.rejects(
  () => collection.createInstruction({ externalTransactionId: 'ORDER-FNB-1002', amountMinor: 100, currency: 'USD', paymentReference: 'ORDER-FNB-1002' }),
  /supports ZAR only/,
);
// A concurrent confirmation must not report success for a different bank transaction.
class RacingPaymentStore extends MemoryPaymentStore {
  async updateIfStatus(id: string, expectedStatus: 'created' | 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded', _patch: Partial<import('./payment-core.js').PaymentIntent>) {
    await this.update(id, { status: 'paid', providerPaymentId: 'FNB-TXN-CONCURRENT' });
    return undefined;
  }
}
const racingStore = new RacingPaymentStore();
const racingCollection = new FnbDirectCollection(racingStore, {
  accountHolder: 'IZAKHONO AFRICA (PTY) LTD',
  accountNumber: '1234567890',
  branchCode: '250655',
  accountType: 'Business Cheque',
  destinationAccountId: 'fnb-account-token-1',
});
await racingCollection.createInstruction({
  externalTransactionId: 'ORDER-FNB-RACE',
  amountMinor: 14900,
  currency: 'ZAR',
  paymentReference: 'ORDER-FNB-RACE',
});
await assert.rejects(
  () => racingCollection.confirmCredit({ ...evidence, paymentReference: 'ORDER-FNB-RACE', bankTransactionId: 'FNB-TXN-LOSER' }),
  /concurrently matched to a different FNB bank transaction/,
);

console.log('FNB direct collection tests passed');
