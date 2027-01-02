import { parseJsonBody, verifyOwnerRequest } from "../auth.mjs";
import { generateCampaign } from "../generator.mjs";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Vary", "Authorization");

  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "method_not_allowed" });
  if (!String(req.headers?.["content-type"] || "").toLowerCase().startsWith("application/json")) {
    return res.status(415).json({ ok: false, error: "content_type_required" });
  }
  const declared = Number(req.headers?.["content-length"] || 0);
  if (declared > 16384) return res.status(413).json({ ok: false, error: "payload_too_large" });

  const parsed = parseJsonBody(req.body, 16384);
  if (!parsed.ok) return res.status(parsed.status).json({ ok: false, error: parsed.code });

  const auth = await verifyOwnerRequest({ authorization: req.headers?.authorization || "" });
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.code });

  const generated = generateCampaign(parsed.value);
  return res.status(generated.status).json(generated.body);
}
