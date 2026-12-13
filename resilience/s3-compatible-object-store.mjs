import { createHash, createHmac } from "node:crypto";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const hmac = (key, value) => createHmac("sha256", key).update(value).digest();

function safeObjectId(value) {
  if (typeof value !== "string" || !value || value.startsWith("/") ||
      value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value) ||
      value.split("/").some(part => !part || part === "." || part === ".." || !/^[A-Za-z0-9._-]+$/.test(part))) {
    throw new TypeError("objectId must be a safe relative POSIX object key");
  }
  return value;
}

function signingKey(secret, date, region) {
  const dateKey = hmac("AWS4" + secret, date);
  const regionKey = hmac(dateKey, region);
  const serviceKey = hmac(regionKey, "s3");
  return hmac(serviceKey, "aws4_request");
}

/**
 * Native Node.js S3-compatible adapter for IZAKHONO-owned MinIO or another
 * S3-compatible endpoint. It requires an independent attestor callback;
 * endpoint configuration alone is never accepted as proof of a failure domain.
 */
export function createS3CompatibleObjectStore({
  endpoint,
  bucket,
  accessKey,
  secretKey,
  region = "us-east-1",
  providerId,
  failureDomainId,
  attestStorage,
  retentionDays,
  fetchImpl = fetch,
  clock = () => new Date(),
}) {
  const base = new URL(endpoint);
  if (!["https:", "http:"].includes(base.protocol) ||
      (base.protocol === "http:" && !["localhost", "127.0.0.1", "::1"].includes(base.hostname))) {
    throw new TypeError("object storage endpoint must use HTTPS (HTTP is allowed only for localhost)");
  }
  if (!bucket || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new TypeError("valid S3 bucket is required");
  if (!accessKey || !secretKey || !region || !providerId || !failureDomainId) throw new TypeError("S3 credentials and storage identity are required");
  if (typeof attestStorage !== "function") throw new TypeError("an independent storage attestor is required");
  if (!Number.isInteger(retentionDays) || retentionDays < 1) throw new TypeError("retentionDays must be a positive integer");
  if (typeof fetchImpl !== "function") throw new TypeError("fetch implementation is required");

  async function request(method, objectId, body) {
    const key = safeObjectId(objectId);
    const url = new URL(base.toString());
    const prefix = url.pathname.replace(/\/$/, "");
    const encodedKey = key.split("/").map(encodeURIComponent).join("/");
    url.pathname = prefix + "/" + bucket + "/" + encodedKey;

    const now = clock();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = body === undefined ? hash(Buffer.alloc(0)) : hash(body);
    const headers = {
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };
    if (method === "PUT") {
      headers["content-type"] = "application/octet-stream";
      headers["x-amz-meta-sha256"] = payloadHash;
      headers["if-none-match"] = "*";
      headers["x-amz-object-lock-mode"] = "COMPLIANCE";
      const retainUntil = new Date(now.getTime() + retentionDays * 86400000).toISOString().replace(".000Z", "Z");
      headers["x-amz-object-lock-retain-until-date"] = retainUntil;
    }

    const canonicalHeaders = Object.keys(headers).sort().map(name => name.toLowerCase() + ":" + String(headers[name]).trim().replace(/\s+/g, " ") + "\n").join("");
    const signedHeaders = Object.keys(headers).map(x => x.toLowerCase()).sort().join(";");
    const canonicalRequest = [
      method,
      url.pathname,
      "",
      "host:" + url.host + "\n" + canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");
    const scope = dateStamp + "/" + region + "/s3/aws4_request";
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      scope,
      hash(canonicalRequest),
    ].join("\n");
    const signature = createHmac("sha256", signingKey(secretKey, dateStamp, region)).update(stringToSign).digest("hex");
    headers.authorization = "AWS4-HMAC-SHA256 Credential=" + accessKey + "/" + scope +
      ", SignedHeaders=" + signedHeaders + ", Signature=" + signature;

    const response = await fetchImpl(url, {
      method,
      headers,
      body: method === "PUT" ? body : undefined,
      redirect: "error",
    });
    return response;
  }

  async function verify(objectId, expectedSha256) {
    safeObjectId(objectId);
    if (!/^[a-f0-9]{64}$/.test(expectedSha256)) throw new TypeError("expectedSha256 must be a SHA-256 hex digest");
    const response = await request("HEAD", objectId);
    if (response.status === 404) return { valid: false, missing: true };
    if (!response.ok) throw new Error("S3 object verification failed with HTTP " + response.status);
    const actual = response.headers.get("x-amz-meta-sha256");
    const size = Number(response.headers.get("content-length"));
    return {
      valid: actual === expectedSha256,
      sha256: actual,
      sizeBytes: Number.isSafeInteger(size) ? size : null,
      retentionMode: response.headers.get("x-amz-object-lock-mode"),
      retainUntil: response.headers.get("x-amz-object-lock-retain-until-date"),
    };
  }

  return Object.freeze({
    async attest() {
      const attestation = await attestStorage({ endpoint: base.origin, bucket, providerId, failureDomainId });
      const attestedAt = Date.parse(attestation?.attestedAt);
      const expiresAt = Date.parse(attestation?.expiresAt);
      const now = clock().getTime();
      if (!attestation || attestation.independent !== true ||
          attestation.providerId !== providerId || attestation.failureDomainId !== failureDomainId ||
          !Number.isFinite(attestedAt) || !Number.isFinite(expiresAt) ||
          attestedAt > now || expiresAt <= now || expiresAt <= attestedAt) {
        throw new Error("independent storage attestation is invalid, expired or does not match configured provider and failure domain");
      }
      return attestation;
    },

    async put(objectId, bytes) {
      const data = Buffer.isBuffer(bytes) ? Buffer.from(bytes) : Buffer.from(bytes);
      const sha256 = hash(data);
      const response = await request("PUT", objectId, data);
      if (response.status === 409 || response.status === 412) {
        const existing = await verify(objectId, sha256);
        if (!existing.valid || existing.sizeBytes !== data.byteLength) {
          throw new Error("immutable S3 object already exists with different content");
        }
      } else if (!response.ok) {
        throw new Error("S3 object upload failed with HTTP " + response.status);
      }
      const receipt = await verify(objectId, sha256);
      if (!receipt.valid || receipt.sizeBytes !== data.byteLength ||
          receipt.retentionMode !== "COMPLIANCE" || !receipt.retainUntil ||
          Date.parse(receipt.retainUntil) <= clock().getTime()) {
        throw new Error("S3 object failed digest, size or retention-lock verification");
      }
      return { objectId, sizeBytes: data.byteLength, sha256, retentionMode: receipt.retentionMode, retainUntil: receipt.retainUntil };
    },

    async get(objectId) {
      const response = await request("GET", objectId);
      if (!response.ok) throw new Error("S3 object read failed with HTTP " + response.status);
      return Buffer.from(await response.arrayBuffer());
    },

    verify,
  });
}
