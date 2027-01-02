CREATE OR REPLACE VIEW public.iz_payment_ledger_merchant_activity
WITH (security_invoker = true)
AS
SELECT
  account.merchant_id,
  transaction.currency,
  transaction.transaction_type,
  line.direction,
  sum(line.amount_minor)::numeric AS total_amount_minor,
  count(DISTINCT transaction.id)::bigint AS transaction_count,
  min(transaction.created_at) AS first_recorded_at,
  max(transaction.created_at) AS last_recorded_at
FROM public.iz_payment_ledger_accounts AS account
JOIN public.iz_payment_ledger_lines AS line
  ON line.account_id = account.id
JOIN public.iz_payment_ledger_transactions AS transaction
  ON transaction.id = line.transaction_id
WHERE account.account_type = 'merchant-payable'
  AND account.merchant_id IS NOT NULL
GROUP BY account.merchant_id, transaction.currency, transaction.transaction_type, line.direction;

REVOKE ALL PRIVILEGES ON TABLE public.iz_payment_ledger_merchant_activity FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.iz_payment_ledger_merchant_activity TO service_role;