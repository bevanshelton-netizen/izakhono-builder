-- Retire legacy routing rules. iKhokha is the only enabled external payment provider.
-- Historical Paystack/PayFast records and adapters remain for audit/reconciliation only.
UPDATE routing_rules
SET enabled = 0
WHERE provider IN ('paystack', 'payfast');
