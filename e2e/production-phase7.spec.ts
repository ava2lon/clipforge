import { expect, test } from "@playwright/test";
import { phase2FieldsFromPayload, toClipEditPayload, validateClipEditDraft } from "../src/features/editor/adapters/clip-edit-adapter";
import { applyEditingPresetToDraft } from "../src/features/editor/editing-presets";
import type { ClipEditDraft } from "../src/features/editor/types";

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

test("legacy draft payload omits every Phase 7 field", () => {
  const payload = toClipEditPayload(draft, 28);
  expect(payload).not.toHaveProperty("editing_preset");
  expect(payload).not.toHaveProperty("zoom_intensity");
  expect(payload).not.toHaveProperty("music_url");
  expect(payload).not.toHaveProperty("generated_placements");
  expect(payload).not.toHaveProperty("remove_pauses");
});

test("editing preset applies real draft-visible settings", () => {
  const applied = applyEditingPresetToDraft(draft, "fast-paced");
  expect(applied.editingPreset).toBe("fast-paced");
  expect(applied.captionStyle).toBe("bold");
  expect(applied.transition).toBe("fade");
  expect(applied.zoomIntensity).toBe(0.7);
  expect(applied.removePauses).toBe(true);
  expect(applied.audioLoudnessTarget).toBe(-14);
  expect(() => applyEditingPresetToDraft(draft, "nope")).toThrow(/Unknown editing preset/);
});

test("Phase 7 fields emit only when defined and validate ranges", () => {
  const production: ClipEditDraft = {
    ...draft,
    zoomIntensity: 0.4,
    calloutsEnabled: true,
    brandIntroText: "Show",
    removePauses: true,
    audioClarity: true,
    generatedPlacements: [{ visual_index: 0, start: 1, end: 3 }],
  };
  const payload = toClipEditPayload(production, 28);
  expect(payload.zoom_intensity).toBe(0.4);
  expect(payload.callouts_enabled).toBe(true);
  expect(payload.brand_intro_text).toBe("Show");
  expect(payload.remove_pauses).toBe(true);
  expect(payload.audio_clarity).toBe(true);
  expect(payload.generated_placements).toEqual([{ visual_index: 0, start: 1, end: 3 }]);

  expect(validateClipEditDraft({ ...production, zoomIntensity: 1.5 }, 28).join(" ")).toMatch(/Zoom intensity/);
  expect(validateClipEditDraft({ ...production, generatedPlacements: [
    { visual_index: 0, start: 1, end: 3 },
    { visual_index: 0, start: 2, end: 4 },
  ] }, 28).join(" ")).toMatch(/must not overlap/);
  expect(validateClipEditDraft({ ...production, trimEnd: 5, brandIntroSeconds: 3, brandOutroText: "Bye", brandOutroSeconds: 3 }, 28).join(" ")).toMatch(/leave at least 1 second/);
});

test("music_url is emitted trimmed and omitted when blank; saved settings hydrate Phase 7 fields", () => {
  const withMusic = toClipEditPayload({ ...draft, musicUrl: " https://example.supabase.co/music.mp3?token=x " }, 28);
  expect(withMusic.music_url).toBe("https://example.supabase.co/music.mp3?token=x");
  const blank = toClipEditPayload({ ...draft, musicUrl: "   " }, 28);
  expect(blank).not.toHaveProperty("music_url");

  const fields = phase2FieldsFromPayload({
    ...toClipEditPayload(draft, 28),
    editing_preset: "business",
    zoom_intensity: 0.35,
    remove_pauses: true,
    generated_placements: [{ visual_index: 1, start: 0, end: 2 }],
  });
  expect(fields.editingPreset).toBe("business");
  expect(fields.zoomIntensity).toBe(0.35);
  expect(fields.removePauses).toBe(true);
  expect(fields.generatedPlacements).toEqual([{ visual_index: 1, start: 0, end: 2 }]);
  // music_url never hydrates back into the draft
  expect(fields.musicUrl).toBeUndefined();
});
