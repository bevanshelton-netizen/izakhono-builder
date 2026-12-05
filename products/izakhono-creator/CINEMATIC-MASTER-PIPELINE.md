# IZAKHONO Creator — reusable cinematic master and audio pipeline

## Purpose

This module adds a provider-neutral, evidence-gated master-production contract. It is designed for films, documentaries, music videos, advertisements and short-form productions. It is not a one-off Cape Town film implementation.

Source: `src/cinematic-master-pipeline.ts`.

## What it does

- Compiles an explicitly ordered picture timeline from approved shot assets.
- Creates three reusable audio work packages: dialogue/narration, original or licensed music, and ambience/sound design.
- Requires evidence and approval for every selected picture and audio asset.
- Requires rights/consent evidence for every audio stem.
- Checks that audio timing fits within the assembled picture runtime.
- Produces a worker-side FFmpeg argument vector that mixes timed stems and exports H.264/AAC MP4 with fast-start.
- Keeps rendering on an external worker; no FFmpeg process runs inside the Cloudflare request Worker.

## Audio work package contract

| Work package | Expected outputs | Required evidence |
|---|---|---|
| Dialogue | Dialogue and narration stems | Script/timing alignment, performer consent or voice rights, execution evidence |
| Music | Original score or licensed music stem | Cue sheet, ownership/licence evidence, mix notes |
| Sound design | Ambience and sound-effects stems | Timing, provenance and rights evidence |

The module does not generate speech or music, invoke a paid provider, or claim that a planned stem exists. Providers must be added behind the existing adapter/worker boundary and remain approval-gated.

## Master readiness checks

The plan remains blocked unless:
- at least one approved shot with evidence exists;
- shot sequence numbers and IDs are valid and unique;
- every selected audio stem is approved and has execution evidence;
- every audio stem has rights evidence;
- dialogue/narration and at least one music/ambience/effects layer are present;
- all audio timing fits inside the picture duration.

The render argument builder refuses blocked plans. It uses asset IDs to derive worker-local input paths rather than accepting arbitrary caller paths.

## Validation

Run the focused test:

```bash
npx --yes tsx@4.20.3 products/izakhono-creator/src/cinematic-master-pipeline.test.ts
```

The dedicated `.github/workflows/creator-master-pipeline-ci.yml` workflow typechecks the contract and runs its deterministic tests on matching changes.

Synthetic fixtures verify planning and command construction only. They do not certify an actual film, an audio mix, an MP4 or a deployed worker.

## Delivery and safety boundaries

- No database migration or second asset store is introduced.
- No generation provider is called by this planning module.
- No paid generation, production deployment, publication or merge is initiated.
- A completed render still requires actual file inspection, hash-bound machine QA, human review and a separate distribution approval.
- The final Facebook export remains governed by the reusable media-export profile and the actual rendered MP4 must pass its ffprobe and MP4 fast-start checks.

## Executable master worker

The reusable execution path is implemented in:

- src/cinematic-master-graph-adapter.ts — maps the canonical graph to a provider-neutral plan and checks generation approval, stored assets, producer-task evidence, hashes, licence and audio rights evidence.
- src/cinematic-master-render-worker.ts — retrieves canonical private objects, verifies source SHA-256, materialises an isolated Node workspace, writes the ordered concat manifest, runs FFmpeg, probes the actual output with FFprobe, validates profile/fast-start/duration, hashes the MP4 and stores it.
- src/cinematic-master-persistence-adapter.ts — adapts the existing private object store and persists the master asset plus render-task evidence through Creator's D1 project store or authenticated Creator API compare-and-swap.
- src/media-export-node-runtime.ts — supplies the Node/container process and filesystem adapter. It is intentionally kept out of the Cloudflare Worker entry bundle.

The authenticated internal worker contract is POST /internal/creator/projects/:projectId/master-render. The host injects authentication, the Node runtime, private object store and worker identity. The request carries the expected project version, render-task ID, master-asset ID and explicit audio timeline/profile. It does not accept filesystem paths or object keys.

A successful worker result creates a private master asset and completes the render task. It does not approve the master gate, create a Facebook export or publish anything. A human must review and approve the master before the existing distribution-export worker can run.

## Runtime deployment requirements

The host running the internal master-render endpoint must provide Node.js with FFmpeg and FFprobe installed, an isolated writable /work directory, a private-object-store adapter for the Creator project namespace, authenticated access to the Creator API or D1 project store, a stable worker identity, bounded process execution, and approved shot/audio assets with an editorial audio timeline.

The handler is a deployable code contract, not evidence that a media host is installed, connected or running. No media runtime deployment is claimed.

## Machine QA and human QA

The master worker verifies the actual output container, stream counts, H.264/AAC codecs, dimensions, frame rate, pixel format, 48 kHz stereo audio, MP4 fast-start and timeline duration. It stores only after all machine checks pass. This does not replace full playback review, audio listening, captions/safe-area review, continuity/credits review or private-upload playback. Those remain human review gates before distribution approval.

Focused tests are wired into Creator CI for blocked-production behavior, persistence configuration and internal endpoint authentication. They do not fabricate a successful film render.