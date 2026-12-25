import { createHash, randomUUID } from 'node:crypto';

const METER = /^[a-z][a-z0-9_.-]{1,79}$/;
const UNIT = /^[a-z][a-z0-9_-]{0,31}$/;

export function createUsageEvent(input = {}) {
  const organizationId = String(input.organization_id || '').trim();
  const projectId = String(input.project_id || '').trim();
  const meter = String(input.meter || '').trim().toLowerCase();
  const unit = String(input.unit || '').trim().toLowerCase();
  const sourceEventId = String(input.source_event_id || '').trim();
  const quantity = Number(input.quantity);
  const occurredAt = new Date(input.occurred_at || '');

  const errors = [];
  if (!organizationId || organizationId.length > 128) errors.push('organization_id is required');
  if (!projectId || projectId.length > 128) errors.push('project_id is required');
  if (!METER.test(meter)) errors.push('meter is invalid');
  if (!UNIT.test(unit)) errors.push('unit is invalid');
  if (!sourceEventId || sourceEventId.length > 200) errors.push('source_event_id is required');
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 1e15) errors.push('quantity must be finite and non-negative');
  if (!Number.isFinite(occurredAt.getTime())) errors.push('occurred_at must be a valid timestamp');

  if (errors.length) {
    const error = new Error('INVALID_USAGE_EVENT');
    error.code = 'INVALID_USAGE_EVENT';
    error.details = errors;
    throw error;
  }

  const canonical = {
    organization_id: organizationId,
    project_id: projectId,
    resource_id: input.resource_id ? String(input.resource_id) : null,
    meter,
    quantity,
    unit,
    source_event_id: sourceEventId,
    occurred_at: occurredAt.toISOString(),
    dimensions: input.dimensions && typeof input.dimensions === 'object' && !Array.isArray(input.dimensions) ? input.dimensions : {}
  };
  const digest = createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
  return Object.freeze({
    id: `usage_${randomUUID().replaceAll('-', '')}`,
    ...canonical,
    event_hash: digest,
    immutable: true,
    billing_status: 'unrated'
  });
}

export function priceUsageEvent(event, priceBook) {
  if (!event?.immutable || !event.event_hash) throw new Error('VERIFIED_USAGE_EVENT_REQUIRED');
  if (!priceBook || priceBook.status !== 'approved' || !priceBook.version || !priceBook.currency) throw new Error('APPROVED_PRICE_BOOK_REQUIRED');
  const item = priceBook.items?.find(row => row.meter === event.meter && row.unit === event.unit);
  if (!item) throw new Error('PRICE_ITEM_NOT_FOUND');
  const unitPrice = Number(item.unit_price_minor);
  if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('INVALID_PRICE_ITEM');
  return Object.freeze({
    usage_event_id: event.id,
    price_book_version: priceBook.version,
    currency: String(priceBook.currency).toUpperCase(),
    quantity: event.quantity,
    unit: event.unit,
    unit_price_minor: unitPrice,
    amount_minor: Number((event.quantity * unitPrice).toFixed(8)),
    invoice_ready: false,
    payment_requested: false
  });
}
