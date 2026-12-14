/**
 * Apply an installed marketplace payload to the canonical Studio draft.
 * Pure field mapping through the same fields the existing preset adapters
 * write; unknown/custom payloads never set a backend editing_preset id
 * unless it is one of the known catalogue presets.
 */
import type { ClipEditDraft } from "@/features/editor/types";

const KNOWN_EDITING_PRESETS = ["podcast", "interview", "educational", "documentary", "business", "entertainment", "fast-paced"];

function str(value: unknown): string | undefined { return typeof value === "string" ? value : undefined; }
function num(value: unknown): number | undefined { return typeof value === "number" && Number.isFinite(value) ? value : undefined; }
function bool(value: unknown): boolean | undefined { return typeof value === "boolean" ? value : undefined; }

export function applyMarketplacePayloadToDraft(draft: ClipEditDraft, category: string, payload: Record<string, unknown>): ClipEditDraft {
  const next: ClipEditDraft = { ...draft };
  if (category === "editing_preset") {
    const presetId = str(payload.presetId);
    if (presetId && KNOWN_EDITING_PRESETS.includes(presetId)) next.editingPreset = presetId;
    else next.editingPreset = undefined;
    if (str(payload.captionStyle)) next.captionStyle = payload.captionStyle as ClipEditDraft["captionStyle"];
    if (str(payload.captionPosition)) next.captionPosition = payload.captionPosition as ClipEditDraft["captionPosition"];
    if (str(payload.transition)) next.transition = payload.transition as ClipEditDraft["transition"];
    const td = num(payload.transitionDuration); if (td !== undefined) next.transitionDuration = td;
    const ac = bool(payload.audioCleanup); if (ac !== undefined) next.audioCleanup = ac;
    const loud = num(payload.audioLoudnessTarget); if (loud !== undefined) next.audioLoudnessTarget = loud;
    const noise = bool(payload.audioNoiseReduction); if (noise !== undefined) next.audioNoiseReduction = noise;
    const zoom = num(payload.zoomIntensity); if (zoom !== undefined) next.zoomIntensity = zoom;
    const callouts = bool(payload.calloutsEnabled); if (callouts !== undefined) next.calloutsEnabled = callouts;
    const pauses = bool(payload.removePauses); if (pauses !== undefined) next.removePauses = pauses;
  } else if (category === "caption_style") {
    if (str(payload.captionStyle)) next.captionStyle = payload.captionStyle as ClipEditDraft["captionStyle"];
    if (str(payload.captionPosition)) next.captionPosition = payload.captionPosition as ClipEditDraft["captionPosition"];
    const scale = num(payload.captionFontScale); if (scale !== undefined) next.captionFontScale = scale;
    if ("captionTextColor" in payload) next.captionTextColor = (payload.captionTextColor as string | null) ?? null;
    if ("captionBackgroundColor" in payload) next.captionBackgroundColor = (payload.captionBackgroundColor as string | null) ?? null;
  } else if (category === "brand_kit") {
    if (str(payload.brandTemplate)) next.brandTemplate = payload.brandTemplate as ClipEditDraft["brandTemplate"];
    const bpc = str(payload.brandPrimaryColor); if (bpc !== undefined) next.brandPrimaryColor = bpc;
    const bac = str(payload.brandAccentColor); if (bac !== undefined) next.brandAccentColor = bac;
    if (str(payload.brandFontFamily)) next.brandFontFamily = payload.brandFontFamily as ClipEditDraft["brandFontFamily"];
    const intro = str(payload.brandIntroText); if (intro !== undefined) next.brandIntroText = intro;
    const outro = str(payload.brandOutroText); if (outro !== undefined) next.brandOutroText = outro;
    const is = num(payload.brandIntroSeconds); if (is !== undefined) next.brandIntroSeconds = is;
    const os = num(payload.brandOutroSeconds); if (os !== undefined) next.brandOutroSeconds = os;
  } else if (category === "export_config") {
    if (str(payload.aspectRatio)) next.aspectRatio = payload.aspectRatio as ClipEditDraft["aspectRatio"];
  }
  return next;
}
