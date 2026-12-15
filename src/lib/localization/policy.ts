/**
 * Phase 15 localization policy (pure, browser-safe).
 * Mirrors backend `renderer/localization.py`; keep the registry in sync.
 */
export interface LocalizationLanguage {
  code: string;
  name: string;
  native_name: string;
  direction: "ltr" | "rtl";
  rtl: boolean;
  tts_voice: string;
  alignment: "verified" | "best_effort";
}

export const LOCALIZATION_LANGUAGES: LocalizationLanguage[] = [
  { code: "en", name: "English", native_name: "English", direction: "ltr", rtl: false, tts_voice: "en-US-ChristopherNeural", alignment: "verified" },
  { code: "es", name: "Spanish", native_name: "Español", direction: "ltr", rtl: false, tts_voice: "es-ES-AlvaroNeural", alignment: "best_effort" },
  { code: "fr", name: "French", native_name: "Français", direction: "ltr", rtl: false, tts_voice: "fr-FR-HenriNeural", alignment: "best_effort" },
  { code: "de", name: "German", native_name: "Deutsch", direction: "ltr", rtl: false, tts_voice: "de-DE-ConradNeural", alignment: "best_effort" },
  { code: "it", name: "Italian", native_name: "Italiano", direction: "ltr", rtl: false, tts_voice: "it-IT-DiegoNeural", alignment: "best_effort" },
  { code: "pt", name: "Portuguese", native_name: "Português", direction: "ltr", rtl: false, tts_voice: "pt-BR-AntonioNeural", alignment: "best_effort" },
  { code: "nl", name: "Dutch", native_name: "Nederlands", direction: "ltr", rtl: false, tts_voice: "nl-NL-MaartenNeural", alignment: "best_effort" },
  { code: "sv", name: "Swedish", native_name: "Svenska", direction: "ltr", rtl: false, tts_voice: "sv-SE-MattiasNeural", alignment: "best_effort" },
  { code: "pl", name: "Polish", native_name: "Polski", direction: "ltr", rtl: false, tts_voice: "pl-PL-MarekNeural", alignment: "best_effort" },
  { code: "uk", name: "Ukrainian", native_name: "Українська", direction: "ltr", rtl: false, tts_voice: "uk-UA-OstapNeural", alignment: "best_effort" },
  { code: "ru", name: "Russian", native_name: "Русский", direction: "ltr", rtl: false, tts_voice: "ru-RU-DmitryNeural", alignment: "best_effort" },
  { code: "tr", name: "Turkish", native_name: "Türkçe", direction: "ltr", rtl: false, tts_voice: "tr-TR-EmreNeural", alignment: "best_effort" },
  { code: "ar", name: "Arabic", native_name: "العربية", direction: "rtl", rtl: true, tts_voice: "ar-EG-SalmaNeural", alignment: "best_effort" },
  { code: "fa", name: "Persian", native_name: "فارسی", direction: "rtl", rtl: true, tts_voice: "fa-IR-FaridNeural", alignment: "best_effort" },
  { code: "he", name: "Hebrew", native_name: "עברית", direction: "rtl", rtl: true, tts_voice: "he-IL-AvriNeural", alignment: "best_effort" },
  { code: "ur", name: "Urdu", native_name: "اردو", direction: "rtl", rtl: true, tts_voice: "ur-PK-AsadNeural", alignment: "best_effort" },
  { code: "hi", name: "Hindi", native_name: "हिन्दी", direction: "ltr", rtl: false, tts_voice: "hi-IN-MadhurNeural", alignment: "best_effort" },
  { code: "id", name: "Indonesian", native_name: "Bahasa Indonesia", direction: "ltr", rtl: false, tts_voice: "id-ID-ArdianNeural", alignment: "best_effort" },
  { code: "vi", name: "Vietnamese", native_name: "Tiếng Việt", direction: "ltr", rtl: false, tts_voice: "vi-VN-NamMinhNeural", alignment: "best_effort" },
  { code: "th", name: "Thai", native_name: "ไทย", direction: "ltr", rtl: false, tts_voice: "th-TH-NiwatNeural", alignment: "best_effort" },
  { code: "ja", name: "Japanese", native_name: "日本語", direction: "ltr", rtl: false, tts_voice: "ja-JP-KeitaNeural", alignment: "best_effort" },
  { code: "ko", name: "Korean", native_name: "한국어", direction: "ltr", rtl: false, tts_voice: "ko-KR-InJoonNeural", alignment: "best_effort" },
  { code: "zh", name: "Chinese", native_name: "中文", direction: "ltr", rtl: false, tts_voice: "zh-CN-YunxiNeural", alignment: "best_effort" },
];

const BY_CODE = new Map(LOCALIZATION_LANGUAGES.map((l) => [l.code, l]));
const ALIASES = new Map<string, string>();
for (const lang of LOCALIZATION_LANGUAGES) {
  ALIASES.set(lang.code, lang.code);
  ALIASES.set(lang.name.toLowerCase(), lang.code);
  ALIASES.set(lang.native_name.toLowerCase(), lang.code);
}
ALIASES.set("farsi", "fa");
ALIASES.set("mandarin", "zh");

export function normalizeLanguageCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().toLowerCase();
  if (!raw || raw === "auto") return null;
  const direct = ALIASES.get(raw);
  if (direct) return direct;
  const primary = raw.split(/[-_]/)[0];
  return ALIASES.get(primary) ?? null;
}

export function languageInfo(code: string | null | undefined): LocalizationLanguage | null {
  if (!code) return null;
  const canonical = normalizeLanguageCode(code);
  return canonical ? BY_CODE.get(canonical) ?? null : null;
}

export function isRtlLanguage(code: string | null | undefined): boolean {
  return languageInfo(code)?.rtl ?? false;
}

export function validateTranscriptionLanguage(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && (value.trim() === "" || value.trim().toLowerCase() === "auto")) return null;
  const code = normalizeLanguageCode(value);
  if (!code) throw new Error(`Unsupported transcription language: ${String(value)}`);
  return code;
}

export function validateTargetLanguages(value: unknown, maxLanguages = 3): string[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Target languages must be a list.");
  const result: string[] = [];
  for (const item of value) {
    const code = normalizeLanguageCode(item);
    if (!code) throw new Error(`Unsupported target language: ${String(item)}`);
    if (!result.includes(code)) result.push(code);
  }
  if (result.length > maxLanguages) throw new Error(`At most ${maxLanguages} target languages are supported.`);
  return result;
}

const CJK = new Set(["ja", "ko", "zh", "th"]);

export function wrapCaptionText(text: string, maxChars = 42, language?: string | null): string[] {
  const clean = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const code = normalizeLanguageCode(language ?? undefined) ?? "";
  if (CJK.has(code)) {
    const lines: string[] = [];
    for (let i = 0; i < clean.length; i += maxChars) lines.push(clean.slice(i, i + maxChars));
    return lines;
  }
  const lines: string[] = [];
  let current = "";
  for (const word of clean.split(" ")) {
    if (word.length > maxChars) {
      if (current) { lines.push(current); current = ""; }
      lines.push(...wrapCaptionText(word, maxChars, language));
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) current = candidate;
    else { lines.push(current); current = word; }
  }
  if (current) lines.push(current);
  return lines;
}

export interface LocalizationCapabilities {
  languages: LocalizationLanguage[];
  transcription: { provider: string; auto_detect: boolean; user_selectable_language: boolean; diarization: string; note: string };
  translation: { provider: string | null; status: string; reason: string | null; context_aware: boolean; word_level_timing: boolean; note: string };
  tts: { provider: string | null; status: string; reason: string | null; voice_cloning: boolean; note: string };
  dubbing_render: boolean;
}

export const UNAVAILABLE_LOCALIZATION: LocalizationCapabilities = {
  languages: LOCALIZATION_LANGUAGES,
  transcription: { provider: "WhisperX", auto_detect: true, user_selectable_language: true, diarization: "gated", note: "" },
  translation: { provider: null, status: "unavailable", reason: "Capability check unavailable.", context_aware: false, word_level_timing: false, note: "" },
  tts: { provider: null, status: "unavailable", reason: "Capability check unavailable.", voice_cloning: false, note: "" },
  dubbing_render: false,
};
