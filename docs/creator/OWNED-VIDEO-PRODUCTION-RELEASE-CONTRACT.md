# IZAKHONO Creator — Owned Video Production Release Contract

Status: implementation specification; not evidence of a deployed or operational pipeline.

## Objective

Deliver a reusable, owned-first production workflow in the existing IZAKHONO Creator Studio. The first acceptance pilot is the original fictional character Pip Freedman. The workflow must produce a real, playable MP4—not merely a storyboard, still image, or mock render.

## System boundaries

- Creator Studio remains the user-facing project and approval interface.
- Creator API compiles the creative brief, validates project state and submits approved work.
- Media Runtime Fabric is the durable, capability-aware job queue and artifact hand-off layer.
- Image, video, voice, lip-sync and render workers are replaceable capabilities registered with the Fabric.
- IZAKHONO-owned storage is the canonical private asset store. Provider adapters may be used only when owner-approved and reversible.
- NODE01 is the logical software identity/control-plane concept. It is not a physical execution machine. Execution capacity is separately provisioned and replaceable.
- GitHub/Vercel are not assumed to be the production source of truth or mandatory runtime dependencies.

## Production graph

1. Brief — validate aspect ratio, duration, language, script, character identity, audience, rights and safety.
2. Character bible — persist approved character description, wardrobe, proportions, voice profile and continuity constraints.
3. Storyboard — create timed shots and camera/action/audio directions.
4. Keyframes — generate or import approved source frames; validate image format, dimensions, provenance and asset hash.
5. Motion — submit keyframe-conditioned video jobs to a healthy worker with a declared model revision and capability profile.
6. Voice — synthesize or import authorized original dialogue audio; retain voice/model provenance and consent/rights metadata.
7. Lip-sync — align phonemes/visemes or use a validated native lip-sync model; do not label approximate mouth motion as perfect synchronization.
8. Sound — mix dialogue, room tone, audience laughter/applause and music only where licensed or original.
9. Render — assemble shots, transitions, titles and audio using a worker-hosted renderer such as FFmpeg; produce a private MP4 artifact.
10. QA — inspect actual media streams, duration, dimensions, frame rate, audio streams, loudness/clipping, file integrity and playback.
11. Review — require human creative approval before master acceptance and a separate explicit approval before public distribution.
12. Deliver — provide authenticated private playback/download and retain provenance, hashes and job evidence.

## Capability and readiness contract

A worker is eligible only when it advertises:
- capability name and supported input/output media types;
- supported resolutions, aspect ratios, duration limits and codecs;
- model/runtime name, exact immutable revision and license/provenance;
- resource requirements and current health;
- timeout, retry and idempotency behavior;
- artifact destination and integrity reporting.

A queued job is not a completed job. A worker registration is not proof of successful generation. A Fabric health response is production-ready only when its encryption/key health, durable replicated storage, queue health and at least one required healthy worker are independently verified. Missing capability must fail closed with an actionable status, not silently switch to an unapproved external provider.

## Security and data handling

- Keep generation credentials, service keys and provider tokens in the owner-approved secret manager; never commit them or place them in browser code, logs, issue text or generated manifests.
- Require authenticated project ownership and authorization for submission, cancellation, artifact retrieval and distribution.
- Validate file type, size, MIME signature, dimensions and decoded content; reject malformed or oversized assets.
- Keep generated assets private by default; use short-lived authorized delivery grants or authenticated streaming.
- Record actor, project, job, model revision, approvals, artifact hashes and state transitions in an auditable event trail.
- Separate generation approval, master approval and publication approval.
- Do not download large model weights, provision paid infrastructure or activate paid providers without explicit owner approval.

## Pip Freedman pilot brief

- Character: original fictional male stand-up comedian; no imitation of a real person's face or voice.
- Format: vertical 9:16, 5 seconds, comedy-club stage, professional 3D cartoon finish.
- Dialogue: “Yesterday I joined a gym. They asked me what my goals were. I said... to find the exit!”
- Performance: spotlight entrance, microphone, expressive eyebrows and natural comic gestures; pause before the punchline; audience laughter and applause after the punchline.
- Voice: original synthetic voice, with provenance and rights recorded.
- Continuity: preserve the same approved face, hair, body proportions, wardrobe, microphone and stage identity across all frames.
- Delivery: playable MP4, 9:16, with verified video and audio streams.

## Pilot acceptance evidence

The pilot is accepted only when all of the following are attached to the project:
- approved character bible and storyboard;
- source keyframe asset IDs and SHA-256 hashes;
- exact video/voice/lip-sync model and runtime revisions, or documented approved provider provenance;
- job IDs, worker identity/capability, completion states and retry history;
- final MP4 asset ID, byte size and SHA-256 hash;
- media probe output proving actual dimensions, duration, frame rate and audio stream;
- successful authenticated playback test;
- human creative review confirming dialogue intelligibility, character continuity, timing and acceptable lip-sync;
- explicit master approval and separately recorded distribution approval.

## Release gates and known prerequisites

Do not mark this pipeline production-ready until the live environment supplies verifiable evidence for:
1. Creator API production D1 binding and private R2 asset binding.
2. Creator generation secret and Fabric endpoint/key configured through the approved secret manager.
3. FORTRESS production identity issuer and session validation—not an in-memory prototype.
4. Media Runtime Fabric health with encryption, durable replicated storage and required worker health.
5. Image keyframe generation capability.
6. Video worker health, immutable model revision and approved staged weights.
7. Voice synthesis and audio mixing capability with rights/provenance.
8. Lip-sync capability and measured synchronization QA.
9. Render/export worker and authenticated private artifact retrieval.
10. End-to-end smoke test and production acceptance evidence.

If a prerequisite is absent, report the exact missing capability and keep the project in a blocked/preview state. Never represent source code, CI success, a queued job or a mock artifact as a deployed production service or finished video.
