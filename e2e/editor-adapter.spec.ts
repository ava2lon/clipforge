import { expect, test } from "@playwright/test";
import { parseStudioManifest, toClipEditPayload } from "../src/features/editor/adapters/clip-edit-adapter";
import type { ClipEditDraft } from "../src/features/editor/types";

const validClip = {
  name: "clip-01.mp4",
  start: 2,
  end: 10,
  duration: 8,
  score: 0.84,
  virality_score: 82,
  transcript: "A useful opening hook",
  captions: [
    { start: 0.2, end: 0.8, text: "A" },
    { start: 0.8, end: 1.3, text: "useful" },
  ],
  score_factors: { hook_strength: 0.9, context_completeness: 0.8 },
  score_reasons: ["Strong opening hook"],
};

const validDraft: ClipEditDraft = {
  trimStart: 0.5,
  trimEnd: 7.5,
  captions: [{ start: 1, end: 2, text: "  hello world  " }],
  aspectRatio: "9:16",
  captionStyle: "karaoke",
  captionPosition: "bottom",
  transition: "none",
  transitionDuration: 0.5,
  brandTemplate: "classic",
  brandPrimaryColor: "#080b12",
  brandAccentColor: "#FDE047",
  brandFontFamily: "Arial",
};

test("manifest parser keeps valid clip metadata and drops malformed entries", () => {
  const manifest = parseStudioManifest({
    job_id: "job-123",
    source_duration_seconds: 60,
    clips: [
      validClip,
      { ...validClip, name: "../private.mp4" },
      { ...validClip, duration: Number.NaN },
    ],
  });

  expect(manifest.clips).toHaveLength(1);
  expect(manifest.clips[0].name).toBe("clip-01.mp4");
  expect(manifest.clips[0].score_factors?.hook_strength).toBe(0.9);
  expect(manifest.clips[0].score_reasons).toEqual(["Strong opening hook"]);
});

test("manifest parser rejects responses with no valid clips", () => {
  expect(() => parseStudioManifest({ clips: [{ ...validClip, name: "clip.mp4" }] }))
    .toThrow("This job has no valid editable clips in its manifest.");
  expect(() => parseStudioManifest({ clips: "not-an-array" }))
    .toThrow("The Studio manifest response is invalid.");
});

test("manifest parser keeps Phase 1 prompt and score-detail fields when valid", () => {
  const manifest = parseStudioManifest({
    job_id: "job-123",
    source_duration_seconds: 60,
    clips: [{
      ...validClip,
      prompt_match: 0.75,
      prompt_terms_matched: ["dog", 42],
      prompt_intents: ["funny"],
      prompt_explanation: ["matched topic terms: dog"],
      score_explanation: "Score 82/100; strongest signals: hook strength.",
      score_factor_details: {
        hook_strength: { normalized: 0.9, weight: 16, contribution: 14.4 },
        bogus: { normalized: "high", weight: Number.NaN, contribution: 1 },
      },
    }],
  });

  expect(manifest.clips[0].prompt_match).toBe(0.75);
  expect(manifest.clips[0].prompt_terms_matched).toEqual(["dog"]);
  expect(manifest.clips[0].prompt_intents).toEqual(["funny"]);
  expect(manifest.clips[0].prompt_explanation).toEqual(["matched topic terms: dog"]);
  expect(manifest.clips[0].score_explanation).toContain("Score 82/100");
  expect(manifest.clips[0].score_factor_details).toEqual({
    hook_strength: { normalized: 0.9, weight: 16, contribution: 14.4 },
  });
});

test("edit adapter maps the canonical draft to the existing API contract", () => {
  const payload = toClipEditPayload(validDraft, 8);

  expect(payload).toEqual({
    trim_start: 0.5,
    trim_end: 7.5,
    captions: [{ start: 1, end: 2, text: "hello world" }],
    aspect_ratio: "9:16",
    caption_style: "karaoke",
    caption_position: "bottom",
    transition: "none",
    transition_duration: 0,
    brand_template: "classic",
    brand_primary_color: "#080b12",
    brand_accent_color: "#FDE047",
    brand_font_family: "Arial",
  });
});

test("edit adapter rejects invalid trim and caption bounds", () => {
  expect(() => toClipEditPayload({ ...validDraft, trimEnd: 0.2 }, 8))
    .toThrow("Choose a valid trim range");
  expect(() => toClipEditPayload({
    ...validDraft,
    captions: [{ start: 7.9, end: 8.2, text: "outside" }],
  }, 8)).toThrow("Every caption must have a valid time range");
});

test("edit adapter rejects excessive captions and transition duration", () => {
  expect(() => toClipEditPayload({
    ...validDraft,
    captions: Array.from({ length: 301 }, (_, index) => ({
      start: index * 0.01,
      end: index * 0.01 + 0.005,
      text: "word",
    })),
  }, 8)).toThrow("A maximum of 300 caption words is allowed.");
  expect(() => toClipEditPayload({ ...validDraft, transitionDuration: 2 }, 8))
    .toThrow("Transition duration must be between 0 and 1.5 seconds.");
});
