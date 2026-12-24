# Follow-on checkpoint — THE BUSINESS OF MUSIC source-of-truth review — 24 Dec 2026

## Manuscript source
- Library search located the working manuscript: `THE_BUSINESS_OF_MUSIC_Bevan_Shelton_EARLIER_36_PAGE_DRAFT.docx`, Library file `libfile_f4bc4205b4988191bd9b7f3ba45ff2a4`, 36 pages, 30 numbered chapters, currently internally titled `ALLEGRO-VIBEZ | THE MUSICIAN'S BUSINESS MANUAL`.
- Read the full 36-page file. It is substantive source material for THE BUSINESS OF MUSIC, but it is plainly an early/short draft, not a final expanded publication edition. Preserve it as the existing source manuscript: correct title/front matter and retain useful content; continue developing the agreed full book from it. Do not create a separate replacement manual or discard the existing source.
- Existing content includes artist business foundations, catalogue ownership, copyright, splits, metadata, distribution, royalties, artist 90/10 proposition, marketing, live performance, producer/label relationships, budgeting, contracts, international readiness, AI, 30-day action plan, worksheets and glossary.
- The draft's 90/10 wording is specific to ALLEGRO-VIBEZ transactions covered by that offer. Keep it distinct from Kora contractual policy; do not conflate platform terms.
- The database currently has 0 `business_of_music_assets`, 2 paid/ready test-mode orders, 0 iKhokha receipts for this product and 0 valid unused download tokens. The download token function has no live book asset to return. Therefore the R149 production fulfilment path is not verified.
- Next: continue manuscript expansion and editorial fact-checking; then prepare a publication-ready digital file, verify it against the author-approved edition and load it through the supported asset/fulfilment workflow. No asset was inserted and no live customer sale was claimed.

## Supabase security evidence carried forward
- 20 private-schema tables have RLS disabled but no schema USAGE or direct table grants for `anon` or `authenticated`; this is not currently evidence of direct client exposure.
- Security advisor reports 9 anon-executable and 57 authenticated-executable SECURITY DEFINER functions in `public`. Reviewed representative public endpoints for payment receipt gating, one-time tokens, authenticated email matching, owner-token validation and scoped owner control. Individual review remains required; no blanket revoke was applied.
- Leaked-password protection remains a security warning; no auth config write was available in this cycle.
