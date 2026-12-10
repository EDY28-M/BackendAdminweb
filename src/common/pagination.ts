export const DEFAULT_QUERY_LIMIT = 200;
export const MAX_QUERY_LIMIT = 500;

export function parseQueryLimit(
  raw?: string | number,
  defaultLimit = DEFAULT_QUERY_LIMIT,
  maxLimit = MAX_QUERY_LIMIT,
): number {
  if (raw === undefined || raw === null || raw === '') {
    return defaultLimit;
  }
  const parsed =
    typeof raw === 'number' ? Math.trunc(raw) : Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return defaultLimit;
  }
  return Math.min(parsed, maxLimit);
}
