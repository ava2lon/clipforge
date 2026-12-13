import type {
  ClipEditDraft,
  ClipEditPayload,
  StudioManifest,
  StudioManifestCaption,
  StudioManifestClip,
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

/**
 * The UI uses camelCase; this adapter is the only place that maps it to the
 * existing Studio API's snake_case request contract.
 */
export function toClipEditPayload(draft: ClipEditDraft, clipDuration: number): ClipEditPayload {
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
  };
}
