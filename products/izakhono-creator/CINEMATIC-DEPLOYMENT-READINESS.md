# IZAKHONO Creator — master render deployment readiness

## Current source boundary

- The cinematic master compiler, graph adapter, Node/FFmpeg executor and persistence adapters are source-controlled on the cinematic image-generation bridge branch.
- The internal render contract is private and authenticated. The Node-only FFmpeg runtime is not bundled into the Cloudflare request Worker.
- A successful render creates a private master asset and render-task evidence. It resets master and distribution approvals to pending so a previous sign-off cannot approve new bytes.
- The existing Facebook distribution worker remains a separate stage and requires a fresh master approval.
- A green CI run is required on the final branch head before release. Older successful checks do not validate newer commits.

## Required before a real render

1. Confirm the canonical Creator project ID and current project version token.
2. Confirm every planned shot has exactly one completed video asset with storage key, matching SHA-256, licence and completed producer-task evidence.
3. Confirm dialogue/narration plus at least one music, ambience or effects stem are completed, hash-verified, licensed and rights-cleared.
4. Confirm the render task is runnable and explicitly lists every selected shot and audio asset as an input.
5. Approve generation and provide the explicit audio timeline: track IDs, asset IDs, type, start, duration and gain.
6. Configure the external Node media host with Node.js, FFmpeg, FFprobe, an isolated writable /work directory, a private object-store adapter, Creator API HTTPS URL, service credential and worker identity.
7. Verify internal worker authentication and private storage access before allowing any render job.

## Required after the master is created

1. Confirm the master asset hash, byte length, FFprobe results, MP4 fast-start and timeline-duration checks.
2. Review the complete MP4 from first frame to last: picture integrity, audio sync/mix, captions, safe areas, continuity, titles and credits.
3. Approve the master gate only after human review. A new master render invalidates earlier master/distribution approvals.
4. Run the separate Facebook Reels export worker against the approved master.
5. Verify the stored Facebook export's exact SHA-256 and machine QA, then complete human playback review and private-upload playback.
6. Approve distribution only after machine QA and human review pass. Public publishing remains a separate explicit action.

## Do not mark ready until verified

- No approved production footage/audio bundle or confirmed production project ID has been verified in this build session.
- No real MP4 has been rendered, stored or playback-reviewed.
- No Facebook export has been generated or uploaded.
- No external Node media host has been installed or connected by this source change.
- No paid generation, production deployment, merge or publication has been initiated.

## Owner-facing release decision

Keep PR #749 in draft until the latest required CI checks pass and the owner confirms the external media host, credentials, approved source assets, costs and rights. Then review the PR and deployment plan separately; do not infer deployment approval from CI success.