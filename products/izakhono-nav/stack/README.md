# IZAKHONO NAV — Owned Stack v1

This is NAV's complete owner-controlled runtime stack. It does not require NODE01, Vercel or Cloudflare.

## Services

- **nav-engine** — IZAKHONO NAV ENGINE.
- **nav-router** — Valhalla routing built from the South Africa OpenStreetMap extract.
- **nav-search** — Nominatim 5.3 address/POI search with Geofabrik replication updates.
- **nav-tiles** — Martin serving and raster-rendering locally generated PMTiles.
- **nav-provider-api** — NAV-owned provider registration, evidence-review, activation/suspension and dispatch-eligibility API with a dedicated SQLite-WAL volume.
- **nav-edge** — Caddy serving the NAV web application, map API and provider API.

Only `nav-edge` publishes host ports. Router, search, tiles, engine and provider API stay on the private backplane. The provider API is routed under `/v1/providers/*`; it is a separate authority from IZA RIDE Control Station's driver/vehicle assignment registry.

## First activation

```bash
cd products/izakhono-nav/stack
cp .env.example .env
# set a strong NOMINATIM_PASSWORD and four independent NAV_PROVIDER_*_HMAC_SECRET values (32+ random characters) in the private secret manager; do not commit real secrets
./scripts/activate.sh
./scripts/status.sh
./scripts/verify.sh
```

The bootstrap downloads the South Africa Geofabrik PBF once, verifies its MD5, and reuses the same source data for routing, search and map generation.

## Readiness language

- **BUILT / CI VERIFIED** means repository contracts, compatibility APIs and deployment manifests pass.
- **OWNED LIVE VERIFIED** means a real IZAKHONO-controlled runtime has completed imports/builds and `scripts/verify.sh` passes there.
- No machine name is part of the product contract.

## Privacy

The stack contains no analytics, advertising identifiers, behavioral profiling, raw search-query logging or automatic trip-history upload.


## Provider qualification API

See [provider API contract](../provider-api/README.md). The API uses four separate HMAC roles (registration, reviewer, scanner and dispatch), rejects stale/replayed requests, persists provider/evidence/review/audit state in its own SQLite-WAL volume, and checks provider eligibility afresh on every dispatch request. Evidence bytes are not stored by this service; the evidence vault and production scanner are separate integrations.

The provider portal preview is served at `/provider-portal`; the vehicle inspection preview is served at `/vehicle-inspection`. Both remain browser-only previews and do not transmit or save submissions. The provider API source and deployment wiring are present, but the service is **not live** until the owned stack is activated with real private secrets and its health, backup/restore and signed dispatch integration tests pass.


### Category-level provider approvals

NAV now persists a separate review/activation state for every service category requested by a provider. A reviewer must activate each category explicitly; eligibility for Standard does not imply eligibility for Airport, Executive, Shared, Access or Business. Reviewers may suspend one category without suspending the provider's other categories, or suspend the entire provider. Existing provider records are backfilled into category review state when the service opens its database.
