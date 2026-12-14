import { expect, test } from "@playwright/test";
import {
  buildAgentWorkflowCreate,
  buildPublishingQueueBody,
} from "../src/features/agent/agent-config";

const UUID = "11111111-2222-3333-4444-555555555555";
const WORKER = "a".repeat(32);

const base = {
  name: "Weekly clips",
  supabaseJobId: UUID,
  workerJobId: WORKER,
  targetCount: 3,
  approvalPolicy: "manual",
  publishAuthorized: false,
};

test("minimal workflow config uses an existing completed job source", () => {
  const { name, config } = buildAgentWorkflowCreate(base);
  expect(name).toBe("Weekly clips");
  expect(config.source).toEqual({
    type: "existing_job",
    worker_job_id: WORKER,
    supabase_job_id: UUID,
  });
  expect(config.target_count).toBe(3);
  expect(config.approval_policy).toBe("manual");
  expect(config.publish).toBeUndefined();
  expect(config.publish_authorized).toBe(false);
  expect(config.budget).toBeUndefined();
});

test("publication config and explicit authorization are separate, strict fields", () => {
  const withPublish = buildAgentWorkflowCreate({
    ...base,
    approvalPolicy: "auto_publish_explicit",
    publishProvider: "tiktok",
    publishPresetId: "tiktok",
    publishAuthorized: true,
  });
  expect(withPublish.config.publish).toMatchObject({ provider: "tiktok", preset_id: "tiktok" });
  expect(withPublish.config.publish_authorized).toBe(true);

  // Authorization without a provider is rejected, never inferred.
  expect(() => buildAgentWorkflowCreate({ ...base, publishAuthorized: true })).toThrow(/requires a publishing provider/);
  // auto policy alone does not authorize publication preparation.
  const policyOnly = buildAgentWorkflowCreate({ ...base, approvalPolicy: "auto_publish_explicit" });
  expect(policyOnly.config.publish_authorized).toBe(false);
});

test("validation rejects bad counts, budgets, and preset/aspect mismatches", () => {
  expect(() => buildAgentWorkflowCreate({ ...base, targetCount: 0 })).toThrow(/between 1 and 10/);
  expect(() => buildAgentWorkflowCreate({ ...base, budget: { maxRenders: 11 } })).toThrow(/between 0 and 10/);
  expect(() => buildAgentWorkflowCreate({ ...base, exportPreset: "instagram-feed-square", aspectRatio: "9:16" })).toThrow(/requires aspect ratio 1:1/);
  const matched = buildAgentWorkflowCreate({ ...base, exportPreset: "instagram-feed-square", aspectRatio: "1:1", budget: { maxMetadataCalls: 0 } });
  expect(matched.config.export_preset).toBe("instagram-feed-square");
  expect(matched.config.budget).toEqual({ max_metadata_calls: 0 });
});

test("publishing queue body: local schedule maps to schedule mode, anything else drafts", () => {
  const payload = {
    provider: "youtube",
    preset_id: "youtube-shorts",
    caption: "Ship it",
    hashtags: ["build"],
    scheduled_at: "2026-12-20T09:30:00",
    timezone: "Africa/Lagos",
    supabase_job_id: UUID,
    clip_filename: "clip-01.mp4",
    status: "prepared_not_published",
  };
  expect(buildPublishingQueueBody(payload)).toEqual({
    jobId: UUID,
    clipFilename: "clip-01.mp4",
    provider: "youtube",
    presetId: "youtube-shorts",
    caption: "Ship it",
    hashtags: ["build"],
    mode: "schedule",
    scheduledAtLocal: "2026-12-20T09:30",
    timezone: "Africa/Lagos",
  });

  // A UTC-zoned timestamp is never guessed into a local schedule.
  const zoned = buildPublishingQueueBody({ ...payload, scheduled_at: "2026-12-20T09:30:00Z" });
  expect(zoned?.mode).toBe("draft");
  expect(zoned?.scheduledAtLocal).toBeNull();

  // Unprepared or incomplete payloads cannot be queued.
  expect(buildPublishingQueueBody({ ...payload, status: "published" })).toBeNull();
  expect(buildPublishingQueueBody({ ...payload, supabase_job_id: null })).toBeNull();
  expect(buildPublishingQueueBody(null)).toBeNull();
});
