/**
 * Server-only iK Pay API adapter for the central IZAKHONO PAY provider layer.
 *
 * Implements the official iK Pay API payment-link contract. Credentials must
 * only be supplied by server-side secret bindings. This module deliberately
 * does not grant orders or entitlements: callers must verify a signed callback
 * and independently retrieve the payment status before fulfilling an order.
 */
export interface IkhokhaConfig {
  applicationId: string;
  applicationSecret: string;
  mode: 'test' | 'live';
  fetchImpl?: typeof fetch;
}

export interface IkhokhaPaymentRequest {
  externalTransactionId: string;
  amountMinor: number;
  currency: 'ZAR' | 'USD';
  description: string;
  requesterUrl: string;
  callbackUrl: string;
  successUrl: string;
  failureUrl: string;
  cancelUrl: string;
}

export interface IkhokhaPaymentLink {
  paylinkId: string;
  paylinkUrl: string;
  externalTransactionId: string;
  responseCode: string;
}

export interface IkhokhaPaymentStatus {
  paylinkId: string;
  status: 'PAID' | 'PENDING' | 'FAILED' | 'UNKNOWN';
  amountMinor: number;
  createdAt: string | null;
  description: string | null;
}

interface JsonRecord { [key: string]: unknown; }

const API_ORIGIN = 'https://api.ikhokha.com';
const CREATE_PATH = '/public-api/v1/api/payment';
const STATUS_PATH = '/public-api/v1/api/getStatus/external';

function record(value: unknown): value is JsonRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}
function safeHttps(value: string, name: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(name + '_INVALID'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error(name + '_MUST_USE_HTTPS');
  return url;
}
function escapeForIkhokha(value: string): string {
  // Mirrors the official iK Pay JavaScript/PHP examples.
  return value.replace(/[\\"']/g, '\\$&').replace(/\u0000/g, '\\0');
}
async function hmacHex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret.trim()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
}
export async function createIkhokhaSignature(pathAndBody: string, secret: string): Promise<string> {
  if (!secret || !secret.trim()) throw new Error('IKHOKHA_SECRET_REQUIRED');
  return hmacHex(secret, escapeForIkhokha(pathAndBody));
}
function equalHex(a: string, b: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  let mismatch = 0;
  for (let i = 0; i < 64; i++) mismatch |= a.toLowerCase().charCodeAt(i) ^ b.toLowerCase().charCodeAt(i);
  return mismatch === 0;
}
function assertExternalId(value: string): void {
  if (!/^[A-Za-z0-9._:-]{8,120}$/.test(value)) throw new Error('IKHOKHA_EXTERNAL_TRANSACTION_ID_INVALID');
}
function statusValue(value: unknown): IkhokhaPaymentStatus['status'] {
  if (value === 'PAID' || value === 'SUCCESS') return 'PAID';
  if (value === 'PENDING' || value === 'PROCESSING') return 'PENDING';
  if (value === 'FAILED' || value === 'FAILURE' || value === 'CANCELLED') return 'FAILED';
  return 'UNKNOWN';
}

export function createIkhokhaPayApi(config: IkhokhaConfig) {
  if (typeof window !== 'undefined') throw new Error('IKHOKHA_ADAPTER_SERVER_ONLY');
  if (!config.applicationId?.trim()) throw new Error('IKHOKHA_APPLICATION_ID_REQUIRED');
  if (!config.applicationSecret?.trim()) throw new Error('IKHOKHA_APPLICATION_SECRET_REQUIRED');
  const fetchImpl = config.fetchImpl || fetch;

  async function signedHeaders(path: string, body: string): Promise<Record<string, string>> {
    return {
      accept: 'application/json',
      'content-type': 'application/json',
      'IK-APPID': config.applicationId.trim(),
      'IK-SIGN': await createIkhokhaSignature(path + body, config.applicationSecret)
    };
  }

  return {
    async createPaymentLink(input: IkhokhaPaymentRequest): Promise<IkhokhaPaymentLink> {
      assertExternalId(input.externalTransactionId);
      if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 100) throw new Error('IKHOKHA_AMOUNT_INVALID');
      if (input.currency !== 'ZAR' && input.currency !== 'USD') throw new Error('IKHOKHA_CURRENCY_INVALID');
      if (!input.description || input.description.length > 120) throw new Error('IKHOKHA_DESCRIPTION_INVALID');
      const requester = safeHttps(input.requesterUrl, 'REQUESTER_URL');
      const callback = safeHttps(input.callbackUrl, 'CALLBACK_URL');
      const success = safeHttps(input.successUrl, 'SUCCESS_URL');
      const failure = safeHttps(input.failureUrl, 'FAILURE_URL');
      const cancel = safeHttps(input.cancelUrl, 'CANCEL_URL');
      const requestBody = {
        entityID: config.applicationId.trim(),
        amount: input.amountMinor,
        currency: input.currency,
        requesterUrl: requester.toString(),
        description: input.description,
        mode: config.mode,
        externalTransactionID: input.externalTransactionId,
        urls: {
          callbackUrl: callback.toString(),
          successPageUrl: success.toString(),
          failurePageUrl: failure.toString(),
          cancelUrl: cancel.toString()
        }
      };
      const body = JSON.stringify(requestBody);
      const response = await fetchImpl(API_ORIGIN + CREATE_PATH, {
        method: 'POST',
        headers: await signedHeaders(CREATE_PATH, body),
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(15000)
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok || !record(result) || result.responseCode !== '00' ||
          typeof result.paylinkID !== 'string' || !result.paylinkID ||
          typeof result.paylinkUrl !== 'string' ||
          result.externalTransactionID !== input.externalTransactionId) {
        throw new Error('IKHOKHA_PAYMENT_LINK_CREATE_FAILED');
      }
      const paylink = safeHttps(result.paylinkUrl, 'IKHOKHA_PAYLINK_URL');
      if (paylink.hostname !== 'securepay.ikhokha.red') throw new Error('IKHOKHA_PAYLINK_HOST_INVALID');
      return {
        paylinkId: result.paylinkID,
        paylinkUrl: paylink.toString(),
        externalTransactionId: input.externalTransactionId,
        responseCode: '00'
      };
    },

    async getPaymentStatus(input: { externalTransactionId: string; expectedPaylinkId: string; expectedAmountMinor: number }): Promise<IkhokhaPaymentStatus | null> {
      assertExternalId(input.externalTransactionId);
      if (!input.expectedPaylinkId || !Number.isSafeInteger(input.expectedAmountMinor) || input.expectedAmountMinor < 1) return null;
      const url = new URL(STATUS_PATH, API_ORIGIN);
      url.searchParams.set('externalReference', input.externalTransactionId);
      const pathAndQuery = url.pathname + url.search;
      const response = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: await signedHeaders(pathAndQuery, ''),
        redirect: 'error',
        signal: AbortSignal.timeout(12000)
      }).catch(() => null);
      if (!response?.ok) return null;
      const result: unknown = await response.json().catch(() => null);
      if (!record(result) || result.paylinkID !== input.expectedPaylinkId ||
          Number(result.amount) !== input.expectedAmountMinor) return null;
      const createdAt = typeof result.createdAt === 'string' && Number.isFinite(Date.parse(result.createdAt))
        ? new Date(result.createdAt).toISOString() : null;
      return {
        paylinkId: String(result.paylinkID),
        status: statusValue(result.status),
        amountMinor: Number(result.amount),
        createdAt,
        description: typeof result.description === 'string' ? result.description : null
      };
    },

    async verifyWebhook(input: {
      rawBody: string;
      callbackUrl: string;
      appIdHeader: string | null;
      signatureHeader: string | null;
      expectedExternalTransactionId: string;
      expectedPaylinkId: string;
    }): Promise<{ valid: boolean; outcome: 'SUCCESS' | 'FAILURE' | 'UNKNOWN' }> {
      if (input.rawBody.length > 16000 || input.appIdHeader !== config.applicationId.trim() ||
          !input.signatureHeader || !/^[a-f0-9]{64}$/i.test(input.signatureHeader)) {
        return { valid: false, outcome: 'UNKNOWN' };
      }
      const callback = safeHttps(input.callbackUrl, 'CALLBACK_URL');
      let body: unknown;
      try { body = JSON.parse(input.rawBody); } catch { return { valid: false, outcome: 'UNKNOWN' }; }
      if (!record(body)) return { valid: false, outcome: 'UNKNOWN' };
      const canonicalBody = JSON.stringify(body);
      const expectedSignature = await createIkhokhaSignature(callback.pathname + canonicalBody, config.applicationSecret);
      if (!equalHex(expectedSignature, input.signatureHeader)) return { valid: false, outcome: 'UNKNOWN' };
      if (body.externalTransactionID !== input.expectedExternalTransactionId ||
          body.paylinkID !== input.expectedPaylinkId || body.responseCode !== '00') {
        return { valid: false, outcome: 'UNKNOWN' };
      }
      if (body.status !== 'SUCCESS' && body.status !== 'FAILURE') return { valid: false, outcome: 'UNKNOWN' };
      return { valid: true, outcome: body.status };
    }
  };
}
