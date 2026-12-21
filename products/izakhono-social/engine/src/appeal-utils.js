export function parseAppealDecision(value) {
  const action = String(value || '').trim().toLowerCase();
  return action === 'upheld' || action === 'reversed' ? action : null;
}

export function parseAppealPagination(limitValue, offsetValue) {
  const parsedLimit = Number.parseInt(String(limitValue ?? ''), 10);
  const parsedOffset = Number.parseInt(String(offsetValue ?? ''), 10);
  return {
    limit: Math.min(Math.max(Number.isInteger(parsedLimit) && parsedLimit > 0 ? parsedLimit : 50, 1), 100),
    offset: Math.max(Number.isInteger(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0, 0),
  };
}
