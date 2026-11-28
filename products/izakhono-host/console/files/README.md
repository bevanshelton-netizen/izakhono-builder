# IZAKHONO FILES Console Prototype

This is a static, same-origin operator console prototype. It is deliberately not wired into Caddy or served by the file service yet.

## Required access architecture before activation

1. FORTRESS authenticates the operator with MFA and resolves the operator's customer/tenant scope.
2. A server-side FORTRESS authorization gateway checks FILES permissions for every request and injects HOST_FILES_ADMIN_TOKEN only on the private service-to-service hop.
3. The browser uses its FORTRESS session cookie; it never receives HOST_FILES_ADMIN_TOKEN or a long-lived storage credential.
4. Tenant scope must be derived from the verified FORTRESS principal, not trusted from a browser-supplied customer_id. The gateway must reject cross-tenant file IDs and link IDs.
5. Only then may Caddy mount this console at a protected HOST route and proxy API calls to the private host-files service.

## Prototype functions

- Load a customer's file list.
- Upload through the single-use upload capability.
- Inspect link state and download counts.
- Create one-time, 24-hour download links.
- Revoke active links.

## Not activated

No Caddy route serves this directory. No public route or browser token is enabled. Customer self-service, FORTRESS MFA/session verification, role permissions and tenant enforcement are mandatory before release.
