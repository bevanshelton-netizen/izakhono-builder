# IZAKHONO NAV — Completion and Release Gates

## Product release position

The owned NAV engine, web client, Android wrapper and runtime-neutral release pipeline are in source control. They are not yet a verified public production release. NODE01 is a logical software/control-plane identity, not a physical machine or mandatory GitHub runner. No public-live claim is authorized until the acceptance gates below pass against an approved execution runtime.

## Capability matrix

| Capability | Current source position | Release acceptance still required |
|---|---|---|
| Road navigation | Valhalla adapter and route API implemented | Import South Africa graph; verify live routes and rerouting on real devices |
| Place search | Nominatim adapter and search API implemented | Complete South Africa import; verify address, POI and locality search |
| Map rendering | Martin tile service and owned PMTiles pipeline implemented | Build tile archive; verify live tile coverage and attribution |
| GPS | Browser GPS and native Android location bridge implemented | Field-test accuracy, permission handling, signal loss and recovery |
| Spoken navigation | Route-step speech and selectable voice-pack support implemented | Test supported device voices and supplied African-language packs |
| Conversational AI driver companion | Tap-to-talk prototype exists in the earlier application | Integrate into the canonical owned client and connect an owned/local inference provider |
| Safety Guardian | Device-local hazard reports and user-controlled location sharing implemented | Add verified shared hazard feeds, risk scoring and field validation |
| SOS / emergency response | SOS opens the device share sheet with the driver's location | Integrate approved emergency contacts/dispatch partners; do not describe share-sheet behavior as dispatch |
| Hijacking response | Not operational | Build and test discreet alert, trusted-contact escalation and FORTRESS handoff |
| Offline maps | Explicit same-origin route-tile caching and saved-route support implemented in source | Test service-worker control, tile downloads, offline reload and storage limits on Android and web |
| Offline routing | Saved journey can be restored; no new route calculation is promised offline | Add/test an offline routing graph and route recalculation if full offline navigation is required |
| Live traffic | No verified live traffic provider connected | Integrate an approved traffic data source or explicitly label traffic as unavailable |
| Sports audio | Not integrated into canonical client | Connect licensed/live score feed, audio controls and safe-driving interaction |
| Vehicle intelligence | Native device and journey foundations only | Integrate supported OBD-II/OEM telemetry and maintenance events |
| Fleet / CIT | Architecture direction only | Add authenticated fleet backend, device enrolment, dispatcher console, event escalation and audit trail |
| African road intelligence | South Africa dataset pipeline implemented | Complete South Africa first, then add and validate additional African country datasets |

## Owned production release gates

1. **CI verification:** engine unit tests, owned-stack integration tests, Android APK build, shell syntax, Compose validation, backup verifier tests and production verifier syntax must pass on the current release commit.
2. **Runtime access:** select and authorize a separately provisioned IZAKHONO Runtime Fabric execution target. Record its provider/ownership, region, runtime identity, network boundary, capacity, operator and rollback path. The target may be a VM, container platform or other approved runtime; it is not NODE01 hardware.
3. **Capacity:** run the owned-stack preflight on the selected execution target. Confirm sufficient RAM, disk, CPU and network capacity for the South Africa routing, search and tile imports/builds; record measured capacity and headroom rather than assuming a fixed NODE01 machine specification.
4. **Data activation:** verify the South Africa OSM extract, Nominatim database, Valhalla graph and PMTiles archive are present and healthy.
5. **Network and DNS:** verify domain control and DNS authority, design the owned-edge ingress and rollback, and obtain separate approval before any DNS change or public exposure. Do not treat a third-party project association as proof of DNS ownership or an approved runtime.
6. **TLS:** verify Caddy certificate issuance, HTTPS, HSTS and renewal behavior on the owned edge.
7. **Public API acceptance:** verify `/api/health`, `/v1/runtime`, `/api/search`, `/api/route` and `/tiles` using real requests.
8. **Device acceptance:** test current Android devices, GPS permissions, speech, voice guidance, screen-awake behavior, offline tile retrieval, app resume and signal-loss recovery.
9. **Safety acceptance:** confirm local hazard reports are clearly identified as local-only; verify location sharing; do not claim emergency dispatch or hijack response until real integrations are tested.
10. **Recovery acceptance:** create a real backup, verify its checksums, replicate off-node and complete a controlled isolated full-stack restore before claiming disaster recovery readiness.

## Current blockers and evidence

- The previously verified PR head `7e2170249f70847b1e53e043da82d5195708c6f9` had 19 successful GitHub Actions workflow runs. This is historical evidence for that commit, not a claim about the current head.
- The current PR head at this review is `5b8b8a9a092c0f377ace9a37304c333f78c10662`. Its latest check set contains 19 check runs; several are still queued or in progress. The completed NAV runtime, Runtime Fabric, Provisioner, NODE01-SW and Builder CI checks are successful. Recheck the live PR before treating validation as complete.
- Earlier commits showed Vercel deployment rate-limit failures on connected projects. The current head's commit-status endpoint returned no legacy status entries at this review; do not carry forward earlier Vercel failures as a confirmed current-head result. Vercel deployments are not accepted as proof of owned-runtime readiness.
- The NAV execution-target decision record remains **OPEN — no execution target approved**. No production deployment adapter has been bound to an approved target.
- The GitHub-hosted CI runner validates source and packages artifacts only; it is not the production runtime.
- The owned South Africa imports, public DNS cutover, TLS issuance, public endpoint tests, Android device tests and backup/restore execution have not been evidenced as completed.
- No infrastructure provisioning, purchase, DNS change, public-edge activation or production deployment is authorized by this checklist.

## Release rule

A Git commit, successful build, ready deployment object, or attractive user interface is not proof of a live navigation service. Mark NAV production-ready only when the owned runtime, public DNS/TLS, route/search/tile APIs, device behavior, safety boundaries and recovery evidence have all passed.
