import { expect, test } from "@playwright/test";
import {
  phase2FieldsFromPayload,
  toClipEditPayload,
  validateClipEditDraft,
} from "../src/features/editor/adapters/clip-edit-adapter";
import {
  activeCaptionIndex,
  captionGroupAround,
  clampTrimRange,
  formatTimestamp,
  searchCaptionIndexes,
  timeAtFraction,
} from "../src/features/editor/timeline";
import type { ClipEditDraft, ClipEditPayload } from "../src/features/editor/types";

const baseDraft: ClipEditDraft = {
  trimStart: 1,
  trimEnd: 9,
  captions: [
    { start: 1.2, end: 1.7, text: "Hello" },
    { start: 1.8, end: 2.4, text: "world" },
    { start: 3.0, end: 3.6, text: "Again." },
  ],
  aspectRatio: "9:16",
  captionStyle: "karaoke",
  captionPosition: "bottom",
  transition: "fade",
  transitionDuration: 0.5,
  brandTemplate: "classic",
  brandPrimaryColor: "#080b12",
  brandAccentColor: "#FDE047",
  brandFontFamily: "Arial",
};

test("Phase 2 fields round-trip through the payload adapter", () => {
  const draft: ClipEditDraft = {
    ...baseDraft,
    reframingMode: "manual",
    reframingFocusX: 0.25,
    reframingFocusY: 0.75,
    captionFontScale: 1.3,
    captionTextColor: "#FFEE00",
    captionBackgroundColor: "transparent",
    audioCleanup: true,
    audioLoudnessTarget: -14,
    audioNoiseReduction: false,
    brollPlacements: [
      { asset_index: 0, start: 1, end: 3, source_start: 0.5, muted: false, volume: 0.4 },
    ],
  };
  const payload = toClipEditPayload(draft, 12);
  expect(payload.reframing_mode).toBe("manual");
  expect(payload.caption_font_scale).toBe(1.3);
  expect(payload.caption_background_color).toBe("transparent");
  expect(payload.audio_loudness_target).toBe(-14);
  expect(payload.broll_placements).toEqual([
    { asset_index: 0, start: 1, end: 3, source_start: 0.5, muted: false, volume: 0.4 },
  ]);

  const hydrated = phase2FieldsFromPayload(payload);
  expect(hydrated.reframingMode).toBe("manual");
  expect(hydrated.audioNoiseReduction).toBe(false);
  expect(hydrated.brollPlacements).toHaveLength(1);
});

test("legacy payloads hydrate to no Phase 2 fields", () => {
  const legacy = { ...baseDraft } as unknown as ClipEditPayload;
  const payload: ClipEditPayload = {
    trim_start: 1, trim_end: 9, captions: [], aspect_ratio: "9:16",
    caption_style: "karaoke", caption_position: "bottom", transition: "none",
    transition_duration: 0, brand_template: "classic",
    brand_primary_color: "#080b12", brand_accent_color: "#FDE047", brand_font_family: "Arial",
  };
  void legacy;
  expect(phase2FieldsFromPayload(payload)).toEqual({});
  // A draft without Phase 2 fields emits no Phase 2 payload keys.
  const emitted = toClipEditPayload(baseDraft, 12);
  expect(emitted.reframing_mode).toBeUndefined();
  expect(emitted.broll_placements).toBeUndefined();
});

test("validation rejects conflicting Phase 2 settings", () => {
  expect(validateClipEditDraft(baseDraft, 12)).toEqual([]);
  expect(validateClipEditDraft({ ...baseDraft, reframingMode: "manual" }, 12)
    .some((message) => message.includes("Manual reframing"))).toBe(true);
  expect(validateClipEditDraft({ ...baseDraft, captionFontScale: 2 }, 12)
    .some((message) => message.includes("font scale"))).toBe(true);
  expect(validateClipEditDraft({ ...baseDraft, audioLoudnessTarget: -30 }, 12)
    .some((message) => message.includes("LUFS"))).toBe(true);
  expect(validateClipEditDraft({ ...baseDraft, captionTextColor: "red" }, 12)
    .some((message) => message.includes("HEX"))).toBe(true);
  expect(validateClipEditDraft(
    { ...baseDraft, brollPlacements: [
      { asset_index: 0, start: 0, end: 3 },
      { asset_index: 1, start: 2, end: 4 },
    ] }, 12).some((message) => message.includes("overlap"))).toBe(true);
  expect(validateClipEditDraft(
    { ...baseDraft, trimEnd: 3, transitionDuration: 1.5 }, 12)
    .some((message) => message.includes("half the trimmed"))).toBe(true);
  expect(() => toClipEditPayload({ ...baseDraft, reframingMode: "manual" }, 12))
    .toThrow("Manual reframing requires");
});

test("timeline helpers clamp, convert, and search deterministically", () => {
  expect(clampTrimRange(-1, 20, 10)).toEqual([0, 10]);
  expect(clampTrimRange(9.9, 10, 10)).toEqual([9.75, 10]);
  expect(timeAtFraction(0.5, 12)).toBe(6);
  expect(timeAtFraction(2, 12)).toBe(12);
  expect(formatTimestamp(65.4)).toBe("1:05.4");
  expect(formatTimestamp(3)).toBe("0:03.0");
  expect(searchCaptionIndexes(baseDraft.captions, "WORLD")).toEqual([1]);
  expect(searchCaptionIndexes(baseDraft.captions, "  ")).toEqual([]);
  expect(activeCaptionIndex(baseDraft.captions, 1.9)).toBe(1);
  expect(activeCaptionIndex(baseDraft.captions, 2.9)).toBe(-1);
  expect(captionGroupAround(baseDraft.captions, 0).map((caption) => caption.text))
    .toEqual(["Hello", "world"]);
  expect(captionGroupAround(baseDraft.captions, 2).map((caption) => caption.text))
    .toEqual(["Again."]);
});
