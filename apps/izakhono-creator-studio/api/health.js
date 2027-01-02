export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") return res.status(405).json({ ok: false, error: "method_not_allowed" });
  return res.status(200).json({
    ok: true,
    service: "izakhono-creator-studio",
    process: "healthy",
    dependencyCheck: "not_performed",
    version: "1.1.0"
  });
}
