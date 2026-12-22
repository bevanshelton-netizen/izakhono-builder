export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

export class RequestBodyError extends Error {
  constructor(status, code) {
    super(code);
    this.name = "RequestBodyError";
    this.status = status;
    this.code = code;
  }
}

export async function readJsonBody(request, maxBytes = DEFAULT_MAX_BODY_BYTES) {
  const contentType = String(request.headers?.get("content-type") || "")
    .split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new RequestBodyError(415, "application_json_required");
  }

  const rawLength = request.headers?.get("content-length");
  if (rawLength !== null && rawLength !== undefined) {
    if (!/^\d+$/.test(String(rawLength))) {
      throw new RequestBodyError(400, "invalid_content_length");
    }
    if (Number(rawLength) > maxBytes) {
      throw new RequestBodyError(413, "request_body_too_large");
    }
  }

  if (!request.body || typeof request.body.getReader !== "function") {
    throw new RequestBodyError(400, "json_body_required");
  }

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) {
        throw new RequestBodyError(400, "invalid_request_body");
      }
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        throw new RequestBodyError(413, "request_body_too_large");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError(400, "invalid_request_body");
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let decoded;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new RequestBodyError(400, "invalid_json_encoding");
  }

  let value;
  try {
    value = JSON.parse(decoded);
  } catch {
    throw new RequestBodyError(400, "invalid_json");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new RequestBodyError(400, "json_object_required");
  }
  return value;
}
