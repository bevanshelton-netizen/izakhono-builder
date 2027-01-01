import { SupabasePaymentWebhookClaimStore } from './payment-webhook-claims-supabase.js';
import { SupabaseRefundOperationStore } from './payment-refund-operations-supabase.js';
import { SupabasePaymentLedgerStore } from './payment-durable.js';
import type { LedgerTransaction } from './payment-ledger.js';

function response(status: number, body: unknown = []): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function main(): Promise<void> {
  let webhookRows: Array<{ outcome_fingerprint: string }> = [];
  const webhook = new SupabasePaymentWebhookClaimStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'service-role-test',
    fetcher: async (_input, init) => {
      if (init?.method === 'POST') {
        if (webhookRows.length) return response(409);
        const body = JSON.parse(String(init.body)) as { outcome_fingerprint: string };
        webhookRows = [{ outcome_fingerprint: body.outcome_fingerprint }];
        return response(201);
      }
      return response(200, webhookRows);
    },
  });
  if (await webhook.claim({ provider: 'ikhokha', externalTransactionId: 'tx-1', outcomeFingerprint: 'ok', paymentIntentId: 'pay-1' }) !== 'claimed') throw new Error('webhook first claim failed');
  if (await webhook.claim({ provider: 'ikhokha', externalTransactionId: 'tx-1', outcomeFingerprint: 'ok', paymentIntentId: 'pay-1' }) !== 'duplicate') throw new Error('webhook duplicate was not idempotent');
  if (await webhook.claim({ provider: 'ikhokha', externalTransactionId: 'tx-1', outcomeFingerprint: 'bad', paymentIntentId: 'pay-1' }) !== 'conflict') throw new Error('webhook contradiction was not rejected');

  let refundRows: Array<Record<string, unknown>> = [];
  const refund = new SupabaseRefundOperationStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'service-role-test',
    fetcher: async (input, init) => {
      const url = String(input);
      if (init?.method === 'POST') {
        if (refundRows.length) return response(409);
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        refundRows = [{ ...body, id: 'refundop_1' }];
        return response(201, refundRows);
      }
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        refundRows = refundRows.map((row) => ({ ...row, ...body }));
        return response(200, refundRows);
      }
      if (url.includes('refund_id=eq.refund-1')) return response(200, refundRows);
      return response(200, []);
    },
  });
  const first = await refund.reserve({ paymentIntentId: 'pay-1', refundId: 'refund-1', amountMinor: 1000, currency: 'ZAR', reason: 'test' });
  if (first.kind !== 'reserved') throw new Error('refund reservation failed');
  await refund.markSucceeded('refund-1', 'provider-ref-1');
  const second = await refund.reserve({ paymentIntentId: 'pay-1', refundId: 'refund-1', amountMinor: 1000, currency: 'ZAR', reason: 'test' });
  if (second.kind !== 'succeeded' || second.operation.providerRefundId !== 'provider-ref-1') throw new Error('refund duplicate was not idempotent');


  const accounts: Array<Record<string, unknown>> = [];
  const transactions: Array<Record<string, unknown>> = [];
  const lines: Array<Record<string, unknown>> = [];
  const ledger = new SupabasePaymentLedgerStore({
    url: 'https://example.supabase.co', serviceRoleKey: 'service-role-test',
    fetcher: async (input, init) => {
      const url = String(input);
      if (url.endsWith('/iz_payment_ledger_accounts') && init?.method === 'POST') {
        const row = JSON.parse(String(init.body)) as Record<string, unknown>;
        if (accounts.some((item) => item.merchant_id === row.merchant_id && item.currency === row.currency)) return response(409);
        accounts.push(row);
        return response(201);
      }
      if (url.includes('/iz_payment_ledger_accounts?')) {
        const merchant = new URL(url).searchParams.get('merchant_id')?.replace(/^eq\./, '');
        const currency = new URL(url).searchParams.get('currency')?.replace(/^eq\./, '');
        return response(200, accounts.filter((row) => row.merchant_id === merchant && row.currency === currency));
      }
      if (url.endsWith('/rpc/iz_append_payment_ledger_transaction')) {
        const payload = JSON.parse(String(init?.body)) as { p_transaction: Record<string, unknown> & { lines: Array<Record<string, unknown>> } };
        const tx = payload.p_transaction;
        if (transactions.some((item) => item.reference === tx.reference)) return response(409);
        transactions.push({ id: tx.id, reference: tx.reference, transaction_type: tx.type, currency: tx.currency, payment_intent_id: tx.paymentIntentId, created_at: tx.createdAt });
        tx.lines.forEach((line, index) => lines.push({ id: `${tx.id}:${index + 1}`, transaction_id: tx.id, account_id: line.accountId, direction: line.direction, amount_minor: line.amountMinor, currency: line.currency }));
        return response(204);
      }
      if (url.includes('/iz_payment_ledger_transactions?')) {
        const ref = new URL(url).searchParams.get('reference')?.replace(/^eq\./, '');
        return response(200, transactions.filter((row) => !ref || row.reference === ref));
      }
      if (url.includes('/iz_payment_ledger_lines?')) {
        const id = new URL(url).searchParams.get('transaction_id')?.replace(/^eq\./, '');
        return response(200, lines.filter((row) => !id || row.transaction_id === id));
      }
      return response(404);
    },
  });
  await ledger.createMerchantAccount({ id: 'merchant_m1_ZAR', merchantId: 'm1', currency: 'ZAR', status: 'active', createdAt: '2027-01-01T00:00:00.000Z' });
  const merchantAccount = await ledger.getMerchantAccount('m1', 'ZAR');
  if (merchantAccount?.id !== 'merchant_m1_ZAR') throw new Error('durable merchant account lookup failed');
  const journal: LedgerTransaction = {
    id: 'ledger_payment_1', reference: 'payment:pay_1', type: 'payment', currency: 'ZAR',
    paymentIntentId: 'pay_1', createdAt: '2027-01-01T00:00:00.000Z',
    lines: [
      { accountId: 'platform:clearing:ZAR', direction: 'debit', amountMinor: 14900, currency: 'ZAR' },
      { accountId: 'merchant_m1_ZAR', direction: 'credit', amountMinor: 14900, currency: 'ZAR' },
    ],
  };
  await ledger.appendTransaction(journal);
  await ledger.appendTransaction({ ...journal, id: 'ledger_payment_retry' });
  if (!(await ledger.hasTransaction('payment:pay_1'))) throw new Error('durable ledger idempotency lookup failed');
  const journals = await ledger.listTransactions();
  if (journals.length !== 1 || journals[0]?.lines.length !== 2) throw new Error('durable ledger did not preserve its double-entry lines');

  console.log('payment-durable-adapters.test.ts: ok');
}

void main();
