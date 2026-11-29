# IZAKHONO ONE Project Command Centre

Owner portfolio dashboard: `/portfolio/`.

The initial portfolio seed is at `/portfolio/portfolio.json`. It is a recovery inventory, not verified live completion data. The browser dashboard currently supports local edits and JSON export/import; it is not yet connected to live supervisor telemetry or durable owner-authenticated database writes.

Live agent locations must be sourced from real worker heartbeat telemetry. The interface must not fabricate GPS or worker movement. For digital project sites, display task/worksite activity as a logical map; for physical sites, only show geographic positions from authorised devices and explicit consent.

Deployment trigger: [deploy-builder]
