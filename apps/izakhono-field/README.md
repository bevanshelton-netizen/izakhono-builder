# IZAKHONO FIELD

An original IZAKHONO-owned, offline-first field sales Progressive Web App.

This initial app shell provides a representative workspace, customer book, visit planning and outcome capture, local order drafts, an IndexedDB event queue, and an installable cached application shell.

## Run locally
Serve this directory over localhost or HTTPS with any static web server. Open the served address in a modern browser. The application shell can then be installed where supported.

## Current limitations
This release stores records on the device only. It does not yet authenticate through IZAKHONO ONE, synchronise with a server, connect to CRM/ERP, retrieve live stock, or submit accepted orders. The sync queue explicitly labels records as pending. No continuous GPS tracking is performed. Production requires tenant-scoped authenticated sync, conflict handling, device data protection, and integration adapters.
