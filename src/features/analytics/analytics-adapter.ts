/**
 * Pure adapters for Phase 9 predictive analytics (no I/O).
 * Sync records are built exclusively from provider-returned snapshot rows:
 * metrics without a snapshot are omitted (backend stores them unavailable),
 * never zero-filled or estimated.
 */

export type SyncPost = {
  id: string;
  job_id: string;
  clip_filename: string;
  provider: string;
  preset_id?: string | null;
  timezone?: string | null;
  published_at?: string | null;
  provider_post_id?: string | null;
};

export type SyncSnapshot = {
  post_id: string;
  provider: string;
  metric: string;
  value: number;
  source: string;
  retrieved_at: string;
};

export type SyncRecord = {
  platform: string;
  clip_key: string;
  provider_post_id: string | null;
  job_id: string;
  clip_filename: string;
  preset_id: string | null;
  timezone: string;
  published_at: string | null;
  publish_hour_local: number | null;
  metrics: Record<string, number>;
  source: string;
  retrieved_at: string;
};

/** Hour of day (0-23) of an ISO instant in a named IANA timezone; UTC fallback. */
export function hourInZone(iso: string, timeZone: string): number | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || "UTC", hour: "numeric", hourCycle: "h23",
    }).formatToParts(date);
    const raw = parts.find((p) => p.type === "hour")?.value ?? "0";
    const hour = Number.parseInt(raw, 10) % 24;
    return Number.isFinite(hour) ? hour : null;
  } catch {
    return date.getUTCHours();
  }
}

/** Latest snapshot per (post, metric) wins; rows are provider-measured only. */
export function buildSyncRecords(posts: SyncPost[], snapshots: SyncSnapshot[]): SyncRecord[] {
  const latest = new Map<string, SyncSnapshot>();
  for (const row of snapshots) {
    if (typeof row.value !== "number" || !Number.isFinite(row.value) || row.value < 0) continue;
    const key = `${row.post_id}|${row.metric}`;
    const existing = latest.get(key);
    if (!existing || row.retrieved_at > existing.retrieved_at) latest.set(key, row);
  }
  const byPost = new Map<string, SyncSnapshot[]>();
  for (const row of latest.values()) {
    const list = byPost.get(row.post_id) ?? [];
    list.push(row);
    byPost.set(row.post_id, list);
  }
  const records: SyncRecord[] = [];
  for (const post of posts) {
    const rows = byPost.get(post.id);
    if (!rows || rows.length === 0) continue;
    const metrics: Record<string, number> = {};
    let retrievedAt = rows[0].retrieved_at;
    for (const row of rows) {
      metrics[row.metric] = row.value;
      if (row.retrieved_at > retrievedAt) retrievedAt = row.retrieved_at;
    }
    const timezone = post.timezone || "UTC";
    records.push({
      platform: String(post.provider).toLowerCase(),
      clip_key: `${post.job_id}/${post.clip_filename}`,
      provider_post_id: post.provider_post_id ?? null,
      job_id: post.job_id,
      clip_filename: post.clip_filename,
      preset_id: post.preset_id ?? null,
      timezone,
      published_at: post.published_at ?? null,
      publish_hour_local: post.published_at ? hourInZone(post.published_at, timezone) : null,
      metrics,
      source: rows[0].source,
      retrieved_at: retrievedAt,
    });
  }
  return records;
}

export const PREDICT_PLATFORMS = ["youtube", "tiktok", "instagram", "facebook"] as const;

export interface PredictionInput {
  platform: string;
  durationSeconds?: number | null;
  topicsText?: string;
  publishHourLocal?: number | null;
  expectedViews?: number | null;
}

export function buildPredictionRequest(input: PredictionInput): Record<string, unknown> {
  const platform = String(input.platform ?? "").trim().toLowerCase();
  if (!(PREDICT_PLATFORMS as readonly string[]).includes(platform)) {
    throw new Error("Select a platform (youtube, tiktok, instagram, or facebook).");
  }
  const body: Record<string, unknown> = { platform };
  if (input.durationSeconds !== null && input.durationSeconds !== undefined) {
    if (!Number.isFinite(input.durationSeconds) || input.durationSeconds < 0) {
      throw new Error("Duration must be a non-negative number of seconds.");
    }
    body.duration_seconds = input.durationSeconds;
  }
  const topics = String(input.topicsText ?? "")
    .split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 20);
  if (topics.length) body.topics = topics;
  if (input.publishHourLocal !== null && input.publishHourLocal !== undefined) {
    if (!Number.isInteger(input.publishHourLocal) || input.publishHourLocal < 0 || input.publishHourLocal > 23) {
      throw new Error("Publish hour must be an integer between 0 and 23.");
    }
    body.publish_hour_local = input.publishHourLocal;
  }
  if (input.expectedViews !== null && input.expectedViews !== undefined) {
    if (!Number.isFinite(input.expectedViews) || input.expectedViews < 0) {
      throw new Error("Expected views must be a non-negative number.");
    }
    body.expected_views = input.expectedViews;
  }
  return body;
}

export function buildObservationInput(input: {
  variant: string;
  value: number;
  observationId?: string;
}): { variant: string; value: number; observation_id?: string } {
  const variant = String(input.variant ?? "").trim();
  if (!variant) throw new Error("Variant label is required.");
  if (!Number.isFinite(input.value)) throw new Error("Observation value must be a finite number.");
  const body: { variant: string; value: number; observation_id?: string } = { variant, value: input.value };
  const oid = String(input.observationId ?? "").trim();
  if (oid) body.observation_id = oid.slice(0, 120);
  return body;
}

export function formatRate(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "unavailable";
  return value.toFixed(4);
}
