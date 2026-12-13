import { expect, test } from "@playwright/test";
import { parseStudioManifest, toClipEditPayload } from "../src/features/editor/adapters/clip-edit-adapter";
import type { ClipEditDraft } from "../src/features/editor/types";

const baseClip = {
  name: "clip-01.mp4",
  start: 2,
  end: 30,
  duration: 28,
  score: 82,
  virality_score: 82,
  transcript: "How does compound interest actually work for beginners everywhere?",
  captions: [{ start: 0.2, end: 0.8, text: "How" }],
};

const draft: ClipEditDraft = {
  trimStart: 0,
  trimEnd: 8,
  captions: [{ start: 0.2, end: 0.8, text: "How" }],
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

test("Phase 6 intelligence and generated metadata are parsed defensively", () => {
  const manifest = parseStudioManifest({
    job_id: "job-123",
    source_duration_seconds: 60,
    analysis: { intelligence: { providers: { http_configured: false } } },
    clips: [{
      ...baseClip,
      confidence: 0.72,
      audience: "students",
      audience_adjustment: 2.4,
      tone: "informative",
      prompt_synonyms_matched: ["kids ~ children"],
      prompt_unsupported_requests: ["Visual person identification is not supported"],
      intelligence: {
        narrative: { type: "educational", completeness_score: 0.81, completeness_issues: ["ends_mid_phrase"] },
        topics: ["interest", "beginners"],
        audience_scores: { students: 0.9, creators: "high" },
        missing_signals: ["speaker_diarization", "visual_analysis"],
        speakers: { labels: ["SPEAKER_00"], change_count: 1, diarization_available: true },
        visual: { available: true, face_presence_ratio: 0.5, mean_activity: 0.2, samples: 4 },
        platform_suitability: { aspect_ratio: "9:16", suitable_presets: ["tiktok"] },
      },
      generated_metadata: {
        title: "How does compound interest actually work",
        hook: "How does compound interest actually work for beginners?",
        description: "Compound interest explained step by step.",
        hashtags: ["#money"],
        suggested_audience: "students",
        narrative_type: "educational",
        tone: "informative",
        platform_copy: { tiktok: { caption: "Compound interest explained #money", hashtags: ["#money"] } },
      },
    }],
  });

  const clip = manifest.clips[0];
  expect(clip.confidence).toBe(0.72);
  expect(clip.audience).toBe("students");
  expect(clip.audience_adjustment).toBe(2.4);
  expect(clip.prompt_synonyms_matched).toEqual(["kids ~ children"]);
  expect(clip.prompt_unsupported_requests).toHaveLength(1);
  expect(clip.intelligence?.narrative?.type).toBe("educational");
  expect(clip.intelligence?.narrative?.completeness_score).toBeCloseTo(0.81);
  // malformed numeric entries are dropped, valid siblings kept
  expect(clip.intelligence?.audience_scores).toEqual({ students: 0.9 });
  expect(clip.intelligence?.missing_signals).toContain("visual_analysis");
  expect(clip.intelligence?.visual?.face_presence_ratio).toBe(0.5);
  expect(clip.generated_metadata?.title).toContain("compound interest");
  expect(clip.generated_metadata?.platform_copy?.tiktok?.caption).toContain("#money");
});

test("malformed Phase 6 fields never break legacy clip parsing", () => {
  const manifest = parseStudioManifest({
    job_id: "job-123",
    source_duration_seconds: 60,
    clips: [{
      ...baseClip,
      confidence: "high",
      audience_adjustment: "lots",
      intelligence: "not-an-object",
      generated_metadata: [1, 2, 3],
    }],
  });
  expect(manifest.clips).toHaveLength(1);
  expect(manifest.clips[0].confidence).toBeUndefined();
  expect(manifest.clips[0].intelligence).toBeUndefined();
  expect(manifest.clips[0].generated_metadata).toBeUndefined();
  expect(manifest.clips[0].score).toBe(82);
});

test("edit payload remains the legacy Phase 2 shape without Phase 6 fields", () => {
  const payload = toClipEditPayload(draft, 28) as unknown as Record<string, unknown>;
  expect(payload.audience).toBeUndefined();
  expect(payload.tone).toBeUndefined();
  expect(payload.trim_end).toBe(8);
  expect(payload.aspect_ratio).toBe("9:16");
});
