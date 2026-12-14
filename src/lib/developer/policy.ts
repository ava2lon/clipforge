/**
 * Phase 12 developer-platform policy (pure, browser-safe).
 * Mirrors backend `renderer/developer_platform.py`; keep in sync.
 */

export const API_VERSION = "2026-12-14";

export const EVENT_TYPES = [
  "source.received",
  "job.created",
  "job.started",
  "job.completed",
  "job.failed",
  "clips.generated",
  "render.started",
  "render.completed",
  "render.failed",
  "export.completed",
  "publishing.completed",
  "publishing.failed",
  "analytics.updated",
  "approval.required",
  "approval.completed",
  "subscription.created",
  "subscription.updated",
  "subscription.canceled",
  "subscription.expired",
  "payment.succeeded",
  "payment.failed",
  "invoice.created",
  "usage.threshold_reached",
  "entitlement.updated",
  "marketplace.resource.published",
  "marketplace.resource.updated",
  "marketplace.resource.removed",
  "marketplace.purchase.completed",
  "marketplace.purchase.refunded",
  "marketplace.review.created",
  "test.ping",
] as const;
export type DeveloperEventType = (typeof EVENT_TYPES)[number];

export const API_SCOPES = ["read", "execute"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export function isApiScope(value: unknown): value is ApiScope {
  return value === "read" || value === "execute";
}

/** Execute keys may mutate; read keys may only GET. */
export function scopeAllows(scopes: readonly string[], method: string): boolean {
  if (method.toUpperCase() === "GET" || method.toUpperCase() === "HEAD") return scopes.includes("read") || scopes.includes("execute");
  return scopes.includes("execute");
}

/** Bounded webhook retry delays in seconds before attempts 2..6 (mirrors backend). */
export const WEBHOOK_RETRY_DELAYS_SECONDS = [60, 120, 300, 900, 3600, 14400] as const;
export const MAX_WEBHOOK_ATTEMPTS = 6;

export function retryDelaySeconds(attemptsSoFar: number): number | null {
  if (attemptsSoFar < 1 || attemptsSoFar >= MAX_WEBHOOK_ATTEMPTS) return null;
  return WEBHOOK_RETRY_DELAYS_SECONDS[attemptsSoFar - 1] ?? null;
}

const HOST_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const METADATA_HOSTS = new Set(["metadata.google.internal", "metadata", "instance-data"]);

/**
 * Registration-time webhook URL shape check (mirrors backend). HTTPS + 443,
 * no credentials/fragments/IP literals, metadata hosts rejected. Delivery
 * additionally re-validates DNS answers as globally routable and pins the
 * connection — shape alone is never sufficient.
 */
export function validateWebhookUrlShape(value: unknown): boolean {
  if (typeof value !== "string" || !value || value.length > 2048) return false;
  let parsed: URL;
  try { parsed = new URL(value); } catch { return false; }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password || parsed.hash) return false;
  if (parsed.port && parsed.port !== "443") return false;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || METADATA_HOSTS.has(host) || host.endsWith(".internal")) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return false; // IP literal
  if (!host.includes(".")) return false;
  return host.split(".").every((label) => HOST_LABEL.test(label));
}


function ipv4Parts(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.some((n) => n > 255) ? null : parts;
}

function ipv4IsGlobal(ip: string): boolean {
  const parts = ipv4Parts(ip);
  if (!parts) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a >= 224) return false;
  return true;
}

/** True only for globally routable addresses (SSRF guard for webhook delivery). */
export function ipIsGlobal(ip: string): boolean {
  if (ipv4Parts(ip)) return ipv4IsGlobal(ip);
  if (!ip.includes(":")) return false;
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::") return false;
  if (/^f[cd]/.test(lower)) return false;
  if (/^fe[89ab]/.test(lower)) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return ipv4IsGlobal(mapped[1]);
  return true;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export function parsePagination(searchParams: URLSearchParams, defaults = { limit: 50, offset: 0 }): { limit: number; offset: number } {
  const rawLimit = Number(searchParams.get("limit") ?? defaults.limit);
  const rawOffset = Number(searchParams.get("offset") ?? defaults.offset);
  const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.trunc(rawLimit))) : defaults.limit;
  const offset = Number.isFinite(rawOffset) ? Math.min(100000, Math.max(0, Math.trunc(rawOffset))) : defaults.offset;
  return { limit, offset };
}

export function pageMeta(limit: number, offset: number, total: number | null): Record<string, unknown> {
  return { limit, offset, total, has_more: total === null ? null : offset + limit < total };
}

/** Fixed-window rate-limit decision for a per-key counter. */
export function rateWindowDecision(countInWindow: number, limit: number): { allowed: boolean; remaining: number } {
  return { allowed: countInWindow < limit, remaining: Math.max(0, limit - countInWindow - 1) };
}

export type DeveloperErrorCode =
  | "unauthorized" | "insufficient_scope" | "forbidden" | "not_found"
  | "validation_error" | "conflict" | "rate_limited" | "quota_exceeded"
  | "migration_pending" | "upstream_unavailable" | "internal_error";

export function errorEnvelope(code: DeveloperErrorCode, message: string, correlationId: string, extra: Record<string, unknown> = {}) {
  return { error: { code, message, correlation_id: correlationId, ...extra } };
}
