import assert from 'node:assert/strict';
import { MemoryPaymentStore } from './payment-core.js';
import { MemoryFulfillmentStore, PaymentFulfillment, createPaymentPaidMessage } from './payment-fulfillment.js';
import { ServiceBus } from './service-bus.js';
import { MemoryReconciliationStore } from './payment-reconciliation.js';
import { FNB_DIRECT_PROVIDER, FnbDirectCollection, type FnbTransactionHistoryReader, type FnbTransactionHistoryRecord } from './payment-fnb-direct.js';

const store = new MemoryPaymentStore();
const accountConfig = {
  accountHolder: 'IZAKHONO AFRICA (PTY) LTD',
  accountNumber: '1234567890',
  branchCode: '250655',
  accountType: 'Business Cheque',
  destinationAccountId: 'fnb-account-token-1',
};
const collection = new FnbDirectCollection(store, accountConfig);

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
const collectionWith = (records: FnbTransactionHistoryRecord[]) => new FnbDirectCollection(store, accountConfig, reader(records));
let ledgerProcessAttempts = 0;
const trustedProcessor = { async recordPaid(payment: import('./payment-core.js').PaymentIntent) {
  assert.equal(payment.status, 'paid');
  assert.equal(payment.provider, FNB_DIRECT_PROVIDER);
  ledgerProcessAttempts++;
} };
const dispatchAuditStore = new MemoryReconciliationStore();
const collectionWithProcessor = (records: FnbTransactionHistoryRecord[]) =>
  new FnbDirectCollection(store, accountConfig, reader(records), dispatchAuditStore, trustedProcessor);
const window = { fromDate: '2026-12-31', toDate: '2026-12-31' };
await assert.rejects(
  () => collection.reconcileFromBank(window),
  /Trusted server-side FNB transaction reader is not configured/,
);
const confirmed = await collectionWith([record()]).reconcileFromBank(window);
assert.equal(confirmed.verified[0]?.status, 'verified');
assert.equal(confirmed.verified[0]?.payment.status, 'paid');
const auditStore = new MemoryReconciliationStore();
const auditedCollection = new FnbDirectCollection(store, accountConfig, reader([record()]), auditStore);
const auditedResult = await auditedCollection.reconcileFromBank(window);
assert.equal(auditedResult.verified[0]?.status, 'already_paid');
const verifiedAudit = await auditStore.getByExternalTransactionId('FNB-TXN-001');
assert.equal(verifiedAudit?.matched, true);
assert.equal(verifiedAudit?.expectedAmountMinor, 14900);
assert.equal(verifiedAudit?.observedAmountMinor, 14900);
const auditedMismatch = new FnbDirectCollection(
  store,
  accountConfig,
  reader([record({ transactionId: 'FNB-TXN-MISMATCH', amountMinor: 14899 })]),
  auditStore,
);
const mismatchAuditResult = await auditedMismatch.reconcileFromBank(window);
assert.match(mismatchAuditResult.manualReview[0]?.reason ?? '', /does not match/);
const mismatchAudit = await auditStore.getByExternalTransactionId('FNB-TXN-MISMATCH');
assert.equal(mismatchAudit?.matched, false);
assert.equal(mismatchAudit?.expectedAmountMinor, 14900);
assert.equal(mismatchAudit?.observedAmountMinor, 14899);
assert.match(mismatchAudit?.reason ?? '', /does not match/);


const auditFailureOrder = await collection.createInstruction({
  externalTransactionId: 'ORDER-FNB-AUDIT',
  amountMinor: 5000,
  currency: 'ZAR',
  paymentReference: 'ORDER-FNB-AUDIT',
});
const auditFailureRecord = record({ transactionId: 'FNB-TXN-AUDIT-FAIL', reference: 'ORDER-FNB-AUDIT', amountMinor: 5000 });
const failingAuditStore = {
  async getByExternalTransactionId() { return undefined; },
  async save() { throw new Error('audit database temporarily unavailable'); },
};
const auditFailureResult = await new FnbDirectCollection(store, accountConfig, reader([auditFailureRecord]), failingAuditStore).reconcileFromBank(window);
assert.match(auditFailureResult.manualReview[0]?.reason ?? '', /Verified credit audit persistence failed/);
assert.equal(auditFailureResult.verified.length, 0);
assert.equal((await store.getByExternalTransactionId('ORDER-FNB-AUDIT'))?.status, 'paid');
const recoveredAuditStore = new MemoryReconciliationStore();
const auditRecovery = await new FnbDirectCollection(store, accountConfig, reader([auditFailureRecord]), recoveredAuditStore).reconcileFromBank(window);
assert.equal(auditRecovery.verified[0]?.status, 'already_paid');
assert.equal((await recoveredAuditStore.getByExternalTransactionId('FNB-TXN-AUDIT-FAIL'))?.matched, true);

const duplicate = await collectionWith([record()]).reconcileFromBank(window);
assert.equal(duplicate.verified[0]?.status, 'already_paid');
const secondTxn = await collectionWith([record({ transactionId: 'FNB-TXN-SECOND' })]).reconcileFromBank(window);
assert.match(secondTxn.manualReview[0]?.reason ?? '', /already matched to a different FNB bank transaction/);


const bus = new ServiceBus(['payments', 'provisioning']);
let paidEvents = 0;
bus.subscribe('provisioning', async (message) => {
  assert.equal(message.topic, 'payment.paid');
  assert.equal((message.payload as { paymentIntentId: string }).paymentIntentId, confirmed.verified[0]?.payment.id);
  paidEvents++;
});
await assert.rejects(() => new FnbDirectCollection(store, accountConfig, reader([record()]), new MemoryReconciliationStore()).reconcileAndPublish(window, bus), /Trusted FNB paid-payment processor is not configured/);
const replayDispatch = await collectionWithProcessor([record()]).reconcileAndPublish(window, bus);
assert.equal(replayDispatch.verified[0]?.status, 'already_paid');
assert.equal(paidEvents, 1);
let deliveryAttempts = 0;
const retryBus = new ServiceBus(['payments', 'provisioning']);
retryBus.subscribe('provisioning', async () => {
  deliveryAttempts++;
  if (deliveryAttempts === 1) throw new Error('temporary fulfillment bus failure');
});
await assert.rejects(
  () => collectionWithProcessor([record()]).reconcileAndPublish(window, retryBus),
  /temporary fulfillment bus failure/,
);
const recoveredDispatch = await collectionWithProcessor([record()]).reconcileAndPublish(window, retryBus);
assert.equal(recoveredDispatch.verified[0]?.status, 'already_paid');
assert.equal(deliveryAttempts, 2);
assert.equal(ledgerProcessAttempts, 3); // initial dispatch, bus-failure retry, and successful replay

assert.throws(
  () => createPaymentPaidMessage(created.payment),
  /verified, durably recorded paid payment/,
);

const wrongAccount = await collectionWith([record({ accountId: 'wrong-account' })]).reconcileFromBank(window);
assert.match(wrongAccount.manualReview[0]?.reason ?? '', /different account/);
const outOfWindow = await collectionWith([record({ bookingDate: '2027-01-01' })]).reconcileFromBank(window);
assert.match(outOfWindow.manualReview[0]?.reason ?? '', /outside the requested reconciliation window/);
const reversed = await collectionWith([record({ settlementStatus: 'reversed' })]).reconcileFromBank(window);
assert.match(reversed.manualReview[0]?.reason ?? '', /transaction is reversed/);
const pending = await collectionWith([record({ settlementStatus: 'pending' })]).reconcileFromBank(window);
assert.equal(pending.ignored, 1);
const debit = await collectionWith([record({ direction: 'debit' })]).reconcileFromBank(window);
assert.equal(debit.ignored, 1);
const mismatch = await collectionWith([record({ amountMinor: 14899 })]).reconcileFromBank(window);
assert.match(mismatch.manualReview[0]?.reason ?? '', /does not match/);
const malformed = await collectionWith([record({ transactionId: '' })]).reconcileFromBank(window);
assert.equal(malformed.manualReview[0]?.transactionId, 'unknown');
await assert.rejects(
  () => collectionWith([]).reconcileFromBank({ fromDate: '2026-02-30', toDate: '2026-03-01' }),
  /date window is invalid/,
);
assert.throws(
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
const racingCollection = new FnbDirectCollection(
  racingStore,
  accountConfig,
  reader([record({ transactionId: 'FNB-TXN-LOSER', reference: 'ORDER-FNB-RACE' })]),
);
await racingCollection.createInstruction({
  externalTransactionId: 'ORDER-FNB-RACE',
  amountMinor: 14900,
  currency: 'ZAR',
  paymentReference: 'ORDER-FNB-RACE',
});
const race = await racingCollection.reconcileFromBank(window);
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
