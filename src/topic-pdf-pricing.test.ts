import assert from 'node:assert/strict';
import { resolveTopicPdfPrice } from './topic-pdf-pricing';

assert.deepEqual(resolveTopicPdfPrice({ verifiedBillingCountry: 'ZA', usdCollectionEnabled: false }), {
  market: 'south_africa', amountMinor: 10000, currency: 'ZAR', display: 'R100',
});
assert.deepEqual(resolveTopicPdfPrice({ verifiedBillingCountry: 'GB', usdCollectionEnabled: true }), {
  market: 'international', amountMinor: 700, currency: 'USD', display: 'US$7',
});
assert.throws(() => resolveTopicPdfPrice({ verifiedBillingCountry: 'GB', usdCollectionEnabled: false }), /USD_CHECKOUT_UNAVAILABLE/);
assert.throws(() => resolveTopicPdfPrice({ verifiedBillingCountry: '', usdCollectionEnabled: true }), /VERIFIED_BILLING_COUNTRY_REQUIRED/);
console.log('Topic PDF market pricing tests passed.');
