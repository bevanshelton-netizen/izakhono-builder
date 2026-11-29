export type TopicPdfCurrency = 'ZAR' | 'USD';

export interface TopicPdfPrice {
  market: 'south_africa' | 'international';
  amountMinor: 10000 | 700;
  currency: TopicPdfCurrency;
}

/**
 * Resolve the fixed list price from a billing country already verified by a
 * trusted checkout/profile process. This function does not verify an address.
 * USD checkout remains closed unless the configured IZAKHONO PAY route has
 * been independently confirmed to collect and verify USD.
 */
export function resolveTopicPdfPrice(input: {
  verifiedBillingCountry: string;
  usdCollectionEnabled: boolean;
}): TopicPdfPrice {
  const country = String(input.verifiedBillingCountry || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new Error('VERIFIED_BILLING_COUNTRY_REQUIRED');
  if (country === 'ZA') return { market: 'south_africa', amountMinor: 10000, currency: 'ZAR' };
  if (!input.usdCollectionEnabled) throw new Error('USD_CHECKOUT_UNAVAILABLE');
  return { market: 'international', amountMinor: 700, currency: 'USD' };
}
