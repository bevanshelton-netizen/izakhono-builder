-- Applied to IZAKHONO WebStart project yfawrenhudjomhnglfhq on 2026-12-31.
-- Prevents one FNB bank transaction from being attached to multiple payment intents.
-- Scope is intentionally limited to direct-to-FNB collection; legacy provider records are unaffected.
CREATE UNIQUE INDEX IF NOT EXISTS iz_payment_intents_fnb_bank_transaction_unique
  ON public.iz_payment_intents (provider_payment_id)
  WHERE provider = 'fnb_direct_transfer'
    AND provider_payment_id IS NOT NULL;
