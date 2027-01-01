REVOKE ALL PRIVILEGES ON TABLE
  public.iz_payment_ledger_accounts,
  public.iz_payment_ledger_transactions,
  public.iz_payment_ledger_lines
FROM service_role;

GRANT SELECT, INSERT, UPDATE ON TABLE public.iz_payment_ledger_accounts TO service_role;
GRANT SELECT, INSERT ON TABLE
  public.iz_payment_ledger_transactions,
  public.iz_payment_ledger_lines
TO service_role;
