export function parseAllowedOrigins(raw = process.env.CORS_ORIGINS): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

type CorsOriginCallback = (err: Error | null, origin?: boolean) => void;

export function corsOriginValidator(
  requestOrigin: string | undefined,
  callback: CorsOriginCallback,
): void {
  // Non-browser clients (curl, server-to-server, same-origin requests) omit Origin.
  if (!requestOrigin) {
    callback(null, true);
    return;
  }

  const allowlist = parseAllowedOrigins();
  if (process.env.NODE_ENV === 'production') {
    callback(null, allowlist.includes(requestOrigin));
    return;
  }

  if (allowlist.length > 0) {
    callback(null, allowlist.includes(requestOrigin));
    return;
  }

  // Reflect request origin in development so credentials: true stays valid in browsers.
  callback(null, true);
}
