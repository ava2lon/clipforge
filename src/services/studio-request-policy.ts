const RETRYABLE_GET_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

export function shouldRetryStudioRequest(method: string, status: number): boolean {
  return method.toUpperCase() === "GET" && RETRYABLE_GET_STATUSES.has(status);
}

export function getStudioRetryDelayMs(
  retryAfter: string | null,
  attempt: number,
  now = Date.now(),
): number {
  const exponentialDelay = Math.min(250 * (2 ** Math.max(0, attempt - 1)), 2_000);
  if (!retryAfter) return exponentialDelay;

  const seconds = Number(retryAfter);
  const retryAt = Number.isFinite(seconds)
    ? now + Math.max(0, seconds) * 1_000
    : Date.parse(retryAfter);
  if (!Number.isFinite(retryAt)) return exponentialDelay;

  return Math.min(2_000, Math.max(0, retryAt - now));
}
