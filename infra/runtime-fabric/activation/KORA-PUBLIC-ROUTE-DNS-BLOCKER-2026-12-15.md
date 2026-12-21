# KORA Public Route — DNS and Runtime Activation Blocker

**Evidence checked:** 2026-12-15  
**Status:** BLOCKED — no DNS or production changes made.

## Observed state

- The KORA Vercel project is `kora-network` (`prj_hnGyTVKjP7GzAlAAA4LmEQ2BdgEZ`).
- Vercel reports `streamkoraafrica.com` attached to that project and verified.
- The latest Vercel production deployment is READY and aliases include `streamkoraafrica.com`.
- The KORA runtime CI health probe returned HTTP 200 with `ok: true` on `kora-network.vercel.app/api/health`.
- The same CI probe returned HTTP 404 on `streamkoraafrica.com/api/health`.
- Vercel's read-only domain configuration reports:
  - nameservers: `kobe.ns.cloudflare.com`, `autumn.ns.cloudflare.com`
  - current apex A values: `162.159.143.30`, `172.66.3.26`
  - Vercel recommended A values: `216.198.79.1`, `64.29.17.1` (first recommendation) or `76.76.21.21` (second recommendation)
  - `misconfigured: true`
  - no DNS conflicts reported by the Vercel domain configuration response.

## Latest portable runtime evidence

The KORA Software NODE Runtime Gate on 15 December 2026 built the portable image, started the workload in the CI Software NODE harness, passed the local runtime health check at `http://127.0.0.1:3000/api/health`, and passed service connectivity. Its public-route stage then failed because `https://streamkoraafrica.com/api/health` returned HTTP 404, while `https://kora-network.vercel.app/api/health` returned HTTP 200. The artifact records public route, trusted HTTPS, critical-error-free and rollback-ready as pending production evidence.

This validates the workload inside an ephemeral GitHub-hosted test runner only. It does not certify an IZAKHONO-owned production host or public traffic routing to one.

## Interpretation

The custom domain is registered against the Vercel project, but its current DNS configuration does not match Vercel's expected configuration and the public health route is not reaching the same application response as the verified Vercel alias. The Cloudflare nameservers and current A values indicate that DNS is managed through Cloudflare; Cloudflare-side proxy, Worker, redirect, or origin rules have not been inspected. Do not assume which Cloudflare feature is responsible without checking that account.

A READY Vercel deployment and a verified project-domain attachment do not establish that the custom public route is healthy. The custom-domain 404 remains a real release blocker.

## Required resolution sequence

1. Inspect the authoritative Cloudflare zone for `streamkoraafrica.com`: apex and www records, proxy status, redirects, Workers routes, Pages routes, origin rules, and any existing origin target.
2. Confirm the intended hosting target. IZAKHONO-owned hosting is the preferred production destination; Vercel remains fallback only.
3. If Vercel is temporarily retained as fallback, reconcile Cloudflare DNS/proxy configuration against the current Vercel domain instructions and confirm the exact record values in the Cloudflare dashboard before changing anything.
4. If the owned runtime is selected, establish and certify the owned origin first, then prepare a controlled DNS cutover with rollback.
5. After an authorised change, verify DNS resolution, TLS certificate, homepage, `/api/health`, `/api/readiness`, and the actual origin identity from an external network.
6. Keep the KORA public-route CI gate failing until the custom domain returns the expected application health response. Do not weaken the gate to make CI green.

## Change boundary

This evidence note is documentation only. No DNS records, Cloudflare settings, Vercel domains, deployment aliases, production workloads, or user data were changed. No production cutover is authorised by this note.
