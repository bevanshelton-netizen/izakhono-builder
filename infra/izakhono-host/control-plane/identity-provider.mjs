// Provider-neutral authentication boundary. No provider is selected or configured here.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES = new Set(["viewer", "operator", "admin"]);

export function createIdentityResolver({ verifyRequest } = {}) {
  if (verifyRequest !== undefined && typeof verifyRequest !== "function") {
    throw new TypeError("verifyRequest must be a trusted authentication adapter function");
  }

  return Object.freeze({
    async resolve(request) {
      if (!verifyRequest) return { ok: false, status: 503, reason: "identity-provider-not-configured" };
      let verified;
      try {
        verified = await verifyRequest(request);
      } catch {
        return { ok: false, status: 401, reason: "identity-verification-failed" };
      }
      if (!verified || verified.ok !== true) {
        return { ok: false, status: 401, reason: "unauthorized" };
      }
      if (typeof verified.userId !== "string" || !UUID.test(verified.userId) ||
          typeof verified.subject !== "string" || verified.subject.trim() === "" ||
          Buffer.byteLength(verified.subject, "utf8") > 256 ||
          /[\\u0000-\\u001f\\u007f]/.test(verified.subject) ||
          !ROLES.has(verified.role)) {
        return { ok: false, status: 401, reason: "invalid-verified-identity" };
      }

      // Tenant and project permissions are deliberately not accepted from provider claims.
      // They must be loaded from trusted HOST persistence for each request.
      return {
        ok: true,
        principal: Object.freeze({
          userId: verified.userId,
          subject: verified.subject,
          role: verified.role
        })
      };
    }
  });
}
