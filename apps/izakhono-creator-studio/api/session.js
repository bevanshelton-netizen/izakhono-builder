import { parseJsonBody, verifyOwnerRequest } from "../auth.mjs";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Vary", "Authorization");

  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "method_not_allowed" });
  if (!String(req.headers?.["content-type"] || "").toLowerCase().startsWith("application/json")) {
    return res.status(415).json({ ok: false, error: "content_type_required" });
  }
  const parsed = parseJsonBody(req.body, 8192);
  if (!parsed.ok) return res.status(parsed.status).json({ ok: false, error: parsed.code });

  const auth = await verifyOwnerRequest({
    authorization: req.headers?.authorization || "",
    claimToken: parsed.value.claim_token || ""
  });
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.code });
  return res.status(200).json({ ok: true, owner: auth.owner });
}
