# I-Pay international card acceptance — iKhokha only

## Decision

I-Pay uses **iKhokha as its sole external payment provider** for both African and international customers. Stripe, PayFast and Paystack are not active providers and must not be introduced as fallback routes.

## What “international payments” means in the current integration

iKhokha's online payment offering supports eligible international debit and credit cards. The current I-Pay payment-link integration creates a ZAR-denominated iKhokha payment link and the authoritative payment-status reconciliation contract accepts ZAR only.

Accordingly:
- A customer outside South Africa may be able to pay a South African I-Pay merchant using an eligible international card, subject to iKhokha's merchant settings, card-scheme rules, issuer approval and risk controls.
- The amount charged through the current I-Pay integration is **ZAR**. A card issuer may show its own conversion and foreign-transaction charges to the cardholder.
- Merchant settlement is handled by iKhokha under the merchant's approved agreement. I-Pay must not promise foreign-currency settlement; the current operational assumption is ZAR payout and must be confirmed against the merchant's signed iKhokha terms.
- Foreign-currency-denominated checkout and non-ZAR settlement are **not implemented or verified** by this integration.
- International card acceptance is not proof that every country, card type, currency, or merchant category is eligible.

## Current technical boundaries

The current routing contract is deliberately limited to a South African merchant route (country=ZA) and ZAR (currency=ZAR). Do not loosen the country or currency guard based on the cardholder's location. The merchant's acquiring country and the cardholder's issuing country are different concepts.

The payment-link function must continue to:
1. authenticate the merchant API key and bind the transaction to that merchant;
2. require a ready iKhokha provider connection and the live activation gate;
3. create a ZAR-denominated payment link using the exact amount in cents;
4. accept signed callbacks only as notifications;
5. query iKhokha's authoritative status before changing the payment state;
6. require exact paylink, external-reference, amount and currency matches;
7. keep refunds, disputes, settlement statements and reconciliation tied to the same iKhokha merchant connection.

## International acceptance verification before launch

Obtain written confirmation from iKhokha for the specific merchant account covering:
- international Visa/Mastercard acceptance and any country restrictions;
- merchant category and cross-border card-not-present eligibility;
- supported transaction currency and cardholder currency-conversion behavior;
- chargeback, 3-D Secure/SCA, fraud and refund handling for international cards;
- fees, VAT, reserves, payout timing and settlement currency;
- whether the production payment-link endpoint and webhook/status APIs support the intended international-card flow.

Then run controlled provider-approved test transactions with an international-issued card, verify the authoritative status and exact ZAR amount, reconcile the provider settlement statement and fees, and test refund/dispute handling. Do not use live customer funds for development tests.

## Release status

**International-card capability: provider-level support indicated; I-Pay end-to-end international-card acceptance not yet verified.**

**Live payments remain disabled** until the iKhokha merchant approval, credentials, provider connection, written capability confirmation, security controls, settlement reconciliation and controlled end-to-end acceptance are complete.

## Official references

- iKhokha developer documentation: https://developer.ikhokha.com/overview
- iKhokha online payments and merchant terms: https://www.ikhokha.com/
- iKhokha pricing: https://www.ikhokha.com/pricing
