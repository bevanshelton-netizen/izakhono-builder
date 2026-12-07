-- Align operational launch-blocker tasks with the approved iKhokha-only provider policy.
-- Idempotent: the legacy Stripe task codes are renamed only if they still exist.
-- The live I-CONNECT project was aligned on 2026-12-07; replaying this migration is a no-op.

UPDATE public.pay_launch_blocker_actions
SET
  check_code = 'IKHOKHA_PROVIDER_GATE',
  owner_role = 'Payment Operations / iKhokha Account Owner',
  status = 'open',
  required_evidence = '{
    "credentials_verified": true,
    "provider_account_reference_verified": true,
    "checkout_capability_verified": true,
    "activation_review_completed": true
  }'::jsonb,
  updated_at = now()
WHERE check_code = 'STRIPE_LIVE_PROVIDER_GATE';

UPDATE public.pay_launch_blocker_actions
SET
  check_code = 'IKHOKHA_WEBHOOK_SECRET',
  owner_role = 'Engineering / Security',
  status = 'open',
  required_evidence = '{
    "webhook_secret_configured": true,
    "signature_verification_tested": true,
    "replay_rejection_tested": true,
    "mismatch_rejection_tested": true
  }'::jsonb,
  updated_at = now()
WHERE check_code = 'STRIPE_WEBHOOK_SECRET';
