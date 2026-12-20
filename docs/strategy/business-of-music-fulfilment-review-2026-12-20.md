# THE BUSINESS OF MUSIC — iKhokha and fulfilment verification — 2026-12-20

Read-only review of the IZAKHONO WebStart database and deployed function definitions. No records, functions, permissions, payments or settings were changed.

## Backend contract found

The deployed WebStart database contains three SECURITY DEFINER functions for digital-book fulfilment:

- issue_business_of_music_download(p_ref text)
- claim_business_of_music_download(p_ref text)
- consume_business_of_music_download(p_token text)

Read-only inspection of the function definitions shows that both issue/claim paths:
- Require a nonblank payment reference of at least 20 characters.
- Match the order to an iKhokha receipt for platform business-of-music.
- Require verified=true, signature_valid=true, status=success, amount_cents=14900 and currency=ZAR on the receipt.
- Require product_code=business-of-music, amount_cents=14900, currency=ZAR, test_mode=false, order status paid and fulfilment status ready.
- Lock the matching order row, generate a 32-byte random token, store only its SHA-256 digest with a 30-minute expiry, and mark fulfilment as claimed.

The consume path:
- Accepts a sufficiently long token and matches its SHA-256 digest.
- Requires unused and unexpired token state and locks the token row.
- Marks the token used and order delivered.
- Returns the book asset whose version is SA-DIGITAL-2026-01.

This is a substantive iKhokha-specific fulfilment contract already present in the database. It is not proof that a current checkout is reachable or that an actual payment has succeeded.

## Current data evidence

An aggregate-only read of the relevant tables returned:

- Business of Music asset rows: none.
- Orders: 2 records with status=paid, fulfilment_status=ready, test_mode=true.
- iKhokha receipts for platform_slug=business-of-music: 0 records.

No customer names, emails, phone numbers, payment references or transaction identifiers were queried or returned.

## Consequence

The existing backend is not ready to deliver the book from its current production data:
1. There is no content asset for version SA-DIGITAL-2026-01, so consume cannot return a book payload.
2. The two paid orders are explicitly test-mode records, not evidence of commercial sales.
3. There are no verified iKhokha receipt rows for this platform.
4. The promotional image contains a candidate checkout URL, but independent access to that checkout was unsuccessful.

Therefore THE BUSINESS OF MUSIC is not yet verified as purchasable or automatically deliverable, and no real sales or revenue are claimed.

## Next safe actions

1. Retrieve the author's canonical latest manuscript and reconcile all editorial directions.
2. Prepare a versioned HTML/EPUB/PDF delivery asset from that approved source; do not seed placeholder or invented book content.
3. Validate the asset's version/title and download rendering in a non-production test.
4. Verify the candidate iKhokha checkout URL and confirm the merchant's exact product/amount configuration.
5. Complete an authorised iKhokha test transaction and confirm the verified receipt row, one-time token claim/consume and delivered asset.
6. Review whether issue_business_of_music_download and claim_business_of_music_download are redundant; preserve both public journey contracts until call sites are traced and a replacement is reviewed.

No live payment, merchant setting, checkout link, order, receipt, content asset, function grant or production database record was changed.
