"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, PointerEvent as ReactPointerEvent, SetStateAction } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Download, Loader2, Pause, Play, Plus, Scissors, Search, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

import type { BrollPlacement, BrollSuggestion, ClipEditDraft, EditState, GeneratedPlacement, GeneratedVisualRecord, SavedEdit, StudioManifest, StudioManifestCaption, StudioManifestClip } from "./types";
import { EDITING_PRESETS, applyEditingPresetToDraft } from "./editing-presets";
import { parseStudioManifest, phase2FieldsFromPayload, toClipEditPayload, validateClipEditDraft } from "./adapters/clip-edit-adapter";
import { activeCaptionIndex, captionGroupAround, formatTimestamp, searchCaptionIndexes, timeAtFraction } from "./timeline";
import { useEditRenderStatus } from "./hooks/use-edit-render-status";
import { useEditorBrandDefaults } from "@/features/brand-kit/use-editor-brand-defaults";
import { EXPORT_PRESETS, getExportPreset } from "./export-presets";
import { applyMarketplacePayloadToDraft } from "@/lib/marketplace/apply";
import { previewSummary } from "@/lib/marketplace/policy";
import { LOCALIZATION_LANGUAGES, UNAVAILABLE_LOCALIZATION, isRtlLanguage, languageInfo, normalizeLanguageCode, type LocalizationCapabilities } from "@/lib/localization/policy";

function editDraftFingerprint(draft: ClipEditDraft): string {
  return JSON.stringify({
    ...draft,
    captions: draft.captions
      .map((caption) => ({ ...caption, text: caption.text.trim() }))
      .filter((caption) => caption.text.length > 0),
  });
}

function updateDraftField<K extends keyof ClipEditDraft>(
  setDraft: Dispatch<SetStateAction<ClipEditDraft>>,
  key: K,
  action: SetStateAction<ClipEditDraft[K]>,
) {
  setDraft((current) => ({
    ...current,
    [key]: typeof action === "function"
      ? (action as (previous: ClipEditDraft[K]) => ClipEditDraft[K])(current[key])
      : action,
  }));
}

export function StudioEditor({ jobId }: { jobId: string }) {
  const [manifest, setManifest] = useState<StudioManifest | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [draft, setDraft] = useState<ClipEditDraft>({
    trimStart: 0,
    trimEnd: 0,
    captions: [],
    aspectRatio: "9:16",
    captionStyle: "karaoke",
    captionPosition: "bottom",
    transition: "fade",
    transitionDuration: 0.5,
    brandTemplate: "classic",
    brandPrimaryColor: "#080b12",
    brandAccentColor: "#FDE047",
    brandFontFamily: "Arial",
    reframingMode: "auto",
    reframingFocusX: 0.5,
    reframingFocusY: 0.5,
    captionFontScale: 1,
    captionTextColor: null,
    captionBackgroundColor: null,
    audioCleanup: null,
    audioLoudnessTarget: -16,
    audioNoiseReduction: true,
    brollPlacements: null,
  });
  const { trimStart, trimEnd, captions, aspectRatio, captionStyle, captionPosition, transition, transitionDuration, brandTemplate, brandPrimaryColor, brandAccentColor, brandFontFamily, reframingMode, reframingFocusX, reframingFocusY, captionFontScale, captionTextColor, captionBackgroundColor, audioCleanup, audioLoudnessTarget, audioNoiseReduction, brollPlacements, editingPreset, zoomIntensity, calloutsEnabled, calloutText, brandIntroText, brandOutroText, brandIntroSeconds, brandOutroSeconds, removePauses, audioClarity, musicUrl, musicVolume, musicDucking, musicFadeInSeconds, musicFadeOutSeconds, generatedPlacements, subtitleLanguage, dubbingEnabled, dubbingVoice, dubbingLanguage } = draft;
  const setTrimStart = (value: SetStateAction<number>) => updateDraftField(setDraft, "trimStart", value);
  const setTrimEnd = (value: SetStateAction<number>) => updateDraftField(setDraft, "trimEnd", value);
  const setCaptions = (value: SetStateAction<StudioManifestCaption[]>) => updateDraftField(setDraft, "captions", value);
  const setCaptionStyle = (value: SetStateAction<ClipEditDraft["captionStyle"]>) => updateDraftField(setDraft, "captionStyle", value);
  const setCaptionPosition = (value: SetStateAction<ClipEditDraft["captionPosition"]>) => updateDraftField(setDraft, "captionPosition", value);
  const setAspectRatio = (value: SetStateAction<ClipEditDraft["aspectRatio"]>) => updateDraftField(setDraft, "aspectRatio", value);
  const setTransition = (value: SetStateAction<ClipEditDraft["transition"]>) => updateDraftField(setDraft, "transition", value);
  const setTransitionDuration = (value: SetStateAction<number>) => updateDraftField(setDraft, "transitionDuration", value);
  const setBrandTemplate = (value: SetStateAction<ClipEditDraft["brandTemplate"]>) => updateDraftField(setDraft, "brandTemplate", value);
  const setBrandPrimaryColor = (value: string) => updateDraftField(setDraft, "brandPrimaryColor", value);
  const setBrandAccentColor = (value: string) => updateDraftField(setDraft, "brandAccentColor", value);
  const setBrandFontFamily = (value: ClipEditDraft["brandFontFamily"]) => updateDraftField(setDraft, "brandFontFamily", value);
  const setReframingMode = (value: ClipEditDraft["reframingMode"]) => updateDraftField(setDraft, "reframingMode", value);
  const setReframingFocusX = (value: number) => updateDraftField(setDraft, "reframingFocusX", value);
  const setReframingFocusY = (value: number) => updateDraftField(setDraft, "reframingFocusY", value);
  const setCaptionFontScale = (value: number) => updateDraftField(setDraft, "captionFontScale", value);
  const setCaptionTextColor = (value: string | null) => updateDraftField(setDraft, "captionTextColor", value);
  const setCaptionBackgroundColor = (value: string | null) => updateDraftField(setDraft, "captionBackgroundColor", value);
  const setAudioCleanup = (value: boolean | null) => updateDraftField(setDraft, "audioCleanup", value);
  const setAudioLoudnessTarget = (value: number) => updateDraftField(setDraft, "audioLoudnessTarget", value);
  const setAudioNoiseReduction = (value: boolean) => updateDraftField(setDraft, "audioNoiseReduction", value);
  const setBrollPlacements = (value: BrollPlacement[] | null) => updateDraftField(setDraft, "brollPlacements", value);
  const setEditingPreset = (value: ClipEditDraft["editingPreset"]) => updateDraftField(setDraft, "editingPreset", value);
  const setZoomIntensity = (value: ClipEditDraft["zoomIntensity"]) => updateDraftField(setDraft, "zoomIntensity", value);
  const setCalloutsEnabled = (value: ClipEditDraft["calloutsEnabled"]) => updateDraftField(setDraft, "calloutsEnabled", value);
  const setCalloutText = (value: ClipEditDraft["calloutText"]) => updateDraftField(setDraft, "calloutText", value);
  const setBrandIntroText = (value: ClipEditDraft["brandIntroText"]) => updateDraftField(setDraft, "brandIntroText", value);
  const setBrandOutroText = (value: ClipEditDraft["brandOutroText"]) => updateDraftField(setDraft, "brandOutroText", value);
  const setBrandIntroSeconds = (value: ClipEditDraft["brandIntroSeconds"]) => updateDraftField(setDraft, "brandIntroSeconds", value);
  const setBrandOutroSeconds = (value: ClipEditDraft["brandOutroSeconds"]) => updateDraftField(setDraft, "brandOutroSeconds", value);
  const setRemovePauses = (value: ClipEditDraft["removePauses"]) => updateDraftField(setDraft, "removePauses", value);
  const setAudioClarity = (value: ClipEditDraft["audioClarity"]) => updateDraftField(setDraft, "audioClarity", value);
  const setMusicUrl = (value: ClipEditDraft["musicUrl"]) => updateDraftField(setDraft, "musicUrl", value);
  const setMusicVolume = (value: ClipEditDraft["musicVolume"]) => updateDraftField(setDraft, "musicVolume", value);
  const setMusicDucking = (value: ClipEditDraft["musicDucking"]) => updateDraftField(setDraft, "musicDucking", value);
  const setMusicFadeInSeconds = (value: ClipEditDraft["musicFadeInSeconds"]) => updateDraftField(setDraft, "musicFadeInSeconds", value);
  const setMusicFadeOutSeconds = (value: ClipEditDraft["musicFadeOutSeconds"]) => updateDraftField(setDraft, "musicFadeOutSeconds", value);
  const setGeneratedPlacements = (value: ClipEditDraft["generatedPlacements"]) => updateDraftField(setDraft, "generatedPlacements", value);
  const setSubtitleLanguage = (value: ClipEditDraft["subtitleLanguage"]) => updateDraftField(setDraft, "subtitleLanguage", value);
  const setDubbingEnabled = (value: ClipEditDraft["dubbingEnabled"]) => updateDraftField(setDraft, "dubbingEnabled", value);
  const setDubbingVoice = (value: ClipEditDraft["dubbingVoice"]) => updateDraftField(setDraft, "dubbingVoice", value);
  const setDubbingLanguage = (value: ClipEditDraft["dubbingLanguage"]) => updateDraftField(setDraft, "dubbingLanguage", value);
  const [playing, setPlaying] = useState(false);
  const [selectedCaption, setSelectedCaption] = useState(0);
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [showSafeAreas, setShowSafeAreas] = useState(true);
  const [metadataTitle, setMetadataTitle] = useState("");
  const [metadataDescription, setMetadataDescription] = useState("");
  const [metadataTone, setMetadataTone] = useState("");
  const [metadataBusy, setMetadataBusy] = useState(false);
  const [metadataStatus, setMetadataStatus] = useState<string | null>(null);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [productionStatus, setProductionStatus] = useState<string | null>(null);
  const [productionError, setProductionError] = useState<string | null>(null);
  const [productionBusy, setProductionBusy] = useState(false);
  const [brollSuggestions, setBrollSuggestions] = useState<BrollSuggestion[]>([]);
  const [brollSkipped, setBrollSkipped] = useState<Array<{ asset_index: number; reason: string }>>([]);
  const [pauseSuggestion, setPauseSuggestion] = useState<number | null>(null);
  const [visualPrompt, setVisualPrompt] = useState("");
  const [generatedVisuals, setGeneratedVisuals] = useState<GeneratedVisualRecord[]>([]);
  const [visualBusy, setVisualBusy] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<"transcript" | "settings" | null>(null);
  const [saving, setSaving] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [renderSubmissionUncertain, setRenderSubmissionUncertain] = useState(false);
  const [savedDraftFingerprint, setSavedDraftFingerprint] = useState<string | null>(null);
  const [editState, setEditState] = useState<EditState | null>(null);
  const [brandDefaultsApplied, setBrandDefaultsApplied] = useState(false);
  const [marketplaceInstalled, setMarketplaceInstalled] = useState<Array<{ installation_id: string; resource_id: string; name: string; category: string; version: string; workspace_id: string | null; payload: Record<string, unknown> }>>([]);
  const [marketplaceSelectedId, setMarketplaceSelectedId] = useState("");
  const [marketplaceApplied, setMarketplaceApplied] = useState<string | null>(null);
  // Phase 15 localization state. Translated tracks are client-side drafts:
  // the active track's captions + subtitle_language persist with the edit.
  const [locCaps, setLocCaps] = useState<LocalizationCapabilities>(UNAVAILABLE_LOCALIZATION);
  const [locTarget, setLocTarget] = useState("es");
  const [locBusy, setLocBusy] = useState(false);
  const [locMessage, setLocMessage] = useState<string | null>(null);
  const [subtitleTracks, setSubtitleTracks] = useState<Record<string, StudioManifestCaption[]>>({});
  const [originalCaptions, setOriginalCaptions] = useState<StudioManifestCaption[] | null>(null);
  const [ttsBusy, setTtsBusy] = useState(false);
  const [ttsMessage, setTtsMessage] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/studio/localization/capabilities", { cache: "no-store" });
        if (!res.ok) return;
        const body = await res.json().catch(() => null);
        if (!cancelled && body && typeof body === "object") setLocCaps(body as LocalizationCapabilities);
      } catch { /* capabilities unavailable: controls stay disabled with reasons */ }
    })();
    return () => { cancelled = true; };
  }, []);
  const sourceLanguage = manifest?.analysis && typeof manifest.analysis.source_language === "string"
    ? normalizeLanguageCode(manifest.analysis.source_language) : null;
  const translationAvailable = locCaps.translation.status === "available";
  const ttsAvailable = locCaps.tts.status === "available";
  const dubbingLanguageValue = dubbingLanguage || subtitleLanguage || locTarget;
  const dubbingVoiceValue = dubbingVoice || languageInfo(dubbingLanguageValue)?.tts_voice || "";
  const translateCurrentCaptions = async () => {
    if (!translationAvailable || locBusy) return;
    const target = normalizeLanguageCode(locTarget);
    if (!target) { setLocMessage("Choose a supported target language."); return; }
    if (sourceLanguage && target === sourceLanguage) { setLocMessage("Target language matches the source language; captions are unchanged."); return; }
    setLocBusy(true); setLocMessage(null);
    try {
      const originals = originalCaptions ?? captions.map((c) => ({ ...c }));
      const sourceTexts = (originalCaptions ?? captions).map((c) => c.text);
      const res = await fetch("/api/studio/localization/translate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texts: sourceTexts, sourceLanguage: sourceLanguage ?? "auto", targetLanguage: target }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Translation failed.");
      const translations: string[] = Array.isArray(body.translations) ? body.translations : [];
      if (translations.length !== sourceTexts.length) throw new Error("Translation returned an unexpected number of lines.");
      const translated = captions.map((c, i) => ({ ...c, text: translations[i] ?? c.text }));
      setOriginalCaptions(originals);
      setSubtitleTracks((prev) => ({ ...prev, [target]: translated }));
      setCaptions(translated);
      setSubtitleLanguage(target);
      setLocMessage(`Translated captions to ${languageInfo(target)?.name ?? target}. Originals are preserved below for comparison; switch tracks to return to them.`);
    } catch (error) {
      setLocMessage(error instanceof Error ? error.message : "Translation failed.");
    } finally { setLocBusy(false); }
  };
  const switchSubtitleTrack = (track: string) => {
    const currentCode = subtitleLanguage || sourceLanguage || "original";
    setSubtitleTracks((prev) => ({ ...prev, [currentCode]: captions }));
    if (track === "original") {
      if (originalCaptions) setCaptions(originalCaptions);
      setSubtitleLanguage(sourceLanguage ?? undefined);
    } else {
      const stored = subtitleTracks[track];
      if (stored) setCaptions(stored);
      setSubtitleLanguage(track);
    }
    setLocMessage(null);
  };
  const previewDubbingVoice = async () => {
    if (!ttsAvailable || ttsBusy) return;
    const sample = captions[0]?.text;
    if (!sample) { setTtsMessage("Add captions first, then preview the voice."); return; }
    setTtsBusy(true); setTtsMessage(null);
    try {
      const res = await fetch("/api/studio/localization/tts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: sample.slice(0, 200), language: dubbingLanguageValue, ...(dubbingVoiceValue ? { voice: dubbingVoiceValue } : {}) }),
      });
      if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error(b.error || "Voice preview failed."); }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
      setTtsMessage("Playing a stock-voice preview of the first caption.");
    } catch (error) {
      setTtsMessage(error instanceof Error ? error.message : "Voice preview failed.");
    } finally { setTtsBusy(false); }
  };
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/studio/marketplace/installed?categories=editing_preset,caption_style,brand_kit,export_config", { cache: "no-store" });
        if (!res.ok) return;
        const body = await res.json().catch(() => ({}));
        if (!cancelled && Array.isArray(body.installed)) setMarketplaceInstalled(body.installed);
      } catch { /* marketplace is optional in Studio; absence shows no controls */ }
    })();
    return () => { cancelled = true; };
  }, []);
  const [selectedExportPreset, setSelectedExportPreset] = useState<string>("tiktok");
  const { defaults: brandDefaults, loaded: brandDefaultsLoaded } = useEditorBrandDefaults();
  const videoRef = useRef<HTMLVideoElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const handleRenderStatus = useCallback((next: EditState) => setEditState(next), []);
  const renderPollingError = useEditRenderStatus({ jobId, editState, onUpdate: handleRenderStatus });
  const currentDraft: ClipEditDraft = {
    trimStart, trimEnd, captions, aspectRatio, captionStyle, captionPosition,
    transition, transitionDuration, brandTemplate, brandPrimaryColor, brandAccentColor, brandFontFamily,
    reframingMode, reframingFocusX, reframingFocusY, captionFontScale, captionTextColor,
    captionBackgroundColor, audioCleanup, audioLoudnessTarget, audioNoiseReduction, brollPlacements,
    editingPreset, zoomIntensity, calloutsEnabled, calloutText, brandIntroText, brandOutroText,
    brandIntroSeconds, brandOutroSeconds, removePauses, audioClarity, musicUrl, musicVolume,
    musicDucking, musicFadeInSeconds, musicFadeOutSeconds, generatedPlacements,
    subtitleLanguage, dubbingEnabled, dubbingVoice, dubbingLanguage,
  };
  const currentDraftFingerprint = editDraftFingerprint(currentDraft);
  const isDirty = savedDraftFingerprint !== currentDraftFingerprint;

  useEffect(() => {
    if (!isDirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const guardInternalNavigation = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.hasAttribute("download")) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin
        || destination.pathname.startsWith("/api/")
        || destination.pathname === window.location.pathname) return;
      if (!window.confirm("You have unsaved editor changes. Leave this page and discard them?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    document.addEventListener("click", guardInternalNavigation, true);
    return () => {
      window.removeEventListener("beforeunload", warnBeforeUnload);
      document.removeEventListener("click", guardInternalNavigation, true);
    };
  }, [isDirty]);

  useEffect(() => {
    let active = true;
    fetch(`/api/studio/jobs/${encodeURIComponent(jobId)}/manifest`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not load the clip manifest.");
        return parseStudioManifest(payload);
      })
      .then((payload) => {
        if (!active) return;
        if (!Array.isArray(payload.clips) || payload.clips.length === 0) {
          throw new Error("This job has no editable clips in its manifest.");
        }
        setManifest(payload);
        const analysis = payload.analysis || {};
        if (["9:16", "1:1", "16:9"].includes(String(analysis.aspect_ratio))) {
          const ratio = analysis.aspect_ratio as "9:16" | "1:1" | "16:9";
          setAspectRatio(ratio);
          setSelectedExportPreset(EXPORT_PRESETS.find((preset) => preset.aspectRatio === ratio)?.id ?? "custom");
        }
        if (["karaoke", "bold", "minimal"].includes(String(analysis.caption_style))) setCaptionStyle(analysis.caption_style as "karaoke" | "bold" | "minimal");
        if (["top", "center", "bottom"].includes(String(analysis.caption_position))) setCaptionPosition(analysis.caption_position as "top" | "center" | "bottom");
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Manifest loading failed.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [jobId]);

  const clip = manifest?.clips[selectedIndex] as StudioManifestClip | undefined;
  const clipUrl = clip
    ? `/api/studio/jobs/${encodeURIComponent(jobId)}/clips/${encodeURIComponent(clip.name)}`
    : "";
  const validationErrors = clip ? validateClipEditDraft(currentDraft, duration || clip.duration) : [];
  const transcriptMatches = searchCaptionIndexes(captions, transcriptQuery);
  const visibleCaptionEntries = transcriptQuery.trim()
    ? transcriptMatches.map((index) => ({ caption: captions[index], index }))
    : captions.map((caption, index) => ({ caption, index }));
  const activeCaptionIdx = activeCaptionIndex(captions, currentTime);
  const previewCaptionGroup = captionGroupAround(captions, activeCaptionIdx);
  const captionSafeOffset = aspectRatio === "16:9" ? 8 : aspectRatio === "1:1" ? 10 : 15;

  const regenerateMetadata = async () => {
    if (!clip || metadataBusy) return;
    setMetadataBusy(true);
    setMetadataError(null);
    setMetadataStatus(null);
    try {
      const payload: { tone?: string; title_override?: string; description_override?: string } = {};
      if (metadataTone) payload.tone = metadataTone;
      const trimmedTitle = metadataTitle.trim();
      if (trimmedTitle && trimmedTitle !== (clip.generated_metadata?.title || "").trim()) payload.title_override = trimmedTitle;
      const trimmedDescription = metadataDescription.trim();
      if (trimmedDescription && trimmedDescription !== (clip.generated_metadata?.description || "").trim()) payload.description_override = trimmedDescription;
      const response = await fetch(`/api/studio/jobs/${encodeURIComponent(jobId)}/clips/${encodeURIComponent(clip.name)}/metadata`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Metadata regeneration failed.");
      const metadata = result.metadata as StudioManifestClip["generated_metadata"];
      if (!metadata) throw new Error("Metadata regeneration returned no metadata.");
      setManifest((current) => current ? {
        ...current,
        clips: current.clips.map((item) => item.name === clip.name ? { ...item, generated_metadata: metadata } : item),
      } : current);
      setMetadataTitle(metadata.title || "");
      setMetadataDescription(metadata.description || "");
      setMetadataStatus("Metadata regenerated from the stored transcript. No video re-analysis was run.");
    } catch (cause) {
      setMetadataError(cause instanceof Error ? cause.message : "Metadata regeneration failed.");
    } finally {
      setMetadataBusy(false);
    }
  };

  const imageConfigured = ((): boolean => {
    const intel = (manifest?.analysis as Record<string, unknown> | undefined)?.intelligence;
    if (!intel || typeof intel !== "object") return false;
    const providers = (intel as Record<string, unknown>).providers;
    return typeof providers === "object" && providers !== null
      && (providers as Record<string, unknown>).image_configured === true;
  })();

  useEffect(() => {
    let active = true;
    fetch(`/api/studio/jobs/${encodeURIComponent(jobId)}/generated-visuals`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not load generated visuals.");
        return payload as { visuals?: GeneratedVisualRecord[] };
      })
      .then((payload) => {
        if (active && Array.isArray(payload.visuals)) setGeneratedVisuals(payload.visuals);
      })
      .catch(() => {
        if (active) setGeneratedVisuals([]);
      });
    return () => { active = false; };
  }, [jobId]);

  const explicitBrollBase = (): BrollPlacement[] => {
    if (brollPlacements != null) return brollPlacements;
    const trimDuration = trimEnd - trimStart;
    return (clip?.broll_placements || []).flatMap((placement) => {
      const start = placement.start - trimStart;
      const end = placement.start + placement.duration - trimStart;
      if (end <= 0 || start >= trimDuration) return [];
      return [{
        asset_index: placement.asset_index,
        start: Math.max(0, start),
        end: Math.min(trimDuration, end),
        source_start: placement.source_start ?? 0,
        muted: true,
        volume: 0,
      }];
    });
  };

  const convertSuggestion = (suggestion: BrollSuggestion): BrollPlacement | null => {
    const trimDuration = trimEnd - trimStart;
    const start = suggestion.start - trimStart;
    const end = suggestion.end - trimStart;
    if (start < 0 || end > trimDuration + 0.05 || end - start < 0.25) return null;
    return {
      asset_index: suggestion.asset_index,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      source_start: suggestion.source_start ?? 0,
      muted: true,
      volume: 0,
    };
  };

  const applyBrollSuggestion = (suggestion: BrollSuggestion) => {
    setProductionError(null);
    setProductionStatus(null);
    const placement = convertSuggestion(suggestion);
    if (!placement) {
      setProductionError("That suggestion falls outside the current trim range. Widen the trim or skip it.");
      return;
    }
    const base = explicitBrollBase();
    if (base.length >= 8) {
      setProductionError("A maximum of 8 B-roll placements is allowed; remove one first.");
      return;
    }
    if (base.some((item) => placement.start < item.end && placement.end > item.start)) {
      setProductionError("That suggestion overlaps an existing B-roll placement.");
      return;
    }
    setBrollPlacements([...base, placement].sort((a, b) => a.start - b.start));
    setProductionStatus(`B-roll asset ${placement.asset_index + 1} placed at ${placement.start.toFixed(2)}–${placement.end.toFixed(2)}s in the trimmed clip.`);
  };

  const applyAllBrollSuggestions = () => {
    setProductionError(null);
    setProductionStatus(null);
    let base = explicitBrollBase();
    let applied = 0;
    let skippedCount = 0;
    for (const suggestion of brollSuggestions) {
      const placement = convertSuggestion(suggestion);
      if (!placement || base.length >= 8 || base.some((item) => placement.start < item.end && placement.end > item.start)) {
        skippedCount += 1;
        continue;
      }
      base = [...base, placement].sort((a, b) => a.start - b.start);
      applied += 1;
    }
    if (applied === 0) {
      setProductionError("No suggestions could be applied inside the current trim without overlapping existing placements.");
      return;
    }
    setBrollPlacements(base);
    setProductionStatus(`Applied ${applied} B-roll suggestion(s)${skippedCount ? `; skipped ${skippedCount} outside the trim or overlapping` : ""}.`);
  };

  const suggestBroll = async () => {
    if (!clip || productionBusy) return;
    setProductionBusy(true);
    setProductionError(null);
    setProductionStatus(null);
    try {
      const response = await fetch(`/api/studio/jobs/${encodeURIComponent(jobId)}/clips/${encodeURIComponent(clip.name)}/production-suggest`, {
        method: "POST",
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not suggest B-roll placements.");
      setBrollSuggestions(Array.isArray(result.suggestions) ? result.suggestions : []);
      setBrollSkipped(Array.isArray(result.skipped) ? result.skipped : []);
      setPauseSuggestion(typeof result.pause_seconds_removable === "number" ? result.pause_seconds_removable : null);
      setProductionStatus(
        `${Array.isArray(result.suggestions) ? result.suggestions.length : 0} contextual suggestion(s) found. Review each reason before applying.`,
      );
    } catch (cause) {
      setProductionError(cause instanceof Error ? cause.message : "Could not suggest B-roll placements.");
    } finally {
      setProductionBusy(false);
    }
  };

  const generateVisual = async () => {
    if (!clip || visualBusy || !imageConfigured) return;
    setVisualBusy(true);
    setProductionError(null);
    setProductionStatus(null);
    try {
      const payload: { filename: string; moment_seconds: number; prompt?: string } = {
        filename: clip.name,
        moment_seconds: Math.round(currentTime * 1000) / 1000,
      };
      const prompt = visualPrompt.trim();
      if (prompt) payload.prompt = prompt.slice(0, 1000);
      const response = await fetch(`/api/studio/jobs/${encodeURIComponent(jobId)}/generated-visuals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Visual generation failed.");
      const record = result.metadata as GeneratedVisualRecord | undefined;
      if (!record || typeof record.visual_index !== "number") throw new Error("Visual generation returned no metadata.");
      setGeneratedVisuals((current) => [...current.filter((item) => item.visual_index !== record.visual_index), record].sort((a, b) => a.visual_index - b.visual_index));
      setProductionStatus(`Generated visual ${record.visual_index + 1} saved for this job. Place it on the timeline below.`);
    } catch (cause) {
      setProductionError(cause instanceof Error ? cause.message : "Visual generation failed.");
    } finally {
      setVisualBusy(false);
    }
  };

  const placeGeneratedVisual = (visualIndex: number) => {
    setProductionError(null);
    setProductionStatus(null);
    const trimDuration = trimEnd - trimStart;
    const current = generatedPlacements ?? [];
    if (current.length >= 8) {
      setProductionError("A maximum of 8 generated placements is allowed; remove one first.");
      return;
    }
    const desiredStart = Math.max(0, currentTime - trimStart);
    const start = Math.max(0, Math.min(desiredStart, Math.max(0, trimDuration - 0.25)));
    const end = Math.min(trimDuration, start + 3);
    if (end - start < 0.25) {
      setProductionError("Move the playhead inside the trimmed clip to place a visual.");
      return;
    }
    if (current.some((item) => start < item.end && end > item.start)) {
      setProductionError("Generated placements must not overlap; move the playhead or remove the conflicting placement.");
      return;
    }
    const placement: GeneratedPlacement = {
      visual_index: visualIndex,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
    };
    setGeneratedPlacements([...current, placement].sort((a, b) => a.start - b.start));
    setProductionStatus(`Generated visual ${visualIndex + 1} placed at ${placement.start.toFixed(2)}–${placement.end.toFixed(2)}s in the trimmed clip.`);
  };

  useEffect(() => {
    if (!clip) return;
    setCaptions((clip.captions || []).map((caption) => ({ ...caption })));
    setTrimStart(0);
    setTrimEnd(clip.duration);
    setDuration(clip.duration);
    setCurrentTime(0);
    setSelectedCaption(0);
    setEditState(null);
    setRenderSubmissionUncertain(false);
    setSavedDraftFingerprint(null);
    setBrandDefaultsApplied(false);
    setTransition("fade");
    setTransitionDuration(0.5);
    setReframingMode("auto");
    setReframingFocusX(0.5);
    setReframingFocusY(0.5);
    setCaptionFontScale(1);
    setCaptionTextColor(null);
    setCaptionBackgroundColor(null);
    setAudioCleanup(null);
    setAudioLoudnessTarget(-16);
    setAudioNoiseReduction(true);
    setBrollPlacements(null);
    setEditingPreset(undefined);
    setZoomIntensity(undefined);
    setCalloutsEnabled(undefined);
    setCalloutText(undefined);
    setBrandIntroText(undefined);
    setBrandOutroText(undefined);
    setBrandIntroSeconds(undefined);
    setBrandOutroSeconds(undefined);
    setRemovePauses(undefined);
    setAudioClarity(undefined);
    setMusicUrl(undefined);
    setMusicVolume(undefined);
    setMusicDucking(undefined);
    setMusicFadeInSeconds(undefined);
    setMusicFadeOutSeconds(undefined);
    setGeneratedPlacements(undefined);
    setProductionStatus(null);
    setProductionError(null);
    setBrollSuggestions([]);
    setBrollSkipped([]);
    setPauseSuggestion(null);
    setVisualPrompt("");
    setTranscriptQuery("");
    setMetadataTitle(clip.generated_metadata?.title || "");
    setMetadataDescription(clip.generated_metadata?.description || "");
    setMetadataTone(clip.generated_metadata?.tone && clip.generated_metadata.tone !== "neutral" ? clip.generated_metadata.tone : "");
    setMetadataStatus(null);
    setMetadataError(null);
    setPlaying(false);
  }, [clip?.name]);

  useEffect(() => {
    if (!clip) return;
    let active = true;
    fetch(`/api/studio/jobs/${encodeURIComponent(jobId)}/edits`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not load saved editor versions.");
        return payload as { edits: SavedEdit[] };
      })
      .then((payload) => {
        if (!active) return;
        const saved = payload.edits.find((item) => item.clip_name === clip.name);
        if (!saved) {
          if (brandDefaults) {
            setCaptionStyle(brandDefaults.captionStyle);
            setCaptionPosition(brandDefaults.captionPosition);
            setBrandPrimaryColor(brandDefaults.primaryColor);
            setBrandAccentColor(brandDefaults.accentColor);
            setBrandFontFamily(brandDefaults.fontFamily);
          }
          setBrandDefaultsApplied(true);
          return;
        }
        setBrandDefaultsApplied(false);
        setTrimStart(saved.settings.trim_start);
        setTrimEnd(saved.settings.trim_end);
        setCaptions(saved.settings.captions || []);
        setAspectRatio(saved.settings.aspect_ratio);
        setCaptionStyle(saved.settings.caption_style);
        setCaptionPosition(saved.settings.caption_position);
        setTransition(saved.settings.transition);
        setTransitionDuration(saved.settings.transition_duration);
        setBrandTemplate(saved.settings.brand_template);
        setBrandPrimaryColor(saved.settings.brand_primary_color || "#080b12");
        setBrandAccentColor(saved.settings.brand_accent_color || "#FDE047");
        setBrandFontFamily(saved.settings.brand_font_family || "Arial");
        const phase2 = phase2FieldsFromPayload(saved.settings);
        if (phase2.reframingMode !== undefined) setReframingMode(phase2.reframingMode);
        if (phase2.reframingFocusX !== undefined) setReframingFocusX(phase2.reframingFocusX);
        if (phase2.reframingFocusY !== undefined) setReframingFocusY(phase2.reframingFocusY);
        if (phase2.captionFontScale !== undefined) setCaptionFontScale(phase2.captionFontScale);
        if (phase2.captionTextColor !== undefined) setCaptionTextColor(phase2.captionTextColor);
        if (phase2.captionBackgroundColor !== undefined) setCaptionBackgroundColor(phase2.captionBackgroundColor);
        if (phase2.audioCleanup !== undefined) setAudioCleanup(phase2.audioCleanup);
        if (phase2.audioLoudnessTarget !== undefined) setAudioLoudnessTarget(phase2.audioLoudnessTarget);
        if (phase2.audioNoiseReduction !== undefined) setAudioNoiseReduction(phase2.audioNoiseReduction);
        if (phase2.brollPlacements !== undefined) setBrollPlacements(phase2.brollPlacements);
        if (phase2.editingPreset !== undefined) setEditingPreset(phase2.editingPreset);
        if (phase2.zoomIntensity !== undefined) setZoomIntensity(phase2.zoomIntensity);
        if (phase2.calloutsEnabled !== undefined) setCalloutsEnabled(phase2.calloutsEnabled);
        if (phase2.calloutText !== undefined) setCalloutText(phase2.calloutText);
        if (phase2.brandIntroText !== undefined) setBrandIntroText(phase2.brandIntroText);
        if (phase2.brandOutroText !== undefined) setBrandOutroText(phase2.brandOutroText);
        if (phase2.brandIntroSeconds !== undefined) setBrandIntroSeconds(phase2.brandIntroSeconds);
        if (phase2.brandOutroSeconds !== undefined) setBrandOutroSeconds(phase2.brandOutroSeconds);
        if (phase2.subtitleLanguage !== undefined) setSubtitleLanguage(phase2.subtitleLanguage);
        if (phase2.dubbingEnabled !== undefined) setDubbingEnabled(phase2.dubbingEnabled);
        if (phase2.dubbingVoice !== undefined) setDubbingVoice(phase2.dubbingVoice);
        if (phase2.dubbingLanguage !== undefined) setDubbingLanguage(phase2.dubbingLanguage);
        if (phase2.removePauses !== undefined) setRemovePauses(phase2.removePauses);
        if (phase2.audioClarity !== undefined) setAudioClarity(phase2.audioClarity);
        if (phase2.musicVolume !== undefined) setMusicVolume(phase2.musicVolume);
        if (phase2.musicDucking !== undefined) setMusicDucking(phase2.musicDucking);
        if (phase2.musicFadeInSeconds !== undefined) setMusicFadeInSeconds(phase2.musicFadeInSeconds);
        if (phase2.musicFadeOutSeconds !== undefined) setMusicFadeOutSeconds(phase2.musicFadeOutSeconds);
        if (phase2.generatedPlacements !== undefined) setGeneratedPlacements(phase2.generatedPlacements);
        setEditState(saved);
        setSavedDraftFingerprint(editDraftFingerprint({
          trimStart: saved.settings.trim_start,
          trimEnd: saved.settings.trim_end,
          captions: saved.settings.captions || [],
          aspectRatio: saved.settings.aspect_ratio,
          captionStyle: saved.settings.caption_style,
          captionPosition: saved.settings.caption_position,
          transition: saved.settings.transition,
          transitionDuration: saved.settings.transition_duration,
          brandTemplate: saved.settings.brand_template,
          brandPrimaryColor: saved.settings.brand_primary_color || "#080b12",
          brandAccentColor: saved.settings.brand_accent_color || "#FDE047",
          brandFontFamily: saved.settings.brand_font_family || "Arial",
          reframingMode: phase2.reframingMode ?? "auto",
          reframingFocusX: phase2.reframingFocusX ?? 0.5,
          reframingFocusY: phase2.reframingFocusY ?? 0.5,
          captionFontScale: phase2.captionFontScale ?? 1,
          captionTextColor: phase2.captionTextColor ?? null,
          captionBackgroundColor: phase2.captionBackgroundColor ?? null,
          audioCleanup: phase2.audioCleanup ?? null,
          audioLoudnessTarget: phase2.audioLoudnessTarget ?? -16,
          audioNoiseReduction: phase2.audioNoiseReduction ?? true,
          brollPlacements: phase2.brollPlacements ?? null,
          editingPreset: phase2.editingPreset,
          zoomIntensity: phase2.zoomIntensity,
          calloutsEnabled: phase2.calloutsEnabled,
          calloutText: phase2.calloutText,
          brandIntroText: phase2.brandIntroText,
          brandOutroText: phase2.brandOutroText,
          brandIntroSeconds: phase2.brandIntroSeconds,
          brandOutroSeconds: phase2.brandOutroSeconds,
          removePauses: phase2.removePauses,
          audioClarity: phase2.audioClarity,
          musicVolume: phase2.musicVolume,
          musicDucking: phase2.musicDucking,
          musicFadeInSeconds: phase2.musicFadeInSeconds,
          musicFadeOutSeconds: phase2.musicFadeOutSeconds,
          generatedPlacements: phase2.generatedPlacements,
        }));
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load saved editor versions.");
      });
    return () => { active = false; };
  }, [clip?.name, jobId, brandDefaults, brandDefaultsLoaded]);

  useEffect(() => {
    if (!brandDefaultsApplied) return;
    setSavedDraftFingerprint(currentDraftFingerprint);
    setBrandDefaultsApplied(false);
  }, [brandDefaultsApplied, currentDraftFingerprint]);

  const seek = useCallback((time: number) => {
    const bounded = Math.max(0, Math.min(duration || clip?.duration || 0, time));
    if (videoRef.current) videoRef.current.currentTime = bounded;
    setCurrentTime(bounded);
  }, [clip?.duration, duration]);

  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    const time = video.currentTime;
    if (trimEnd > trimStart && time >= trimEnd) {
      video.pause();
      video.currentTime = trimStart;
      setCurrentTime(trimStart);
      setPlaying(false);
      return;
    }
    setCurrentTime(time);
  };

  const setBoundary = (which: "in" | "out", value: number) => {
    const max = duration || clip?.duration || 0;
    const next = Math.max(0, Math.min(max, Number.isFinite(value) ? value : 0));
    if (which === "in") {
      const bounded = Math.min(next, Math.max(0, trimEnd - 0.25));
      setTrimStart(bounded);
      if (currentTime < bounded) seek(bounded);
    } else {
      const bounded = Math.max(Math.min(max, trimStart + 0.25), next);
      setTrimEnd(bounded);
      if (videoRef.current && videoRef.current.currentTime > bounded) seek(bounded);
    }
  };

  const togglePlayback = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) {
      video.pause();
      setPlaying(false);
      return;
    }
    if (video.currentTime < trimStart || video.currentTime >= trimEnd) {
      video.currentTime = trimStart;
    }
    try {
      await video.play();
      setPlaying(true);
    } catch {
      setError("Browser playback was blocked. Use the video play control to start playback.");
    }
  };

  const updateCaption = (index: number, value: string) => {
    setCaptions((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, text: value } : item));
  };

  const updateCaptionTiming = (index: number, field: "start" | "end", value: number) => {
    if (!Number.isFinite(value)) return;
    const bounded = Math.max(0, Math.min(duration || clip?.duration || 0, value));
    const minimumGap = Math.min(0.02, duration || clip?.duration || 0.02);
    const maximum = duration || clip?.duration || 0;
    setCaptions((items) => items.map((item, itemIndex) => {
      if (itemIndex !== index) return item;
      if (field === "start") {
        return { ...item, start: Math.min(bounded, Math.max(0, item.end - minimumGap)) };
      }
      const safeStart = Math.min(item.start, Math.max(0, maximum - minimumGap));
      return { ...item, start: safeStart, end: Math.max(safeStart + minimumGap, Math.min(maximum, bounded)) };
    }));
  };

  const addCaptionAtPlayhead = () => {
    const max = duration || clip?.duration || 0;
    if (max < 0.05) return;
    const start = Math.max(0, Math.min(max - 0.05, currentTime));
    const end = Math.min(max, start + Math.min(0.8, max - start));
    const next = [...captions, { start, end, text: "New word" }].sort((a, b) => a.start - b.start);
    const index = next.findIndex((item) => item.start === start && item.end === end && item.text === "New word");
    setCaptions(next);
    setSelectedCaption(Math.max(0, index));
  };

  const removeSelectedCaption = () => {
    setCaptions((items) => items.filter((_, index) => index !== selectedCaption));
    setSelectedCaption((index) => Math.max(0, Math.min(index, captions.length - 2)));
  };

  const setTrimToSelectedCaption = (which: "in" | "out") => {
    const caption = captions[selectedCaption];
    if (!caption) return;
    setBoundary(which, which === "in" ? caption.start : caption.end);
  };

  const startTrimDrag = (which: "in" | "out") => (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const bounds = timelineRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0) return;
    const move = (pointer: PointerEvent) => {
      setBoundary(which, timeAtFraction((pointer.clientX - bounds.left) / bounds.width, duration || clip?.duration || 0));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const saveEditedClip = async () => {
    if (!clip || saving) return;
    setSaving(true);
    setError(null);
    try {
      const settings = toClipEditPayload(currentDraft, duration || clip.duration, getExportPreset(selectedExportPreset)?.id ?? null);
      const response = await fetch(
        `/api/studio/jobs/${encodeURIComponent(jobId)}/clips/${encodeURIComponent(clip.name)}/edits`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings) },
      );
      const saved = await response.json();
      if (!response.ok) throw new Error(saved.error || "Could not save this edit.");
      setEditState({
        edit_id: saved.edit_id,
        state: "SAVED",
        persistenceWarning: saved.persistenceWarning || null,
      });
      setSavedDraftFingerprint(currentDraftFingerprint);
      setRenderSubmissionUncertain(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this edit.");
    } finally {
      setSaving(false);
    }
  };

  const recheckRenderStatus = async () => {
    if (!editState) return;
    setRendering(true);
    try {
      const response = await fetch(
        `/api/studio/jobs/${encodeURIComponent(jobId)}/edits/${encodeURIComponent(editState.edit_id)}`,
        { cache: "no-store" },
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `Status check failed (HTTP ${response.status}).`);
      setEditState(payload as EditState);
      setRenderSubmissionUncertain(false);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reconcile render status.");
    } finally {
      setRendering(false);
    }
  };

  const renderEditedClip = async () => {
    if (!clip || !editState || isDirty || renderSubmissionUncertain
      || !["SAVED", "FAILED"].includes(editState.state) || rendering) return;
    setRendering(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/studio/jobs/${encodeURIComponent(jobId)}/edits/${encodeURIComponent(editState.edit_id)}`,
        { method: "POST" },
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not start the edited export.");
      setEditState(payload as EditState);
      setRenderSubmissionUncertain(false);
    } catch (cause) {
      // A lost POST response does not prove that the worker rejected the render.
      // Reconcile the existing edit before allowing another render submission.
      try {
        const statusResponse = await fetch(
          `/api/studio/jobs/${encodeURIComponent(jobId)}/edits/${encodeURIComponent(editState.edit_id)}`,
          { cache: "no-store" },
        );
        const statusPayload = await statusResponse.json();
        if (!statusResponse.ok) throw new Error(statusPayload.error || "Could not confirm render status.");
        setEditState(statusPayload as EditState);
        setRenderSubmissionUncertain(false);
        setError(`Render request response was lost; current state was reconciled: ${statusPayload.state}.`);
      } catch {
        setRenderSubmissionUncertain(true);
        setError("The render request outcome is unknown. Recheck its status before retrying; a duplicate render will not be submitted automatically.");
      }
    } finally {
      setRendering(false);
    }
  };

  if (loading) {
    return <div className="flex min-h-[50vh] items-center justify-center gap-3 text-sm text-neutral-400"><Loader2 className="h-5 w-5 animate-spin" />Loading Studio manifest…</div>;
  }
  if (error && !manifest) {
    return <div className="mx-auto max-w-2xl rounded-xl border border-red-500/30 bg-red-500/5 p-6 text-sm text-red-300"><AlertCircle className="mb-2 h-5 w-5" />{error}<div className="mt-4"><Link href="/dashboard" className="text-neutral-200 underline">Return to dashboard</Link></div></div>;
  }
  if (!manifest || !clip) {
    return <div className="mx-auto max-w-2xl rounded-xl border border-neutral-800 p-6 text-sm text-neutral-400">No clips are available for this job.</div>;
  }

  return (
    <main className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard" className="mb-2 inline-flex items-center gap-2 text-xs text-neutral-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" />Dashboard</Link>
          <h1 className="text-2xl font-bold tracking-tight text-white">Studio editor</h1>
          <p className="text-xs text-neutral-500">Job {jobId} · {manifest.clips.length} generated clips</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`${clipUrl}?download=1`} className="inline-flex items-center gap-2 rounded-md border border-neutral-700 px-3 py-2 text-sm text-neutral-200 hover:border-neutral-500"><Download className="h-4 w-4" />Original clip</a>
          <Button onClick={saveEditedClip} disabled={saving || !isDirty || trimEnd - trimStart < 0.25 || validationErrors.length > 0} variant="outline">
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Save changes
          </Button>
          <Button onClick={renderEditedClip} disabled={saving || rendering || renderSubmissionUncertain || isDirty || !editState || !["SAVED", "FAILED"].includes(editState.state)} className="bg-emerald-500 text-neutral-950 hover:bg-emerald-400">
            {rendering ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
            {editState?.state === "FAILED" ? "Retry render" : "Render MP4"}
          </Button>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-300">{error}</div>}
      {renderPollingError && <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-200">{renderPollingError}</div>}
      {renderSubmissionUncertain && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-200"><span>Render outcome is unconfirmed. Check status before retrying.</span><Button size="sm" variant="outline" onClick={recheckRenderStatus} disabled={rendering}>Recheck status</Button></div>}
      {isDirty && <p role="status" className="text-xs text-amber-300">Unsaved changes — save before rendering or leaving this editor.</p>}
      {validationErrors.length > 0 && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs text-red-300">
          <p className="font-medium">This edit cannot be saved yet:</p>
          <ul className="mt-1 list-inside list-disc">
            {validationErrors.map((message) => <li key={message}>{message}</li>)}
          </ul>
        </div>
      )}

      <div className="mb-3 flex gap-2 xl:hidden">
        <Button size="sm" variant={mobilePanel === "transcript" ? "default" : "outline"} onClick={() => setMobilePanel(mobilePanel === "transcript" ? null : "transcript")} aria-expanded={mobilePanel === "transcript"}>
          Transcript & context
        </Button>
        <Button size="sm" variant={mobilePanel === "settings" ? "default" : "outline"} onClick={() => setMobilePanel(mobilePanel === "settings" ? null : "settings")} aria-expanded={mobilePanel === "settings"}>
          Edit properties
        </Button>
      </div>
      {mobilePanel && <button type="button" aria-label="Close editor panel" className="fixed inset-0 z-40 bg-black/70 xl:hidden" onClick={() => setMobilePanel(null)} />}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(15rem,0.9fr)_minmax(0,1.6fr)_20rem]">
        <aside className={`order-2 space-y-4 xl:order-1 ${mobilePanel === "transcript" ? "fixed inset-x-3 top-24 bottom-4 z-50 overflow-y-auto rounded-xl border border-neutral-700 bg-neutral-950 p-3 shadow-2xl" : "hidden xl:block"}`}>
          <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-sm font-semibold text-white">Editable word-level transcript</h2><Button type="button" size="sm" variant="ghost" className="xl:hidden" onClick={() => setMobilePanel(null)}>Close</Button></div>
            <label className="mb-3 flex items-center gap-2 rounded-md border border-neutral-800 bg-neutral-900 px-2">
              <Search className="h-4 w-4 shrink-0 text-neutral-500" aria-hidden />
              <input
                type="search"
                value={transcriptQuery}
                onChange={(event) => setTranscriptQuery(event.target.value)}
                placeholder="Search transcript words"
                aria-label="Search transcript"
                className="w-full bg-transparent py-2 text-sm text-neutral-100 outline-none placeholder:text-neutral-600"
              />
            </label>
            {transcriptQuery.trim() && (
              <p role="status" className="mb-2 text-[11px] text-neutral-400">
                {transcriptMatches.length} matching word{transcriptMatches.length === 1 ? "" : "s"} — select a row to seek and edit it.
              </p>
            )}
            {captions.length ? (
              <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {visibleCaptionEntries.length === 0 && <p className="text-xs text-neutral-500">No transcript words match “{transcriptQuery.trim()}”.</p>}
                {visibleCaptionEntries.map(({ caption, index }) => (
                  <div key={`${caption.start}-${index}`} className={`grid grid-cols-[2.8rem_4rem_4rem_minmax(0,1fr)] items-center gap-2 rounded-md border p-2 ${selectedCaption === index ? "border-emerald-500/50 bg-emerald-500/5" : "border-neutral-800"}`}>
                    <button type="button" onClick={() => { setSelectedCaption(index); seek(caption.start); }} className="text-left font-mono text-[10px] text-neutral-500" title={`Word ${index + 1}`}>{formatTimestamp(caption.start)}</button>
                    <input aria-label={`Caption word ${index + 1} start time`} type="number" min={0} max={duration || clip.duration} step={0.05} value={caption.start} onFocus={() => setSelectedCaption(index)} onChange={(event) => updateCaptionTiming(index, "start", Number(event.target.value))} className="w-full rounded border border-neutral-800 bg-neutral-900 px-1 py-1 text-[10px] text-neutral-300 outline-none focus:border-emerald-500" />
                    <input aria-label={`Caption word ${index + 1} end time`} type="number" min={0} max={duration || clip.duration} step={0.05} value={caption.end} onFocus={() => setSelectedCaption(index)} onChange={(event) => updateCaptionTiming(index, "end", Number(event.target.value))} className="w-full rounded border border-neutral-800 bg-neutral-900 px-1 py-1 text-[10px] text-neutral-300 outline-none focus:border-emerald-500" />
                    <input aria-label={`Caption word ${index + 1} text`} maxLength={100} value={caption.text} onFocus={() => setSelectedCaption(index)} onChange={(event) => updateCaption(index, event.target.value)} className="w-full rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-100 outline-none focus:border-emerald-500" />
                  </div>
                ))}
              </div>
            ) : <p className="text-xs text-neutral-500">{clip.transcript || "No word-level transcript was included in this clip manifest."}</p>}
          </section>
          <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-3">
            <h2 className="mb-3 text-sm font-semibold text-white">Generated clips</h2>
            <div className="space-y-2">
              {manifest.clips.map((item, index) => (
                <div key={item.name} className={`rounded-lg border p-3 transition-colors ${index === selectedIndex ? "border-emerald-500/60 bg-emerald-500/10" : "border-neutral-800 bg-neutral-900/50 hover:border-neutral-600"}`}>
                  <button type="button" onClick={() => {
                    if (index !== selectedIndex && isDirty && !window.confirm("You have unsaved changes to the current clip. Switch clips and discard them?")) return;
                    setSelectedIndex(index);
                  }} className="w-full text-left">
                    <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium text-neutral-100">{item.name}</span><span className="font-mono text-xs text-emerald-300">{Math.round(item.virality_score ?? item.score ?? 0)}/100</span></div>
                    <p className="mt-1 line-clamp-2 text-xs text-neutral-400">{item.transcript || "Transcript unavailable"}</p>
                    <p className="mt-2 text-[10px] text-neutral-500">{Number(item.duration || 0).toFixed(1)} seconds</p>
                    {(item.intelligence?.narrative?.type || item.confidence !== undefined || item.generated_metadata?.title) ? <p className="mt-1 text-[10px] leading-relaxed text-neutral-500">
                      {[item.intelligence?.narrative?.type ? `${item.intelligence.narrative.type} moment` : null,
                        item.confidence !== undefined ? `confidence ${Math.round(Math.max(0, Math.min(1, item.confidence)) * 100)}%` : null,
                        item.generated_metadata?.title || null].filter(Boolean).join(" · ")}
                    </p> : null}
                  </button>
                  <a href={`/api/studio/jobs/${encodeURIComponent(jobId)}/clips/${encodeURIComponent(item.name)}?download=1`} className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 hover:text-emerald-200">
                    <Download className="h-3 w-3" />Export MP4
                  </a>
                </div>
              ))}
            </div>
          </section>
          <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-3">
            <h2 className="mb-2 text-sm font-semibold text-white">Why this clip ranked</h2>
            {clip.score_factors ? <div className="space-y-2">{Object.entries(clip.score_factors).map(([name, score]) => <div key={name} className="flex items-center justify-between gap-3 text-xs"><span className="text-neutral-400">{name.replaceAll("_", " ")}</span><span className="font-mono text-neutral-200">{Number(score).toFixed(1)}</span></div>)}</div> : <p className="text-xs text-neutral-500">Scoring details are not available.</p>}
            {clip.score_reasons?.length ? <p className="mt-3 border-t border-neutral-800 pt-3 text-xs text-neutral-400">{clip.score_reasons.join(" · ")}</p> : null}
            {(clip.prompt_match !== undefined || clip.prompt_explanation?.length) ? <div className="mt-3 border-t border-neutral-800 pt-3 text-xs text-neutral-400">{clip.prompt_match !== undefined ? <p className="tabular-nums text-emerald-300">Prompt match {Math.round(Math.max(0, Math.min(1, clip.prompt_match)) * 100)}%</p> : null}{clip.prompt_explanation?.map((line, index) => <p key={index} className="mt-1">{line}</p>)}{clip.prompt_synonyms_matched?.length ? <p className="mt-1">Synonym matches: {clip.prompt_synonyms_matched.join(", ")}</p> : null}{clip.prompt_unsupported_requests?.map((line, index) => <p key={`unsupported-${index}`} className="mt-1 text-amber-300">{line}</p>)}</div> : null}
            {clip.audience && clip.audience_adjustment !== undefined && clip.audience_adjustment !== 0 ? <p className="mt-2 text-xs text-neutral-400">Audience “{clip.audience}” adjustment {clip.audience_adjustment > 0 ? "+" : ""}{clip.audience_adjustment.toFixed(1)} pts (selection order only; score unchanged)</p> : null}
            {clip.score_explanation ? <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">{clip.score_explanation}</p> : null}
          </section>
          {(clip.intelligence || clip.generated_metadata) ? <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-3">
            <h2 className="mb-2 text-sm font-semibold text-white">AI intelligence</h2>
            {clip.intelligence?.narrative?.type ? <p className="text-xs text-neutral-300">Story type: <span className="font-medium text-emerald-300">{clip.intelligence.narrative.type}</span>
              {clip.intelligence.narrative.completeness_score !== undefined ? <> · completeness {Math.round(Math.max(0, Math.min(1, clip.intelligence.narrative.completeness_score)) * 100)}%</> : null}</p> : null}
            {clip.intelligence?.narrative?.completeness_issues?.length ? <p className="mt-1 text-[11px] text-amber-300">Completeness notes: {clip.intelligence.narrative.completeness_issues.join(", ").replaceAll("_", " ")}</p> : null}
            {clip.intelligence?.topics?.length ? <p className="mt-2 text-xs text-neutral-400">Topics: {clip.intelligence.topics.join(" · ")}</p> : null}
            {clip.confidence !== undefined ? <p className="mt-1 text-xs text-neutral-400">Signal confidence {Math.round(Math.max(0, Math.min(1, clip.confidence)) * 100)}%{clip.intelligence?.missing_signals?.length ? <> · not measured: {clip.intelligence.missing_signals.join(", ").replaceAll("_", " ")}</> : null}</p> : null}
            {clip.intelligence?.visual?.available ? <p className="mt-1 text-xs text-neutral-400">Visual samples: face present in {Math.round((clip.intelligence.visual.face_presence_ratio ?? 0) * 100)}% of sampled frames · mean activity {Math.round((clip.intelligence.visual.mean_activity ?? 0) * 100)}% (presence only, no identification)</p> : null}
            {clip.intelligence?.audience_scores ? <div className="mt-3 space-y-1">{Object.entries(clip.intelligence.audience_scores).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, value]) => <div key={name} className="flex items-center justify-between gap-3 text-xs"><span className="text-neutral-400">{name.replaceAll("_", " ")}</span><span className="font-mono text-neutral-200">{Math.round(Math.max(0, Math.min(1, value)) * 100)}%</span></div>)}</div> : null}
            {clip.intelligence?.signals_note ? <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">{clip.intelligence.signals_note}</p> : null}
            <h3 className="mt-4 mb-2 text-xs font-semibold tracking-wide text-neutral-300 uppercase">Generated metadata</h3>
            {clip.generated_metadata?.hook ? <p className="text-xs text-neutral-400">Hook: “{clip.generated_metadata.hook}”</p> : null}
            <label className="mt-2 block text-[11px] text-neutral-400" htmlFor="clipforge-metadata-title">Suggested title</label>
            <input id="clipforge-metadata-title" value={metadataTitle} maxLength={100} onChange={(event) => setMetadataTitle(event.target.value)} disabled={metadataBusy} className="mt-1 w-full rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60" />
            <label className="mt-2 block text-[11px] text-neutral-400" htmlFor="clipforge-metadata-description">Description</label>
            <textarea id="clipforge-metadata-description" value={metadataDescription} maxLength={600} rows={3} onChange={(event) => setMetadataDescription(event.target.value)} disabled={metadataBusy} className="mt-1 w-full rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60" />
            {clip.generated_metadata?.hashtags?.length ? <p className="mt-2 text-xs text-emerald-300/80">{clip.generated_metadata.hashtags.join(" ")}</p> : null}
            <div className="mt-3 flex items-center gap-2">
              <select aria-label="Metadata tone" value={metadataTone} onChange={(event) => setMetadataTone(event.target.value)} disabled={metadataBusy} className="h-9 rounded-md border border-neutral-800 bg-neutral-900 px-2 text-xs text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60">
                <option value="">Tone: current</option>
                <option value="informative">Informative</option>
                <option value="entertaining">Entertaining</option>
                <option value="motivational">Motivational</option>
                <option value="neutral">Neutral</option>
              </select>
              <Button type="button" size="sm" variant="outline" onClick={() => void regenerateMetadata()} disabled={metadataBusy}>
                {metadataBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />} Regenerate
              </Button>
            </div>
            <p className="mt-1 text-[11px] text-neutral-500">Regenerates from the stored transcript only. Edited titles must reuse transcript words and are validated by the backend.</p>
            {metadataStatus ? <p role="status" className="mt-2 text-xs text-emerald-300">{metadataStatus}</p> : null}
            {metadataError ? <p role="alert" className="mt-2 text-xs text-red-300">{metadataError}</p> : null}
          </section> : null}
        </aside>

        <section className="order-1 min-w-0 space-y-4 xl:order-2">
          <div className="overflow-hidden rounded-xl border border-neutral-800 bg-black">
            <div className="flex min-h-[320px] items-center justify-center p-3">
              <div
                className="relative mx-auto overflow-hidden rounded-md bg-neutral-900"
                style={{
                  aspectRatio: aspectRatio === "9:16" ? "9 / 16" : aspectRatio === "1:1" ? "1 / 1" : "16 / 9",
                  width: aspectRatio === "9:16"
                    ? "min(100%, 405px, calc(72vh * 9 / 16))"
                    : aspectRatio === "1:1"
                      ? "min(100%, 640px, 72vh)"
                      : "min(100%, 960px, calc(72vh * 16 / 9))",
                }}
              >
                <video
                  key={clip.name}
                  ref={videoRef}
                  src={clipUrl}
                  controls
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-cover"
                  onLoadedMetadata={(event) => {
                    const length = event.currentTarget.duration;
                    setDuration(length);
                    setTrimEnd((current) => current === 0 || current > length ? length : current);
                  }}
                  onTimeUpdate={onTimeUpdate}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  style={reframingMode === "manual" ? { objectPosition: `${(reframingFocusX ?? 0.5) * 100}% ${(reframingFocusY ?? 0.5) * 100}%` } : undefined}
                />
                {showSafeAreas && (
                  <>
                    <div aria-hidden className="pointer-events-none absolute inset-0 border border-dashed border-white/25" />
                    <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-dashed border-amber-300/50" style={{ bottom: `${captionSafeOffset}%` }} />
                  </>
                )}
                {reframingMode === "manual" && (
                  <div aria-hidden className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-300 bg-emerald-400/30" style={{ left: `${(reframingFocusX ?? 0.5) * 100}%`, top: `${(reframingFocusY ?? 0.5) * 100}%` }} />
                )}
                {previewCaptionGroup.length > 0 && (
                  <div aria-hidden className="pointer-events-none absolute inset-x-[6%] flex flex-wrap justify-center gap-[0.22em] rounded-2xl px-3 py-2 text-center font-black" style={{
                    ...(captionPosition === "top" ? { top: "12%" } : captionPosition === "center" ? { top: "50%", transform: "translateY(-50%)" } : { bottom: `${captionSafeOffset}%` }),
                    fontSize: `calc(clamp(14px, 3vw, 32px) * ${captionFontScale ?? 1})`,
                    background: captionBackgroundColor ?? (captionStyle === "minimal" ? "transparent" : "rgba(0,0,0,0.58)"),
                    color: captionTextColor ?? "#fff",
                    textShadow: "0 2px 10px rgba(0,0,0,0.95)",
                  }}>
                    {previewCaptionGroup.map((word, wordIndex) => {
                      const isActive = currentTime >= word.start && currentTime < word.end;
                      return <span key={`${word.start}-${wordIndex}`} style={isActive ? { color: brandAccentColor } : undefined}>{word.text}</span>;
                    })}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-800 bg-neutral-950 p-3">
              <div className="text-xs text-neutral-400">Source preview · approximate {aspectRatio} output crop · {currentTime.toFixed(2)}s / {(duration || clip.duration).toFixed(2)}s{clip.render ? ` · renders at ${clip.render.width}×${clip.render.height} · ${clip.render.fps}fps` : ""}</div>
              <label className="flex items-center gap-2 text-xs text-neutral-300">
                <input type="checkbox" checked={showSafeAreas} onChange={(event) => setShowSafeAreas(event.target.checked)} className="accent-emerald-500" />
                Safe-area guides
              </label>
              <Button size="sm" variant="outline" onClick={togglePlayback}>{playing ? <Pause className="mr-2 h-4 w-4" /> : <Play className="mr-2 h-4 w-4" />}{playing ? "Pause" : "Play selection"}</Button>
              <p className="basis-full text-[11px] text-neutral-500">Caption, reframing and fade previews are approximations{reframingMode === "auto" ? "; auto reframing tracks the speaker in the final render" : ""}. The downloaded MP4 is rendered by the backend from the saved settings.</p>
            </div>
          </div>

          <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><Scissors className="h-4 w-4 text-emerald-400" />Timeline trim</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2 text-xs text-neutral-400">In point · {trimStart.toFixed(2)}s
                <input className="w-full accent-emerald-500" type="range" min={0} max={duration || clip.duration} step={0.05} value={Math.min(trimStart, duration || clip.duration)} onChange={(event) => setBoundary("in", Number(event.target.value))} />
              </label>
              <label className="space-y-2 text-xs text-neutral-400">Out point · {trimEnd.toFixed(2)}s
                <input className="w-full accent-emerald-500" type="range" min={0} max={duration || clip.duration} step={0.05} value={Math.min(trimEnd, duration || clip.duration)} onChange={(event) => setBoundary("out", Number(event.target.value))} />
              </label>
            </div>
            <p className="mt-2 text-[11px] text-neutral-500">The selected range is rendered into a new MP4; the original generated clip remains unchanged.</p>
          </section>

          <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">Caption timeline</h2>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={addCaptionAtPlayhead}><Plus className="mr-1 h-3.5 w-3.5" />Add word</Button>
                <Button size="sm" variant="outline" disabled={!captions.length} onClick={removeSelectedCaption}><Trash2 className="mr-1 h-3.5 w-3.5" />Remove selected</Button>
                <Button size="sm" variant="outline" disabled={!captions.length} onClick={() => setTrimToSelectedCaption("in")}>Set in to selected word</Button>
                <Button size="sm" variant="outline" disabled={!captions.length} onClick={() => setTrimToSelectedCaption("out")}>Set out to selected word</Button>
              </div>
            </div>
            <div className="mb-2 flex justify-between font-mono text-[10px] text-neutral-500">
              <span>0.00s</span><span>{((duration || clip.duration) / 2).toFixed(2)}s</span><span>{(duration || clip.duration).toFixed(2)}s</span>
            </div>
            <div ref={timelineRef} className="relative h-16 touch-none overflow-hidden rounded-md border border-neutral-800 bg-neutral-900" onClick={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
              seek(fraction * (duration || clip.duration));
            }}>
              <div className="absolute inset-y-0 bg-emerald-500/10" style={{ left: `${(trimStart / (duration || clip.duration)) * 100}%`, width: `${((trimEnd - trimStart) / (duration || clip.duration)) * 100}%` }} />
              {captions.map((caption, index) => {
                const total = duration || clip.duration;
                const left = Math.max(0, Math.min(100, (caption.start / total) * 100));
                const width = Math.max(0.8, Math.min(100 - left, ((caption.end - caption.start) / total) * 100));
                return (
                  <button
                    key={`timeline-${index}-${caption.start}`}
                    type="button"
                    title={`${caption.text} · ${caption.start.toFixed(2)}–${caption.end.toFixed(2)}s`}
                    aria-label={`Select caption ${index + 1}: ${caption.text}`}
                    onClick={(event) => { event.stopPropagation(); setSelectedCaption(index); seek(caption.start); }}
                    className={`absolute top-2 h-12 overflow-hidden rounded px-1 text-left text-[9px] font-medium text-neutral-950 ${selectedCaption === index ? "bg-emerald-300 ring-2 ring-white" : "bg-emerald-600 hover:bg-emerald-400"}`}
                    style={{ left: `${left}%`, width: `${width}%` }}
                  >{caption.text}</button>
                );
              })}
              <div className="pointer-events-none absolute inset-y-0 z-10 w-px bg-white" style={{ left: `${((currentTime / (duration || clip.duration)) * 100)}%` }}>
                <div className="absolute -left-1 top-0 h-2 w-2 rounded-full bg-white" />
              </div>
              <button
                type="button"
                aria-label="Drag trim in point"
                title="Drag to move the in point"
                onPointerDown={startTrimDrag("in")}
                onClick={(event) => event.stopPropagation()}
                className="absolute inset-y-0 z-20 w-3 -translate-x-1/2 cursor-ew-resize rounded-sm bg-emerald-400/80 hover:bg-emerald-300"
                style={{ left: `${(trimStart / (duration || clip.duration)) * 100}%` }}
              />
              <button
                type="button"
                aria-label="Drag trim out point"
                title="Drag to move the out point"
                onPointerDown={startTrimDrag("out")}
                onClick={(event) => event.stopPropagation()}
                className="absolute inset-y-0 z-20 w-3 -translate-x-1/2 cursor-ew-resize rounded-sm bg-emerald-400/80 hover:bg-emerald-300"
                style={{ left: `${(trimEnd / (duration || clip.duration)) * 100}%` }}
              />
            </div>
            <label className="mt-3 block space-y-1 text-xs text-neutral-400">Playhead · {formatTimestamp(currentTime)}
              <input aria-label="Playhead" type="range" min={0} max={duration || clip.duration} step={0.05} value={Math.min(currentTime, duration || clip.duration)} onChange={(event) => seek(Number(event.target.value))} className="w-full accent-white" />
            </label>
            <p className="mt-2 text-[10px] text-neutral-500">Select a word block to seek and edit its timing. Click empty track space to move the playhead, or drag the green trim handles.</p>
            {clip.broll_placements && clip.broll_placements.length > 0 && (
              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between text-[11px] text-neutral-400">
                  <span>B-roll placements (automatic)</span>
                  <span>{brollPlacements?.length === 0 ? "Disabled in this edit" : `${clip.broll_placements.length} placed`}</span>
                </div>
                <div className="relative h-8 overflow-hidden rounded-md border border-neutral-800 bg-neutral-900">
                  {clip.broll_placements.map((placement, placementIndex) => {
                    const total = duration || clip.duration;
                    const left = Math.max(0, Math.min(100, (placement.start / total) * 100));
                    const width = Math.max(2, Math.min(100 - left, (placement.duration / total) * 100));
                    return (
                      <div key={`${placement.asset_index}-${placementIndex}`} title={`B-roll asset ${placement.asset_index + 1} · ${placement.start.toFixed(2)}–${(placement.start + placement.duration).toFixed(2)}s`} className="absolute inset-y-1 overflow-hidden rounded bg-sky-600/80 px-1 text-left text-[9px] font-medium text-white" style={{ left: `${left}%`, width: `${width}%`, opacity: brollPlacements?.length === 0 ? 0.35 : 1 }}>
                        Asset {placement.asset_index + 1}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          

          {editState?.state === "COMPLETED" && (
            <section className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><h2 className="text-sm font-semibold text-emerald-200">Edited render ready</h2><p className="text-xs text-neutral-400">New MP4 rendered with the saved timeline and caption settings.</p></div>
                <a href={`/api/studio/jobs/${encodeURIComponent(jobId)}/edits/${encodeURIComponent(editState.edit_id)}/download`} className="inline-flex items-center gap-2 rounded-md bg-emerald-500 px-3 py-2 text-sm font-semibold text-neutral-950"><Download className="h-4 w-4" />Download edited MP4</a>
              </div>
              {editState.persistenceWarning && <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-200">{editState.persistenceWarning}</p>}
              {!editState.artifactPersisted && !editState.persistenceWarning && <p className="text-xs text-neutral-500">The MP4 is ready. Durable storage confirmation is pending; download it before the backend retention window expires.</p>}
              <video controls playsInline preload="metadata" src={`/api/studio/jobs/${encodeURIComponent(jobId)}/edits/${encodeURIComponent(editState.edit_id)}/download?preview=1`} className="max-h-[70vh] max-w-full rounded-md" />
            </section>
          )}
          {editState && ["SAVED", "QUEUED", "RUNNING"].includes(editState.state) && (
            <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-sm text-neutral-300">
              {editState.state === "SAVED" ? <Sparkles className="h-4 w-4 text-emerald-400" /> : <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />}
              {editState.state === "SAVED" ? "Saved edit version. Render it when ready." : editState.state === "QUEUED" ? "Queued for rendering…" : "Rendering edited MP4…"}
            </div>
          )}
          {editState?.state === "FAILED" && <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-300">Render failed: {editState.failure_reason || "Unknown rendering error"}</div>}
        </section>

        <aside className={`order-3 space-y-3 xl:order-3 ${mobilePanel === "settings" ? "fixed inset-x-3 top-24 bottom-4 z-50 overflow-y-auto rounded-xl border border-neutral-700 bg-neutral-950 p-3 shadow-2xl" : "hidden xl:block"}`}>
          <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-3">
            <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-sm font-semibold text-white">Output settings</h2><Button type="button" size="sm" variant="ghost" className="xl:hidden" onClick={() => setMobilePanel(null)}>Close</Button></div>
            <div className="space-y-3">
              <label className="block space-y-1 text-xs text-neutral-400">Platform export preset
                <select
                  value={selectedExportPreset}
                  onChange={(event) => {
                    const presetId = event.target.value;
                    setSelectedExportPreset(presetId);
                    const preset = getExportPreset(presetId);
                    if (preset) setAspectRatio(preset.aspectRatio);
                  }}
                  className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100"
                >
                  <option value="custom">Custom aspect ratio</option>
                  {EXPORT_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.label} · {preset.width} × {preset.height}</option>
                  ))}
                </select>
                {getExportPreset(selectedExportPreset) && (
                  <span className="block text-[10px] leading-relaxed text-neutral-500">
                    {getExportPreset(selectedExportPreset)?.guidance}
                  </span>
                )}
                <span className="block text-[10px] leading-relaxed text-amber-300/80">
                  Presets are validated by the backend against configured duration, file-size, frame-rate and bitrate guidance limits after rendering. Passing preset limits is not a guarantee of platform acceptance.
                </span>
              </label>
              <label className="block space-y-1 text-xs text-neutral-400">Aspect ratio
                <select value={aspectRatio} onChange={(event) => {
                  setAspectRatio(event.target.value as typeof aspectRatio);
                  setSelectedExportPreset("custom");
                }} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100"><option value="9:16">9:16 vertical</option><option value="1:1">1:1 square</option><option value="16:9">16:9 landscape</option></select>
              </label>
              <label className="block space-y-1 text-xs text-neutral-400">Brand template
                <select value={brandTemplate} onChange={(event) => setBrandTemplate(event.target.value as typeof brandTemplate)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100"><option value="classic">Classic · yellow</option><option value="creator">Creator · cyan</option><option value="clean">Clean · white</option><option value="neon">Neon · pink</option></select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1 text-xs text-neutral-400">Brand background
                  <input aria-label="Brand background color" type="color" value={brandPrimaryColor} onChange={(event) => setBrandPrimaryColor(event.target.value)} className="h-9 w-full rounded border border-neutral-700 bg-neutral-900 p-1" />
                </label>
                <label className="block space-y-1 text-xs text-neutral-400">Caption accent
                  <input aria-label="Caption accent color" type="color" value={brandAccentColor} onChange={(event) => setBrandAccentColor(event.target.value)} className="h-9 w-full rounded border border-neutral-700 bg-neutral-900 p-1" />
                </label>
              </div>
              <label className="block space-y-1 text-xs text-neutral-400">Brand font
                <select value={brandFontFamily} onChange={(event) => setBrandFontFamily(event.target.value as ClipEditDraft["brandFontFamily"])} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
                  <option value="Arial">Arial</option><option value="Inter">Inter</option><option value="Georgia">Georgia</option><option value="Verdana">Verdana</option><option value="Impact">Impact</option>
                </select>
                <span className="block text-[10px] text-neutral-500">System fonts only; custom font-file uploads are not supported yet.</span>
              </label>
              <label className="block space-y-1 text-xs text-neutral-400">Caption animation
                <select value={captionStyle} onChange={(event) => setCaptionStyle(event.target.value as typeof captionStyle)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100"><option value="karaoke">Karaoke</option><option value="bold">Bold</option><option value="minimal">Minimal</option></select>
              </label>
              <label className="block space-y-1 text-xs text-neutral-400">Caption position
                <select value={captionPosition} onChange={(event) => setCaptionPosition(event.target.value as typeof captionPosition)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100"><option value="top">Top</option><option value="center">Center</option><option value="bottom">Bottom</option></select>
              </label>
              <label className="block space-y-1 text-xs text-neutral-400">Transition
                <select value={transition} onChange={(event) => setTransition(event.target.value as typeof transition)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100"><option value="none">None</option><option value="fade">Fade</option></select>
              </label>
              {transition === "fade" && <label className="block space-y-1 text-xs text-neutral-400">Fade duration · {transitionDuration.toFixed(2)}s
                <input type="range" min={0.25} max={Math.min(1.5, Math.max(0.25, (trimEnd - trimStart) / 2))} step={0.25} value={Math.min(transitionDuration, Math.min(1.5, Math.max(0.25, (trimEnd - trimStart) / 2)))} onChange={(event) => setTransitionDuration(Number(event.target.value))} className="w-full accent-emerald-500" />
              </label>}
              <label className="block space-y-1 text-xs text-neutral-400">Reframing
                <select value={reframingMode ?? "auto"} onChange={(event) => setReframingMode(event.target.value as NonNullable<ClipEditDraft["reframingMode"]>)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
                  <option value="auto">Auto — track active speaker</option>
                  <option value="center">Center crop</option>
                  <option value="manual">Manual focus point</option>
                </select>
                <span className="block text-[10px] text-neutral-500">Auto falls back to the clip’s tracked focus, then centre. The preview only approximates auto tracking.</span>
              </label>
              {reframingMode === "manual" && (
                <div className="space-y-2">
                  <label className="block space-y-1 text-xs text-neutral-400">Focus X · {Math.round((reframingFocusX ?? 0.5) * 100)}%
                    <input type="range" min={0} max={1} step={0.01} value={reframingFocusX ?? 0.5} onChange={(event) => setReframingFocusX(Number(event.target.value))} className="w-full accent-emerald-500" />
                  </label>
                  <label className="block space-y-1 text-xs text-neutral-400">Focus Y · {Math.round((reframingFocusY ?? 0.5) * 100)}%
                    <input type="range" min={0} max={1} step={0.01} value={reframingFocusY ?? 0.5} onChange={(event) => setReframingFocusY(Number(event.target.value))} className="w-full accent-emerald-500" />
                  </label>
                </div>
              )}
              <label className="block space-y-1 text-xs text-neutral-400">Caption font size · {Math.round((captionFontScale ?? 1) * 100)}%
                <input type="range" min={0.7} max={1.6} step={0.05} value={captionFontScale ?? 1} onChange={(event) => setCaptionFontScale(Number(event.target.value))} className="w-full accent-emerald-500" />
              </label>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs text-neutral-300">
                  <input type="checkbox" checked={captionTextColor != null} onChange={(event) => setCaptionTextColor(event.target.checked ? "#ffffff" : null)} className="accent-emerald-500" />
                  Custom caption text colour
                </label>
                {captionTextColor != null && (
                  <input aria-label="Caption text color" type="color" value={captionTextColor} onChange={(event) => setCaptionTextColor(event.target.value)} className="h-9 w-full rounded border border-neutral-700 bg-neutral-900 p-1" />
                )}
                <label className="block space-y-1 text-xs text-neutral-400">Caption background
                  <select value={captionBackgroundColor == null ? "template" : captionBackgroundColor === "transparent" ? "transparent" : "custom"} onChange={(event) => {
                    const value = event.target.value;
                    setCaptionBackgroundColor(value === "template" ? null : value === "transparent" ? "transparent" : (captionBackgroundColor && captionBackgroundColor !== "transparent" ? captionBackgroundColor : "#000000"));
                  }} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
                    <option value="template">Template default</option>
                    <option value="transparent">Transparent</option>
                    <option value="custom">Custom colour</option>
                  </select>
                </label>
                {captionBackgroundColor != null && captionBackgroundColor !== "transparent" && (
                  <input aria-label="Caption background color" type="color" value={captionBackgroundColor} onChange={(event) => setCaptionBackgroundColor(event.target.value)} className="h-9 w-full rounded border border-neutral-700 bg-neutral-900 p-1" />
                )}
              </div>
              <label className="block space-y-1 text-xs text-neutral-400">Audio cleanup
                <select value={audioCleanup == null ? "legacy" : audioCleanup ? "on" : "off"} onChange={(event) => setAudioCleanup(event.target.value === "legacy" ? null : event.target.value === "on")} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
                  <option value="legacy">Follow clip default</option>
                  <option value="on">On — denoise + normalize</option>
                  <option value="off">Off — keep original audio</option>
                </select>
              </label>
              {audioCleanup !== false && (
                <>
                  <label className="block space-y-1 text-xs text-neutral-400">Loudness target · {audioLoudnessTarget ?? -16} LUFS
                    <input type="range" min={-24} max={-9} step={0.5} value={audioLoudnessTarget ?? -16} onChange={(event) => setAudioLoudnessTarget(Number(event.target.value))} className="w-full accent-emerald-500" />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-neutral-300">
                    <input type="checkbox" checked={audioNoiseReduction ?? true} onChange={(event) => setAudioNoiseReduction(event.target.checked)} className="accent-emerald-500" />
                    Noise reduction
                  </label>
                  <label className="flex items-center gap-2 text-xs text-neutral-300">
                    <input type="checkbox" checked={audioClarity ?? false} onChange={(event) => setAudioClarity(event.target.checked)} className="accent-emerald-500" />
                    Voice clarity (presence EQ)
                  </label>
                </>
              )}
              <label className="flex items-start gap-2 text-xs text-neutral-300">
                <input type="checkbox" checked={brollPlacements?.length === 0} onChange={(event) => setBrollPlacements(event.target.checked ? [] : null)} className="mt-0.5 accent-emerald-500" />
                <span>
                  Disable B-roll in this edit
                  <span className="block text-[10px] text-neutral-500">
                    {clip.broll_placements?.length
                      ? `${clip.broll_placements.length} automatic placement(s) on the timeline. New placements are chosen when the job is created.`
                      : "No automatic B-roll was placed for this clip. New placements are chosen when the job is created."}
                  </span>
                </span>
              </label>
              <label className="block space-y-1 text-xs text-neutral-400">Editing preset
                <select value={editingPreset ?? ""} onChange={(event) => {
                  const presetId = event.target.value;
                  if (!presetId) { setEditingPreset(undefined); return; }
                  setDraft(applyEditingPresetToDraft(currentDraft, presetId));
                }} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
                  <option value="">None — manual settings</option>
                  {EDITING_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.label}</option>
                  ))}
                </select>
                <span className="block text-[10px] leading-relaxed text-neutral-500">Applies caption, transition, audio, zoom, callout and pause settings. You can still adjust individual controls afterwards.</span>
              </label>
              {marketplaceInstalled.length > 0 && (
                <div className="space-y-1">
                  <label className="block text-xs text-neutral-400">Installed marketplace resource
                    <select value={marketplaceSelectedId} onChange={(event) => { setMarketplaceSelectedId(event.target.value); setMarketplaceApplied(null); }} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
                      <option value="">None installed</option>
                      {marketplaceInstalled.map((item) => (<option key={item.installation_id} value={item.installation_id}>{item.name} · {item.category} · v{item.version}</option>))}
                    </select>
                  </label>
                  {(() => {
                    const selected = marketplaceInstalled.find((i) => i.installation_id === marketplaceSelectedId);
                    if (!selected) return null;
                    const lines = previewSummary(selected.category, selected.payload);
                    return (<>
                      <details className="text-[10px] text-neutral-500"><summary className="cursor-pointer">Preview — what applying changes</summary><ul className="mt-1 list-disc pl-4">{lines.map((line) => (<li key={line}>{line}</li>))}</ul></details>
                      <Button type="button" size="sm" variant="outline" onClick={() => { setDraft(applyMarketplacePayloadToDraft(currentDraft, selected.category, selected.payload)); setMarketplaceApplied(selected.name); }}>Apply “{selected.name}”</Button>
                      {marketplaceApplied && <span className="block text-[10px] text-emerald-400">Applied {marketplaceApplied}. Adjust individual controls afterwards; save to keep.</span>}
                    </>);
                  })()}
                </div>
              )}
              <div className="space-y-2 rounded-md border border-neutral-800 bg-neutral-900/60 p-3">
                <p className="text-xs font-medium text-neutral-200">Localization &amp; subtitles</p>
                <p className="text-[10px] text-neutral-500">
                  Source language: {sourceLanguage ? (languageInfo(sourceLanguage)?.name ?? sourceLanguage) : "auto-detected at transcription"}.
                  Translation: {translationAvailable ? "available (LLM, context-aware)" : `unavailable — ${locCaps.translation.reason ?? "not configured"}`}.
                  Speech: {ttsAvailable ? "available (stock voices)" : `unavailable — ${locCaps.tts.reason ?? "not installed"}`}. Voice cloning is not offered.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1 text-xs text-neutral-400">Translate captions to
                    <select aria-label="Translation target language" value={locTarget} onChange={(e) => setLocTarget(e.target.value)} disabled={locBusy || !translationAvailable} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100 disabled:opacity-60">
                      {LOCALIZATION_LANGUAGES.map((l) => (<option key={l.code} value={l.code}>{l.name} ({l.native_name})</option>))}
                    </select>
                  </label>
                  <label className="block space-y-1 text-xs text-neutral-400">Active subtitle track
                    <select aria-label="Active subtitle track" value={subtitleLanguage ?? "original"} onChange={(e) => switchSubtitleTrack(e.target.value)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
                      <option value="original">Original{sourceLanguage ? ` (${sourceLanguage})` : ""}</option>
                      {Object.keys(subtitleTracks).filter((code) => code !== (sourceLanguage ?? "")).map((code) => (<option key={code} value={code}>{languageInfo(code)?.name ?? code}</option>))}
                    </select>
                  </label>
                </div>
                <Button type="button" size="sm" variant="outline" disabled={!translationAvailable || locBusy} onClick={() => void translateCurrentCaptions()}>
                  {locBusy ? "Translating…" : `Translate captions to ${languageInfo(locTarget)?.name ?? locTarget}`}
                </Button>
                {!translationAvailable && <span className="block text-[10px] text-neutral-500">Translation needs the server LLM provider (CLIPFORGE_AI_API_KEY). Captions remain editable in the original language.</span>}
                {locMessage && <span className="block text-[10px] text-emerald-400" role="status">{locMessage}</span>}
                {originalCaptions && subtitleLanguage && (
                  <details className="text-[10px] text-neutral-500">
                    <summary className="cursor-pointer">Original captions (read-only comparison)</summary>
                    <ul className="mt-1 space-y-0.5" dir={isRtlLanguage(sourceLanguage) ? "rtl" : undefined}>
                      {originalCaptions.map((c, i) => (<li key={i} dir="auto"><span className="text-neutral-600">{formatTimestamp(c.start)}</span> {c.text}</li>))}
                    </ul>
                  </details>
                )}
                <p className="text-[10px] text-neutral-500">Translated captions keep the original segment timing; word-level translated timing is not available. Only the active track is saved with the edit — switch back to the original track to restore it.</p>
                <label className="flex items-start gap-2 text-xs text-neutral-300">
                  <input type="checkbox" checked={dubbingEnabled ?? false} disabled={!ttsAvailable} onChange={(e) => { setDubbingEnabled(e.target.checked); setDubbingLanguage(dubbingLanguageValue); }} className="mt-0.5 accent-emerald-500 disabled:opacity-60" />
                  <span>Dubbed audio (stock TTS voice, mixed at render){!ttsAvailable ? " — unavailable on this server" : ""}</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1 text-xs text-neutral-400">Dubbing language
                    <select aria-label="Dubbing language" value={dubbingLanguageValue} onChange={(e) => { setDubbingLanguage(e.target.value); setDubbingVoice(languageInfo(e.target.value)?.tts_voice); }} disabled={!ttsAvailable} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100 disabled:opacity-60">
                      {LOCALIZATION_LANGUAGES.map((l) => (<option key={l.code} value={l.code}>{l.name}</option>))}
                    </select>
                  </label>
                  <label className="block space-y-1 text-xs text-neutral-400">Stock voice
                    <select aria-label="Dubbing voice" value={dubbingVoiceValue} onChange={(e) => setDubbingVoice(e.target.value || undefined)} disabled={!ttsAvailable} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100 disabled:opacity-60">
                      <option value={languageInfo(dubbingLanguageValue)?.tts_voice ?? ""}>{languageInfo(dubbingLanguageValue)?.tts_voice ?? "Default voice"}</option>
                      {dubbingVoiceValue && dubbingVoiceValue !== languageInfo(dubbingLanguageValue)?.tts_voice ? (<option value={dubbingVoiceValue}>{dubbingVoiceValue}</option>) : null}
                    </select>
                  </label>
                </div>
                <Button type="button" size="sm" variant="outline" disabled={!ttsAvailable || ttsBusy} onClick={() => void previewDubbingVoice()}>
                  {ttsBusy ? "Preparing preview…" : "Preview voice (first caption)"}
                </Button>
                {ttsMessage && <span className="block text-[10px] text-neutral-400" role="status">{ttsMessage}</span>}
                {(dubbingEnabled ?? false) && <span className="block text-[10px] text-neutral-500">Dubbed audio is synthesized per caption at render time and muxed over the original track. If synthesis fails, the render keeps the original audio and records the reason.</span>}
              </div>
              <label className="block space-y-1 text-xs text-neutral-400">Emphasis zoom · {Math.round((zoomIntensity ?? 0) * 100)}%
                <input aria-label="Emphasis zoom intensity" type="range" min={0} max={1} step={0.05} value={zoomIntensity ?? 0} onChange={(event) => setZoomIntensity(Number(event.target.value))} className="w-full accent-emerald-500" />
                <span className="block text-[10px] text-neutral-500">Gently zooms on numbers and emphasized words at render time.</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-neutral-300">
                <input type="checkbox" checked={calloutsEnabled ?? false} onChange={(event) => setCalloutsEnabled(event.target.checked)} className="accent-emerald-500" />
                Lower-third callout at the start
              </label>
              {(calloutsEnabled ?? false) && (
                <label className="block space-y-1 text-xs text-neutral-400">Callout text
                  <input type="text" maxLength={80} value={calloutText ?? ""} placeholder={clip.generated_metadata?.title || clip.intelligence?.topics?.join(", ") || "Short opening lower-third"} onChange={(event) => setCalloutText(event.target.value || undefined)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
                  <span className="block text-[10px] text-neutral-500">Leave empty to use the suggested title or topics.</span>
                </label>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1 text-xs text-neutral-400">Intro card text
                  <input type="text" maxLength={60} value={brandIntroText ?? ""} placeholder="Optional opening card" onChange={(event) => setBrandIntroText(event.target.value || undefined)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
                </label>
                <label className="block space-y-1 text-xs text-neutral-400">Intro seconds
                  <input aria-label="Intro card seconds" type="number" min={0} max={3} step={0.1} value={brandIntroSeconds ?? ""} onChange={(event) => { const value = event.target.valueAsNumber; setBrandIntroSeconds(Number.isFinite(value) ? value : undefined); }} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
                </label>
                <label className="block space-y-1 text-xs text-neutral-400">Outro card text
                  <input type="text" maxLength={60} value={brandOutroText ?? ""} placeholder="Optional closing card" onChange={(event) => setBrandOutroText(event.target.value || undefined)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
                </label>
                <label className="block space-y-1 text-xs text-neutral-400">Outro seconds
                  <input aria-label="Outro card seconds" type="number" min={0} max={3} step={0.1} value={brandOutroSeconds ?? ""} onChange={(event) => { const value = event.target.valueAsNumber; setBrandOutroSeconds(Number.isFinite(value) ? value : undefined); }} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
                </label>
              </div>
              <label className="flex items-start gap-2 text-xs text-neutral-300">
                <input type="checkbox" checked={removePauses ?? false} onChange={(event) => setRemovePauses(event.target.checked)} className="mt-0.5 accent-emerald-500" />
                <span>
                  Remove long pauses at render
                  <span className="block text-[10px] text-neutral-500">
                    {pauseSuggestion !== null && pauseSuggestion > 0
                      ? `About ${pauseSuggestion.toFixed(1)}s of pauses (1.2s+) detected in this clip; at most 30% is removed. `
                      : "Gaps of 1.2s+ between captions are cut (max 30%); captions and placements retime automatically. "}
                    Off by default.
                  </span>
                </span>
              </label>
              <div className="space-y-2 rounded-md border border-neutral-800 bg-neutral-900/40 p-2">
                <p className="text-xs font-medium text-neutral-200">Contextual B-roll</p>
                <p className="text-[11px] leading-relaxed text-neutral-500">Suggestions match your uploaded assets to transcript moments and explain why. Nothing is inserted until you apply it.</p>
                <Button type="button" size="sm" variant="outline" disabled={productionBusy} onClick={suggestBroll}>
                  {productionBusy ? "Finding moments…" : "Suggest B-roll placements"}
                </Button>
                {brollSuggestions.length > 0 && (
                  <div className="space-y-2">
                    {brollSuggestions.map((suggestion) => (
                      <div key={`${suggestion.asset_index}-${suggestion.start}`} className="rounded-md border border-neutral-700 bg-neutral-900 p-2 text-[11px] text-neutral-300">
                        <p className="font-medium text-neutral-100">Asset {suggestion.asset_index + 1} · {suggestion.start.toFixed(2)}–{suggestion.end.toFixed(2)}s{suggestion.scene_aligned ? " · scene boundary" : ""}</p>
                        {suggestion.explanation ? <p className="mt-1">{suggestion.explanation}</p> : null}
                        {suggestion.matched_caption ? <p className="mt-1 text-neutral-500">“{suggestion.matched_caption}”</p> : null}
                        <p className="mt-1 text-neutral-500">Source: {suggestion.source || "user-upload"} · {suggestion.license || "user-uploaded (licence unverified)"}</p>
                        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => applyBrollSuggestion(suggestion)}>Apply placement</Button>
                      </div>
                    ))}
                    <Button type="button" size="sm" variant="outline" onClick={applyAllBrollSuggestions}>Apply all that fit</Button>
                  </div>
                )}
                {brollSkipped.length > 0 && (
                  <ul className="list-disc pl-4 text-[10px] text-neutral-500">
                    {brollSkipped.map((item, index) => (
                      <li key={`${item.asset_index}-${index}`}>Asset {item.asset_index + 1}: {item.reason}</li>
                    ))}
                  </ul>
                )}
                {brollPlacements != null && brollPlacements.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] text-neutral-400">Explicit placements in this edit:</p>
                    {[...brollPlacements].sort((a, b) => a.start - b.start).map((placement, index) => (
                      <div key={`${placement.asset_index}-${placement.start}-${index}`} className="flex items-center justify-between gap-2 text-[11px] text-neutral-300">
                        <span>Asset {placement.asset_index + 1} · {placement.start.toFixed(2)}–{placement.end.toFixed(2)}s</span>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setBrollPlacements((brollPlacements || []).filter((item) => item !== placement))}>Remove</Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="space-y-2 rounded-md border border-neutral-800 bg-neutral-900/40 p-2">
                <p className="text-xs font-medium text-neutral-200">AI supporting visuals</p>
                {!imageConfigured ? (
                  <p className="text-[11px] leading-relaxed text-neutral-500">AI image generation is not configured on this deployment, so no visuals can be generated here.</p>
                ) : (
                  <p className="text-[11px] leading-relaxed text-neutral-500">Generates one image for the moment under the playhead from the spoken context. Counted per job; review before use.</p>
                )}
                <label className="block space-y-1 text-xs text-neutral-400">Visual prompt (optional)
                  <input type="text" maxLength={1000} value={visualPrompt} disabled={!imageConfigured || visualBusy} placeholder="Leave empty to illustrate the spoken line" onChange={(event) => setVisualPrompt(event.target.value)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
                </label>
                <Button type="button" size="sm" variant="outline" disabled={!imageConfigured || visualBusy} onClick={generateVisual}>
                  {visualBusy ? "Generating…" : "Generate visual at playhead"}
                </Button>
                {generatedVisuals.length > 0 && (
                  <div className="space-y-2">
                    {generatedVisuals.map((visual) => (
                      <div key={visual.visual_index} className="rounded-md border border-neutral-700 bg-neutral-900 p-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/api/studio/jobs/${encodeURIComponent(jobId)}/generated-visuals/${visual.visual_index}`} alt={visual.prompt || "Generated visual"} className="mb-2 max-h-32 w-full rounded object-cover" />
                        <p className="text-[11px] text-neutral-300">Visual {visual.visual_index + 1}{visual.moment_seconds !== undefined ? ` · moment ${visual.moment_seconds.toFixed(2)}s` : ""}</p>
                        {visual.context_excerpt ? <p className="mt-1 text-[10px] text-neutral-500">Context: “{visual.context_excerpt}”</p> : null}
                        <p className="mt-1 text-[10px] text-neutral-500">{visual.source || "ai-generated"}{visual.model ? ` · ${visual.model}` : ""}</p>
                        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => placeGeneratedVisual(visual.visual_index)}>Place at playhead (3s)</Button>
                      </div>
                    ))}
                  </div>
                )}
                {generatedPlacements != null && generatedPlacements.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] text-neutral-400">Generated placements in this edit:</p>
                    {[...generatedPlacements].sort((a, b) => a.start - b.start).map((placement, index) => (
                      <div key={`${placement.visual_index}-${placement.start}-${index}`} className="flex items-center justify-between gap-2 text-[11px] text-neutral-300">
                        <span>Visual {placement.visual_index + 1} · {placement.start.toFixed(2)}–{placement.end.toFixed(2)}s</span>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setGeneratedPlacements((generatedPlacements || []).filter((item) => item !== placement))}>Remove</Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <label className="block space-y-1 text-xs text-neutral-400">Background music URL (optional)
                  <input type="text" value={musicUrl ?? ""} placeholder="Signed URL from your private ClipForge storage" onChange={(event) => setMusicUrl(event.target.value || undefined)} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
                </label>
                <p className="text-[10px] leading-relaxed text-neutral-500">MP3, M4A, AAC, WAV or OGG up to 25MB. The URL is used once to stage the file on the server and is never saved with the edit.</p>
                {musicUrl?.trim() && (
                  <>
                    <label className="block space-y-1 text-xs text-neutral-400">Music volume · {Math.round((musicVolume ?? 0.25) * 100)}%
                      <input aria-label="Background music volume" type="range" min={0} max={1} step={0.05} value={musicVolume ?? 0.25} onChange={(event) => setMusicVolume(Number(event.target.value))} className="w-full accent-emerald-500" />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-neutral-300">
                      <input type="checkbox" checked={musicDucking ?? true} onChange={(event) => setMusicDucking(event.target.checked)} className="accent-emerald-500" />
                      Duck music under speech
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1 text-xs text-neutral-400">Music fade-in (s)
                        <input aria-label="Music fade in seconds" type="number" min={0} max={3} step={0.1} value={musicFadeInSeconds ?? ""} onChange={(event) => { const value = event.target.valueAsNumber; setMusicFadeInSeconds(Number.isFinite(value) ? value : undefined); }} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
                      </label>
                      <label className="block space-y-1 text-xs text-neutral-400">Music fade-out (s)
                        <input aria-label="Music fade out seconds" type="number" min={0} max={3} step={0.1} value={musicFadeOutSeconds ?? ""} onChange={(event) => { const value = event.target.valueAsNumber; setMusicFadeOutSeconds(Number.isFinite(value) ? value : undefined); }} className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
                      </label>
                    </div>
                  </>
                )}
              </div>
              {productionStatus && <p role="status" className="text-[11px] text-emerald-300">{productionStatus}</p>}
              {productionError && <p role="alert" className="text-[11px] text-red-300">{productionError}</p>}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
