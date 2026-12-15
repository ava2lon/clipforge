import { expect, test } from "@playwright/test";
import {
  LOCALIZATION_LANGUAGES, UNAVAILABLE_LOCALIZATION, isRtlLanguage, normalizeLanguageCode,
  validateTargetLanguages, validateTranscriptionLanguage, wrapCaptionText,
} from "../src/lib/localization/policy";
import { validateResourcePayload } from "../src/lib/marketplace/policy";
import { buildAgentWorkflowCreate } from "../src/features/agent/agent-config";
import { phase2FieldsFromPayload, toClipEditPayload } from "../src/features/editor/adapters/clip-edit-adapter";
import type { ClipEditDraft } from "../src/features/editor/types";

const UUID = "123e4567-e89b-42d3-a456-426614174000";
const WORKER = "a".repeat(32);

function baseDraft(): ClipEditDraft {
  return {
    trimStart: 0, trimEnd: 5, captions: [{ start: 0, end: 2, text: "hello world" }],
    aspectRatio: "9:16", captionStyle: "karaoke", captionPosition: "bottom",
    transition: "none", transitionDuration: 0.5, brandTemplate: "classic",
    brandPrimaryColor: "#080b12", brandAccentColor: "#FDE047", brandFontFamily: "Arial",
  } as ClipEditDraft;
}

test.describe("Phase 15 localization policy", () => {
  test("registry mirrors the backend (23 languages, RTL set, voices)", () => {
    expect(LOCALIZATION_LANGUAGES).toHaveLength(23);
    const rtl = LOCALIZATION_LANGUAGES.filter((l) => l.rtl).map((l) => l.code).sort();
    expect(rtl).toEqual(["ar", "fa", "he", "ur"]);
    expect(LOCALIZATION_LANGUAGES.every((l) => l.tts_voice.length > 0)).toBe(true);
    expect(LOCALIZATION_LANGUAGES.find((l) => l.code === "en")?.alignment).toBe("verified");
    expect(UNAVAILABLE_LOCALIZATION.tts.voice_cloning).toBe(false);
    expect(UNAVAILABLE_LOCALIZATION.dubbing_render).toBe(false);
  });

  test("normalization handles regions, names and case", () => {
    expect(normalizeLanguageCode("en-US")).toBe("en");
    expect(normalizeLanguageCode("English")).toBe("en");
    expect(normalizeLanguageCode("AR-EG")).toBe("ar");
    expect(normalizeLanguageCode("klingon")).toBeNull();
    expect(normalizeLanguageCode("auto")).toBeNull();
    expect(isRtlLanguage("fa")).toBe(true);
    expect(isRtlLanguage("de")).toBe(false);
  });

  test("validation bounds", () => {
    expect(validateTranscriptionLanguage("auto")).toBeNull();
    expect(validateTranscriptionLanguage("es-ES")).toBe("es");
    expect(() => validateTranscriptionLanguage("xx")).toThrow();
    expect(validateTargetLanguages(["es", "ES-es", "fr"])).toEqual(["es", "fr"]);
    expect(() => validateTargetLanguages(["es", "fr", "de", "it"])).toThrow();
    expect(() => validateTargetLanguages(["xx"])).toThrow();
  });

  test("caption wrapping for Latin, CJK and RTL", () => {
    expect(wrapCaptionText("hello world this is a long line", 11)).toEqual(["hello world", "this is a", "long line"]);
    expect(wrapCaptionText("日本語テストです", 4, "ja")).toEqual(["日本語テ", "ストです"]);
    expect(wrapCaptionText("مرحبا بالعالم هذا اختبار", 10, "ar").length).toBeGreaterThan(1);
    expect(wrapCaptionText("")).toEqual([]);
  });

  test("edit payload carries localization fields and relaxes caption length to 300", () => {
    const draft = baseDraft();
    draft.subtitleLanguage = "ar";
    draft.dubbingEnabled = true;
    draft.dubbingLanguage = "ar";
    draft.dubbingVoice = "ar-EG-SalmaNeural";
    draft.captions = [{ start: 0, end: 2, text: "y".repeat(200) }];
    const payload = toClipEditPayload(draft, 5);
    expect(payload.subtitle_language).toBe("ar");
    expect(payload.dubbing_enabled).toBe(true);
    expect(payload.dubbing_language).toBe("ar");
    expect(payload.dubbing_voice).toBe("ar-EG-SalmaNeural");
    expect(payload.captions[0].text).toHaveLength(200);
    const hydrated = phase2FieldsFromPayload(payload);
    expect(hydrated.subtitleLanguage).toBe("ar");
    expect(hydrated.dubbingEnabled).toBe(true);
  });

  test("agent builder includes localization config and preserves approval policy", () => {
    const body = buildAgentWorkflowCreate({
      name: "Localize", supabaseJobId: UUID, workerJobId: WORKER, targetCount: 2,
      approvalPolicy: "manual", publishAuthorized: false,
      transcriptionLanguage: "es-ES", targetLanguages: ["ar", "fr"], dubbing: true,
    });
    expect(body.config.transcription_language).toBe("es");
    expect(body.config.target_languages).toEqual(["ar", "fr"]);
    expect(body.config.dubbing).toBe(true);
    expect(body.config.approval_policy).toBe("manual");
    expect(() => buildAgentWorkflowCreate({
      name: "Bad", supabaseJobId: UUID, workerJobId: WORKER, targetCount: 2,
      approvalPolicy: "manual", publishAuthorized: false, targetLanguages: ["xx"],
    })).toThrow();
  });

  test("marketplace agent_workflow validator accepts localization keys, still blocks auto-publish", () => {
    const ok = validateResourcePayload("agent_workflow", {
      approval_policy: "manual", transcription_language: "es", target_languages: ["ar"], dubbing: true,
    });
    expect(ok.ok).toBe(true);
    const badLang = validateResourcePayload("agent_workflow", { approval_policy: "manual", target_languages: ["xx"] });
    expect(badLang.ok).toBe(false);
    const badPolicy = validateResourcePayload("agent_workflow", { approval_policy: "auto_publish_explicit" });
    expect(badPolicy.ok).toBe(false);
  });
});
