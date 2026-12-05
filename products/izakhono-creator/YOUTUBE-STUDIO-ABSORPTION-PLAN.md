# IZAKHONO YOUTUBE STUDIO — Capability Absorption and Improvement Plan

**Product family:** IZAKHONO MEDIA ENGINE / IZAKHONO CREATOR  
**Status:** Architecture and delivery plan; not a claim of completed implementation  
**Benchmark reviewed:** NimbleVid public product description supplied by the owner  
**Principle:** Absorb capabilities, improve the workflow, own the orchestration and project data, keep providers replaceable.

## 1. Product objective

Build an original, owned-first YouTube production workspace that turns a topic or brief into a reviewable, rights-aware, fully assembled video package. It must support faceless channels and presenter/character-led formats, short-form and long-form output, and multiple separately managed channels.

Do not copy NimbleVid's source, brand, UI, proprietary prompts, models, or protected assets. Reproduce the useful category capabilities through original implementation and provider-neutral contracts.

## 2. What we absorb from the benchmark

- Channel-aware idea generation and topic planning.
- Reference-based style analysis, without copying another creator's protected expression or impersonating them.
- Title and hook generation.
- Research-backed, source-linked scripts with uncertainty and fact-check review.
- Voiceover selection and consistent licensed/consented narrator profiles.
- Scene-by-scene visual generation aligned to narration timestamps.
- Reusable character, wardrobe, location and visual-style bibles.
- Motion/animation options for selected scenes.
- Timeline assembly into a finished MP4.
- Thumbnail variants, description, chapters, tags and pinned-comment drafts.
- Multiple channel workspaces, roles and credit/cost visibility.

## 3. Improvements that make IZAKHONO stronger

### A. Evidence-first editorial intelligence
Every factual script stores source URLs, retrieval date, claim-to-source mapping, confidence and reviewer status. Sensitive/high-impact topics require human editorial review. Never label a script fact-checked unless evidence checks actually ran.

### B. Continuity and quality control
Maintain canonical character, wardrobe, location, prop, brand and narrator bibles. Validate each scene against references. Detect identity drift, missing shots, visual mismatch, black frames, silence, clipping, subtitle errors, unsafe text, aspect-ratio errors and audio/video duration mismatch before export.

### C. Director control and editable production
Provide a conversational director plus a deterministic structured project graph. The user can edit the script, scene order, prompts, images, voice, timing, captions and transitions before render. Every change is versioned and reversible. Never force a one-click opaque render.

### D. Cost-aware orchestration
Estimate credits, model cost, render time, storage and egress before paid generation. Offer draft/standard/premium quality tiers and low-cost local fallback. Route each task to the best available owned worker or replaceable provider based on quality, latency, rights, cost and availability. Require approval before billable jobs and external commitments.

### E. Distribution and monetisation readiness
Prepare platform-specific upload packages and channel calendars. Publishing is opt-in, OAuth-scoped, auditable and approval-gated. Do not promise monetisation or algorithmic reach. Include copyright/rights checks, disclosure metadata where applicable, and YouTube policy checks before publishing.

### F. African-first production advantage
First-class multilingual narration, subtitles and localisation; South African language support; regional cultural review; local creator and music-rights metadata; bandwidth-aware previews and resumable uploads. Localise without stereotyping or flattening regional differences.

### G. Rights, consent and provenance
Track ownership/licence for scripts, music, images, voices, likenesses, fonts and reference materials. Voice cloning or likeness use requires documented consent and scope. Keep asset lineage, hashes, model/provider provenance and export manifests.

## 4. End-to-end pipeline

1. Channel profile and editorial policy.
2. Idea Lab: topic, audience, channel history and opportunity shortlist.
3. Research dossier: sources, claim ledger, freshness and editorial risk.
4. Title/hook options and selected creative direction.
5. Script editor with word count, target duration and source annotations.
6. Storyboard and scene/shot plan.
7. Character/style/location bible and continuity references.
8. Narration generation or approved voice recording.
9. Scene asset generation using image, video, animation or owned footage adapters.
10. Timeline assembly, captions, sound design and mastering.
11. Automated QC with actionable repair suggestions.
12. Human preview and approval.
13. Render master plus aspect-ratio derivatives and Shorts cutdowns.
14. Thumbnail and upload metadata package.
15. Optional YouTube upload/scheduling after explicit channel connection and approval.
16. Analytics feedback loop for future planning.

## 5. Long-form architecture

Target user-facing support: 5 to 60+ minute videos. Do not attempt to generate a single monolithic video request. Compile the project into bounded scenes and shots, generate assets asynchronously, and assemble with a durable render worker.

Required concepts:
- Project, channel, episode, script version, scene, shot, asset, voice track, timeline, render, QC report, approval and distribution package.
- Durable job states: draft -> approved -> queued -> submitted -> processing -> completed | failed | cancelled.
- Idempotency keys, retries, timeouts, dead-letter handling and resumable renders.
- Chunked scene generation and incremental previews.
- FFmpeg or another replaceable render adapter for final assembly.
- Storage adapter with private-by-default assets and signed, expiring access.
- Provider task IDs and verifiable completion evidence.

## 6. Architecture reuse — do not create a disconnected duplicate

First inspect and reuse the existing repository capabilities:

- `products/izakhono-creator`: brief compiler, project graph, skill registry, provider router, project store, render engine, approvals and distribution contracts.
- `products/izakhono-video-runtime`: owner-hosted image-to-video runtime and local fallback path.
- `products/izakhono-media-fabric` and `products/izakhono-media-core`: worker/media infrastructure where suitable.
- Existing Creator Studio and Media Engine deployments: inspect and integrate; do not assume their UI or APIs are feature-complete.
- Existing FORTRESS contracts: access control, session validation and security gates.

Keep the project graph canonical. Do not create duplicate project, asset or render databases where existing Creator storage can be extended safely.

## 7. Capability gaps to verify before implementation claims

- Channel profiles and channel-specific editorial memory.
- Idea Lab and reference-channel analysis.
- Research source capture and claim-level fact-check evidence.
- Script editor and duration/word-count controls.
- Persistent character/style bibles and automated continuity scoring.
- Narrator/voice rights and consent records.
- Scene generation across image/video/audio providers.
- Long-form durable orchestration and render queue.
- Timeline editor, preview, versioning and repair workflow.
- Automated audio/video/visual QC.
- Thumbnail and upload metadata generation.
- YouTube OAuth, upload, scheduling and analytics integration.
- Team roles, per-channel permissions, usage budgets and credit ledger.
- Billing, cost estimates and spend caps.

A capability is complete only after code inspection, tests and runtime evidence. A deployment marked READY is not proof of end-to-end video production.

## 8. Delivery sequence

**Phase 0 — Inventory and evidence**
Map existing routes, schemas, provider adapters, UI, workers, secrets, tests, storage and deployed runtime. Produce a gap matrix. No destructive changes.

**Phase 1 — Production foundation**
Extend existing project graph for channel, episode, research dossier, claim ledger, script versions, scene assets, narrator rights, render jobs, QC reports and distribution package. Add migrations and deterministic tests.

**Phase 2 — Topic-to-script**
Implement channel profiles, Idea Lab, source-linked research, title/hook generation and editable script workflow. Label unverified claims.

**Phase 3 — Script-to-scenes**
Compile script into timed scenes, voiceover segments and continuity references. Add scene-by-scene generation adapters and job status.

**Phase 4 — Assembly and QC**
Build durable long-form render orchestration, timeline assembly, captions, audio mastering, QC and repair loops. Produce a test video with evidence.

**Phase 5 — YouTube channel operations**
Add secure OAuth connection, least-privilege scopes, upload drafts, thumbnails, metadata, scheduling and analytics. External publishing remains explicitly approved.

**Phase 6 — Commercial scale**
Team workspaces, channel plans, cost/credit ledger, budgets, billing and multi-channel analytics. No paid provider usage without clear estimates and owner approval.

## 9. Acceptance tests

- A topic can be converted into a sourced, editable script.
- Every factual claim has a traceable source or is clearly marked unverified.
- A script compiles into a timed scene graph with no broken dependencies.
- Character/style constraints persist across scenes and drift is reported.
- A failed provider job can retry without duplicating charges or corrupting project state.
- A long-form project can resume after worker interruption.
- Render output passes duration, frame, audio, subtitle and file-integrity checks.
- Export includes master, requested derivatives, thumbnail and metadata.
- Rights/consent gaps block affected assets from final export or publishing.
- No upload occurs without explicit approval and valid channel authorization.
- UI status always reflects evidence; planned, queued, submitted and completed are distinct.

## 10. Non-negotiable operating rules

- IZAKHONO-owned infrastructure first; external providers are replaceable adapters.
- Preserve original IP, brand identity and project history.
- Private by default; least privilege and FORTRESS security boundaries.
- No secret keys in browser code or source control.
- No unapproved paid generation, subscriptions, publishing or third-party commitments.
- No claims of deployment, generation, fact-checking, monetisation or publication without verification.
- Keep existing working fallbacks; improve incrementally and reversibly.

## 11. First implementation milestone

Complete Phase 0 inventory against the current Creator Studio, Media Engine, Creator project graph, Video Runtime, Media Fabric and Media Core. Return a route/schema/provider/test/deployment evidence map and a prioritised gap list. Only then implement the smallest end-to-end vertical slice: topic -> sourced script -> scene graph -> generated/owned visuals -> narration -> MP4 -> QC report -> human-approved upload package.
