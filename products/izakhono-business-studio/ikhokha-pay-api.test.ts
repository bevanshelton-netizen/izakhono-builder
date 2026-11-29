import assert from 'node:assert/strict';
import { createIkhokhaPayApi, createIkhokhaSignature } from './ikhokha-pay-api';

const secret = 'test-only-secret';
const appId = 'test-application-id';
const input = {
  externalTransactionId: 'tpdford_0123456789abcdef0123456789abcdef',
  amountMinor: 10000,
  currency: 'ZAR' as const,
  description: 'Topic PDF TPDF-001',
  requesterUrl: 'https://shop.example.test/topic-guides/',
  callbackUrl: 'https://shop.example.test/api/payments/ikhokha/callback',
  successUrl: 'https://shop.example.test/topic-guides/?payment=return',
  failureUrl: 'https://shop.example.test/topic-guides/?payment=failed',
  cancelUrl: 'https://shop.example.test/topic-guides/?payment=cancel'
};

async function main() {
  assert.equal(await createIkhokhaSignature('abc', 'key'), '9c196e32dc0175f86f4b1cb89289d6619de6bee699e4c378e68309ed97a1a6ab');
  const sent: Request[] = [];
  const api = createIkhokhaPayApi({
    applicationId: appId, applicationSecret: secret, mode: 'test',
    fetchImpl: async (request: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Request(request, init));
      return Response.json({
        responseCode: '00', paylinkID: 'paylink123456', paylinkUrl: 'https://securepay.ikhokha.red/paylink123456',
        externalTransactionID: input.externalTransactionId
      });
    }
  });
  const link = await api.createPaymentLink(input);
  assert.equal(link.paylinkId, 'paylink123456');
  assert.equal(link.paylinkUrl, 'https://securepay.ikhokha.red/paylink123456');
  const createRequest = sent[sent.length - 1];
  assert.equal(createRequest.method, 'POST');
  assert.equal(createRequest.headers.get('IK-APPID'), appId);
  const body = await createRequest.clone().text();
  assert.equal(createRequest.headers.get('IK-SIGN'), await createIkhokhaSignature('/public-api/v1/api/payment' + body, secret));
  assert.equal(JSON.parse(body).amount, 10000);
  assert.equal(JSON.parse(body).currency, 'ZAR');

  const webhookBody = {
    paylinkID: link.paylinkId, status: 'SUCCESS',
    externalTransactionID: input.externalTransactionId, responseCode: '00'
  };
  const rawBody = JSON.stringify(webhookBody);
  const callbackUrl = input.callbackUrl;
  const signature = await createIkhokhaSignature('/api/payments/ikhokha/callback' + rawBody, secret);
  const valid = await api.verifyWebhook({
    rawBody, callbackUrl, appIdHeader: appId, signatureHeader: signature,
    expectedExternalTransactionId: input.externalTransactionId, expectedPaylinkId: link.paylinkId
  });
  assert.deepEqual(valid, { valid: true, outcome: 'SUCCESS' });
  const tampered = await api.verifyWebhook({
    rawBody, callbackUrl, appIdHeader: appId, signatureHeader: '0'.repeat(64),
    expectedExternalTransactionId: input.externalTransactionId, expectedPaylinkId: link.paylinkId
  });
  assert.equal(tampered.valid, false);

  const statusApi = createIkhokhaPayApi({
    applicationId: appId, applicationSecret: secret, mode: 'test',
    fetchImpl: async (request: RequestInfo | URL, init?: RequestInit) => {
      sent = new Request(request, init);
      return Response.json({ paylinkID: link.paylinkId, status: 'PAID', amount: 10000, createdAt: '2026-11-29T10:00:00.000Z' });
    }
  });
  const status = await statusApi.getPaymentStatus({
    externalTransactionId: input.externalTransactionId, expectedPaylinkId: link.paylinkId, expectedAmountMinor: 10000
  });
  assert.equal(status?.status, 'PAID');
  assert.equal(status?.amountMinor, 10000);
  assert.equal(new URL(sent[sent.length - 1].url).searchParams.get('externalReference'), input.externalTransactionId);

  const wrongAmountApi = createIkhokhaPayApi({
    applicationId: appId, applicationSecret: secret, mode: 'test',
    fetchImpl: async () => Response.json({ paylinkID: link.paylinkId, status: 'PAID', amount: 999, createdAt: '2026-11-29T10:00:00.000Z' })
  });
  assert.equal(await wrongAmountApi.getPaymentStatus({
    externalTransactionId: input.externalTransactionId, expectedPaylinkId: link.paylinkId, expectedAmountMinor: 10000
  }), null);
  console.log('iK Pay API adapter tests passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
