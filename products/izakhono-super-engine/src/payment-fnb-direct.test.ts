import assert from 'node:assert/strict';
import { MemoryPaymentStore } from './payment-core.js';
import { MemoryFulfillmentStore, PaymentFulfillment, createPaymentPaidMessage } from './payment-fulfillment.js';
import { ServiceBus } from './service-bus.js';
import { FNB_DIRECT_PROVIDER, FnbDirectCollection, type FnbTransactionHistoryReader, type FnbTransactionHistoryRecord } from './payment-fnb-direct.js';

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

const record = (overrides: Partial<FnbTransactionHistoryRecord> = {}): FnbTransactionHistoryRecord => ({
  transactionId: 'FNB-TXN-001',
  accountId: 'fnb-account-token-1',
  bookingDate: '2026-12-31',
  valueDate: '2026-12-31',
  details: 'EFT CREDIT',
  reference: 'ORDER-FNB-1001',
  amountMinor: 14900,
  currency: 'ZAR',
  direction: 'credit',
  settlementStatus: 'cleared',
  ...overrides,
});
const reader = (records: FnbTransactionHistoryRecord[]): FnbTransactionHistoryReader => ({
  async readTransactions(input) {
    assert.equal(input.accountId, 'fnb-account-token-1');
    assert.equal(input.fromDate, '2026-12-31');
    assert.equal(input.toDate, '2026-12-31');
    return records;
  },
});
const confirmed = await collection.reconcileFromBank(reader([record()]), { fromDate: '2026-12-31', toDate: '2026-12-31' });
assert.equal(confirmed.verified[0]?.status, 'verified');
assert.equal(confirmed.verified[0]?.payment.status, 'paid');
const duplicate = await collection.reconcileFromBank(reader([record()]), { fromDate: '2026-12-31', toDate: '2026-12-31' });
assert.equal(duplicate.verified[0]?.status, 'already_paid');
const secondTxn = await collection.reconcileFromBank(reader([record({ transactionId: 'FNB-TXN-SECOND' })]), { fromDate: '2026-12-31', toDate: '2026-12-31' });
assert.match(secondTxn.manualReview[0]?.reason ?? '', /already matched to a different FNB bank transaction/);


const bus = new ServiceBus(['payments', 'provisioning']);
let paidEvents = 0;
bus.subscribe('provisioning', async (message) => {
  assert.equal(message.topic, 'payment.paid');
  assert.equal((message.payload as { paymentIntentId: string }).paymentIntentId, confirmed.verified[0]?.payment.id);
  paidEvents++;
});
const replayDispatch = await collection.reconcileAndPublish(
  reader([record()]),
  { fromDate: '2026-12-31', toDate: '2026-12-31' },
  bus,
);
assert.equal(replayDispatch.verified[0]?.status, 'already_paid');
assert.equal(paidEvents, 1);
assert.throws(
  () => createPaymentPaidMessage(created.payment),
  /verified, durably recorded paid payment/,
);

const wrongAccount = await collection.reconcileFromBank(reader([record({ accountId: 'wrong-account' })]), { fromDate: '2026-12-31', toDate: '2026-12-31' });
assert.match(wrongAccount.manualReview[0]?.reason ?? '', /different account/);
const pending = await collection.reconcileFromBank(reader([record({ settlementStatus: 'pending' })]), { fromDate: '2026-12-31', toDate: '2026-12-31' });
assert.equal(pending.ignored, 1);
const debit = await collection.reconcileFromBank(reader([record({ direction: 'debit' })]), { fromDate: '2026-12-31', toDate: '2026-12-31' });
assert.equal(debit.ignored, 1);
const mismatch = await collection.reconcileFromBank(reader([record({ amountMinor: 14899 })]), { fromDate: '2026-12-31', toDate: '2026-12-31' });
assert.match(mismatch.manualReview[0]?.reason ?? '', /does not match/);
const malformed = await collection.reconcileFromBank(reader([record({ transactionId: '' })]), { fromDate: '2026-12-31', toDate: '2026-12-31' });
assert.equal(malformed.manualReview[0]?.transactionId, 'unknown');
await assert.rejects(
  () => collection.reconcileFromBank(reader([]), { fromDate: '2026-02-30', toDate: '2026-03-01' }),
  /date window is invalid/,
);
await assert.rejects(
  () => new FnbDirectCollection(store, { accountHolder: 'IZAKHONO AFRICA (PTY) LTD', accountNumber: 'ABC123', branchCode: '250655', accountType: 'Business Cheque', destinationAccountId: 'fnb-account-token-1' }),
  /account number configuration is invalid/,
);

// A concurrent confirmation must not report success for a different bank transaction.
class RacingPaymentStore extends MemoryPaymentStore {
  async updateIfStatus(id: string, _expectedStatus: 'created' | 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded', _patch: Partial<import('./payment-core.js').PaymentIntent>) {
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
const race = await racingCollection.reconcileFromBank(reader([record({
  transactionId: 'FNB-TXN-LOSER',
  reference: 'ORDER-FNB-RACE',
})]), { fromDate: '2026-12-31', toDate: '2026-12-31' });
assert.match(race.manualReview[0]?.reason ?? '', /concurrently matched to a different FNB bank transaction/);


const fulfilledPayment = { ...created.payment, status: 'paid' as const, providerPaymentId: 'FNB-TXN-FULFILL' };
const fulfillmentStore = new MemoryFulfillmentStore();
let provisionCount = 0;
const fulfillment = new PaymentFulfillment(fulfillmentStore, {
  async provision({ payment }) {
    assert.equal(payment.id, fulfilledPayment.id);
    provisionCount++;
    await new Promise((resolve) => setTimeout(resolve, 5));
  },
});
const queued = await fulfillment.enqueue(fulfilledPayment, { merchantId: 'IZAKHONO', serviceId: 'digital-product' });
const [workerA, workerB] = await Promise.all([
  fulfillment.execute(queued, fulfilledPayment),
  fulfillment.execute(queued, fulfilledPayment),
]);
assert.equal(provisionCount, 1);
assert.equal((await fulfillmentStore.getByPaymentIntent(fulfilledPayment.id))?.status, 'completed');
assert.ok(workerA.status === 'completed' || workerA.status === 'running');
assert.ok(workerB.status === 'completed' || workerB.status === 'running');
await assert.rejects(
  () => fulfillment.execute(queued, { ...fulfilledPayment, id: 'different-payment' }),
  /does not match/,
);
await assert.rejects(
  () => fulfillment.execute(queued, { ...fulfilledPayment, status: 'pending' }),
  /Only durably recorded paid payments/,
);

console.log('FNB direct collection tests passed');
