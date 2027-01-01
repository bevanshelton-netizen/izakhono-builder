CREATE TABLE public.iz_payment_ledger_accounts (
  id text PRIMARY KEY,
  merchant_id text,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  account_type text NOT NULL CHECK (account_type IN ('platform-clearing','merchant-payable','fees','settlement')),
  status text NOT NULL CHECK (status IN ('active','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((account_type = 'merchant-payable' AND merchant_id IS NOT NULL) OR account_type <> 'merchant-payable')
);

CREATE UNIQUE INDEX iz_payment_ledger_merchant_account_unique
  ON public.iz_payment_ledger_accounts (merchant_id, currency)
  WHERE account_type = 'merchant-payable';

CREATE TABLE public.iz_payment_ledger_transactions (
  id text PRIMARY KEY,
  reference text NOT NULL UNIQUE,
  transaction_type text NOT NULL CHECK (transaction_type IN ('payment','fee','settlement','refund')),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  payment_intent_id text,
  created_at timestamptz NOT NULL
);

CREATE INDEX iz_payment_ledger_transactions_payment_intent_idx
  ON public.iz_payment_ledger_transactions (payment_intent_id)
  WHERE payment_intent_id IS NOT NULL;

CREATE TABLE public.iz_payment_ledger_lines (
  id text PRIMARY KEY,
  transaction_id text NOT NULL REFERENCES public.iz_payment_ledger_transactions(id) ON DELETE CASCADE,
  account_id text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('debit','credit')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$')
);

CREATE INDEX iz_payment_ledger_lines_transaction_idx
  ON public.iz_payment_ledger_lines (transaction_id);

ALTER TABLE public.iz_payment_ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iz_payment_ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iz_payment_ledger_lines ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.iz_payment_ledger_accounts, public.iz_payment_ledger_transactions, public.iz_payment_ledger_lines FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.iz_payment_ledger_accounts, public.iz_payment_ledger_transactions, public.iz_payment_ledger_lines TO service_role;

CREATE OR REPLACE FUNCTION public.iz_append_payment_ledger_transaction(p_transaction jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_id text;
  v_reference text;
  v_currency text;
  v_count integer;
  v_debits numeric;
  v_credits numeric;
  v_invalid integer;
BEGIN
  v_id := p_transaction->>'id';
  v_reference := p_transaction->>'reference';
  v_currency := p_transaction->>'currency';

  IF coalesce(v_id, '') = '' OR coalesce(v_reference, '') = '' OR v_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Invalid ledger transaction identity or currency' USING ERRCODE = '22023';
  END IF;

  SELECT count(*),
         coalesce(sum((line->>'amountMinor')::numeric) FILTER (WHERE line->>'direction' = 'debit'), 0),
         coalesce(sum((line->>'amountMinor')::numeric) FILTER (WHERE line->>'direction' = 'credit'), 0),
         count(*) FILTER (WHERE (line->>'direction') NOT IN ('debit','credit')
           OR (line->>'amountMinor') !~ '^[1-9][0-9]*$'
           OR line->>'currency' <> v_currency
           OR coalesce(line->>'accountId','') = '')
    INTO v_count, v_debits, v_credits, v_invalid
  FROM jsonb_array_elements(coalesce(p_transaction->'lines','[]'::jsonb)) AS line;

  IF v_count < 2 OR v_invalid > 0 OR v_debits <> v_credits THEN
    RAISE EXCEPTION 'Ledger transaction lines are invalid or unbalanced' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.iz_payment_ledger_transactions
    (id, reference, transaction_type, currency, payment_intent_id, created_at)
  VALUES
    (v_id, v_reference, p_transaction->>'type', v_currency,
     nullif(p_transaction->>'paymentIntentId',''),
     coalesce((p_transaction->>'createdAt')::timestamptz, now()));

  INSERT INTO public.iz_payment_ledger_lines
    (id, transaction_id, account_id, direction, amount_minor, currency)
  SELECT v_id || ':' || ordinality::text, v_id,
         line->>'accountId', line->>'direction',
         (line->>'amountMinor')::bigint, line->>'currency'
  FROM jsonb_array_elements(p_transaction->'lines') WITH ORDINALITY AS entry(line, ordinality);
END;
$$;

REVOKE ALL ON FUNCTION public.iz_append_payment_ledger_transaction(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.iz_append_payment_ledger_transaction(jsonb) TO service_role;
