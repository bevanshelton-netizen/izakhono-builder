# IZAKHONO AI 20.0 + IZAKHONO VIBE 20.0

## Product mandate

Build two first-party, IZAKHONO-owned products with shared identity, security, creator and monetisation infrastructure:

- **IZAKHONO AI 20.0** — conversational AI, research, multimodal understanding, memory controlled by the user, grounded retrieval, tool use, agent workflows, coding/build assistance and creator collaboration.
- **IZAKHONO VIBE 20.0** — short-form video, personalized discovery, creator profiles, upload and editing, captions, sound, remix/duet-style collaboration, live video, community, moderation and creator monetisation.

“20.0” is the product ambition/version label, not a claim of measured superiority over external products. Launch capability claims only after acceptance tests pass.

## Owned-first integration

Use existing IZAKHONO Builder / SUPER APP, IZAKHONO ONE AI, native AI gateway, Creator Engine, media engine, FORTRESS, IZAKHONO HOST and internal repository as the starting point. Extend or integrate existing modules; do not fork duplicate systems without a documented reason.

Source of truth and primary runtime must be IZAKHONO-owned. External model, CDN, transcoding, storage or distribution adapters are replaceable, opt-in and reversible. Never expose provider credentials to clients. No provider credits or per-action IZAKHONO AI-credit wallet. Respect actual capacity and cost controls.

## Shared platform foundations

1. **Identity and access:** IZAKHONO CORE / FORTRESS identity, sessions, device management, account recovery, role and tenant isolation.
2. **AI gateway:** provider-neutral model routing; local-model-first where capable; hosted model adapters as optional fallback; streaming; tool policy; timeouts; retries; usage and cost ledger; redaction; no secret leakage.
3. **Knowledge and memory:** user-owned conversation history, opt-in memory, deletion/export controls, source-linked retrieval, workspace/project context, retention policies.
4. **Media pipeline:** resumable upload, malware/content checks, metadata extraction, transcode profiles, thumbnails, captions, audio normalization, adaptive streaming, CDN/cache adapter, object lifecycle and verified backups.
5. **Safety and trust:** FORTRESS moderation and abuse prevention; reporting, appeals, rate limits, age-appropriate controls, privacy-by-design, anti-spam and copyright/rights workflow.
6. **Creator economy:** creator pages, audience follows, analytics, memberships/tips and eligible revenue share; iKhokha integration only through approved checkout flows, reconciliation and compliance review.
7. **Operations:** audit trail, observability, service health, feature flags, capacity quotas, disaster recovery and evidence-based release gates.

## IZAKHONO AI 20.0 — product surface

- Chat with streaming responses, conversation search and export.
- Image, document and audio input; supported multimodal capabilities are shown per configured model.
- Web/knowledge research with citations and clear distinction between retrieved facts and model-generated content.
- Personal and team workspaces with user-controlled memory and project files.
- Tools and agents with scoped permissions, confirmation for consequential actions and complete audit events.
- Code, app and workflow generation routed to IZAKHONO Builder; build/test/evidence before release.
- Creator co-pilot connected to VIBE projects and the Creator Engine.
- Model selection by task, quality, latency, privacy and actual cost; no unsupported “best model” claims.

## IZAKHONO VIBE 20.0 — product surface

- Vertical-first feed with explicit user controls: Following, Explore and topic preferences.
- Upload, record, trim, crop, captions, thumbnail, sound and draft/publish workflow.
- Creator profile, follow, like, comment, save, share and report.
- Remix/collaboration tools with original attribution and rights-aware permissions.
- Video processing pipeline with quality presets, adaptive playback and accessible captions.
- Recommendation ranking initially combines followed creators, declared interests, freshness, quality and safety; avoid covert behavioral profiling and advertising identifiers.
- Livestreaming is a later gated capability requiring real-time infrastructure, moderation staffing/controls, recording/consent and abuse-response acceptance.
- Monetisation and paid promotion remain disabled until payment, legal, fraud, creator terms and settlement checks are approved.

## Release phases and acceptance gates

### Phase 0 — inspect and consolidate
Map existing AI gateway, SUPER APP routes, local model adapter, Creator Engine, media pipeline, FORTRESS policies, HOST runtime, database migrations and open work. Produce a dependency map and reuse existing implementations.

### Phase 1 — working private MVP
AI: authenticated chat, streaming, local model path, provider adapter, persisted conversations, source citations, safe tool registry and tests.
VIBE: authenticated creator profile, upload to private storage, metadata and processing job, feed from verified published assets, follow/like/comment/report, captions and creator dashboard.
Both: tenant isolation, RLS or equivalent authorization, audit events, export/delete, responsive PWA and end-to-end smoke tests.

### Phase 2 — quality and scale
AI: multimodal routes, retrieval evaluation, memory controls, tool-use evaluation, prompt-injection defenses, model routing and cost/latency dashboards.
VIBE: transcode queue, adaptive playback, ranking experiments with transparent controls, creator analytics, rights and moderation workflows, load tests and storage lifecycle.

### Phase 3 — public beta
Require verified owned runtime capacity, DNS/TLS, backup and restore evidence, FORTRESS review, privacy/terms, accessibility, abuse reporting and response, load/cost budgets, payment reconciliation if enabled, and real-device acceptance. Public release is owner-gated.

## Non-negotiable engineering rules

- Inspect current code and active PRs before adding modules.
- Preserve the existing owned-first and externally reversible architecture.
- No production secrets in source, logs or client bundles.
- No live/deployed/production-ready claims without exact verification.
- Do not change DNS, spend money, enable paid provider jobs, publish content or activate payments without explicit approval.
- Test each new capability and record evidence; CI alone does not prove production readiness.
- Use migrations and authorization tests for every persistent user-data feature.
- Keep AI and social products separate in product routes and permissions, while reusing shared infrastructure.

## First implementation slice

Create a tracked implementation plan and contract tests for:
1. AI conversation API and model-router interface, including local model adapter and mock provider.
2. VIBE media upload/publish/feed data contracts and private-by-default storage.
3. shared identity, tenant ownership, moderation/reporting and audit boundaries.
4. acceptance test matrix with local/CI evidence.

Do not mark the slice complete until code, tests and runtime evidence exist.
