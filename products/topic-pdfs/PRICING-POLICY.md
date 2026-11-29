# Topic PDF Pricing Policy

**Owner decision:** South African customers pay **R100 per approved PDF**. Customers outside South Africa pay **US$7 per approved PDF**.

## Price selection
- Determine the storefront market from the customer's verified billing country, not a browser locale, IP address alone, or a customer-editable display preference.
- If the verified billing country is South Africa (ZA), set the product price to exactly **ZAR 100.00**.
- If the verified billing country is outside South Africa, set the product price to exactly **USD 7.00**.
- Display the applicable amount and currency clearly on the product page and again before the customer confirms checkout.
- Store the selected market, currency, amount in minor units, publication/version, and customer/order identity on the immutable order. The amount must not change after payment-intent creation.
- Never silently convert R100 to USD 7 or USD 7 to rand. They are the owner's two market-specific price points, not an exchange-rate conversion.
- Do not use a customer's IP address as the sole basis for price selection. If billing country is unknown or conflicts with the selected market, request confirmation and fail closed until the market is resolved.
- Refund the exact captured currency and amount, subject to applicable law and the payment provider's verified refund process.

## Payment-provider constraint
The checkout must confirm that the configured IZAKHONO PAY route and its selected provider support the exact currency for the order. South African orders use the approved iKhokha route in ZAR. International orders must be collected in USD only where the configured provider explicitly supports USD settlement/collection and the server can verify the exact USD amount. If USD is not supported, do not silently charge an estimated ZAR equivalent or present the purchase as a USD checkout; hold international checkout until an approved, disclosed currency route is configured.

## Catalogue and communications
- The programme's international list price is US$7 per guide.
- The South African list price is R100 per guide.
- Marketing, product pages, receipts, order records, payment intents and refund records must use the applicable market price consistently.
- Taxes, payment fees and any mandatory disclosures must be handled separately and must not be hidden in a misleading price presentation.

## Release control
This policy does not publish a draft guide or activate live payments. The publication must still pass the programme's research, factual, specialist (where applicable), editorial, rights, PDF QA and legal release gates. Checkout must be tested with mocked payments before any controlled real-money launch.


## Checkout activation requirements

The customer checkout API is implemented behind a disabled-by-default feature flag. It remains unavailable unless `TOPIC_PDF_CHECKOUT_ENABLED=true` is deliberately configured. It additionally requires a trusted HTTPS billing-country verification adapter (`TOPIC_PDF_BILLING_COUNTRY_VERIFY_URL` and server-only `TOPIC_PDF_BILLING_COUNTRY_VERIFY_KEY`) which returns `{ ok: true, verified: true, country_code: "ZA", verification_id: "..." }` for the authenticated customer and submitted billing country. A customer-provided country value alone is never accepted as verified. The verifier adapter is not yet configured or independently validated.

South African payment intents are sent to IZAKHONO PAY with `provider: "smart"`; the checkout API requires the returned route to be `ikhokha` and independently retrieves the canonical intent from IZAKHONO PAY before granting an entitlement. Browser redirects are not proof of payment. USD checkout is deliberately unavailable because the known gateway contract currently accepts ZAR only. Required server-only configuration: `IZAKHONO_PAY_URL`, `IZAKHONO_PAY_API_KEY`, `IZAKHONO_PAY_APP_SLUG`, and HTTPS `TOPIC_PDF_PUBLIC_BASE_URL`. Do not set the feature flag or provision credentials until the billing-country adapter and the complete flow have been independently tested.
