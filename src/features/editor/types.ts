export type AspectRatio = "9:16" | "1:1" | "16:9";
export type CaptionStyle = "karaoke" | "bold" | "minimal";
export type CaptionPosition = "top" | "center" | "bottom";
export type TransitionType = "none" | "fade";
export type BrandTemplate = "classic" | "creator" | "clean" | "neon";

export type StudioManifestCaption = {
  start: number;
  end: number;
  text: string;
};

export type StudioManifestClip = {
  name: string;
  start: number;
  end: number;
  duration: number;
  score: number;
  virality_score: number;
  transcript: string;
  captions: StudioManifestCaption[];
  score_factors?: Record<string, number>;
  score_reasons?: string[];
  score_factor_details?: Record<string, StudioScoreFactorDetail>;
  score_explanation?: string;
  prompt_match?: number;
  prompt_terms_matched?: string[];
  prompt_intents?: string[];
  prompt_explanation?: string[];
  prompt_synonyms_matched?: string[];
  prompt_unsupported_requests?: string[];
  confidence?: number;
  audience?: string | null;
  audience_adjustment?: number;
  tone?: string | null;
  intelligence?: StudioClipIntelligence;
  generated_metadata?: StudioGeneratedMetadata;
  broll_placements?: StudioManifestBrollPlacement[];
  render?: StudioManifestRender;
};

export type StudioClipIntelligence = {
  narrative?: {
    type?: string;
    signals?: Record<string, number>;
    completeness_score?: number;
    completeness_issues?: string[];
  };
  topics?: string[];
  audience_scores?: Record<string, number>;
  confidence?: number;
  missing_signals?: string[];
  speakers?: {
    labels?: string[];
    change_count?: number;
    diarization_available?: boolean;
  };
  visual?: {
    available?: boolean;
    face_presence_ratio?: number;
    mean_activity?: number;
    samples?: number;
    note?: string;
    reason?: string;
  };
  platform_suitability?: {
    aspect_ratio?: string;
    suitable_presets?: string[];
    note?: string;
  } | null;
  signals_note?: string;
};

export type StudioGeneratedMetadata = {
  metadata_version?: number;
  title?: string;
  hook?: string;
  description?: string;
  summary?: string;
  topics?: string[];
  hashtags?: string[];
  suggested_audience?: string;
  narrative_type?: string;
  tone?: string;
  platform_copy?: Record<string, { caption?: string; hashtags?: string[]; basis?: string }>;
  generation?: Record<string, unknown>;
};

export type StudioManifestBrollPlacement = {
  asset_index: number;
  start: number;
  duration: number;
  source_start?: number;
};

export type StudioManifestRender = {
  width: number;
  height: number;
  fps: number;
  aspect_ratio: string;
  duration_seconds: number;
};

export type StudioScoreFactorDetail = {
  normalized: number;
  weight: number;
  contribution: number;
};

export type StudioManifest = {
  job_id: string;
  source_duration_seconds: number;
  clips: StudioManifestClip[];
  analysis?: Record<string, unknown>;
};

export type ClipEditDraft = {
  trimStart: number;
  trimEnd: number;
  captions: StudioManifestCaption[];
  aspectRatio: AspectRatio;
  captionStyle: CaptionStyle;
  captionPosition: CaptionPosition;
  transition: TransitionType;
  transitionDuration: number;
  brandTemplate: BrandTemplate;
  brandPrimaryColor: string;
  brandAccentColor: string;
  brandFontFamily: "Arial" | "Inter" | "Georgia" | "Verdana" | "Impact";
  reframingMode?: ReframingMode;
  reframingFocusX?: number;
  reframingFocusY?: number;
  captionFontScale?: number;
  captionTextColor?: string | null;
  captionBackgroundColor?: string | null;
  audioCleanup?: boolean | null;
  audioLoudnessTarget?: number;
  audioNoiseReduction?: boolean;
  brollPlacements?: BrollPlacement[] | null;
  // Phase 7 production fields; undefined preserves legacy behaviour.
  editingPreset?: string;
  zoomIntensity?: number;
  calloutsEnabled?: boolean;
  calloutText?: string;
  brandIntroText?: string;
  brandOutroText?: string;
  brandIntroSeconds?: number;
  brandOutroSeconds?: number;
  removePauses?: boolean;
  audioClarity?: boolean;
  musicUrl?: string;
  musicVolume?: number;
  musicDucking?: boolean;
  musicFadeInSeconds?: number;
  musicFadeOutSeconds?: number;
  generatedPlacements?: GeneratedPlacement[] | null;
  // Phase 15 localization fields; undefined preserves legacy behaviour.
  subtitleLanguage?: string;
  dubbingEnabled?: boolean;
  dubbingVoice?: string;
  dubbingLanguage?: string;
};

export type GeneratedPlacement = {
  visual_index: number;
  start: number;
  end: number;
};

export type BrollSuggestion = {
  asset_index: number;
  start: number;
  end: number;
  duration: number;
  source_start?: number;
  matched_terms?: string[];
  matched_caption?: string;
  explanation?: string;
  scene_aligned?: boolean;
  source?: string;
  license?: string;
};

export type GeneratedVisualRecord = {
  visual_index: number;
  filename?: string;
  clip_name?: string;
  moment_seconds?: number;
  prompt?: string;
  style?: string | null;
  context_excerpt?: string;
  provider?: string | null;
  model?: string | null;
  cost_usd?: number | null;
  source?: string;
  license?: string;
  created_at?: number;
};

export type ReframingMode = "auto" | "center" | "manual";

export type BrollPlacement = {
  asset_index: number;
  start: number;
  end: number;
  source_start?: number;
  muted?: boolean;
  volume?: number;
};

export type ClipEditPayload = {
  trim_start: number;
  trim_end: number;
  captions: StudioManifestCaption[];
  aspect_ratio: AspectRatio;
  caption_style: CaptionStyle;
  caption_position: CaptionPosition;
  transition: TransitionType;
  transition_duration: number;
  brand_template: BrandTemplate;
  brand_primary_color: string;
  brand_accent_color: string;
  brand_font_family: "Arial" | "Inter" | "Georgia" | "Verdana" | "Impact";
  reframing_mode?: ReframingMode;
  reframing_focus_x?: number;
  reframing_focus_y?: number;
  caption_font_scale?: number;
  caption_text_color?: string | null;
  caption_background_color?: string | null;
  audio_cleanup?: boolean | null;
  audio_loudness_target?: number;
  audio_noise_reduction?: boolean;
  broll_placements?: BrollPlacement[] | null;
  export_preset?: string;
  editing_preset?: string;
  zoom_intensity?: number;
  callouts_enabled?: boolean;
  callout_text?: string;
  brand_intro_text?: string;
  brand_outro_text?: string;
  brand_intro_seconds?: number;
  brand_outro_seconds?: number;
  remove_pauses?: boolean;
  audio_clarity?: boolean;
  music_url?: string;
  music_volume?: number;
  music_ducking?: boolean;
  music_fade_in_seconds?: number;
  music_fade_out_seconds?: number;
  generated_placements?: GeneratedPlacement[] | null;
  subtitle_language?: string;
  dubbing_enabled?: boolean;
  dubbing_voice?: string;
  dubbing_language?: string;
};

export type EditState = {
  edit_id: string;
  state: "SAVED" | "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";
  failure_reason?: string | null;
  artifactPersisted?: boolean;
  persistenceWarning?: string | null;
};

export type SavedEdit = EditState & {
  clip_name: string;
  settings: ClipEditPayload;
};
