# IZA RIDE — NAV provider-network binding boundary

## Purpose

This record prevents IZA RIDE from binding its mandatory provider-clearance gate to a service that has a different product responsibility.

## Repository evidence reviewed

The repository contains a separate product named **IZAKHONO NAV** under `products/izakhono-nav`. Its product README describes a privacy-first multilingual voice-navigation platform. Its engine boundary covers runtime health, road routing, place search and map tiles. The NODE01 service registry probes that engine's `/api/health` endpoint and checks routing, search and tile readiness.

That navigation engine is **not evidence of a provider-management registry or provider-clearance API**. Its health, route, search and tile endpoints must not be treated as proof that a driver, fleet, subcontractor, installer, maintenance company, tracking provider, communications provider or emergency-response partner is registered, verified, contracted, permitted or unsuspended.

The IZA RIDE adapter method `nav.getProviderClearance({tenantId, providerId})` is currently an injected contract only. No verified provider-network endpoint, SDK, service binding, canonical provider schema or production credentials were found in the NAV navigation-engine source reviewed for this change.

## Binding rule

Do not connect IZA RIDE's `nav.getProviderClearance` adapter to the IZAKHONO NAV navigation engine. Do not invent a URL, endpoint, authentication scheme, provider type enum, database table or response mapping.

The provider-network service must be separately identified from authoritative IZAKHONO source and its actual contract verified before implementation. The adapter must remain unavailable and provider access must fail closed until that binding is proven.

## Minimum evidence required from the authoritative provider network

For an IZA RIDE provider decision, the verified service contract must support:

The returned clearance envelope must include `tenantId` and it must exactly equal the tenant ID supplied in the authenticated lookup. Missing tenant identity or a cross-tenant response is denied locally, even if the provider ID and all other clearance fields match.

- stable provider identity and tenant ownership, matching the provider ID already stored in the tenant-scoped IZA RIDE profile;
- provider classification appropriate to the actual NAV schema;
- verified identity and active compliance status;
- explicit suspension state;
- signed agreement and current evidence references, without returning raw identity documents or biometrics;
- explicit `iza_ride` permission;
- validity expiry and a trustworthy last-checked timestamp;
- authenticated service-to-service access, bounded timeouts, audit correlation and revocation behavior.

The local IZA RIDE gate must continue to reject mismatched identities, missing or invalid evidence references, absent service permission, expired or stale decisions, suspension, malformed tenant scope and service outages. A NAV outage must never fall back to cached approval.

## Specialist-provider coverage

The portfolio provider network must also be able to register, verify, contract, permission, monitor and suspend specialist providers used by IZA RIDE, including vehicle maintenance, hardware installation, tracking, communications and emergency-response partners. Their activation requires a separately verified service-specific NAV clearance and operational acceptance. A driver/fleet clearance must not be reused as a blanket approval for specialist work.

## Release status

- IZA RIDE's local NAV decision enforcement and fail-closed tests are implemented.
- The NAV provider-network service binding is **not verified**.
- The separate IZAKHONO NAV voice-navigation engine is not an acceptable substitute for that provider-network binding.
- No production provider onboarding, dispatch authority or specialist-provider activation is claimed by this document.
