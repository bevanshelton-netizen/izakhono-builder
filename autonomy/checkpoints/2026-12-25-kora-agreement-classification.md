# Kora Agreement Classification — 25 December 2026

## New source-level finding
The Kora 70/30 FAQ statement is specifically scoped to "eligible content under the Film Submission Agreement". The deployed repository's standard Creator Agreement is a different document:
- `kora-network/app/legal/creator-agreement/page.tsx` says creators retain ownership and that eligible creators may earn from revenue sources shown in Creator Studio or a separate commercial schedule. It does not hard-code 70/30 or 90/10.
- `kora-network/app/legal/creator-agreement/accept/page.tsx` records acceptance of the versioned Creator Agreement.
- `kora-network/lib/legal.ts` currently versions the Creator Agreement, Platform Terms, Advertiser Terms and Privacy Notice; it does not define a Film Submission Agreement.
- `kora-network/app/creators/apply/page.tsx` says accepted creators receive a transparent revenue-share offer in Creator Studio before monetisation.
- `LEGAL_REVIEW.md` still lists legal approval of the Creator Agreement and related rights workflows as a required review.

## Interpretation
The FAQ's 70/30 Film Submission Agreement and the user's approved 90/10 Kora creator/Kora model may apply to different contractual classes. The source does not establish that they conflict. It also does not establish that the Film Submission Agreement is approved, signed, or correctly reflected by the FAQ. Do not replace the FAQ 70/30 statement with 90/10 until the Film Submission Agreement and intended scope are verified and the owner/legal decision is recorded.

## Verification
- Standard Creator Agreement source inspected at the production commit: no fixed split; refers to separate commercial schedule.
- Creator application journey inspected: says creator sees the offered deal before accepting.
- Legal configuration inspected: no Film Submission Agreement version registered in `lib/legal.ts`.
- No legal or contractual source changed.

## Next action
Find the actual Film Submission Agreement document/template and the applicable signed agreement records or commercial schedule. Compare the intended 90/10 creator model against that agreement's scope. Obtain explicit owner/legal approval before changing any public or signed term.
