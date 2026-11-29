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
