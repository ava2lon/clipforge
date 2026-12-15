/**
 * Phase 14 marketplace policy (pure, browser-safe).
 * Mirrors backend `renderer/marketplace.py`; keep in sync.
 * Payloads are validated JSON data only — never executable code.
 */
import { LOCALIZATION_LANGUAGES, normalizeLanguageCode } from "@/lib/localization/policy";

export const MARKETPLACE_APP_VERSION = "1.14.0";

export const MARKETPLACE_EVENTS = [
  "marketplace.resource.published",
  "marketplace.resource.updated",
  "marketplace.resource.removed",
  "marketplace.purchase.completed",
  "marketplace.purchase.refunded",
  "marketplace.review.created",
] as const;
export type MarketplaceEventType = (typeof MARKETPLACE_EVENTS)[number];

export const RESOURCE_CATEGORIES = [
  "editing_preset", "caption_style", "brand_kit", "export_config", "agent_workflow",
  "ai_clipping_profile", "broll_package", "motion_graphics", "intro_outro",
  "remotion_template", "automation_integration",
] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

export const STUDIO_APPLIABLE_CATEGORIES = ["editing_preset", "caption_style", "brand_kit", "export_config"] as const;

export const CATEGORY_CAPABILITIES: Record<string, string[]> = {
  editing_preset: ["studio"],
  caption_style: ["studio"],
  brand_kit: ["studio"],
  export_config: ["studio"],
  agent_workflow: ["agent.workflows"],
  ai_clipping_profile: ["ai.clipping"],
  broll_package: ["studio.broll"],
  motion_graphics: ["studio"],
  intro_outro: ["studio"],
  remotion_template: ["render.remotion"],
  automation_integration: ["api"],
};

export const PRICING_MODELS = ["free", "one_time", "subscription_included"] as const;

/** Ratings are only displayed once this many real reviews exist. */
export const MIN_REVIEWS_FOR_RATING = 3;

function parseSemver(value: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** -1/0/1 semver comparison; invalid inputs compare as 0.0.0. */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a) ?? [0, 0, 0];
  const pb = parseSemver(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

export function isCompatible(clientVersion: string, minVersion: unknown): boolean {
  if (typeof minVersion !== "string" || !parseSemver(minVersion)) return minVersion == null;
  return compareSemver(clientVersion, minVersion) >= 0;
}

export function capabilitiesSatisfied(required: unknown, available: readonly string[]): boolean {
  if (!Array.isArray(required)) return false;
  return required.every((cap) => typeof cap === "string" && available.includes(cap));
}

/** Canonical JSON (sorted keys) used for payload integrity hashes. */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`).join(",")}}`;
}

/** Integer revenue split: creator gets amount*(10000-bps)/10000 (floor). */
export function splitRevenue(amountMinor: number, commissionBps: number): { creatorMinor: number; platformMinor: number } {
  if (!Number.isInteger(amountMinor) || amountMinor < 0) throw new Error("amountMinor must be a non-negative integer");
  const bps = Math.min(10000, Math.max(0, Math.trunc(commissionBps)));
  const platformMinor = Math.floor((amountMinor * bps) / 10000);
  return { creatorMinor: amountMinor - platformMinor, platformMinor };
}

export function ratingDisplay(reviewCount: number, average: number | null): { average: number | null; count: number; sufficient: boolean } {
  const count = Math.max(0, Math.trunc(reviewCount));
  const sufficient = count >= MIN_REVIEWS_FOR_RATING && typeof average === "number" && Number.isFinite(average);
  return { average: sufficient ? average : null, count, sufficient };
}

// ---------------------------------------------------------------------------
// Payload validation per category (allowlist-only, bounded sizes)
// ---------------------------------------------------------------------------

const CAPTION_STYLES = ["karaoke", "bold", "minimal"];
const CAPTION_POSITIONS = ["top", "center", "bottom"];
const TRANSITIONS = ["none", "fade"];
const BRAND_TEMPLATES = ["classic", "creator", "clean", "neon"];
const FONTS = ["Arial", "Inter", "Georgia", "Verdana", "Impact"];
const ASPECTS = ["9:16", "1:1", "16:9"];
const EXPORT_PRESETS = ["tiktok", "youtube-shorts", "instagram-reels", "instagram-feed-square", "youtube-landscape"];
const KNOWN_EDITING_PRESETS = ["podcast", "interview", "educational", "documentary", "business", "entertainment", "fast-paced"];
const AUDIENCES = ["entrepreneurs", "business_professionals", "students", "creators", "technology", "entertainment"];
const TONES = ["informative", "entertaining", "motivational", "neutral"];
const APPROVAL_POLICIES = ["manual", "pre_render", "pre_publish"];

export type PayloadValidation = { ok: boolean; errors: string[]; payload: Record<string, unknown> };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function checkKeys(payload: Record<string, unknown>, allowed: string[], errors: string[]) {
  for (const key of Object.keys(payload)) {
    if (!allowed.includes(key)) errors.push(`unsupported payload key: ${key}`);
  }
}

function enumField(payload: Record<string, unknown>, key: string, values: string[], errors: string[], required = false) {
  if (!(key in payload)) { if (required) errors.push(`${key} is required`); return; }
  if (typeof payload[key] !== "string" || !values.includes(payload[key] as string)) errors.push(`${key} must be one of ${values.join(", ")}`);
}

function boolField(payload: Record<string, unknown>, key: string, errors: string[]) {
  if (key in payload && typeof payload[key] !== "boolean") errors.push(`${key} must be a boolean`);
}

function numberField(payload: Record<string, unknown>, key: string, min: number, max: number, errors: string[], integer = false) {
  if (!(key in payload)) return;
  const v = payload[key];
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v))) {
    errors.push(`${key} must be ${integer ? "an integer" : "a number"} between ${min} and ${max}`);
  }
}

function colorField(payload: Record<string, unknown>, key: string, errors: string[]) {
  if (!(key in payload) || payload[key] === null) return;
  if (typeof payload[key] !== "string" || !/^#[0-9a-fA-F]{6}$/.test(payload[key] as string)) errors.push(`${key} must be a six-digit HEX color or null`);
}

function textField(payload: Record<string, unknown>, key: string, max: number, errors: string[]) {
  if (!(key in payload)) return;
  if (typeof payload[key] !== "string" || (payload[key] as string).length > max) errors.push(`${key} must be a string of at most ${max} characters`);
}

/** Validate + normalize a resource payload for its category. Pure allowlist. */
export function validateResourcePayload(category: string, raw: unknown): PayloadValidation {
  const errors: string[] = [];
  if (!isPlainObject(raw)) return { ok: false, errors: ["payload must be a JSON object"], payload: {} };
  const payload = raw;
  if (canonicalStringify(payload).length > 20_000) errors.push("payload exceeds the 20 KB canonical size limit");
  switch (category) {
    case "editing_preset": {
      checkKeys(payload, ["presetId", "captionStyle", "captionPosition", "transition", "transitionDuration", "audioCleanup", "audioLoudnessTarget", "audioNoiseReduction", "zoomIntensity", "calloutsEnabled", "removePauses"], errors);
      if ("presetId" in payload) textField(payload, "presetId", 40, errors);
      enumField(payload, "captionStyle", CAPTION_STYLES, errors);
      enumField(payload, "captionPosition", CAPTION_POSITIONS, errors);
      enumField(payload, "transition", TRANSITIONS, errors);
      numberField(payload, "transitionDuration", 0, 1.5, errors);
      boolField(payload, "audioCleanup", errors);
      numberField(payload, "audioLoudnessTarget", -40, 0, errors, true);
      boolField(payload, "audioNoiseReduction", errors);
      numberField(payload, "zoomIntensity", 0, 1, errors);
      boolField(payload, "calloutsEnabled", errors);
      boolField(payload, "removePauses", errors);
      break;
    }
    case "caption_style": {
      checkKeys(payload, ["captionStyle", "captionPosition", "captionFontScale", "captionTextColor", "captionBackgroundColor"], errors);
      enumField(payload, "captionStyle", CAPTION_STYLES, errors, true);
      enumField(payload, "captionPosition", CAPTION_POSITIONS, errors);
      numberField(payload, "captionFontScale", 0.5, 2, errors);
      colorField(payload, "captionTextColor", errors);
      colorField(payload, "captionBackgroundColor", errors);
      break;
    }
    case "brand_kit": {
      checkKeys(payload, ["brandTemplate", "brandPrimaryColor", "brandAccentColor", "brandFontFamily", "brandIntroText", "brandOutroText", "brandIntroSeconds", "brandOutroSeconds"], errors);
      enumField(payload, "brandTemplate", BRAND_TEMPLATES, errors);
      colorField(payload, "brandPrimaryColor", errors);
      colorField(payload, "brandAccentColor", errors);
      enumField(payload, "brandFontFamily", FONTS, errors);
      textField(payload, "brandIntroText", 120, errors);
      textField(payload, "brandOutroText", 120, errors);
      numberField(payload, "brandIntroSeconds", 0, 10, errors);
      numberField(payload, "brandOutroSeconds", 0, 10, errors);
      break;
    }
    case "export_config": {
      checkKeys(payload, ["aspectRatio", "exportPreset"], errors);
      enumField(payload, "aspectRatio", ASPECTS, errors);
      enumField(payload, "exportPreset", EXPORT_PRESETS, errors);
      if (!("aspectRatio" in payload) && !("exportPreset" in payload)) errors.push("aspectRatio or exportPreset is required");
      break;
    }
    case "agent_workflow": {
      checkKeys(payload, ["approval_policy", "generate_metadata", "render", "prepare_publish", "target_count", "audience", "tone", "editing_preset", "export_preset", "aspect_ratio", "caption_style", "caption_position", "prompt", "transcription_language", "target_languages", "dubbing"], errors);
      enumField(payload, "approval_policy", APPROVAL_POLICIES, errors);
      boolField(payload, "generate_metadata", errors);
      boolField(payload, "render", errors);
      boolField(payload, "prepare_publish", errors);
      numberField(payload, "target_count", 1, 10, errors, true);
      enumField(payload, "audience", AUDIENCES, errors);
      enumField(payload, "tone", TONES, errors);
      enumField(payload, "editing_preset", KNOWN_EDITING_PRESETS, errors);
      enumField(payload, "export_preset", EXPORT_PRESETS, errors);
      enumField(payload, "aspect_ratio", ASPECTS, errors);
      enumField(payload, "caption_style", CAPTION_STYLES, errors);
      enumField(payload, "caption_position", CAPTION_POSITIONS, errors);
      textField(payload, "prompt", 500, errors);
      boolField(payload, "dubbing", errors);
      if (payload.transcription_language !== undefined) {
        if (payload.transcription_language !== "auto" && normalizeLanguageCode(payload.transcription_language) === null) errors.push("transcription_language must be a supported language code or auto");
      }
      if (payload.target_languages !== undefined) {
        const codes = LOCALIZATION_LANGUAGES.map((l) => l.code);
        if (!Array.isArray(payload.target_languages) || payload.target_languages.length > 3 || payload.target_languages.some((v) => { const c = normalizeLanguageCode(v); return c === null || !codes.includes(c); })) errors.push("target_languages must be at most 3 supported language codes");
      }
      if (payload.approval_policy !== undefined && payload.approval_policy !== "manual" && payload.approval_policy !== "pre_render" && payload.approval_policy !== "pre_publish") {
        errors.push("marketplace workflows cannot use automatic publishing approval");
      }
      break;
    }
    case "ai_clipping_profile": {
      checkKeys(payload, ["audience", "tone", "targetDurationSeconds", "minClipSeconds", "maxClipSeconds", "maxClips"], errors);
      enumField(payload, "audience", AUDIENCES, errors);
      enumField(payload, "tone", TONES, errors);
      numberField(payload, "targetDurationSeconds", 5, 600, errors);
      numberField(payload, "minClipSeconds", 1, 300, errors);
      numberField(payload, "maxClipSeconds", 5, 900, errors);
      numberField(payload, "maxClips", 1, 50, errors, true);
      break;
    }
    case "broll_package": {
      checkKeys(payload, ["assets"], errors);
      const assets = payload.assets;
      if (!Array.isArray(assets) || assets.length < 1 || assets.length > 20) errors.push("assets must be an array of 1-20 items");
      else {
        for (const asset of assets) {
          if (!isPlainObject(asset)) { errors.push("each asset must be an object"); continue; }
          checkKeys(asset, ["title", "license", "source_url", "storage_path"], errors);
          if (typeof asset.title !== "string" || !asset.title || asset.title.length > 120) errors.push("asset.title is required (max 120)");
          if (typeof asset.license !== "string" || !asset.license || asset.license.length > 200) errors.push("asset.license (source/licence statement) is required (max 200)");
          if ("source_url" in asset) {
            try { const u = new URL(String(asset.source_url)); if (u.protocol !== "https:" || u.username || u.password) errors.push("asset.source_url must be public HTTPS without credentials"); }
            catch { errors.push("asset.source_url must be a valid HTTPS URL"); }
          }
          if ("storage_path" in asset && (typeof asset.storage_path !== "string" || (asset.storage_path as string).includes(".."))) errors.push("asset.storage_path is invalid");
          if (!("source_url" in asset) && !("storage_path" in asset)) errors.push("each asset needs source_url or storage_path");
        }
      }
      break;
    }
    case "motion_graphics":
    case "intro_outro":
    case "remotion_template":
    case "automation_integration": {
      // Library-only descriptor payloads; no executable code is accepted.
      checkKeys(payload, ["displayName", "description", "format", "notes"], errors);
      textField(payload, "displayName", 120, errors);
      textField(payload, "description", 1000, errors);
      textField(payload, "format", 60, errors);
      textField(payload, "notes", 1000, errors);
      break;
    }
    default:
      errors.push(`unknown category: ${category}`);
  }
  return { ok: errors.length === 0, errors, payload: errors.length === 0 ? payload : {} };
}

export function isStudioAppliable(category: string): boolean {
  return (STUDIO_APPLIABLE_CATEGORIES as readonly string[]).includes(category);
}

export function previewSummary(category: string, payload: Record<string, unknown>): string[] {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(payload)) {
    if (["presetId"].includes(key)) continue;
    lines.push(`${key}: ${Array.isArray(value) ? `${value.length} item(s)` : typeof value === "object" && value !== null ? "object" : String(value)}`);
  }
  return lines.slice(0, 12);
}

export function marketplaceCapabilities() {
  return {
    categories: [...RESOURCE_CATEGORIES],
    studio_appliable: [...STUDIO_APPLIABLE_CATEGORIES],
    app_version: MARKETPLACE_APP_VERSION,
    events: [...MARKETPLACE_EVENTS],
    executable_code: false,
    payouts: "not implemented; revenue is ledgered per purchase only",
  };
}
