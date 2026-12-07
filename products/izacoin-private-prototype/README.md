# IzaCoin private utility-ledger prototype

This is an isolated, in-memory simulator for the proposed closed-loop utility model.

## Run tests

`node --test products/izacoin-private-prototype/test/ledger.test.mjs`

## Explicit limitations

- Mock data only; all state disappears when the process exits.
- No live customer accounts, persistent database, API routes or production wiring.
- No token, blockchain, wallet, peer transfer, exchange, sale, cash redemption or payment gateway.
- Mock campaign funding is a test fixture, not evidence of real funding or a promise of value.
- Not a stored-value product and not approved for customer use.

This prototype is not a pilot or launch. A persistent implementation and any real benefit programme require a selected and genuinely funded use case, legal/accounting/privacy/security review, and explicit owner approval.
