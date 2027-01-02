import type { FulfillmentJob, FulfillmentStore } from './payment-fulfillment.js';
import type { LedgerTransaction, MerchantAccount, PaymentLedgerStore } from './payment-ledger.js';
import type { ReconciliationRecord, ReconciliationStore } from './payment-reconciliation.js';
import type { SettlementBatch, SettlementStore } from './payment-settlement.js';

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface SupabasePaymentDurableStoreConfig {
  url: string;
  serviceRoleKey: string;
  fetcher?: Fetcher;
}

abstract class SupabaseRestStore {
  protected readonly fetcher: Fetcher;
  protected readonly restUrl: string;

  constructor(protected readonly config: SupabasePaymentDurableStoreConfig, table: string) {
    if (!config.url.trim()) throw new Error('Supabase URL is required');
    if (!config.serviceRoleKey.trim()) throw new Error('Supabase service-role key is required');
    this.restUrl = `${config.url.replace(/\/$/, '')}/rest/v1/${table}`;
    this.fetcher = config.fetcher ?? fetch;
  }

  protected headers(extra?: HeadersInit): Headers {
    const headers = new Headers(extra);
    headers.set('apikey', this.config.serviceRoleKey);
    headers.set('Authorization', `Bearer ${this.config.serviceRoleKey}`);
    headers.set('Content-Type', 'application/json');
    headers.set('Accept', 'application/json');
    return headers;
  }

  protected async request(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
    const response = await this.fetcher(input, { ...init, headers: this.headers(init.headers) });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Supabase durable store request failed: HTTP ${response.status}${detail ? ` ${detail}` : ''}`);
    }
    return response;
  }
}

export class SupabaseFulfillmentStore extends SupabaseRestStore implements FulfillmentStore {
  constructor(config: SupabasePaymentDurableStoreConfig) { super(config, 'iz_fulfillment_jobs'); }

  async create(job: FulfillmentJob): Promise<FulfillmentJob> {
    const response = await this.fetcher(this.restUrl, {
      method: 'POST', headers: this.headers({ Prefer: 'return=representation' }),
      body: JSON.stringify(toFulfillmentRow(job)),
    });
    if (response.status === 409) {
      const existing = await this.getByPaymentIntent(job.paymentIntentId);
      if (existing) return existing;
    }
    if (!response.ok) throw new Error(`Supabase fulfillment insert failed: HTTP ${response.status}`);
    const rows = await response.json() as FulfillmentRow[];
    if (!rows[0]) throw new Error('Supabase fulfillment insert returned no row');
    return fromFulfillmentRow(rows[0]);
  }

  async getByPaymentIntent(paymentIntentId: string): Promise<FulfillmentJob | undefined> {
    const url = `${this.restUrl}?payment_intent_id=eq.${encodeURIComponent(paymentIntentId)}&select=*&limit=1`;
    const response = await this.request(url, { method: 'GET' });
    const rows = await response.json() as FulfillmentRow[];
    return rows[0] ? fromFulfillmentRow(rows[0]) : undefined;
  }

  async claim(id: string): Promise<FulfillmentJob | undefined> {
    const response = await this.request(`${this.restUrl}?id=eq.${encodeURIComponent(id)}&status=in.(queued,failed)`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'running', updated_at: new Date().toISOString() }),
    });
    const rows = await response.json() as FulfillmentRow[];
    if (!rows[0]) return undefined;
    // The status transition is the atomic claim. Only its winner increments attempts.
    const incremented = await this.request(`${this.restUrl}?id=eq.${encodeURIComponent(id)}&status=eq.running`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ attempts: rows[0].attempts + 1, updated_at: new Date().toISOString() }),
    });
    const latest = await incremented.json() as FulfillmentRow[];
    if (!latest[0]) throw new Error(`Claimed fulfillment job disappeared: ${id}`);
    return fromFulfillmentRow(latest[0]);
  }

  async update(id: string, patch: Partial<FulfillmentJob>): Promise<FulfillmentJob> {
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.paymentIntentId !== undefined) payload.payment_intent_id = patch.paymentIntentId;
    if (patch.merchantId !== undefined) payload.merchant_id = patch.merchantId;
    if (patch.serviceId !== undefined) payload.service_id = patch.serviceId;
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.attempts !== undefined) payload.attempts = patch.attempts;
    if (patch.lastError !== undefined) payload.last_error = patch.lastError ?? null;
    if (patch.createdAt !== undefined) payload.created_at = patch.createdAt;
    const response = await this.request(`${this.restUrl}?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(payload),
    });
    const rows = await response.json() as FulfillmentRow[];
    if (!rows[0]) throw new Error(`Unknown fulfillment job: ${id}`);
    return fromFulfillmentRow(rows[0]);
  }
}

export class SupabaseSettlementStore extends SupabaseRestStore implements SettlementStore {
  constructor(config: SupabasePaymentDurableStoreConfig) { super(config, 'iz_settlement_batches'); }

  async save(batch: SettlementBatch): Promise<void> {
    const response = await this.fetcher(this.restUrl, {
      method: 'POST', headers: this.headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify(toSettlementRow(batch)),
    });
    if (!response.ok) throw new Error(`Supabase settlement insert failed: HTTP ${response.status}`);
  }

  async get(id: string): Promise<SettlementBatch | undefined> {
    const response = await this.request(`${this.restUrl}?id=eq.${encodeURIComponent(id)}&select=*&limit=1`, { method: 'GET' });
    const rows = await response.json() as SettlementRow[];
    return rows[0] ? fromSettlementRow(rows[0]) : undefined;
  }

  async listPending(merchantId: string, currency: string): Promise<readonly SettlementBatch[]> {
    const url = `${this.restUrl}?merchant_id=eq.${encodeURIComponent(merchantId)}&currency=eq.${encodeURIComponent(currency)}&status=eq.pending&select=*`;
    const response = await this.request(url, { method: 'GET' });
    return (await response.json() as SettlementRow[]).map(fromSettlementRow);
  }

  async update(id: string, patch: Partial<SettlementBatch>): Promise<SettlementBatch> {
    const payload: Record<string, unknown> = {};
    if (patch.merchantId !== undefined) payload.merchant_id = patch.merchantId;
    if (patch.currency !== undefined) payload.currency = patch.currency;
    if (patch.amountMinor !== undefined) payload.amount_minor = patch.amountMinor;
    if (patch.transactionReferences !== undefined) payload.transaction_references = patch.transactionReferences;
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.createdAt !== undefined) payload.created_at = patch.createdAt;
    if (patch.settledAt !== undefined) payload.settled_at = patch.settledAt ?? null;
    const response = await this.request(`${this.restUrl}?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(payload),
    });
    const rows = await response.json() as SettlementRow[];
    if (!rows[0]) throw new Error(`Unknown settlement batch: ${id}`);
    return fromSettlementRow(rows[0]);
  }
}


/** Durable append-only double-entry ledger backed by the service-role-only ledger tables. */
export class SupabasePaymentLedgerStore extends SupabaseRestStore implements PaymentLedgerStore {
  private readonly accountsUrl: string;
  private readonly linesUrl: string;
  private readonly rpcUrl: string;

  constructor(config: SupabasePaymentDurableStoreConfig) {
    super(config, 'iz_payment_ledger_transactions');
    const base = config.url.replace(/\/$/, '');
    this.accountsUrl = `${base}/rest/v1/iz_payment_ledger_accounts`;
    this.linesUrl = `${base}/rest/v1/iz_payment_ledger_lines`;
    this.rpcUrl = `${base}/rest/v1/rpc/iz_append_payment_ledger_transaction`;
  }

  async createMerchantAccount(account: MerchantAccount): Promise<void> {
    const payload = {
      id: account.id, merchant_id: account.merchantId, currency: account.currency,
      account_type: 'merchant-payable', status: account.status, created_at: account.createdAt,
    };
    try {
      await this.request(this.accountsUrl, {
        method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(payload),
      });
    } catch (error) {
      const existing = await this.getMerchantAccount(account.merchantId, account.currency);
      if (!existing || existing.id !== account.id) throw error;
    }
  }

  async getMerchantAccount(merchantId: string, currency: string): Promise<MerchantAccount | undefined> {
    const url = `${this.accountsUrl}?merchant_id=eq.${encodeURIComponent(merchantId)}&currency=eq.${encodeURIComponent(currency)}&account_type=eq.merchant-payable&select=*&limit=1`;
    const rows = await (await this.request(url, { method: 'GET' })).json() as LedgerAccountRow[];
    return rows[0] ? {
      id: rows[0].id, merchantId: rows[0].merchant_id ?? '',
      currency: rows[0].currency, status: rows[0].status, createdAt: rows[0].created_at,
    } : undefined;
  }

  async hasTransaction(reference: string): Promise<boolean> {
    return Boolean(await this.getTransactionByReference(reference));
  }

  async appendTransaction(transaction: LedgerTransaction): Promise<void> {
    try {
      await this.request(this.rpcUrl, {
        method: 'POST',
        body: JSON.stringify({ p_transaction: {
          id: transaction.id, reference: transaction.reference, type: transaction.type,
          currency: transaction.currency, paymentIntentId: transaction.paymentIntentId ?? null,
          createdAt: transaction.createdAt,
          lines: transaction.lines.map((line) => ({
            accountId: line.accountId, direction: line.direction,
            amountMinor: line.amountMinor, currency: line.currency,
          })),
        } }),
      });
    } catch (error) {
      const existing = await this.getTransactionByReference(transaction.reference);
      if (!existing || !sameLedgerTransaction(existing, transaction)) throw error;
    }
  }

  async listTransactions(): Promise<readonly LedgerTransaction[]> {
    const [transactionsResponse, linesResponse] = await Promise.all([
      this.request(`${this.restUrl}?select=*&order=created_at.asc`, { method: 'GET' }),
      this.request(`${this.linesUrl}?select=*&order=id.asc`, { method: 'GET' }),
    ]);
    const transactions = await transactionsResponse.json() as LedgerTransactionRow[];
    const lines = await linesResponse.json() as LedgerLineRow[];
    const grouped = new Map<string, LedgerLineRow[]>();
    for (const line of lines) {
      const bucket = grouped.get(line.transaction_id) ?? [];
      bucket.push(line);
      grouped.set(line.transaction_id, bucket);
    }
    return transactions.map((row) => ({
      id: row.id, reference: row.reference, type: row.transaction_type,
      currency: row.currency, paymentIntentId: row.payment_intent_id ?? undefined,
      createdAt: row.created_at,
      lines: (grouped.get(row.id) ?? []).map((line) => ({
        accountId: line.account_id, direction: line.direction,
        amountMinor: Number(line.amount_minor), currency: line.currency,
      })),
    }));
  }

  private async getTransactionByReference(reference: string): Promise<LedgerTransaction | undefined> {
    const url = `${this.restUrl}?reference=eq.${encodeURIComponent(reference)}&select=*&limit=1`;
    const rows = await (await this.request(url, { method: 'GET' })).json() as LedgerTransactionRow[];
    if (!rows[0]) return undefined;
    const lineUrl = `${this.linesUrl}?transaction_id=eq.${encodeURIComponent(rows[0].id)}&select=*&order=id.asc`;
    const lines = await (await this.request(lineUrl, { method: 'GET' })).json() as LedgerLineRow[];
    return {
      id: rows[0].id, reference: rows[0].reference, type: rows[0].transaction_type,
      currency: rows[0].currency, paymentIntentId: rows[0].payment_intent_id ?? undefined,
      createdAt: rows[0].created_at,
      lines: lines.map((line) => ({
        accountId: line.account_id, direction: line.direction,
        amountMinor: Number(line.amount_minor), currency: line.currency,
      })),
    };
  }
}

type LedgerAccountRow = { id: string; merchant_id: string | null; currency: string; status: MerchantAccount['status']; created_at: string };
type LedgerTransactionRow = { id: string; reference: string; transaction_type: LedgerTransaction['type']; currency: string; payment_intent_id: string | null; created_at: string };
type LedgerLineRow = { id: string; transaction_id: string; account_id: string; direction: 'debit' | 'credit'; amount_minor: number | string; currency: string };

function sameLedgerTransaction(a: LedgerTransaction, b: LedgerTransaction): boolean {
  if (a.reference !== b.reference || a.type !== b.type || a.currency !== b.currency ||
      a.paymentIntentId !== b.paymentIntentId || a.lines.length !== b.lines.length) return false;
  const key = (line: LedgerTransaction['lines'][number]) =>
    [line.accountId, line.direction, line.amountMinor, line.currency].join('|');
  return [...a.lines].map(key).sort().join('~') === [...b.lines].map(key).sort().join('~');
}

export class SupabaseReconciliationStore extends SupabaseRestStore implements ReconciliationStore {
  constructor(config: SupabasePaymentDurableStoreConfig) { super(config, 'iz_reconciliation_records'); }

  async save(record: ReconciliationRecord): Promise<void> {
    const response = await this.fetcher(this.restUrl, {
      method: 'POST', headers: this.headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify(toReconciliationRow(record)),
    });
    if (response.status === 409) return;
    if (!response.ok) throw new Error(`Supabase reconciliation insert failed: HTTP ${response.status}`);
  }

  async getByExternalTransactionId(externalTransactionId: string): Promise<ReconciliationRecord | undefined> {
    const url = `${this.restUrl}?external_transaction_id=eq.${encodeURIComponent(externalTransactionId)}&select=*&limit=1`;
    const response = await this.request(url, { method: 'GET' });
    const rows = await response.json() as ReconciliationRow[];
    return rows[0] ? fromReconciliationRow(rows[0]) : undefined;
  }
}

type FulfillmentRow = { id: string; payment_intent_id: string; merchant_id: string; service_id: string; status: FulfillmentJob['status']; attempts: number; last_error?: string | null; created_at: string; updated_at: string };
type SettlementRow = { id: string; merchant_id: string; currency: string; amount_minor: number; transaction_references: string[]; status: SettlementBatch['status']; created_at: string; settled_at?: string | null };
type ReconciliationRow = { id: string; provider: string; external_transaction_id: string; expected_amount_minor: number; observed_amount_minor: number; currency: string; matched: boolean; reason?: string | null; created_at: string };

function toFulfillmentRow(job: FulfillmentJob): FulfillmentRow {
  return { id: job.id, payment_intent_id: job.paymentIntentId, merchant_id: job.merchantId, service_id: job.serviceId, status: job.status, attempts: job.attempts, last_error: job.lastError ?? null, created_at: job.createdAt, updated_at: job.updatedAt };
}
function fromFulfillmentRow(row: FulfillmentRow): FulfillmentJob {
  return { id: row.id, paymentIntentId: row.payment_intent_id, merchantId: row.merchant_id, serviceId: row.service_id, status: row.status, attempts: row.attempts, lastError: row.last_error ?? undefined, createdAt: row.created_at, updatedAt: row.updated_at };
}
function toSettlementRow(batch: SettlementBatch): SettlementRow {
  return { id: batch.id, merchant_id: batch.merchantId, currency: batch.currency, amount_minor: batch.amountMinor, transaction_references: [...batch.transactionReferences], status: batch.status, created_at: batch.createdAt, settled_at: batch.settledAt ?? null };
}
function fromSettlementRow(row: SettlementRow): SettlementBatch {
  return { id: row.id, merchantId: row.merchant_id, currency: row.currency, amountMinor: row.amount_minor, transactionReferences: [...row.transaction_references], status: row.status, createdAt: row.created_at, settledAt: row.settled_at ?? undefined };
}
function toReconciliationRow(record: ReconciliationRecord): ReconciliationRow {
  return { id: record.id, provider: record.provider, external_transaction_id: record.externalTransactionId, expected_amount_minor: record.expectedAmountMinor, observed_amount_minor: record.observedAmountMinor, currency: record.currency, matched: record.matched, reason: record.reason ?? null, created_at: record.createdAt };
}
function fromReconciliationRow(row: ReconciliationRow): ReconciliationRecord {
  return { id: row.id, provider: row.provider, externalTransactionId: row.external_transaction_id, expectedAmountMinor: row.expected_amount_minor, observedAmountMinor: row.observed_amount_minor, currency: row.currency, matched: row.matched, reason: row.reason ?? undefined, createdAt: row.created_at };
}
