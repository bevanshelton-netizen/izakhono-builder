import assert from 'node:assert/strict';
import { MemoryPaymentStore, type PaymentIntent } from './payment-core.js';
import { MemoryPaymentEventStore } from './payment-events.js';
import { MemoryFulfillmentStore } from './payment-fulfillment.js';
import { MemoryPaymentLedgerStore, IzakhonoPaymentLedger } from './payment-ledger.js';
import { MemoryReconciliationStore } from './payment-reconciliation.js';
import { MemorySettlementStore } from './payment-settlement.js';
import { MemoryPaymentStateEventStore } from './payment-refunds.js';
import { OrchestratedFnbPaidPaymentProcessor, PaymentOrchestrator } from './payment-orchestrator.js';

const payment: PaymentIntent = { id: 'pay_e2e_1', externalTransactionId: 'order_e2e_1', amountMinor: 14900, currency: 'ZAR', status: 'paid', provider: 'ikhokha', providerPaymentId: 'ik_pay_1', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
const paymentStore = new MemoryPaymentStore();
await paymentStore.save(payment);
const ledgerStore = new MemoryPaymentLedgerStore();
const ledger = new IzakhonoPaymentLedger(ledgerStore);
const events = new MemoryPaymentEventStore();
const fulfillmentStore = new MemoryFulfillmentStore();
const settlementStore = new MemorySettlementStore();
const reconciliationStore = new MemoryReconciliationStore();
const stateEvents = new MemoryPaymentStateEventStore();
let provisioned = 0;
let refunds = 0;
const orchestrator = new PaymentOrchestrator(paymentStore, ledger, events, fulfillmentStore, { async provision() { provisioned += 1; } }, settlementStore, reconciliationStore, stateEvents, { async requestRefund() { refunds += 1; return { providerRefundId: 'refund_provider_1' }; } });

assert.equal(await orchestrator.recordPaid(payment, { merchantId: 'merchant_1', serviceId: 'website' }), true);
assert.equal(await orchestrator.recordPaid(payment, { merchantId: 'merchant_1', serviceId: 'website' }), false);
assert.equal((await ledgerStore.listTransactions()).length, 1);

const fnbBridge = new OrchestratedFnbPaidPaymentProcessor(orchestrator, (paidPayment) => {
  if (paidPayment.provider !== 'fnb_direct_transfer') throw new Error('unexpected provider for FNB bridge test');
  return { merchantId: 'merchant_fnb_1', serviceId: 'digital-commerce' };
});
const fnbPaidPayment: PaymentIntent = {
  ...payment, id: 'pay_fnb_bridge', externalTransactionId: 'ORDER-FNB-BRIDGE',
  provider: 'fnb_direct_transfer', providerPaymentId: 'FNB-TXN-BRIDGE',
};
await fnbBridge.recordPaid(fnbPaidPayment);
assert.equal((await ledgerStore.listTransactions()).length, 2);
assert.equal(await events.hasFingerprint('payment.paid:pay_fnb_bridge'), true);


class FailOncePaymentEventStore extends MemoryPaymentEventStore {
  private failed = false;
  override async record(event: import('./payment-events.js').PaymentEvent): Promise<boolean> {
    if (!this.failed) {
      this.failed = true;
      throw new Error('temporary payment-event storage failure');
    }
    return super.record(event);
  }
}
const retryLedgerStore = new MemoryPaymentLedgerStore();
const retryLedger = new IzakhonoPaymentLedger(retryLedgerStore);
const retryEvents = new FailOncePaymentEventStore();
const retryOrchestrator = new PaymentOrchestrator(
  paymentStore, retryLedger, retryEvents, fulfillmentStore,
  { async provision() {} }, settlementStore, reconciliationStore, stateEvents,
  { async requestRefund() { return { providerRefundId: 'unused' }; } },
);
await assert.rejects(
  () => retryOrchestrator.recordPaid(payment, { merchantId: 'merchant_retry', serviceId: 'website' }),
  /temporary payment-event storage failure/,
);
assert.equal((await retryLedgerStore.listTransactions()).length, 1);
assert.equal(await retryOrchestrator.recordPaid(payment, { merchantId: 'merchant_retry', serviceId: 'website' }), true);
assert.equal((await retryLedgerStore.listTransactions()).length, 1);
assert.equal(await retryOrchestrator.recordPaid(payment, { merchantId: 'merchant_retry', serviceId: 'website' }), false);


const job = await orchestrator.fulfillPaid(payment, { merchantId: 'merchant_1', serviceId: 'website' });
const completed = await orchestrator.executeFulfillment(job, payment);
assert.equal(completed.status, 'completed');
assert.equal(provisioned, 1);
const reconciliation = await orchestrator.reconcilePayment({ payment, observedAmountMinor: 14900, observedCurrency: 'ZAR' });
assert.equal(reconciliation.matched, true);
const settlement = await orchestrator.createSettlement({ merchantId: 'merchant_1', currency: 'ZAR', amountMinor: 14900, transactionReferences: ['payment:pay_e2e_1'] });
await orchestrator.recordSettlement({ settlement, merchantPayableAccountId: 'merchant_payable_1' });
assert.equal((await orchestrator.markSettlementSettled(settlement.id)).status, 'settled');
const refunded = await orchestrator.refund(payment, { merchantId: 'merchant_1', serviceId: 'website' });
assert.equal(refunded.payment.status, 'refunded');
assert.equal(refunds, 1);
assert.equal(refunded.transaction.type, 'refund');
assert.equal(refunded.transaction.lines[0]?.amountMinor, 14900);
assert.equal(await orchestrator.issueReceipt(refunded.payment), true);
assert.equal(await orchestrator.issueReceipt(refunded.payment), false);
assert.equal((await ledgerStore.listTransactions()).length, 4);
console.log('payment-orchestrator.test.ts: ok');