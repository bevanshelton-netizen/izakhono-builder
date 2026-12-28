-- Forward-only production ACL correction for the customer-facing paid website claim RPC.
-- This migration intentionally does not recreate or alter historical Provisioner objects.
-- It can be applied after the currently recorded production migration history.

REVOKE ALL ON FUNCTION public.claim_paid_website_order(text,text,text,text,text,text)
  FROM PUBLIC, anon, service_role;

GRANT EXECUTE ON FUNCTION public.claim_paid_website_order(text,text,text,text,text,text)
  TO authenticated;
