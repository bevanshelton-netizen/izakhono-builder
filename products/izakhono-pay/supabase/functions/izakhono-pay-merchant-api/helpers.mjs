export function isAllowedOrigin(origin, allowedOrigin) {
  return !origin || origin === allowedOrigin;
}

export function parseTransactionLimit(value) {
  if (value === null || value === undefined || value === "") return 25;
  if (!/^\d+$/.test(String(value))) throw new Error("invalid_limit");
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error("invalid_limit");
  return limit;
}

export function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
}
