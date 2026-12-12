# IZAKHONO OS Privacy Requirements

## Product guarantee

IZAKHONO-controlled components must not perform behavioural telemetry, advertising-ID collection, user profiling, hidden analytics, tracking-pixel calls, background prompt collection or silent diagnostic uploads.

This guarantee does not claim that websites, ISPs, third-party applications, hardware firmware or independently operated services cannot observe their own traffic.

## Defaults

- Local account and local files are first-class; cloud identity is not required to boot or use core desktop functions.
- Diagnostics remain on-device unless the user explicitly exports or sends them.
- Network activity required by an explicit user feature must have a documented purpose and destination.
- Cloud AI, cloud sync and remote backup are optional and visibly identified.
- No private files or prompts are uploaded in the background.

## Release gate

Before a privacy-approved image can be released:
1. Inspect all IZAKHONO-owned packages and dependencies for telemetry/analytics SDKs.
2. Verify browser telemetry and studies are disabled by managed policy.
3. Verify crash reporting is local-only by default.
4. Maintain a human-readable network ledger for every IZAKHONO-controlled endpoint.
5. Run source scans and human privacy review.
6. Confirm the privacy controls are accessible without network access.

A source scan is necessary but not sufficient for privacy approval.
