/**
 * Pure publishing domain types and state machine (Phase 5).
 * No server-only imports: safe for UI, API routes, and unit tests.
 */

export const PUBLISHING_PROVIDERS = ["youtube", "tiktok", "instagram", "facebook"] as const;
export type PublishingProvider = (typeof PUBLISHING_PROVIDERS)[number];

export const POST_STATUSES = [
  "draft",
  "scheduled",
  "queued",
  "publishing",
  "published",
  "failed",
  "cancelled",
] as const;
export type PublishPostStatus = (typeof POST_STATUSES)[number];

export const TERMINAL_POST_STATUSES: ReadonlySet<PublishPostStatus> = new Set([
  "published",
  "cancelled",
]);

/**
 * Allowed transitions. `publishing` is claimed atomically from
 * scheduled/queued/draft/failed(retry) — a provider call happens only
 * after the claim succeeds, which is what prevents duplicate posts when
 * the UI double-submits or the cron overlaps an immediate publish.
 */
export const POST_TRANSITIONS: Record<PublishPostStatus, readonly PublishPostStatus[]> = {
  draft: ["scheduled", "queued", "publishing", "cancelled"],
  scheduled: ["queued", "publishing", "cancelled"],
  queued: ["publishing", "cancelled"],
  publishing: ["published", "failed"],
  published: [],
  failed: ["queued", "publishing", "cancelled"],
  cancelled: [],
};

export function canTransition(from: PublishPostStatus, to: PublishPostStatus): boolean {
  return POST_TRANSITIONS[from]?.includes(to) ?? false;
}

/** Failure categories shared with the backend Phase 4 policy vocabulary. */
export type PublishFailureCategory =
  | "provider_not_configured"
  | "needs_reauth"
  | "rate_limited"
  | "provider_error"
  | "invalid_media"
  | "unknown_outcome"
  | "permanent";

export const RETRYABLE_PUBLISH_CATEGORIES: ReadonlySet<PublishFailureCategory> = new Set([
  "rate_limited",
  "provider_error",
]);

export function isRetryablePublishFailure(category: string | null | undefined): boolean {
  return category != null && RETRYABLE_PUBLISH_CATEGORIES.has(category as PublishFailureCategory);
}

/**
 * Deterministic idempotency key for a publish intent. Retrying creation
 * with the same intent returns the existing row (unique constraint) instead
 * of scheduling a second post. The schedule instant is part of the key so
 * deliberately re-scheduling the same clip later is a new intent.
 */
export function buildIdempotencyKey(input: {
  userId: string;
  jobId: string;
  clipFilename: string;
  provider: PublishingProvider;
  presetId?: string | null;
  scheduledAtUtcIso?: string | null;
}): string {
  const parts = [
    input.userId,
    input.jobId,
    input.clipFilename,
    input.provider,
    input.presetId ?? "none",
    input.scheduledAtUtcIso ?? "immediate",
  ];
  return parts.join("|").slice(0, 300);
}

export interface ProviderCapabilities {
  provider: PublishingProvider;
  /** OAuth app credentials are configured on the server. */
  oauthConfigured: boolean;
  /** Direct publishing is implemented and configured. */
  publishingSupported: boolean;
  /** Performance insights ingestion is implemented and configured. */
  insightsSupported: boolean;
  /** Human-readable reason when a capability is unavailable. */
  unavailableReason?: string;
}

export interface PerformanceSnapshotInput {
  metric: string;
  value: number;
  source: string;
  retrievedAt: string;
}
