# IZAKHONO PAY™ — Launch Readiness

**Status:** Controlled iKhokha pilot implementation  
**Live money movement:** OFF  
**Launch gate:** NO-GO until required external evidence is verified.

## Verified implementation

- Merchant payment orchestration and provider-adapter architecture
- Idempotent transaction creation and transaction-state controls
- iKhokha payment-link adapter deployed
- iKhokha signed webhook endpoint deployed
- iKhokha readiness preflight aligned to the production activation gate
- Merchant API-key authentication and merchant scoping
- Merchant vault hardened with merchant API-key authentication, customer scoping and consent-reference checks
- Refund-request, dispute and settlement records
- Reconciliation records and operational exception foundations
- Benefits/rewards evaluation foundation
- Controlled iKhokha-labeled database lifecycle acceptance suite: 6/6 passed; no provider call and no money movement

## Current blockers

1. **iKhokha credentials:** application ID and secret are not yet confirmed as configured in Supabase.
2. **Provider connection:** a verified external iKhokha account reference and ready checkout capability are not yet recorded.
3. **Regulatory/acquiring approval:** required regulated/acquiring/settlement arrangements are not yet independently verified in the launch evidence registry.
4. **External provider E2E:** no provider-generated payment and signed callback test has been verified.
5. **Public website domain:** Vercel reports the custom domain's external DNS configuration as misconfigured; the domain's SSL certificate is not yet available for alias activation.

The current database launch gate reports NO-GO, 8 blockers, 2 conditionals and 4 missing/invalid required evidence items. Live money movement remains disabled.

## Activation sequence

1. Configure iKhokha credentials in Supabase Edge Function secrets.
2. Verify the iKhokha account reference and create a pending provider connection.
3. Confirm iKhokha's sandbox/test environment and run signed provider callback tests.
4. Verify acquiring/regulatory evidence and operational controls.
5. Complete a controlled production end-to-end transaction after the required approvals.
6. Reconcile provider transaction, fee, refund and settlement records.
7. Re-evaluate the database launch gate.
8. Enable live provider processing only if the gate returns GO and all activation controls agree.

## Non-negotiable controls

- Never bypass the launch gate.
- Never expose service-role or provider secrets.
- Never represent an internal acceptance test as real-money processing.
- Never activate an unverified provider connection.
- Never mark missing evidence as verified.
- Never enable live transactions while the gate is NO-GO.
