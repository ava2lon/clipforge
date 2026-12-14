import { expect, test } from "@playwright/test";
import {
  buildObservationInput,
  buildPredictionRequest,
  buildSyncRecords,
  hourInZone,
} from "../src/features/analytics/analytics-adapter";

const post = {
  id: "post-1",
  job_id: "11111111-2222-3333-4444-555555555555",
  clip_filename: "clip-01.mp4",
  provider: "youtube",
  preset_id: "youtube-shorts",
  timezone: "Africa/Lagos",
  published_at: "2026-12-14T18:30:00.000Z",
  provider_post_id: "vid-1",
};

test("sync records take latest snapshot per metric and omit missing metrics", () => {
  const records = buildSyncRecords([post], [
    { post_id: "post-1", provider: "youtube", metric: "views", value: 100, source: "YT Analytics", retrieved_at: "2026-12-15T00:00:00Z" },
    { post_id: "post-1", provider: "youtube", metric: "views", value: 250, source: "YT Analytics", retrieved_at: "2026-12-16T00:00:00Z" },
    { post_id: "post-1", provider: "youtube", metric: "likes", value: 12, source: "YT Analytics", retrieved_at: "2026-12-15T00:00:00Z" },
    { post_id: "post-1", provider: "youtube", metric: "shares", value: -1, source: "YT Analytics", retrieved_at: "2026-12-15T00:00:00Z" },
  ]);
  expect(records).toHaveLength(1);
  expect(records[0].metrics).toEqual({ views: 250, likes: 12 });
  expect(records[0].retrieved_at).toBe("2026-12-16T00:00:00Z");
  expect(records[0].clip_key).toBe("11111111-2222-3333-4444-555555555555/clip-01.mp4");
  // No snapshot rows -> no record (never a fabricated zero row).
  expect(buildSyncRecords([post], [])).toHaveLength(0);
});

test("publish hour uses the post timezone, not UTC", () => {
  expect(hourInZone("2026-12-14T18:30:00.000Z", "Africa/Lagos")).toBe(19);
  expect(hourInZone("2026-12-14T18:30:00.000Z", "UTC")).toBe(18);
  expect(hourInZone("not-a-date", "UTC")).toBeNull();
});

test("prediction request validation and normalization", () => {
  expect(buildPredictionRequest({ platform: " YouTube ", durationSeconds: 35, topicsText: "Pricing, pricing , Founder Stories", publishHourLocal: 18 }))
    .toEqual({ platform: "youtube", duration_seconds: 35, topics: ["pricing", "pricing", "founder stories"], publish_hour_local: 18 });
  expect(() => buildPredictionRequest({ platform: "myspace" })).toThrow(/platform/);
  expect(() => buildPredictionRequest({ platform: "youtube", publishHourLocal: 24 })).toThrow(/Publish hour/);
  expect(buildPredictionRequest({ platform: "tiktok" })).toEqual({ platform: "tiktok" });
});

test("observation builder validates variant and value", () => {
  expect(buildObservationInput({ variant: " B ", value: 12.5, observationId: "post-9" }))
    .toEqual({ variant: "B", value: 12.5, observation_id: "post-9" });
  expect(() => buildObservationInput({ variant: "", value: 1 })).toThrow(/Variant/);
  expect(() => buildObservationInput({ variant: "A", value: Number.NaN })).toThrow(/finite/);
});
