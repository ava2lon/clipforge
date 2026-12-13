import type { ClipEditDraft } from "./types";

/** Editing presets mirrored from the backend (renderer/production.py).
 * Applying a preset sets the draft-visible managed fields; the backend
 * re-applies the same values idempotently for fields still at defaults. */
export type EditingPreset = {
  id: string;
  label: string;
  captionStyle: ClipEditDraft["captionStyle"];
  captionPosition: ClipEditDraft["captionPosition"];
  transition: ClipEditDraft["transition"];
  transitionDuration: number;
  audioCleanup: boolean | null;
  audioLoudnessTarget: number;
  audioNoiseReduction: boolean;
  zoomIntensity: number;
  calloutsEnabled: boolean;
  removePauses: boolean;
};

export const EDITING_PRESETS: EditingPreset[] = [
  { id: "podcast", label: "Podcast", captionStyle: "karaoke", captionPosition: "bottom", transition: "fade", transitionDuration: 0.4, audioCleanup: true, audioLoudnessTarget: -16, audioNoiseReduction: true, zoomIntensity: 0.15, calloutsEnabled: false, removePauses: true },
  { id: "interview", label: "Interview", captionStyle: "bold", captionPosition: "bottom", transition: "none", transitionDuration: 0, audioCleanup: true, audioLoudnessTarget: -16, audioNoiseReduction: true, zoomIntensity: 0.1, calloutsEnabled: true, removePauses: false },
  { id: "educational", label: "Educational", captionStyle: "karaoke", captionPosition: "bottom", transition: "fade", transitionDuration: 0.3, audioCleanup: true, audioLoudnessTarget: -16, audioNoiseReduction: true, zoomIntensity: 0.25, calloutsEnabled: true, removePauses: true },
  { id: "documentary", label: "Documentary", captionStyle: "minimal", captionPosition: "bottom", transition: "fade", transitionDuration: 0.8, audioCleanup: true, audioLoudnessTarget: -18, audioNoiseReduction: true, zoomIntensity: 0.2, calloutsEnabled: true, removePauses: false },
  { id: "business", label: "Business", captionStyle: "bold", captionPosition: "bottom", transition: "fade", transitionDuration: 0.3, audioCleanup: true, audioLoudnessTarget: -16, audioNoiseReduction: true, zoomIntensity: 0.35, calloutsEnabled: true, removePauses: true },
  { id: "entertainment", label: "Entertainment", captionStyle: "karaoke", captionPosition: "bottom", transition: "fade", transitionDuration: 0.25, audioCleanup: true, audioLoudnessTarget: -14, audioNoiseReduction: true, zoomIntensity: 0.55, calloutsEnabled: true, removePauses: true },
  { id: "fast-paced", label: "Fast-paced social", captionStyle: "bold", captionPosition: "bottom", transition: "fade", transitionDuration: 0.15, audioCleanup: true, audioLoudnessTarget: -14, audioNoiseReduction: true, zoomIntensity: 0.7, calloutsEnabled: true, removePauses: true },
];

export function getEditingPreset(id: string | undefined): EditingPreset | null {
  return EDITING_PRESETS.find((preset) => preset.id === id) ?? null;
}

export function applyEditingPresetToDraft(draft: ClipEditDraft, presetId: string): ClipEditDraft {
  const preset = getEditingPreset(presetId);
  if (!preset) throw new Error(`Unknown editing preset: ${presetId}`);
  return {
    ...draft,
    editingPreset: preset.id,
    captionStyle: preset.captionStyle,
    captionPosition: preset.captionPosition,
    transition: preset.transition,
    transitionDuration: preset.transitionDuration,
    audioCleanup: preset.audioCleanup,
    audioLoudnessTarget: preset.audioLoudnessTarget,
    audioNoiseReduction: preset.audioNoiseReduction,
    zoomIntensity: preset.zoomIntensity,
    calloutsEnabled: preset.calloutsEnabled,
    removePauses: preset.removePauses,
  };
}
