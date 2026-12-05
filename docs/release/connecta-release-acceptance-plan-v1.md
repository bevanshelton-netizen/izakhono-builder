# CONNECTA Release Acceptance Plan — v1

**Date:** 2026-12-05  
**Scope:** Release acceptance for CONNECTA social platform.  
**Purpose:** Convert existing CI/source-level evidence into a repeatable, human-verifiable release decision. This plan does not certify that the current application has passed these tests.

## Release rule

CONNECTA may be called LIVE only after all mandatory checks pass against the exact release commit and the approved production environment. A successful build, preview, unit test or source review is not a substitute for an authenticated end-to-end test.

## Test environment and evidence

For each run, record:
- release commit SHA and branch;
- environment URL and deployment identifier;
- test date, browser/device and viewport;
- test account role (never record passwords, session cookies or recovery codes);
- expected result, actual result, pass/fail and evidence reference;
- defects raised and retest result.

Use synthetic accounts and non-sensitive test data. Do not use real children's data or production personal data in test runs.

## Mandatory acceptance suites

### A. Account, session and recovery
- [ ] New account registration validates required fields and prevents duplicate/invalid identities.
- [ ] Login, logout, session expiry and session renewal behave consistently.
- [ ] Server-side logout failure does not falsely present the user as signed out.
- [ ] Password reset and account recovery use secure, time-limited flows.
- [ ] Authentication errors do not reveal whether a specific account exists.
- [ ] Session cookies/tokens are protected; no credentials or tokens appear in logs, URLs or client-visible error messages.

### B. Feed, publishing and interaction
- [ ] Feed loads, refreshes and switches views without stale or duplicated content.
- [ ] Post creation, edit/delete permissions and visibility settings work as specified.
- [ ] Replies, reactions, bookmarks and notification state persist correctly.
- [ ] Pagination/infinite loading does not duplicate or omit records.
- [ ] Network/API failures show recoverable user feedback and do not leave permanent loading states.
- [ ] Unsupported media, polls and scheduled-post features remain clearly unavailable and cannot be submitted through hidden controls or direct API calls.

### C. Messaging and notifications
- [ ] Conversation creation and message retrieval work for permitted users.
- [ ] Users cannot read or send messages in another user's conversation.
- [ ] Empty, delayed and failed message loads are distinguishable.
- [ ] Notification read/unread state is consistent across refresh and devices.
- [ ] Blocking/reporting controls prevent prohibited contact as designed.

### D. Trust, safety and moderation
- [ ] Report flows support relevant abuse categories and preserve evidence securely.
- [ ] Block, mute and privacy controls take effect across feed, profile, discovery and messaging.
- [ ] Moderation queues expose only authorised information to moderators.
- [ ] Decisions, moderator access and account restrictions are audit logged.
- [ ] Appeals can be submitted, tracked and reviewed by an authorised person other than the original decision-maker where practicable.
- [ ] Rate limits and abuse controls address spam, impersonation, harassment and automated account creation.
- [ ] Child-safety escalation and safeguarding procedures are documented and tested before any minors are admitted.
- [ ] Public claims do not promise zero abuse or absolute protection.

### E. Privacy, security and data rights
- [ ] Users can understand and change audience/visibility settings.
- [ ] Data collection, purposes, retention and sharing are disclosed before collection.
- [ ] Access controls are tenant/user scoped and enforced server-side.
- [ ] Sensitive actions require appropriate re-authentication.
- [ ] Export, correction and deletion requests have defined workflows and verified outcomes.
- [ ] Security headers, TLS, dependency scanning and secret scanning pass for the release.
- [ ] No secrets, credentials, personal data or private messages appear in source, fixtures, telemetry or error output.
- [ ] Backup/restore procedures preserve confidentiality and deletion obligations.

### F. Accessibility and responsive usability
- [ ] Keyboard-only navigation reaches all interactive controls in a logical order.
- [ ] Visible focus is present and not obscured.
- [ ] Screen-reader names, labels, roles and error announcements are meaningful.
- [ ] Text contrast and zoom/reflow are usable at 200%.
- [ ] Reduced-motion preference is respected.
- [ ] Core journeys work at supported mobile and desktop viewport sizes.
- [ ] Forms provide clear validation and recovery without relying on colour alone.

### G. Reliability and operations
- [ ] Health/readiness checks reflect actual dependencies.
- [ ] Logs and metrics contain enough operational detail without exposing personal data.
- [ ] Alerts route to a staffed owner and documented response procedure.
- [ ] Backup restore is rehearsed; rollback to the prior release is demonstrated.
- [ ] Load and rate-limit tests meet an explicitly recorded pilot capacity.
- [ ] Incident response, abuse escalation, user support and service status communications are ready.

## Pilot gate

Before inviting external users:
1. All mandatory suites A–G pass or have a formally approved, low-risk exception with owner and expiry.
2. Independent privacy/security review is complete.
3. Moderation staffing, escalation and appeals are operational.
4. Terms, privacy notice, community standards and support contact are published and reviewed.
5. Production deployment is through the authorised IZAKHONO-owned execution path; preview infrastructure must be isolated from production data.
6. Backup, restore, monitoring and rollback evidence is attached to the release record.
7. A small, invited pilot cohort and feedback process are approved.

## Launch decision record

- Release SHA:
- Environment/deployment ID:
- Test run date:
- Test lead:
- Security/privacy reviewer:
- Moderation owner:
- Open critical/high defects:
- Approved exceptions (owner, reason, expiry):
- Rollback reference:
- Decision: **BLOCKED / PILOT APPROVED / LIVE**
- Approver and date:

**Default decision is BLOCKED** when evidence is missing. No product status may be upgraded on the basis of intent or a green build alone.
