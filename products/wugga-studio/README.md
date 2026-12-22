# WUGGA STUDIO — IZAKHONO Product Specification

**Status:** Episode-planning core, FORTRESS-gated API source integration, editable sound/visual cue models, browser-synthesized sound previews, an original editable SVG character draft, validated per-character animation keyframes and a browser motion/facial-pose preview committed. The current CI run is pending; production runtime, uploaded media playback, recorded dialogue, final rendering and finished episode are not yet verified.  
**Owner:** IZAKHONO AFRICA (PTY) LTD  
**Product:** Wugga Studio  
**Initial production:** Wugga — The Animated Comedy Show

## Implementation progress

- **M0 — Discovery:** inspected the IZAKHONO Builder/Creator code paths and existing FORTRESS session gateway. Creator already provides a canonical D1/R2-backed project and asset store; runtime bindings and production readiness still require deployment verification.
- **M1 — Product shell (initial):** added a Wugga Studio browser interface at the Creator worker route `/wugga`. It uses the existing FORTRESS sign-in/session flow and same-origin API calls.
- **Episode planning core:** added typed episode, character, scene and dialogue structures; validation; voice-rights/design readiness warnings; and an approval-gated production plan.
- **Structured principal cast:** added a typed, reusable six-character development catalogue in `src/core.ts`, including backgrounds, personality traits, voice direction, Afrikaans-English switching guidance, comedy engines, emotional needs, growth arcs and catchphrase candidates. Catalogue validation and mutation-isolation tests are included. All voice rights remain `unverified` and all designs remain `brief`; the catalogue does not imply casting, consent, approved artwork or recorded voices.
- **Cast selector in Studio:** the episode editor now embeds the authoritative six-profile catalogue from the core model, offers two distinct cast selectors, fills character name/role from the selected profile, and displays each character's background, performance direction, bilingual language guidance, anti-caricature guardrail, comedy engine and growth arc. Dialogue speaker IDs follow the selected cast members and are saved with the episode. Duplicate selections are blocked. Legacy/custom saved speakers remain editable and map to a development profile only when the user explicitly saves the selected mapping. Voice consent and design approval remain separate per-episode gates.
- **Storyboard shot planner:** added a typed shot model with scene/order identity, duration, framing, camera movement, action beat, character placements, pose/expression, screen position, dialogue-line references and transition. Episode validation checks shot IDs, scene ownership, timing, placement bounds, character references and dialogue references. The Studio now lets creators add and remove ordered shots, preview blocking labels, and save/restore storyboard data with the episode. This is a storyboard and blocking planner, not rendered animation or final character artwork.
- **2D character keyframe editor:** shots can now store per-character keyframes for time, horizontal/vertical position, scale, rotation, pose, expression and mouth shape, with motion easing. Validation enforces unique keyframes, known episode characters, shot-bounded timing and safe transform ranges. Studio includes keyframe add/remove controls and a browser motion preview that animates the vector draft and updates facial poses. This is an early rig/animation prototype: no finished character rig, recorded dialogue, automated phoneme lip-sync, final compositing or export render is claimed.
- **Articulated character rig prototype:** the Wugga vector draft is separated into independently transformable head, torso, left/right arms and left/right legs. Reusable pose controls include neutral, thinking, pointing, arms-crossed, hands-on-hips, leaning, running, startled, slumped, waving, laughing, sitting and talking. Animation keyframes now apply those body-part poses as well as facial expressions and mouth shapes during the browser preview. The current rig is Wugga-only and remains a prototype; the other cast members need their own approved designs and rigs. The editor also provides editable quick-action keyframe cycles for walking, running, waving, laughing and talking. The core model exposes deterministic interpolation for position, scale, rotation and easing, with tests for midpoint and boundary behavior. The browser preview interpolates movement and changes facial/body poses at segment transitions; it is not yet continuous skeletal interpolation or audio-driven lip-sync.
- **Creator integration (source):** added Wugga episode save/list/read/plan API operations using the Creator project store. The FORTRESS gateway verifies the signed/live session, applies Creator read/write permissions and CSRF checks, and passes trusted tenant/principal identity to the Wugga API. The API does not accept tenant or owner identity from browser-supplied JSON; reads and updates are owner/tenant isolated. These changes are source-reviewed but not yet runtime-tested.
- **Effects desk (source):** the Wugga Studio editor now has editable sound-cue and visual-effect controls, cue lists, removal, scene-relative timing, gain/fades, rights status, ducking and effect intensity. Cue manifests are saved with the episode and restored when reopened. Built-in original sound cues can be auditioned through the browser Web Audio API, and visual presets can be previewed on a clearly labelled stage featuring an original editable SVG character draft. The vector draft supports editable facial states and is now animated by a first keyframe prototype; it is not a finished reusable production rig. These previews are not uploaded assets, a waveform editor, a final audio mixer or a production visual renderer. Asset/media upload and the full render pipeline remain outstanding. A combined sound/visual timeline manifest builder and tests are committed.
- **FORTRESS owner isolation:** episode listing is filtered by both the verified tenant and principal, not merely tenant. Individual reads and writes also check both.
- **Security hardening:** Wugga episode ownership is now enforced inside the same SQLite upsert statement, preventing a read-then-write race from allowing another tenant or principal to claim an existing episode ID. A post-write ownership read verifies the saved record before success is returned.
- **Tests:** core, rights, cue-validation and effects-manifest tests are committed. The atomic ownership change passed the Creator CI typecheck and full test workflow; the original SVG character draft and expression controls also passed Creator CI typecheck and the full test workflow.
- **Not implemented:** finished character drawing/rigging, voice capture or generation, audio asset upload and playback, waveform tools, dialogue recording, audio-driven phoneme lip-sync, production 2D renderer, render worker, export and distribution. The current browser motion and sound/visual previews are prototypes only.

## 1. Product objective

Build an IZAKHONO-owned, reusable 2D cartoon production studio. A creator should be able to provide a script, assign dialogue to fictional characters, attach or generate voice tracks, animate character performances, synchronise mouth shapes to speech, mix sound, preview scenes and export a finished video.

Wugga is the first internal production using the studio. The studio must remain useful for other IZAKHONO projects and customers.

## 2. Owned-first infrastructure rules

- Integrate through the IZAKHONO Builder and its native product/module architecture.
- Treat NODE01 only as a logical software identity, never as a physical or virtual machine.
- Keep canonical project state, source snapshots, character definitions, scripts, audio manifests and release evidence in IZAKHONO-controlled systems.
- Prefer IZAKHONO HOST, storage, database, identity, security and media services where their operational readiness is verified.
- Do not make Hercules credits, a personal laptop, or an unapproved external SaaS service a production dependency.
- External libraries and replaceable execution substrates may be evaluated only where required, documented, security-reviewed and reversible.
- Never expose secrets in source control or client-side code.

## 3. MVP creator workflow

1. Create a show and episode.
2. Write or import a script, with scenes and dialogue lines.
3. Create fictional characters and define their appearance, voice profile, personality and role.
4. Assign each dialogue line to a character.
5. Upload recorded voice tracks or select an authorised voice-generation adapter.
6. Build a scene timeline with backgrounds, character poses, gestures and reactions.
7. Generate or edit mouth cues against the dialogue audio.
8. Preview the scene with dialogue, timing, music and sound effects.
9. Render a review copy; revise and approve.
10. Export a final video and platform-specific aspect-ratio versions.

## 4. Core modules

- **Show & Episode Manager:** projects, episodes, scenes, versions and approvals.
- **Script Room:** dialogue editor, scene breakdown, speaker assignment, timing and script revisions.
- **Character Workshop:** original character sheets, reusable rigs, expressions, poses, clothing and props.
- **Voice Booth:** voice-track upload, recording metadata, speaker assignment, waveform and timing tools. Voice cloning or imitation requires explicit rights and consent.
- **Lip-Sync & Performance:** phoneme/viseme cues, mouth-shape timelines, facial expressions, gestures and reaction timing.
- **2D Animation Timeline:** layers, keyframes, reusable motion, camera framing and scene transitions.
- **Sound Desk:** dialogue mixing, music, effects, ducking, levels and final audio checks.
- **Render & Export:** preview renders, final MP4, captions/subtitles, thumbnails and vertical/horizontal variants.
- **Media Library:** versioned, permission-controlled character, audio, image, scene and render assets.
- **Release & Distribution:** IZAKHONO channels first; external destinations only through authorised integrations and approved accounts.

## 5. Technical architecture

Use adapter interfaces so the studio is not locked to a single renderer, voice provider or storage backend.

Proposed interfaces:
- `AnimationRenderer`: scene composition, keyframes, camera and frame rendering.
- `AudioProvider`: voice generation or import, speech metadata and audio processing.
- `LipSyncEngine`: audio analysis and editable viseme cue generation.
- `MediaStorage`: asset upload, retrieval, versioning and integrity checks.
- `VideoEncoder`: frame/audio assembly, codecs and export profiles.
- `DistributionProvider`: authorised publishing and delivery.

Candidate 2D production components such as OpenToonz and Blender Grease Pencil must be evaluated for licensing, automation, headless rendering, accessibility and integration cost before selection. They are not represented as installed or connected.

## 6. Initial data model

- `shows`: owner, title, description, status and settings.
- `episodes`: show, episode number, title, status and release metadata.
- `scenes`: episode, order, duration, background and camera settings.
- `characters`: show, name, design references, rig and voice profile.
- `dialogue_lines`: scene, character, text, order and timing.
- `audio_assets`: source, speaker, duration, format, consent/rights record and checksum.
- `animation_tracks`: scene, character, track type and keyframe data.
- `viseme_cues`: dialogue/audio reference, start/end and mouth shape.
- `media_assets`: owner, storage key, MIME type, version, checksum and permissions.
- `render_jobs`: input version, output profile, state, logs and evidence.
- `release_approvals`: reviewer, decision, version and timestamp.

All records require tenant/owner isolation, access controls, audit history and safe deletion/retention policies.

## 7. First production: Wugga

Create an original fictional comedy cast. Wugga is the central character; supporting characters are original and distinct. Do not reproduce another comedian's identity, voice, scripts or protected character designs. If licensed joke material is later supplied, verify the rights and permissions before adapting it.

Initial pilot target:
- 60–90 seconds.
- 2–3 characters.
- 1–2 scenes.
- Dialogue-driven comedy with clear reaction beats.
- Original script for the prototype.
- Distinct, consented or properly licensed voices.
- 1080p landscape master plus a vertical social cut.
- Captions, sound mix and review/approval before release.

## 7A. Comedy effects, sound design and music direction

Sound and visual effects are first-class timeline assets, not an afterthought. Every effect must be editable, timed, mixed and rights-cleared.

### Sound-design library
- Character performance: expressive breaths, gasps, chuckles, sighs, grunts and non-verbal reactions, recorded or generated with permission.
- Cartoon accents: spring boings, soft pops, rubber squeaks, slides, spins, wobble tones, comedic impacts and sparkle accents.
- Physical Foley: footsteps, clothing movement, doors, chairs, props, taps, drops, rattles and room ambience.
- Comedy punctuation: short musical stings, rimshot-style accents, drum rolls, record-stop effects, suspense hits and deliberate silence.
- Environment: location ambience, weather, crowds and room tone, kept subtle beneath dialogue.
- Music: original or licensed themes, mood beds, transition cues and end credits. Never use an uncleared commercial recording.

### Timeline and mixing behaviour
- Attach effects to a scene, character, prop, action or exact timeline timecode.
- Support trim, fade-in/out, gain, pan, pitch adjustment where rights and tools permit, looping, mute/solo and replaceable source assets.
- Duck music and ambience under dialogue; preserve dialogue intelligibility.
- Use separate dialogue, Foley, effects, music and ambience stems, then produce a final stereo mix.
- Include a comedic pause tool: protect silence before a punchline or reaction; do not fill every gap with music.
- Provide reusable effect presets and per-show sound palettes, with source, licence/consent, creator, checksum and attribution metadata.
- Run checks for clipping, excessive loudness, missing files, silence, abrupt cuts, sync drift and music masking dialogue.
- Provide an audio-only preview and a full scene preview with the same timeline.

### Visual effects and performance
- Support squash-and-stretch, anticipation, overshoot, smear frames, impact holds, reaction freezes, camera shake, speed lines, dust puffs, stars, motion trails and expressive mouth/eye shapes.
- Effects must be keyframeable, adjustable and previewable; avoid flashing patterns and excessive motion.
- Tie visual impact cues to the same event/timecode as their sound effect, while allowing independent adjustment.

### First pilot sound map — “The Missing Remote”
1. Opening: light room tone and playful low-volume music.
2. Wugga announces the mystery: music ducks; subtle suspense sting.
3. Wugga searches: footsteps, cushion rustle, drawer slide and a soft comic whoosh.
4. Wugga turns dramatically: brief musical rise and a tiny record-stop.
5. Friend points out the remote is already in Wugga's hand: one beat of silence, then a restrained comic pop.
6. Wugga notices: short reaction sting, embarrassed shuffle and a quick musical tag.
7. End card: original Wugga theme sting and clean fade.

The sound map is creative direction, not a claim that audio assets have been recorded or rendered. All music and sound assets must be original, licensed or otherwise authorised.

## 8. Security, rights and quality gates

- Authenticate every creator and enforce per-show/project permissions.
- Validate uploads, file types, sizes and media processing boundaries.
- Scan uploaded media where supported; isolate rendering workloads.
- Keep provider credentials server-side.
- Record rights/consent provenance for scripts, voices, music, artwork and source media.
- Do not imitate a real person's voice without documented permission.
- Provide moderation and review before public distribution.
- Verify audio/video duration, sync drift, missing assets, clipping, black frames and export integrity.
- A render is not a release: require owner approval and distribution evidence.

## 9. Delivery milestones

**M0 — Discovery and readiness:** inspect Builder modules, HOST/storage/database/identity capabilities, node execution eligibility and existing media services. Record verified vs proposed capabilities.

**M1 — Product shell:** create Wugga Studio navigation, show/episode management, asset library and project permissions using existing native Builder patterns.

**M2 — Script and audio:** implement script editor, speaker assignment, audio upload/playback, timing and rights metadata.

**M3 — Character and animation:** implement character assets, scene timeline, animation adapter and first renderer integration.

**M4 — Lip-sync and sound:** implement editable viseme cues, dialogue alignment, sound mix and preview playback.

**M5 — Render and acceptance:** export master and social versions; run automated media checks and human review.

**M6 — Release:** publish only after owner approval, security checks and verified destination permissions.

## 10. Acceptance criteria

The MVP is not complete until a user can create a show, define characters, write dialogue, assign/import voice tracks, animate a scene, edit lip-sync, preview the result, render a valid MP4 with synchronised audio, retrieve the project later and export it with rights metadata. Test evidence, security review and deployment evidence must be retained. Do not claim live deployment until the actual endpoint, TLS, access controls and end-to-end workflow have been independently tested.

## 11. Current known limitations

This specification is the committed foundation only. No animation renderer, voice provider, lip-sync service, database schema, render worker, public endpoint or finished Wugga episode is claimed as deployed by this commit. The next implementation step is a repository-level capability and dependency audit, followed by a small vertical-slice build using verified IZAKHONO services.

## 12. IZAKHONO infrastructure binding

Wugga Studio adopts the current IZAKHONO Platform Infrastructure Directive and Permanent Infrastructure v1. This is an application-level binding to the shared platform, not a separate hosting stack.

### Authoritative path

`IZAKHONO CODE / Forge → immutable release → IZAKHONO Application Fabric / Runtime → FORTRESS → IZAKHONO EDGE / TLS → IZAKHONO DNS`

- **Product shell:** Wugga Studio is integrated into the IZAKHONO Creator application at the same-origin `/wugga` route. It inherits the Creator runtime and release until a separately packaged Wugga artifact is justified and validated.
- **Source and release authority:** IZAKHONO Builder/Code and Forge remain authoritative for source, package history and immutable release identity.
- **Identity and security:** FORTRESS remains the identity and policy boundary. Wugga episode operations must continue to use the verified session gateway, CSRF protection, read/write permissions, tenant isolation and principal ownership checks. Browser-supplied owner or tenant identity is never trusted.
- **Data and media:** Wugga must consume IZAKHONO DATA and media services through replaceable interfaces. The current Creator project-store adapter is an inherited integration, not proof that every backing service is already IZAKHONO-owned. Do not silently migrate or discard existing project data; inventory, backup, restore-test and verify any owned replacement before cutover.
- **Production execution:** Wugga must enter the shared Application Fabric build, validation, immutable packaging, provisioning, health, acceptance, promotion and rollback pipeline. Rendering and media workers must be separately bounded, queued and observable; they must not depend on an individual runtime identity being permanently available.
- **NODE identity:** NODE01–NODE04 are IZAKHONO software/runtime identities. Any execution host is separate, replaceable infrastructure. Wugga must not hard-code a physical host, laptop, machine address or a single runtime endpoint.
- **Network and public route:** use IZAKHONO EDGE, TLS and authoritative DNS when the route is operationally verified. Preserve an already verified external route as reversible resilience where one exists; do not claim an owned route until public HTTPS, application health, acceptance, backup/restore and rollback evidence pass.
- **External services:** no external hosting, storage, database, animation SaaS or media vendor becomes a mandatory production dependency merely because it is convenient during development. Any approved bridge must be adapter-based, documented and replaceable.

### Deployment classification

- **Current Wugga product status:** NOT YET PUBLIC — no current public Wugga endpoint, owned runtime binding, production HTTPS check or end-to-end acceptance receipt has been established by this repository review.
- **Creator integration:** source is present; the FORTRESS gateway and Creator project-store integration are source-reviewed but still require build, runtime and security verification.
- **Promotion rule:** Wugga can be labelled BUILT / VERIFIED LOCALLY only after the package and tests actually pass. It can be labelled OWNED LIVE VERIFIED only after the shared Application Fabric and public cutover gates pass with retained evidence.

The shared platform specifications are maintained in `IZAKHONO-PLATFORM-INFRASTRUCTURE-DIRECTIVE.md`, `infra/IZAKHONO-PERMANENT-INFRASTRUCTURE-V1.md` and `infra/app-fabric-runtime/README.md`. Wugga inherits those contracts; it does not create a competing deployment process.

## 13. Integration hardening and verification path

- Corrected the Wugga episode detail route matcher so both `GET /api/wugga/episodes/:id` and `POST /api/wugga/episodes/:id/plan` are routed to the intended handlers.
- Added Wugga typechecking and deterministic core, sound-mix and effects-timeline tests to the IZAKHONO Creator CI workflow. The workflow now watches Wugga source changes as well as Creator and FORTRESS changes.
- The Wugga UI's current scene identifier is `scene-1`, and its cue editors bind cues to that scene. The episode model validator remains authoritative for scene references and cue timing.
- The Creator runtime configuration currently declares Wrangler Worker bindings for D1, R2 and the FORTRESS identity service. Those declarations are configuration, not evidence that production resources are provisioned, reachable, owned or backed up.
- The current Creator Worker configuration is not yet represented as an OCI Application Fabric manifest. Do not create a misleading container manifest or claim NODE01 runtime admission until the Worker-to-owned-runtime adapter and its execution binding are independently verified.
- CI execution is pending after this commit. Source changes and workflow definitions are not equivalent to passing tests.

### Next gates

1. Confirm the Wugga API and gateway typecheck and all Wugga tests pass in CI.
2. Add integration tests for FORTRESS session, CSRF, tenant and principal isolation, including Wugga list/detail/plan routes.
3. Verify the real Creator D1 and R2 bindings, schema migration, retention, backup and restore.
4. Resolve the Creator Worker execution model against the IZAKHONO Application Fabric without treating a hosted preview or CI runner as NODE01.
5. Only then package, provision and test the owned runtime, health endpoints, HTTPS, rollback and production promotion.

