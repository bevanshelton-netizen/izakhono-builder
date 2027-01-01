import crypto from "node:crypto";

export function buildIkhokhaSignaturePayload(pathname, body = "") {
  const payload = pathname + body;
  return Array.from(payload, ch =>
    ch === "\\" ? "\\\\" :
    ch === '"' ? '\\"' :
    ch === "'" ? "\\'" :
    ch === String.fromCharCode(0) ? "\\0" : ch
  ).join("");
}

export function signIkhokhaRequest(pathname, serializedBody, secret) {
  if (!secret) throw new Error("iKhokha application secret is required");
  const payload = buildIkhokhaSignaturePayload(pathname, serializedBody);
  return crypto.createHmac("sha256", secret.trim()).update(payload, "utf8").digest("hex");
}

export function verifyIkhokhaCallback(pathname, body, signature, secret) {
  if (!secret || typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = signIkhokhaRequest(pathname, JSON.stringify(body), secret);
  return crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(signature, "hex"));
}
