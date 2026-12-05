export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secret).trim()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function majorToMinorUnits(value) {
  const amount = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) throw new Error("invalid_major_amount");
  const [whole, fraction = ""] = amount.split(".");
  return (BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2))).toString();
}

export async function buildAuthoritativeStatusRequest(externalReference, appId, appSecret) {
  if (!externalReference || !appId || !appSecret) throw new Error("ikhokha_status_request_configuration_missing");
  const url = new URL("https://api.ikhokha.com/public-api/v1/api/getStatus/external");
  url.searchParams.set("externalReference", String(externalReference));
  const signedPath = url.pathname + url.search;
  const signature = await hmacSha256Hex(appSecret, signedPath);
  return {
    url: url.toString(),
    signedPath,
    headers: {
      "Accept": "application/json",
      "IK-APPID": String(appId).trim(),
      "IK-SIGN": signature,
    },
  };
}

export function verifyAuthoritativeStatus(payload, expected) {
  const status = String(payload?.status || "").trim().toUpperCase();
  const paylinkId = String(payload?.paylinkID || "").trim();
  const amountMinor = String(payload?.amount ?? "").trim();

  if (String(expected?.currency || "").toUpperCase() !== "ZAR") {
    return { ok: false, retryable: false, reason: "unsupported_currency" };
  }
  if (!expected?.paylinkId || paylinkId !== String(expected.paylinkId)) {
    return { ok: false, retryable: false, reason: "paylink_id_mismatch" };
  }
  if (!expected?.amountMinor || amountMinor !== String(expected.amountMinor)) {
    return { ok: false, retryable: false, reason: "amount_mismatch" };
  }
  if (["PAID", "FAILED", "FAILURE", "CANCELLED", "CANCELED", "EXPIRED"].includes(status)) {
    return { ok: true, status };
  }
  return { ok: false, retryable: true, reason: "provider_status_not_final", status: status || "UNKNOWN" };
}
