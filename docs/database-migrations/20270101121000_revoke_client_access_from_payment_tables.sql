-- Payment, fulfillment, reconciliation and settlement records are server-only.
-- RLS is enabled with no client policies; revoke Data API table privileges as
-- defense in depth while preserving server-side service_role access.
REVOKE ALL PRIVILEGES ON TABLE
  public.iz_payment_intents,
  public.iz_payment_events,
  public.iz_fulfillment_jobs,
  public.iz_reconciliation_records,
  public.iz_settlement_batches
FROM anon, authenticated;
