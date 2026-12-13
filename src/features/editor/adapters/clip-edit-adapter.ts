import type {
  BrollPlacement,
  ClipEditDraft,
  ClipEditPayload,
  StudioManifest,
  StudioManifestBrollPlacement,
  StudioManifestCaption,
  StudioManifestClip,
  StudioManifestRender,
} from "../types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseCaption(value: unknown): StudioManifestCaption | null {
  if (!isRecord(value) || !finite(value.start) || !finite(value.end) || typeof value.text !== "string") {
    return null;
  }
  if (value.start < 0 || value.end <= value.start) return null;
  return { start: value.start, end: value.end, text: value.text };
}

/**
 * Runtime boundary for the worker manifest. Worker/API JSON is untrusted;
 * malformed clips are rejected before they reach the editor UI.
 */
export function parseStudioManifest(value: unknown): StudioManifest {
  if (!isRecord(value) || !Array.isArray(value.clips)) {
    throw new Error("The Studio manifest response is invalid.");
  }

  const clips: StudioManifestClip[] = [];
  for (const item of value.clips) {
    if (!isRecord(item)
      || typeof item.name !== "string"
      || !/^clip-\d{2}\.mp4$/.test(item.name)
      || !finite(item.start)
      || !finite(item.end)
      || !finite(item.duration)
      || !finite(item.score)
      || !finite(item.virality_score)
      || typeof item.transcript !== "string") {
      continue;
    }

    const captions = Array.isArray(item.captions)
      ? item.captions.map(parseCaption).filter((caption): caption is StudioManifestCaption => caption !== null)
      : [];

    const scoreFactors = isRecord(item.score_factors)
      ? Object.fromEntries(Object.entries(item.score_factors).filter((entry): entry is [string, number] => finite(entry[1])))
      : undefined;

    const stringList = (value: unknown): string[] | undefined =>
      Array.isArray(value)
        ? value.filter((entry): entry is string => typeof entry === "string").map((entry) => entry.slice(0, 200)).slice(0, 12)
        : undefined;

    const factorDetails = isRecord(item.score_factor_details)
      ? Object.fromEntries(
          Object.entries(item.score_factor_details).flatMap(([name, detail]): [string, { normalized: number; weight: number; contribution: number }][] =>
            isRecord(detail) && finite(detail.normalized) && finite(detail.weight) && finite(detail.contribution)
              ? [[name, { normalized: detail.normalized, weight: detail.weight, contribution: detail.contribution }]]
              : []),
        )
      : undefined;

    const promptTerms = stringList(item.prompt_terms_matched);
    const promptIntents = stringList(item.prompt_intents);
    const promptExplanation = stringList(item.prompt_explanation);

    const brollPlacements: StudioManifestBrollPlacement[] = Array.isArray(item.broll_placements)
      ? item.broll_placements.flatMap((placement) =>
          isRecord(placement)
          && Number.isInteger(placement.asset_index)
          && (placement.asset_index as number) >= 0
          && finite(placement.start)
          && finite(placement.duration)
          && (placement.start as number) >= 0
          && (placement.duration as number) > 0
            ? [{ asset_index: placement.asset_index as number, start: placement.start as number, duration: placement.duration as number }]
            : [])
      : [];

    const render: StudioManifestRender | undefined = isRecord(item.render)
      && finite(item.render.width) && finite(item.render.height) && finite(item.render.fps)
      && typeof item.render.aspect_ratio === "string" && finite(item.render.duration_seconds)
      ? {
          width: item.render.width as number,
          height: item.render.height as number,
          fps: item.render.fps as number,
          aspect_ratio: item.render.aspect_ratio as string,
          duration_seconds: item.render.duration_seconds as number,
        }
      : undefined;

    clips.push({
      name: item.name,
      start: item.start,
      end: item.end,
      duration: item.duration,
      score: item.score,
      virality_score: item.virality_score,
      transcript: item.transcript,
      captions,
      ...(scoreFactors ? { score_factors: scoreFactors } : {}),
      ...(Array.isArray(item.score_reasons)
        ? { score_reasons: item.score_reasons.filter((reason): reason is string => typeof reason === "string").slice(0, 12) }
        : {}),
      ...(factorDetails && Object.keys(factorDetails).length ? { score_factor_details: factorDetails } : {}),
      ...(typeof item.score_explanation === "string" ? { score_explanation: item.score_explanation.slice(0, 500) } : {}),
      ...(finite(item.prompt_match) ? { prompt_match: item.prompt_match } : {}),
      ...(promptTerms ? { prompt_terms_matched: promptTerms } : {}),
      ...(promptIntents ? { prompt_intents: promptIntents } : {}),
      ...(promptExplanation ? { prompt_explanation: promptExplanation } : {}),
      ...(brollPlacements.length ? { broll_placements: brollPlacements } : {}),
      ...(render ? { render } : {}),
    });
  }

  if (clips.length === 0) throw new Error("This job has no valid editable clips in its manifest.");

  return {
    job_id: typeof value.job_id === "string" ? value.job_id : "",
    source_duration_seconds: finite(value.source_duration_seconds) ? value.source_duration_seconds : 0,
    clips,
    ...(isRecord(value.analysis) ? { analysis: value.analysis } : {}),
  };
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * Validate a canonical draft against the backend Phase 2 contract.
 * Returns human-readable errors; an empty array means the draft can save.
 */
export function validateClipEditDraft(draft: ClipEditDraft, clipDuration: number): string[] {
  const errors: string[] = [];
  const { trimStart, trimEnd, captions } = draft;
  const trimValid = finite(trimStart) && finite(trimEnd) && trimStart >= 0
    && trimEnd <= clipDuration + 0.05 && trimEnd - trimStart >= 0.25;
  if (!trimValid) {
    errors.push("Choose a valid trim range of at least 0.25 seconds within the clip.");
  }
  if (!Array.isArray(captions) || captions.length > 300) {
    errors.push("A maximum of 300 caption words is allowed.");
  } else if (captions.some((caption) => !finite(caption.start) || !finite(caption.end)
    || caption.start < 0 || caption.end <= caption.start || caption.end > clipDuration + 0.05)) {
    errors.push("Every caption must have a valid time range within the clip.");
  }
  if (!finite(draft.transitionDuration) || draft.transitionDuration < 0 || draft.transitionDuration > 1.5) {
    errors.push("Transition duration must be between 0 and 1.5 seconds.");
  } else if (draft.transition === "fade" && trimValid && draft.transitionDuration > (trimEnd - trimStart) / 2) {
    errors.push("Transition duration must not exceed half the trimmed clip duration.");
  }
  if (draft.reframingMode !== undefined && !["auto", "center", "manual"].includes(draft.reframingMode)) {
    errors.push("Reframing mode must be auto, center, or manual.");
  }
  for (const [label, value] of [["reframing_focus_x", draft.reframingFocusX], ["reframing_focus_y", draft.reframingFocusY]] as const) {
    if (value !== undefined && (!finite(value) || value < 0 || value > 1)) {
      errors.push(`${label} must be between 0 and 1.`);
    }
  }
  if (draft.reframingMode === "manual" && (draft.reframingFocusX === undefined || draft.reframingFocusY === undefined)) {
    errors.push("Manual reframing requires a focus point (reframing_focus_x and reframing_focus_y).");
  }
  if (draft.captionFontScale !== undefined
    && (!finite(draft.captionFontScale) || draft.captionFontScale < 0.7 || draft.captionFontScale > 1.6)) {
    errors.push("Caption font scale must be between 0.7 and 1.6.");
  }
  if (draft.captionTextColor != null && !HEX_COLOR.test(draft.captionTextColor)) {
    errors.push("Caption text color must be a six-digit HEX color.");
  }
  if (draft.captionBackgroundColor != null && draft.captionBackgroundColor !== "transparent"
    && !HEX_COLOR.test(draft.captionBackgroundColor)) {
    errors.push("Caption background color must be a six-digit HEX color or transparent.");
  }
  if (draft.audioLoudnessTarget !== undefined
    && (!finite(draft.audioLoudnessTarget) || draft.audioLoudnessTarget < -24 || draft.audioLoudnessTarget > -9)) {
    errors.push("Audio loudness target must be between -24 and -9 LUFS.");
  }
  if (draft.brollPlacements != null) {
    if (!Array.isArray(draft.brollPlacements) || draft.brollPlacements.length > 8) {
      errors.push("A maximum of 8 B-roll placements is allowed.");
    } else {
      const sorted = [...draft.brollPlacements].sort((a, b) => a.start - b.start);
      let previousEnd = -Infinity;
      for (const placement of sorted) {
        if (!Number.isInteger(placement.asset_index) || placement.asset_index < 0) {
          errors.push("B-roll asset_index must be a non-negative integer.");
          break;
        }
        if (!finite(placement.start) || !finite(placement.end) || placement.start < 0 || placement.end <= placement.start) {
          errors.push("B-roll placement end must be after its start.");
          break;
        }
        if (trimValid && placement.end > trimEnd - trimStart + 0.05) {
          errors.push("B-roll placement must end within the trimmed clip.");
          break;
        }
        if (placement.volume !== undefined && (!finite(placement.volume) || placement.volume < 0 || placement.volume > 1)) {
          errors.push("B-roll volume must be between 0 and 1.");
          break;
        }
        if (placement.start < previousEnd) {
          errors.push("B-roll placements must not overlap.");
          break;
        }
        previousEnd = placement.end;
      }
    }
  }
  return errors;
}

/**
 * Inverse of toClipEditPayload for the Phase 2 fields: hydrate draft state
 * from a saved edit's settings. Absent fields stay undefined so legacy
 * behavior is preserved.
 */
export function phase2FieldsFromPayload(settings: ClipEditPayload): Partial<ClipEditDraft> {
  const fields: Partial<ClipEditDraft> = {};
  if (settings.reframing_mode !== undefined) fields.reframingMode = settings.reframing_mode;
  if (settings.reframing_focus_x !== undefined) fields.reframingFocusX = settings.reframing_focus_x;
  if (settings.reframing_focus_y !== undefined) fields.reframingFocusY = settings.reframing_focus_y;
  if (settings.caption_font_scale !== undefined) fields.captionFontScale = settings.caption_font_scale;
  if (settings.caption_text_color !== undefined) fields.captionTextColor = settings.caption_text_color;
  if (settings.caption_background_color !== undefined) fields.captionBackgroundColor = settings.caption_background_color;
  if (settings.audio_cleanup !== undefined) fields.audioCleanup = settings.audio_cleanup;
  if (settings.audio_loudness_target !== undefined) fields.audioLoudnessTarget = settings.audio_loudness_target;
  if (settings.audio_noise_reduction !== undefined) fields.audioNoiseReduction = settings.audio_noise_reduction;
  if (settings.broll_placements !== undefined) fields.brollPlacements = settings.broll_placements;
  return fields;
}

/**
 * The UI uses camelCase; this adapter is the only place that maps it to the
 * existing Studio API's snake_case request contract.
 */
export function toClipEditPayload(draft: ClipEditDraft, clipDuration: number, exportPreset?: string | null): ClipEditPayload {
  const { trimStart, trimEnd, captions } = draft;

  if (!finite(trimStart) || !finite(trimEnd) || trimStart < 0 || trimEnd > clipDuration + 0.05 || trimEnd - trimStart < 0.25) {
    throw new Error("Choose a valid trim range of at least 0.25 seconds within the clip.");
  }
  if (!finite(draft.transitionDuration) || draft.transitionDuration < 0 || draft.transitionDuration > 1.5) {
    throw new Error("Transition duration must be between 0 and 1.5 seconds.");
  }
  if (!Array.isArray(captions) || captions.length > 300) {
    throw new Error("A maximum of 300 caption words is allowed.");
  }

  const normalizedCaptions = captions.map((caption) => {
    if (!finite(caption.start) || !finite(caption.end) || caption.start < 0 || caption.end <= caption.start || caption.end > clipDuration + 0.05) {
      throw new Error("Every caption must have a valid time range within the clip.");
    }
    return { start: caption.start, end: caption.end, text: caption.text.trim().slice(0, 100) };
  }).filter((caption) => caption.text.length > 0);

  const phase2Errors = validateClipEditDraft(draft, clipDuration)
    .filter((message) => !message.startsWith("Choose a valid trim range")
      && !message.startsWith("Transition duration must be between")
      && !message.startsWith("A maximum of 300 caption words")
      && !message.startsWith("Every caption must have a valid time range"));
  if (phase2Errors.length) throw new Error(phase2Errors[0]);

  const brollPlacements: BrollPlacement[] | null | undefined = draft.brollPlacements == null
    ? draft.brollPlacements
    : draft.brollPlacements.map((placement) => ({
        asset_index: placement.asset_index,
        start: placement.start,
        end: placement.end,
        source_start: placement.source_start ?? 0,
        muted: placement.muted ?? true,
        volume: placement.muted === false ? (placement.volume ?? 0) : 0,
      }));

  return {
    trim_start: trimStart,
    trim_end: trimEnd,
    captions: normalizedCaptions,
    aspect_ratio: draft.aspectRatio,
    caption_style: draft.captionStyle,
    caption_position: draft.captionPosition,
    transition: draft.transition,
    transition_duration: draft.transition === "fade" ? draft.transitionDuration : 0,
    brand_template: draft.brandTemplate,
    brand_primary_color: draft.brandPrimaryColor,
    brand_accent_color: draft.brandAccentColor,
    brand_font_family: draft.brandFontFamily,
    ...(draft.reframingMode !== undefined ? { reframing_mode: draft.reframingMode } : {}),
    ...(draft.reframingFocusX !== undefined ? { reframing_focus_x: draft.reframingFocusX } : {}),
    ...(draft.reframingFocusY !== undefined ? { reframing_focus_y: draft.reframingFocusY } : {}),
    ...(draft.captionFontScale !== undefined ? { caption_font_scale: draft.captionFontScale } : {}),
    ...(draft.captionTextColor !== undefined ? { caption_text_color: draft.captionTextColor } : {}),
    ...(draft.captionBackgroundColor !== undefined ? { caption_background_color: draft.captionBackgroundColor } : {}),
    ...(draft.audioCleanup !== undefined ? { audio_cleanup: draft.audioCleanup } : {}),
    ...(draft.audioLoudnessTarget !== undefined ? { audio_loudness_target: draft.audioLoudnessTarget } : {}),
    ...(draft.audioNoiseReduction !== undefined ? { audio_noise_reduction: draft.audioNoiseReduction } : {}),
    ...(brollPlacements !== undefined ? { broll_placements: brollPlacements } : {}),
    ...(exportPreset ? { export_preset: exportPreset } : {}),
  };
}
