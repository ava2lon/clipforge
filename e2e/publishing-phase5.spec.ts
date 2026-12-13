import { expect, test } from "@playwright/test";
import {
  buildIdempotencyKey,
  canTransition,
  isRetryablePublishFailure,
} from "../src/lib/publishing/types";
import {
  isValidTimeZone,
  utcIsoToZonedInputValue,
  zonedTimeToUtcIso,
} from "../src/lib/publishing/timezone";
import { getExportPreset } from "../src/features/editor/export-presets";

test("post state machine allows lifecycle and blocks terminal exits", () => {
  expect(canTransition("draft", "scheduled")).toBe(true);
  expect(canTransition("scheduled", "publishing")).toBe(true);
  expect(canTransition("publishing", "published")).toBe(true);
  expect(canTransition("publishing", "failed")).toBe(true);
  expect(canTransition("failed", "publishing")).toBe(true);
  expect(canTransition("scheduled", "cancelled")).toBe(true);
  expect(canTransition("published", "publishing")).toBe(false);
  expect(canTransition("published", "cancelled")).toBe(false);
  expect(canTransition("cancelled", "scheduled")).toBe(false);
  expect(canTransition("publishing", "cancelled")).toBe(false);
});

test("idempotency key is stable and schedule-sensitive", () => {
  const base = {
    userId: "u1", jobId: "j1", clipFilename: "clip-01.mp4",
    provider: "youtube" as const, presetId: "youtube-shorts",
    scheduledAtUtcIso: "2026-01-01T10:00:00.000Z",
  };
  expect(buildIdempotencyKey(base)).toBe(buildIdempotencyKey({ ...base }));
  expect(buildIdempotencyKey(base)).not.toBe(
    buildIdempotencyKey({ ...base, scheduledAtUtcIso: "2026-01-02T10:00:00.000Z" }),
  );
});

test("only bounded categories are safely retryable", () => {
  expect(isRetryablePublishFailure("rate_limited")).toBe(true);
  expect(isRetryablePublishFailure("provider_error")).toBe(true);
  expect(isRetryablePublishFailure("unknown_outcome")).toBe(false);
  expect(isRetryablePublishFailure("needs_reauth")).toBe(false);
  expect(isRetryablePublishFailure(null)).toBe(false);
});

test("timezone conversion handles zones, DST, and round trips", () => {
  // Africa/Lagos is UTC+1 year round.
  expect(zonedTimeToUtcIso("2026-06-01T12:00", "Africa/Lagos")).toBe("2026-06-01T11:00:00.000Z");
  // America/New_York: EDT (UTC-4) in June, EST (UTC-5) in January.
  expect(zonedTimeToUtcIso("2026-06-01T12:00", "America/New_York")).toBe("2026-06-01T16:00:00.000Z");
  expect(zonedTimeToUtcIso("2026-01-15T12:00", "America/New_York")).toBe("2026-01-15T17:00:00.000Z");
  expect(zonedTimeToUtcIso("2026-06-01T12:00", "UTC")).toBe("2026-06-01T12:00:00.000Z");
  expect(utcIsoToZonedInputValue("2026-06-01T11:00:00.000Z", "Africa/Lagos")).toBe("2026-06-01T12:00");
  expect(isValidTimeZone("Africa/Lagos")).toBe(true);
  expect(isValidTimeZone("Not/AZone")).toBe(false);
  expect(() => zonedTimeToUtcIso("not-a-date", "UTC")).toThrow();
});

test("frontend preset limits mirror the backend catalog", () => {
  expect(getExportPreset("youtube-shorts")?.maxDurationSeconds).toBe(180);
  expect(getExportPreset("tiktok")?.maxDurationSeconds).toBe(600);
  expect(getExportPreset("tiktok")?.maxFileBytes).toBe(2_000_000_000);
  expect(getExportPreset("youtube-landscape")?.maxDurationSeconds).toBeNull();
  expect(getExportPreset("unknown")).toBeUndefined();
});
