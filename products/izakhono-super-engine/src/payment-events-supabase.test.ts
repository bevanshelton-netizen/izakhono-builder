import { strict as assert } from 'node:assert';
import { SupabasePaymentEventStore } from './payment-events-supabase.js';
import type { PaymentEvent } from './payment-events.js';

const event: PaymentEvent = {
  id: 'pevt_test_001',
  kind: 'payment.paid',
  paymentIntentId: 'pay_test_001',
  externalTransactionId: 'ORDER-001',
  provider: 'fnb_direct_transfer',
  fingerprint: 'fnb:txn-001:payment.paid',
  createdAt: '2027-01-01T10:00:00.000Z',
};

async function main(): Promise<void> {
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  const store = new SupabasePaymentEventStore({
    url: 'https://example.supabase.co/',
    serviceRoleKey: 'server-only-test-key',
    fetcher: async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(null, { status: 201 });
    },
  });

  assert.equal(await store.record(event), true);
  assert.equal(capturedUrl, 'https://example.supabase.co/rest/v1/iz_payment_events');
  assert.equal(capturedInit?.method, 'POST');
  const body = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
  assert.equal(body.event_key, event.fingerprint);
  assert.equal(body.payment_intent_id, event.paymentIntentId);
  assert.equal(body.provider, event.provider);
  assert.equal(body.event_type, event.kind);
  assert.equal(body.external_transaction_id, event.externalTransactionId);
  const expectedDigest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body.payload)));
  const expectedPayloadHash = [...new Uint8Array(expectedDigest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  assert.equal(body.payload_hash, expectedPayloadHash);
  assert.deepEqual(body.payload, {
    id: event.id,
    kind: event.kind,
    paymentIntentId: event.paymentIntentId,
    externalTransactionId: event.externalTransactionId,
    provider: event.provider,
    fingerprint: event.fingerprint,
  });
  assert.equal(body.created_at, event.createdAt);
  assert.equal((capturedInit?.headers as Headers).get('Authorization'), 'Bearer server-only-test-key');

  const duplicateStore = new SupabasePaymentEventStore({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'server-only-test-key',
    fetcher: async () => new Response(null, { status: 409 }),
  });
  assert.equal(await duplicateStore.record(event), false);

  let lookupUrl = '';
  const lookupStore = new SupabasePaymentEventStore({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'server-only-test-key',
    fetcher: async (input) => {
      lookupUrl = String(input);
      return new Response(JSON.stringify([{ event_key: event.fingerprint }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  assert.equal(await lookupStore.hasFingerprint(event.fingerprint), true);
  assert.match(lookupUrl, /event_key=eq\.fnb%3Atxn-001%3Apayment\.paid/);
  console.log('payment-events-supabase: PASS');
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
