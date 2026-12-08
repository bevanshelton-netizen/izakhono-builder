# IZAKHONO Portfolio — International Visual Excellence Standard

**Applies to:** IZAKHONO-owned products, business platforms, public websites, internal workspaces and mobile experiences.  
**Purpose:** Establish one high international quality bar while preserving each brand's own identity.  
**Status:** Portfolio-wide implementation standard.

## 1. Design ambition

Every platform should feel like a well-funded, professionally art-directed international product: visually memorable, easy to understand, responsive, fast and accessible.

The portfolio must not look like one generic template cloned across unrelated businesses. The shared engine supplies quality, reusable components and performance standards; each product retains its own logo, palette, content voice and customer experience.

## 2. Shared design language

- Premium typography: Syne for selected display-led brands; Plus Jakarta Sans for clear body/UI typography.
- Strong visual hierarchy, intentional whitespace and consistent grid systems.
- Editorial-quality photography, product imagery and cinematic hero compositions.
- Refined depth, restrained glass surfaces, light gradients and purposeful motion.
- High-contrast controls, accessible focus states and readable data visualisation.
- Responsive navigation and touch-friendly controls.
- Consistent icon family and consistent stroke/size rules.
- Clear loading, empty, error, success and offline states.
- No cluttered dashboard grids, tiny type, generic gradients everywhere or decorative animation that slows task completion.

## 3. Brand-specific art direction

Use the closest visual profile as a starting point, then preserve the product's approved brand assets and existing identity.

| Product family | Visual direction | Important identity rule |
|---|---|---|
| IZAKHONO / IZAKHONO ONE / IZAKHONO AI | Premium African-futurist; metallic gold, electric blue, cinematic lighting; Syne + Plus Jakarta Sans | Africa at the centre; keep private workspace private |
| IZA-TV / KORA TV / YHVH Gospel TV | Cinematic entertainment; large key art, film stills, programme rails, channel identity | Keep each network, editorial identity, rights and catalogue separate |
| Allegro VIBEZ / Allegro Studios | Vibrant music-culture visuals, artist photography, performance imagery and rich media cards | Do not overwrite artist identity or music rights |
| Edu-Build Institute / Edu-Build 360 | Teal blue, teal green and gold; bright, welcoming, human-centred education imagery | Never use navy as the primary brand direction |
| FAISReady / DOXA-SURE / financial products | Trust-led, clean professional design, clear hierarchy, restrained colour and strong legibility | Avoid misleading financial claims or decorative charts that imply false performance |
| SHELTON FORTRESS | Precision security command interface, dark graphite, controlled amber/cyan signals | Do not expose sensitive operational details in public-facing graphics |
| The Chancellor | Premium professional services and institutional editorial direction | Preserve approved Chancellor character/brand assets |
| Bevan Shelton / CROWNÉ / fashion and lifestyle | Luxury editorial photography, strong product detail and brand-specific art direction | Preserve each brand's own crest, logo and approved product details |
| IZA-TV commerce / LegacyMart / NexTrade Finx | Product-first layouts, strong photography, clean comparison and checkout flows | Never use fake product photography or fabricated reviews |

## 4. Photography and graphics standard

Photography is part of the product, not filler.

- Use original brand photography, licensed stock, commissioned imagery or generated artwork with documented usage rights.
- Never use another company's logo, film still, celebrity likeness, sports team badge or protected character without permission.
- Do not fabricate customers, testimonials, product features, accreditations, learner outcomes, awards or partner logos.
- Use genuine product photographs for commerce and accurate course, classroom and campus imagery for education.
- Use commissioned or rights-cleared key art for films, series, artists and events.
- Every informative image needs meaningful alt text; decorative imagery must be hidden from assistive technology.
- Store image source, creator/provider, licence, permitted channels, territory and expiry in the asset register.
- Keep original master files; generate responsive WebP/AVIF derivatives and thumbnails.
- Prefer responsive source sets, intrinsic width/height, lazy loading below the fold and high-priority loading only for the actual hero.
- Use consistent image ratios: 21:9 cinematic hero, 16:9 video/editorial, 3:2 product/editorial, 4:5 portrait and 1:1 avatars/artwork where appropriate.
- Avoid text baked into images when the same message can be accessible HTML.
- No broken image links, watermarked assets, repeated generic stock images or empty image placeholders in production.

## 5. Interaction and responsive quality

- Mobile-first layouts; no horizontal overflow at 320px viewport width.
- Touch targets at least 44px where practical.
- Keyboard navigation, visible focus, semantic landmarks and labels.
- Respect reduced-motion preferences and data-saving settings.
- Defer heavy 3D and motion; core content and navigation must work without WebGL.
- Maintain stable image aspect ratios to prevent layout shift.
- Use meaningful skeletons only when loading is real; never use fake progress indicators.
- Search, forms, filters, media controls, tables and dashboards must be fully functional.

## 6. Performance and accessibility gates

Before promotion, each public route should meet:
- Lighthouse target: 90+ Performance, Accessibility, Best Practices and SEO on representative mobile and desktop routes; document exceptions for authenticated data-heavy workspaces.
- WCAG 2.2 AA contrast and interaction checks.
- LCP target ≤2.5s, CLS ≤0.1 and INP ≤200ms on representative test conditions.
- No avoidable render-blocking hero media; responsive images and compressed assets.
- No console errors, broken routes, broken images or inaccessible interactive controls.
- Test at 320px, 375px, 768px, 1024px and 1440px widths.
- Validate real user journeys, not just the landing page.

## 7. Shared engine and profiles

Use the shared package @izakhono/visual-engine and the profile definitions in its src/tokens.ts and src/profile.ts.

Available profiles:
- african-futurist
- entertainment-cinematic
- education-teal
- music-vibrant
- fintech-trust
- security-command
- luxury-fashion
- semantic-static fallback

The profile sets presentation tokens only. It must not replace business logic, authentication, payments, legal copy, editorial rules or product-specific brand approvals.

## 8. Portfolio rollout

1. Inventory every active product, public route, admin surface, mobile client and existing approved brand asset.
2. Capture baseline screenshots and route/device performance.
3. Map each product to its brand profile and record exceptions.
4. Replace generic/placeholder hero imagery with rights-cleared, brand-specific photography or artwork.
5. Apply shared typography, grid, navigation, cards, forms, data visualisation and responsive primitives.
6. Redesign public landing and conversion journeys.
7. Redesign authenticated dashboards without compromising information density or operator speed.
8. Run accessibility, image-rights, visual regression, performance and functional tests.
9. Promote product by product only after acceptance evidence.
10. Keep a portfolio visual register with screenshots, score, owner, date and unresolved defects.

## 9. Release rules

- Never claim the portfolio is visually upgraded until each platform has been changed and verified.
- Do not change business rules, payment routing, user permissions or production infrastructure as a side effect of visual work.
- Do not deploy all products in one uncontrolled release.
- Preserve rollback paths and existing working customer journeys.
- Do not invent photos, licences, customer proof or external endorsements.
