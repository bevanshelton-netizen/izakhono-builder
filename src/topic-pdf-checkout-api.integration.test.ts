import assert from 'node:assert/strict';
import { topicPdfCheckoutRoute } from './topic-pdf-checkout-api';

const base = new URL('https://guides.example.test');
const token = 'a'.repeat(64);
const orderIdPattern = /^tpdford_[a-f0-9]{32}$/;
const intentId = 'pi_topic_pdf_test_001';
const payReference = 'IK-PAYLINK-TEST-001';
let payStatus: 'requires_action' | 'paid' = 'requires_action';
let entitlementInserts = 0;
let order: any = null;

const db = {
  prepare(sql: string) {
    let args: unknown[] = [];
    return {
      bind(...values: unknown[]) { args = values; return this; },
      async first() {
        if (sql.includes('FROM builder_customer_sessions')) {
          return { id: 'customer_1', email: 'reader@example.test', display_name: 'Reader', organization: '', status: 'active', session_id: 'session_1' };
        }
        if (sql.includes('FROM topic_pdf_publications')) {
          return { id: 'publication_1', title: 'Published guide' };
        }
        if (sql.includes('FROM topic_pdf_customer_entitlements')) {
          return sql.includes('payment_reference=?') && entitlementInserts > 0 ? { id: 'entitlement_1' } : null;
        }
        if (sql.includes('FROM topic_pdf_checkout_orders') && sql.includes('SELECT *')) {
          return order && args[0] === order.id ? { ...order } : null;
        }
        return null;
      },
      async run() {
        if (sql.startsWith('INSERT INTO topic_pdf_checkout_orders')) {
          order = {
            id: args[0], customer_id: args[1], publication_id: args[2], amount_minor: args[6],
            currency: args[7], merchant_slug: args[8], idempotency_key: args[9],
            status: 'creating', intent_id: null, checkout_url: null
          };
        } else if (sql.startsWith('UPDATE topic_pdf_checkout_orders SET intent_id=')) {
          Object.assign(order, { intent_id: args[0], checkout_url: args[1], status: args[2] });
        } else if (sql.startsWith('INSERT OR IGNORE INTO topic_pdf_customer_entitlements')) {
          entitlementInserts += 1;
        } else if (sql.startsWith("UPDATE topic_pdf_checkout_orders SET status='paid'")) {
          Object.assign(order, { status: 'paid', payment_reference: args[0], payment_provider: 'ikhokha' });
        }
        return { success: true };
      }
    };
  }
};

const env: any = {
  DB: db,
  TOPIC_PDF_CHECKOUT_ENABLED: 'true',
  TOPIC_PDF_BILLING_COUNTRY_VERIFY_URL: 'https://billing.example.test/verify',
  TOPIC_PDF_BILLING_COUNTRY_VERIFY_KEY: 'test-verifier-key',
  IZAKHONO_PAY_URL: 'https://pay.example.test',
  IZAKHONO_PAY_API_KEY: 'test-merchant-key',
  IZAKHONO_PAY_APP_SLUG: 'topic-pdfs',
  TOPIC_PDF_PUBLIC_BASE_URL: base.toString()
};

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
  if (url.hostname === 'billing.example.test') {
    return Response.json({ ok: true, verified: true, country_code: 'ZA', verification_id: 'billing-proof-123456' });
  }
  if (url.hostname === 'pay.example.test' && url.pathname === '/api/v1/intents' && init?.method === 'POST') {
    const payload = JSON.parse(String(init.body));
    assert.equal(payload.amount_minor, 10000);
    assert.equal(payload.currency, 'ZAR');
    assert.equal(payload.provider, 'smart');
    return Response.json({ ok: true, intent: {
      id: intentId, reference: 'IZP-TOPIC-PDF-001', app_slug: 'topic-pdfs',
      amount_minor: 10000, currency: 'ZAR', routed_provider: 'ikhokha',
      status: 'requires_action', checkout_url: 'https://checkout.ikhokha.red/pay/test'
    } }, { status: 201 });
  }
  if (url.hostname === 'pay.example.test' && url.pathname === '/api/v1/intents/' + intentId) {
    return Response.json({ ok: true, intent: {
      id: intentId, reference: 'IZP-TOPIC-PDF-001', app_slug: 'topic-pdfs',
      amount_minor: 10000, currency: 'ZAR', routed_provider: 'ikhokha',
      status: payStatus, checkout_url: 'https://checkout.ikhokha.red/pay/test',
      provider_reference: payStatus === 'paid' ? payReference : null,
      paid_at: payStatus === 'paid' ? '2026-11-29T12:00:00.000Z' : null
    } });
  }
  throw new Error('Unexpected mocked fetch: ' + url.toString());
}) as typeof fetch;

function request(path: string, body: unknown, extraHeaders: Record<string, string> = {}) {
  const url = new URL(path, base);
  return topicPdfCheckoutRoute(new Request(url, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...extraHeaders },
    body: JSON.stringify(body)
  }), env, url);
}

async function main() {
  try {
    const created = await request('/api/topic-pdfs/checkout', {
      publicationSlug: 'published-guide', billingCountry: 'ZA', billingPostalCode: '2000'
    }, { 'idempotency-key': 'topic-pdf-integration-001' });
    assert.equal(created?.status, 201);
    const createdBody: any = await created!.json();
    assert.equal(createdBody.paid, false);
    assert.match(createdBody.checkoutUrl, /^https:\/\/checkout\.ikhokha\.red\//);
    assert.ok(order && orderIdPattern.test(order.id));
    assert.equal(entitlementInserts, 0, 'creating a payment intent must not grant an entitlement');

    const pending = await request('/api/topic-pdfs/checkout/verify', { orderId: order.id });
    assert.equal(pending?.status, 202, 'returning from checkout while PAY is unpaid must remain pending');
    assert.equal(entitlementInserts, 0, 'browser return or unpaid PAY status must never grant access');

    payStatus = 'paid';
    const verified = await request('/api/topic-pdfs/checkout/verify', { orderId: order.id });
    assert.equal(verified?.status, 200);
    const verifiedBody: any = await verified!.json();
    assert.equal(verifiedBody.paid, true);
    assert.equal(verifiedBody.libraryUrl, '/topic-guides/#library');
    assert.equal(entitlementInserts, 1, 'only a server-verified paid PAY intent may create the entitlement');
    assert.equal(order.status, 'paid');
    assert.equal(order.payment_reference, 'ikhokha:' + payReference);
    console.log('Topic PDF checkout-to-entitlement integration test passed.');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
