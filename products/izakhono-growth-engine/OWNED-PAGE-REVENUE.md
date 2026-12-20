# Owned-page revenue layer

This increment extends Growth Engine from campaign/lead capture into a portfolio revenue register.

## Portfolio lanes
- IZAKHONO ONE: software subscriptions, services and marketplace commissions.
- Kora: advertising, sponsorships, subscriptions, ticketing, livestreams and merchandise.
- IZA-TV: AVOD, SVOD, TVOD, advertising, sponsorships and PPV.
- Allegro-Vibez: artist promotion and partnership campaigns.
- Publishing: ebook, audiobook, print and education licences.
- Heir Digital: marketing contracts, web projects and managed services.
- SheltonAir: cargo enquiries, freight contracts and partnerships.
- Edu-Build is represented only as a separate customer organisation, not an IZAKHONO subsidiary.

## Revenue integrity
Revenue is recorded per property and offer with a payment reference. Amounts are stored in minor currency units. Refunds reduce net revenue. Entries remain awaiting confirmation unless an authorised operator explicitly marks payment confirmed. This is an owner-attested state, not an automatic bank/payment-provider verification.

Public proof notifications are returned only for owner-confirmed sale entries with explicit public consent and a supplied message. The system must never manufacture purchase alerts, visitor counts, scarcity, testimonials or revenue.

## Next integration gates
1. Connect payment-provider settlement callbacks (iKhokha first) and reconcile references.
2. Add the owner revenue UI and per-property offer/page editor.
3. Add page-side proof widget with public consent and withdrawal controls.
4. Verify durable storage, access controls, audit retention, backup/restore and end-to-end settlement.
5. Register through IZAKHONO HOST / Runtime Fabric and verify NODE01-to-EDGE/TLS routing before any production claim.

No payment provider, live page, DNS record, public notification widget or production deployment is activated by this code increment.
