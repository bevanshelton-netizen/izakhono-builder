import { strict as assert } from 'node:assert';
import { provisionPaidOrder, type RuntimeAdapter } from './order-provisioning-orchestrator';
import { MemoryPaymentStore, type PaymentIntent } from '../izakhono-super-engine/src/payment-core';
import { FNB_DIRECT_PROVIDER } from '../izakhono-super-engine/src/payment-fnb-direct';
import type { Blueprint } from './provisioner-runtime';

const blueprint:Blueprint={schemaVersion:'1.0',business:{name:'Test Business',description:'Provisioning test'},score:100,workflow:['WEBSITE','DOMAIN','DNS','SSL','PROVISIONING'],outputs:['site'],status:'PROVISIONING_PENDING'};
const adapter:RuntimeAdapter={
  async selectNode(){return {nodeId:'node-test-01',routeClass:'external-resilience'};},
  async provisionNode(){return 'provisioned';},
  async health(){return 'healthy';},
  async deploy(){return 'deployed';},
  async edge(){return 'edge-ready';},
  async tls(){return 'tls-ready';},
  async dns(){return 'dns-ready';},
  async smoke(){return 'smoke-passed';},
  async rollbackReady(){return 'rollback-ready';}
};

async function main():Promise<void> {
const paymentStore = new MemoryPaymentStore();
const verifiedPayment:PaymentIntent={
  id:'pay_ord_100',externalTransactionId:'ORD-100',amountMinor:14900,currency:'ZAR',
  status:'paid',provider:FNB_DIRECT_PROVIDER,providerPaymentId:'FNB-TXN-100',
  createdAt:'2026-10-26T19:59:00.000Z',updatedAt:'2026-10-26T20:00:00.000Z'
};
await paymentStore.save(verifiedPayment);
const paidOrder={orderId:'ORD-100',customerId:'CUS-1',blueprint,requestedCapabilities:[...blueprint.workflow],payment:{paymentIntentId:'pay_ord_100'}};
const result=await provisionPaidOrder(paidOrder,adapter,paymentStore,'2026-10-26T20:00:00.000Z');
assert.equal(result.controlPlane.state,'LIVE_VERIFIED');
assert.equal(result.job.status,'LIVE_VERIFIED');
assert.equal(result.handover.customerId,'CUS-1');

await assert.rejects(
  ()=>provisionPaidOrder({...paidOrder,orderId:'ORD-101'},adapter,paymentStore),
  /durable payment record does not match/,
);
const unpaidStore=new MemoryPaymentStore();
await unpaidStore.save({...verifiedPayment,id:'pay_unpaid',externalTransactionId:'ORD-102',status:'pending'});
await assert.rejects(
  ()=>provisionPaidOrder({orderId:'ORD-102',customerId:'CUS-2',blueprint,requestedCapabilities:['WEBSITE'],payment:{paymentIntentId:'pay_unpaid'}},adapter,unpaidStore),
  /cleared, verified direct FNB/,
);
const legacyProviderStore=new MemoryPaymentStore();
await legacyProviderStore.save({...verifiedPayment,id:'pay_legacy',externalTransactionId:'ORD-103',provider:'legacy-aggregator'});
await assert.rejects(
  ()=>provisionPaidOrder({orderId:'ORD-103',customerId:'CUS-3',blueprint,requestedCapabilities:['WEBSITE'],payment:{paymentIntentId:'pay_legacy'}},adapter,legacyProviderStore),
  /cleared, verified direct FNB/,
);

console.log('order-provisioning-orchestrator: PASS');
}

void main().catch(error=>{ console.error(error); process.exitCode=1; });
