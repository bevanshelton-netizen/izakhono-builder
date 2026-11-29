export const MAX_JSON_BODY_BYTES = 64 * 1024;

export function mutationsEnabled(value = process.env.CONTROL_PLANE_MUTATIONS_ENABLED) {
  return value === 'true';
}

export async function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  const rawLength = req.headers?.['content-length'];
  if (rawLength !== undefined) {
    const declaredLength = Number(rawLength);
    if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) {
      const error = new Error('Invalid Content-Length');
      error.statusCode = 400;
      throw error;
    }
    if (declaredLength > maxBytes) {
      const error = new Error('Request body too large');
      error.statusCode = 413;
      throw error;
    }
  }

  const contentType = String(req.headers?.['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    const error = new Error('Content-Type must be application/json');
    error.statusCode = 415;
    throw error;
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.byteLength;
    if (total > maxBytes) {
      const error = new Error('Request body too large');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(bytes);
  }

  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    const error = new Error('Malformed JSON request body');
    error.statusCode = 400;
    throw error;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    const error = new Error('JSON request body must be an object');
    error.statusCode = 400;
    throw error;
  }
  return value;
}
