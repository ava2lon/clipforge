import "server-only";
import { randomUUID } from "node:crypto";
import { getStudioRetryDelayMs, shouldRetryStudioRequest, waitForStudioRetry } from "@/services/studio-request-policy";
import { logServerEvent } from "@/lib/server/observability";
import { manageResponseStream } from "@/lib/server/managed-response-stream";

const STUDIO_CLIP_TRANSFER_TIMEOUT_MS = 3 * 60 * 1_000;
const STUDIO_EXPORT_TRANSFER_TIMEOUT_MS = 10 * 60 * 1_000;

async function fetchStudioBinary(
  path: string,
  headers: HeadersInit,
  timeoutMs: number,
  callerSignal?: AbortSignal,
): Promise<Response> {
  const { baseUrl } = studioConfig();
  const controller = new AbortController();
  const requestId = randomUUID();
  const startedAt = Date.now();
  let timedOut = false;
  const onCallerAbort = () => controller.abort(callerSignal?.reason);
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException("Studio binary transfer timed out.", "TimeoutError"));
  }, timeoutMs);
  const cleanup = () => {
    clearTimeout(timeout);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  };

  if (callerSignal?.aborted) {
    cleanup();
    throw new DOMException("Client disconnected.", "AbortError");
  }
  callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
  if (callerSignal?.aborted) onCallerAbort();

  let failureReported = false;
  const reportFailure = (error: unknown) => {
    if (failureReported) return;
    failureReported = true;
    logServerEvent("error", "studio.binary_transfer_failed", {
      requestId,
      method: "GET",
      route: path.replace(/[0-9a-f-]{32,}/gi, ":id").replace(/clip-\d{2}\.mp4/gi, ":clip"),
      durationMs: Date.now() - startedAt,
      reason: timedOut ? "timeout" : callerSignal?.aborted ? "client_abort" : "upstream_error",
      error,
    });
  };

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      headers,
      signal: controller.signal,
      cache: "no-store",
      redirect: "error",
    });

    if (!response.ok && response.status !== 206) {
      await response.body?.cancel().catch(() => undefined);
      cleanup();
      throw new Error(`Studio binary endpoint returned HTTP ${response.status}.`);
    }

    return manageResponseStream(response, { controller, cleanup, onError: reportFailure });
  } catch (error) {
    cleanup();
    logServerEvent("error", "studio.binary_transfer_failed", {
      requestId,
      method: "GET",
      route: path.replace(/[0-9a-f-]{32,}/gi, ":id").replace(/clip-\d{2}\.mp4/gi, ":clip"),
      durationMs: Date.now() - startedAt,
      reason: timedOut ? "timeout" : callerSignal?.aborted ? "client_abort" : "upstream_error",
      error,
    });
    if (timedOut) throw new Error(`Studio binary transfer timed out after ${timeoutMs}ms.`);
    if (callerSignal?.aborted) throw new DOMException("Client disconnected.", "AbortError");
    throw error;
  }
}

export interface StudioJobSubmission {
  job_id: string;
  status_url?: string;
  download_url?: string;
}

export interface StudioJobStatus {
  job_id: string;
  state: "PENDING" | "RUNNING" | "FAILED" | "COMPLETED" | "CANCEL_REQUESTED" | "CANCELLED" | string;
  metrics?: Record<string, unknown>;
  failure_reason?: string | null;
  download_url?: string;
  download_token?: string | null;
  [key: string]: unknown;
}

function studioConfig() {
  const baseUrl = (process.env.AVA2LON_STUDIO_URL || "https://ava2lon-studio.hf.space").replace(/\/$/, "");
  const apiKey = process.env.AVA2LON_STUDIO_API_KEY;

  if (!apiKey) {
    throw new Error("AVA2LON_STUDIO_API_KEY is not configured on the server.");
  }

  const parsed = new URL(baseUrl);
  if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
    throw new Error("AVA2LON_STUDIO_URL must use HTTPS.");
  }

  return { baseUrl, apiKey };
}

async function studioRequest<T>(path: string, init: RequestInit = {}, timeoutMs?: number): Promise<T> {
  const callerSignal = init.signal ?? undefined;
  const { baseUrl, apiKey } = studioConfig();
  const method = (init.method || "GET").toUpperCase();
  const requestTimeoutMs = timeoutMs ?? (method === "GET" ? 30_000 : 120_000);
  const maxAttempts = method === "GET" ? 3 : 1;
  const requestId = randomUUID();
  const startedAt = Date.now();
  let lastStatus: number | undefined;
  const route = path
    .split("?")[0]
    .replace(/[0-9a-f-]{32,}/gi, ":id")
    .replace(/clip-\d{2}\.mp4/gi, ":clip");

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (callerSignal?.aborted) throw new DOMException("Client disconnected.", "AbortError");
    lastStatus = undefined;
    const controller = new AbortController();
    let timedOut = false;
    const onCallerAbort = () => controller.abort(callerSignal?.reason);
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort(new DOMException("Studio request timed out.", "TimeoutError"));
    }, requestTimeoutMs);
    callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
    if (callerSignal?.aborted) onCallerAbort();

    try {
      const headers = new Headers(init.headers);
      headers.set("Accept", "application/json");
      headers.set("X-API-Key", apiKey);
      if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }

      const response = await fetch(`${baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
        cache: "no-store",
        redirect: "error",
      });

      if (!response.ok) {
        lastStatus = response.status;
        if (attempt < maxAttempts && shouldRetryStudioRequest(method, response.status)) {
          // Release the retryable response before backoff so its body/socket is not held open.
          await response.body?.cancel().catch(() => undefined);
          const delayMs = getStudioRetryDelayMs(response.headers.get("retry-after"), attempt);
          logServerEvent("warn", "studio.upstream_retry", {
            requestId, method, route, status: response.status, attempt,
            durationMs: Date.now() - startedAt, delayMs, reason: "http_status",
          });
          await waitForStudioRetry(delayMs, callerSignal);
          continue;
        }

        const contentType = response.headers.get("content-type") || "";
        const detail = contentType.includes("application/json")
          ? await response.json().catch(() => ({}))
          : { message: (await response.text().catch(() => "")).slice(0, 500) };
        const message = typeof detail === "object" && detail !== null
          ? ("detail" in detail ? String(detail.detail) : "message" in detail ? String(detail.message) : JSON.stringify(detail))
          : String(detail);
        throw new Error(`Ava2lon Studio returned HTTP ${response.status}: ${message}`);
      }

      return await response.json() as T;
    } catch (error) {
      const callerAborted = callerSignal?.aborted === true;
      const requestTimedOut = !callerAborted && (
        timedOut || (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError"))
      );
      const retryableNetworkFailure = !callerAborted && (
        !(error instanceof Error) || error.name === "TypeError" || requestTimedOut
      );
      if (attempt < maxAttempts && method === "GET" && retryableNetworkFailure) {
        const delayMs = getStudioRetryDelayMs(null, attempt);
        logServerEvent("warn", "studio.upstream_retry", {
          requestId, method, route, attempt, durationMs: Date.now() - startedAt,
          delayMs, reason: requestTimedOut ? "timeout" : "network_error",
        });
        try {
          await waitForStudioRetry(delayMs, callerSignal);
        } catch (waitError) {
          if (!callerSignal?.aborted) throw waitError;
          logServerEvent("info", "studio.upstream_request_cancelled", {
            requestId, method, route, attempt, durationMs: Date.now() - startedAt,
            reason: "client_abort",
          });
          throw new DOMException("Client disconnected.", "AbortError");
        }
        continue;
      }
      logServerEvent(callerAborted ? "info" : "error", callerAborted ? "studio.upstream_request_cancelled" : "studio.upstream_request_failed", {
        requestId, method, route, status: lastStatus, attempt,
        durationMs: Date.now() - startedAt,
        reason: callerAborted ? "client_abort" : requestTimedOut ? "timeout" : lastStatus ? "http_status" : "network_or_response_error",
        error: callerAborted ? undefined : error,
      });
      if (callerAborted) throw new DOMException("Client disconnected.", "AbortError");
      if (requestTimedOut) {
        throw new Error(`Ava2lon Studio request timed out after ${requestTimeoutMs}ms.`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    }
  }

  throw new Error("Ava2lon Studio request failed after retry attempts.");
}

export interface BrollAssetSubmission { url: string; keywords: string[]; topics?: string[]; source?: string; license?: string; }

export function submitAutoClipJob(
  mediaUrl: string,
  clipPrompt?: string,
  aspectRatio: string = "9:16",
  captionStyle: "karaoke" | "bold" | "minimal" = "karaoke",
  captionPosition: "top" | "center" | "bottom" = "bottom",
  audioCleanup: boolean = true,
  transition: "none" | "fade" = "none",
  transitionDuration: number = 0.5,
  brollAssets: BrollAssetSubmission[] = [],
  maxSourceDurationSeconds?: number,
  clientJobId?: string,
  selection?: StudioClipSelection,
): Promise<StudioJobSubmission> {
  return studioRequest<StudioJobSubmission>("/clips", {
    method: "POST",
    body: JSON.stringify({ media: mediaUrl, clip_prompt: clipPrompt || undefined, aspect_ratio: aspectRatio, caption_style: captionStyle, caption_position: captionPosition, audio_cleanup: audioCleanup, transition, transition_duration: transitionDuration, broll_assets: brollAssets, max_source_duration_seconds: maxSourceDurationSeconds, quota_managed: true, client_job_id: clientJobId, ...(selection?.targetDurationSeconds !== undefined ? { target_duration_seconds: selection.targetDurationSeconds } : {}), ...(selection?.minClipSeconds !== undefined ? { min_clip_seconds: selection.minClipSeconds } : {}), ...(selection?.maxClipSeconds !== undefined ? { max_clip_seconds: selection.maxClipSeconds } : {}), ...(selection?.maxClips !== undefined ? { max_clips: selection.maxClips } : {}), ...(selection?.audience ? { audience: selection.audience } : {}), ...(selection?.tone ? { tone: selection.tone } : {}), ...(selection?.transcriptionLanguage ? { transcription_language: selection.transcriptionLanguage } : {}), ...(selection?.targetLanguages?.length ? { target_languages: selection.targetLanguages } : {}) }),
  });
}

export interface StudioClipSelection {
  transcriptionLanguage?: string;
  targetLanguages?: string[];
  targetDurationSeconds?: number;
  minClipSeconds?: number;
  maxClipSeconds?: number;
  maxClips?: number;
  audience?: "entrepreneurs" | "business_professionals" | "students" | "creators" | "technology" | "entertainment";
  tone?: "informative" | "entertaining" | "motivational" | "neutral";
}

export interface StudioTranslationResult {
  translations: string[];
  source_language: string;
  target_language: string;
  provider: string | null;
  model: string | null;
  cached: boolean;
  same_language: boolean;
}

export function translateStudioTexts(
  texts: string[],
  sourceLanguage: string,
  targetLanguage: string,
  glossary?: Record<string, string>,
): Promise<StudioTranslationResult> {
  return studioRequest<StudioTranslationResult>("/localization/translate", {
    method: "POST",
    body: JSON.stringify({
      texts, source_language: sourceLanguage, target_language: targetLanguage,
      ...(glossary && Object.keys(glossary).length ? { glossary } : {}),
    }),
  });
}

export function getStudioLocalizationCapabilities() {
  return studioRequest<Record<string, unknown>>("/localization/capabilities", { method: "GET" });
}

/** POST TTS and return audio bytes; surfaces the backend detail message on failure. */
export async function synthesizeStudioSpeech(text: string, language: string, voice?: string): Promise<ArrayBuffer> {
  const { baseUrl, apiKey } = studioConfig();
  const response = await fetch(`${baseUrl}/localization/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "audio/mpeg", "X-API-Key": apiKey },
    body: JSON.stringify({ text, language, ...(voice ? { voice } : {}) }),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) {
    let detail = `Speech synthesis failed (HTTP ${response.status}).`;
    try {
      const body = await response.json() as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch { /* non-JSON error body */ }
    const error = new Error(detail) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return response.arrayBuffer();
}

export interface StudioScoreFactorDetail {
  normalized: number;
  weight: number;
  contribution: number;
}

export function getStudioJob(jobId: string, signal?: AbortSignal): Promise<StudioJobStatus> {
  return studioRequest<StudioJobStatus>(`/status/${encodeURIComponent(jobId)}`, { method: "GET", signal }, 30_000);
}

export async function downloadStudioJob(jobId: string, signal?: AbortSignal): Promise<Response> {
  const { baseUrl, apiKey } = studioConfig();
  const status = await getStudioJob(jobId, signal);
  if (status.state !== "COMPLETED") {
    throw new Error(`Studio job is not ready for download (state: ${status.state}).`);
  }

  const downloadUrl = status.download_url || `/download/${encodeURIComponent(jobId)}`;
  const target = new URL(downloadUrl, baseUrl);
  const expectedPath = `/download/${encodeURIComponent(jobId)}`;
  if (target.origin !== new URL(baseUrl).origin || target.pathname !== expectedPath) {
    throw new Error("Studio returned an unexpected download URL; refusing to proxy it.");
  }

  return fetchStudioBinary(
    expectedPath,
    { "X-API-Key": apiKey, "Accept": "application/zip, application/octet-stream" },
    STUDIO_EXPORT_TRANSFER_TIMEOUT_MS,
    signal,
  );
}



export interface StudioManifestCaption {
  start: number;
  end: number;
  text: string;
}

export interface StudioManifestClip {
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
}

export interface StudioManifest {
  job_id: string;
  source_duration_seconds: number;
  clips: StudioManifestClip[];
  analysis?: Record<string, unknown>;
}

export function getStudioManifest(jobId: string): Promise<StudioManifest> {
  return studioRequest<StudioManifest>(`/manifest/${encodeURIComponent(jobId)}`, { method: "GET" }, 30_000);
}

export async function getStudioClip(
  jobId: string,
  filename: string,
  range?: string,
  signal?: AbortSignal,
): Promise<Response> {
  if (!/^[a-f0-9]{32}$/.test(jobId) || !/^clip-\d{2}\.mp4$/.test(filename)) {
    throw new Error("Invalid Studio clip reference.");
  }
  const { apiKey } = studioConfig();
  const headers = new Headers({ "X-API-Key": apiKey, "Accept": "video/mp4" });
  if (range) headers.set("Range", range);
  const path = `/clip/${encodeURIComponent(jobId)}/${encodeURIComponent(filename)}`;
  return fetchStudioBinary(path, headers, STUDIO_CLIP_TRANSFER_TIMEOUT_MS, signal);
}



export interface StudioClipEditCaption {
  start: number;
  end: number;
  text: string;
}

export interface StudioBrollPlacement {
  asset_index: number;
  start: number;
  end: number;
  source_start?: number;
  muted?: boolean;
  volume?: number;
}

export interface StudioClipEditSettings {
  trim_start: number;
  trim_end: number;
  captions: StudioClipEditCaption[];
  aspect_ratio: "9:16" | "1:1" | "16:9";
  caption_style: "karaoke" | "bold" | "minimal";
  caption_position: "top" | "center" | "bottom";
  transition: "none" | "fade";
  transition_duration: number;
  brand_template: "classic" | "creator" | "clean" | "neon";
  brand_primary_color?: string;
  brand_accent_color?: string;
  brand_font_family?: "Arial" | "Inter" | "Georgia" | "Verdana" | "Impact";
  brand_logo_url?: string;
  reframing_mode?: "auto" | "center" | "manual";
  reframing_focus_x?: number;
  reframing_focus_y?: number;
  caption_font_scale?: number;
  caption_text_color?: string | null;
  caption_background_color?: string | null;
  audio_cleanup?: boolean | null;
  audio_loudness_target?: number;
  audio_noise_reduction?: boolean;
  broll_placements?: StudioBrollPlacement[] | null;
  export_preset?: string | null;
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
  generated_placements?: Array<{ visual_index: number; start: number; end: number }> | null;
}

export interface StudioClipEditStatus {
  edit_id: string;
  job_id: string;
  clip_name: string;
  state: "SAVED" | "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";
  failure_reason?: string | null;
  output_filename?: string;
  updated_at: number;
}

export function saveStudioClipEdit(
  jobId: string,
  filename: string,
  settings: StudioClipEditSettings,
): Promise<StudioClipEditStatus> {
  return studioRequest<StudioClipEditStatus>(
    `/edit/${encodeURIComponent(jobId)}/${encodeURIComponent(filename)}`,
    { method: "POST", body: JSON.stringify(settings) },
    30_000,
  );
}

export function renderStudioClipEdit(jobId: string, editId: string): Promise<StudioClipEditStatus> {
  return studioRequest<StudioClipEditStatus>(
    `/edit/${encodeURIComponent(jobId)}/${encodeURIComponent(editId)}/render`,
    { method: "POST" },
    30_000,
  );
}

export function getStudioClipEdit(jobId: string, editId: string): Promise<StudioClipEditStatus> {
  return studioRequest<StudioClipEditStatus>(
    `/edit/${encodeURIComponent(jobId)}/${encodeURIComponent(editId)}`,
    { method: "GET" },
    30_000,
  );
}

export async function downloadStudioClipEdit(
  jobId: string,
  editId: string,
  signal?: AbortSignal,
): Promise<Response> {
  const { apiKey } = studioConfig();
  const path = `/edit/${encodeURIComponent(jobId)}/${encodeURIComponent(editId)}/download`;
  return fetchStudioBinary(
    path,
    { "X-API-Key": apiKey, "Accept": "video/mp4" },
    STUDIO_EXPORT_TRANSFER_TIMEOUT_MS,
    signal,
  );
}




export interface StudioClipEditVersion extends StudioClipEditStatus {
  settings: StudioClipEditSettings;
  created_at: number;
}

export function listStudioClipEdits(jobId: string): Promise<{ job_id: string; edits: StudioClipEditVersion[] }> {
  return studioRequest<{ job_id: string; edits: StudioClipEditVersion[] }>(
    `/edits/${encodeURIComponent(jobId)}`,
    { method: "GET" },
    30_000,
  );
}

export interface StudioGeneratedMetadata {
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
}

export interface StudioMetadataRegenerateResult {
  job_id: string;
  filename: string;
  metadata: StudioGeneratedMetadata;
  validation: { valid: boolean; errors: string[] };
  model_usage: Record<string, unknown>;
}

export function regenerateStudioClipMetadata(
  workerJobId: string,
  filename: string,
  payload: { preset_id?: string; tone?: string; title_override?: string; description_override?: string },
): Promise<StudioMetadataRegenerateResult> {
  return studioRequest<StudioMetadataRegenerateResult>("/metadata/regenerate", {
    method: "POST",
    body: JSON.stringify({ job_id: workerJobId, filename, ...payload }),
  }, 30_000);
}


export interface StudioProductionSuggestion {
  asset_index: number;
  start: number;
  end: number;
  duration: number;
  matched_terms?: string[];
  matched_caption?: string;
  explanation?: string;
  scene_aligned?: boolean;
  source?: string;
  license?: string;
}

export interface StudioProductionSuggestResult {
  job_id: string;
  filename: string;
  topics?: string[];
  suggestions: StudioProductionSuggestion[];
  skipped: Array<{ asset_index: number; reason: string }>;
  pause_cuts?: Array<{ start: number; end: number; removed_seconds: number }>;
  pause_seconds_removable?: number;
  callout_text_suggestion?: string | null;
}

export function suggestStudioProduction(
  workerJobId: string,
  filename: string,
): Promise<StudioProductionSuggestResult> {
  return studioRequest<StudioProductionSuggestResult>("/production/suggest", {
    method: "POST",
    body: JSON.stringify({ job_id: workerJobId, filename }),
  }, 30_000);
}

export interface StudioGeneratedVisualRecord {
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
}

export interface StudioGeneratedVisualResult {
  visual_index: number;
  filename: string;
  metadata: StudioGeneratedVisualRecord;
  model_usage?: Record<string, unknown>;
}

export function generateStudioVisual(
  workerJobId: string,
  filename: string,
  payload: { prompt?: string; moment_seconds?: number; style?: string },
): Promise<StudioGeneratedVisualResult> {
  return studioRequest<StudioGeneratedVisualResult>("/generated-visual", {
    method: "POST",
    body: JSON.stringify({ job_id: workerJobId, filename, ...payload }),
  }, 120_000);
}

export function listStudioGeneratedVisuals(
  workerJobId: string,
): Promise<{ job_id: string; visuals: StudioGeneratedVisualRecord[] }> {
  return studioRequest<{ job_id: string; visuals: StudioGeneratedVisualRecord[] }>(
    `/generated-visuals/${encodeURIComponent(workerJobId)}`,
    { method: "GET" },
    30_000,
  );
}

export async function downloadStudioGeneratedVisual(
  workerJobId: string,
  visualIndex: number,
  signal?: AbortSignal,
): Promise<Response> {
  if (!Number.isInteger(visualIndex) || visualIndex < 0) {
    throw new Error("Invalid generated visual index.");
  }
  const { apiKey } = studioConfig();
  const path = `/generated-visual/${encodeURIComponent(workerJobId)}/${visualIndex}`;
  return fetchStudioBinary(
    path,
    { "X-API-Key": apiKey, "Accept": "image/png" },
    STUDIO_CLIP_TRANSFER_TIMEOUT_MS,
    signal,
  );
}

export interface StudioAgentClip {
  filename: string;
  score?: number;
  status: string;
  metadata_status?: string;
  metadata?: { title?: string | null; description?: string | null; hashtags?: string[]; hook?: string | null } | null;
  edit_id?: string | null;
  render_status?: string;
  publish_approved?: boolean;
  publish_status?: string;
  publish_payload?: {
    provider?: string | null;
    preset_id?: string | null;
    caption?: string;
    hashtags?: string[];
    scheduled_at?: string | null;
    timezone?: string;
    worker_job_id?: string;
    supabase_job_id?: string | null;
    clip_filename?: string;
    edit_id?: string | null;
    status?: string;
  } | null;
}

export interface StudioAgentWorkflow {
  workflow_id: string;
  owner_user_id: string;
  name: string;
  template?: string;
  state: string;
  stage: string;
  config: {
    source: { type: string; worker_job_id?: string; supabase_job_id?: string | null; url?: string };
    prompt?: string | null;
    target_count: number;
    approval_policy: string;
    publish_authorized?: boolean;
    editing_preset?: string | null;
    export_preset?: string | null;
    aspect_ratio?: string;
    publish?: { provider?: string | null; preset_id?: string | null; scheduled_at?: string | null; timezone?: string } | null;
    budget?: { max_metadata_calls: number; max_renders: number };
    [key: string]: unknown;
  };
  steps: Array<{ id: string; tool: string; status: string; attempts: number; detail?: string | null; error?: string | null }>;
  clips: StudioAgentClip[];
  worker_job_id?: string | null;
  usage?: { metadata_calls: number; renders_submitted: number; [key: string]: unknown };
  failure_reason?: string | null;
  history?: Array<{ ts: number; event: string; detail?: string }>;
  created_at?: number;
  updated_at?: number;
}

export interface StudioAgentMemory {
  owner_user_id: string;
  preferences: Record<string, unknown>;
  updated_at?: number | null;
}

export function createStudioAgentWorkflow(
  ownerUserId: string,
  name: string,
  config: Record<string, unknown>,
): Promise<StudioAgentWorkflow> {
  return studioRequest<StudioAgentWorkflow>("/agent/workflows", {
    method: "POST",
    body: JSON.stringify({ owner_user_id: ownerUserId, name, config }),
  }, 30_000);
}

export function listStudioAgentWorkflows(
  ownerUserId: string,
): Promise<{ workflows: StudioAgentWorkflow[] }> {
  return studioRequest<{ workflows: StudioAgentWorkflow[] }>(
    `/agent/workflows?owner_user_id=${encodeURIComponent(ownerUserId)}`,
    { method: "GET" },
    30_000,
  );
}

export function getStudioAgentWorkflow(
  ownerUserId: string,
  workflowId: string,
): Promise<StudioAgentWorkflow> {
  return studioRequest<StudioAgentWorkflow>(
    `/agent/workflows/${encodeURIComponent(workflowId)}?owner_user_id=${encodeURIComponent(ownerUserId)}`,
    { method: "GET" },
    30_000,
  );
}

export function agentWorkflowAction(
  ownerUserId: string,
  workflowId: string,
  action: "start" | "pause" | "resume" | "cancel",
): Promise<StudioAgentWorkflow> {
  return studioRequest<StudioAgentWorkflow>(
    `/agent/workflows/${encodeURIComponent(workflowId)}/${action}`,
    { method: "POST", body: JSON.stringify({ owner_user_id: ownerUserId }) },
    30_000,
  );
}

export function approveStudioAgentWorkflow(
  ownerUserId: string,
  workflowId: string,
  approved: string[],
  rejected: string[],
): Promise<StudioAgentWorkflow> {
  return studioRequest<StudioAgentWorkflow>(
    `/agent/workflows/${encodeURIComponent(workflowId)}/approve`,
    { method: "POST", body: JSON.stringify({ owner_user_id: ownerUserId, approved, rejected }) },
    30_000,
  );
}

export function regenerateStudioAgentClip(
  ownerUserId: string,
  workflowId: string,
  filename: string,
): Promise<StudioAgentWorkflow> {
  return studioRequest<StudioAgentWorkflow>(
    `/agent/workflows/${encodeURIComponent(workflowId)}/regenerate-clip`,
    { method: "POST", body: JSON.stringify({ owner_user_id: ownerUserId, filename }) },
    120_000,
  );
}

export function getStudioAgentMemory(ownerUserId: string): Promise<StudioAgentMemory> {
  return studioRequest<StudioAgentMemory>(
    `/agent/memory/${encodeURIComponent(ownerUserId)}`,
    { method: "GET" },
    30_000,
  );
}

export function updateStudioAgentMemory(
  ownerUserId: string,
  preferences: Record<string, unknown>,
): Promise<StudioAgentMemory> {
  return studioRequest<StudioAgentMemory>(
    `/agent/memory/${encodeURIComponent(ownerUserId)}`,
    { method: "PUT", body: JSON.stringify({ owner_user_id: ownerUserId, preferences }) },
    30_000,
  );
}

export async function deleteStudioAgentMemory(ownerUserId: string): Promise<StudioAgentMemory> {
  const { apiKey, baseUrl } = studioConfig();
  const response = await fetch(`${baseUrl}/agent/memory/${encodeURIComponent(ownerUserId)}`, {
    method: "DELETE",
    headers: { "X-API-Key": apiKey },
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new Error(`Studio agent memory delete returned HTTP ${response.status}.`);
  return (await response.json()) as StudioAgentMemory;
}

export interface StudioAgentStrategy {
  worker_job_id: string;
  recommendations: Array<{ kind: string; recommendation: string; basis: string }>;
  measured_feedback: Record<string, unknown>;
  note: string;
}

export function getStudioAgentStrategy(
  ownerUserId: string,
  workerJobId: string,
): Promise<StudioAgentStrategy> {
  return studioRequest<StudioAgentStrategy>("/agent/strategy", {
    method: "POST",
    body: JSON.stringify({ owner_user_id: ownerUserId, worker_job_id: workerJobId, records: [] }),
  }, 30_000);
}

export interface StudioAgentTemplate {
  id: string;
  label: string;
  config: Record<string, unknown>;
}

export function getStudioAgentTemplates(): Promise<{ templates: StudioAgentTemplate[] }> {
  return studioRequest<{ templates: StudioAgentTemplate[] }>(
    "/agent/templates",
    { method: "GET" },
    30_000,
  );
}

/* ------------------------------------------------------------------ */
/* Phase 9: predictive analytics                                       */
/* ------------------------------------------------------------------ */

export function ingestStudioAnalyticsRecords(
  ownerUserId: string,
  records: Record<string, unknown>[],
): Promise<{ accepted: number; rejected: Array<{ index: number; error: string }>; total_stored: number }> {
  return studioRequest("/agent/analytics/records", {
    method: "POST",
    body: JSON.stringify({ owner_user_id: ownerUserId, records }),
  }, 60_000);
}

export function listStudioAnalyticsRecords(
  ownerUserId: string,
  platform?: string,
  limit = 200,
): Promise<{ records: Record<string, unknown>[]; total: number }> {
  const qs = new URLSearchParams({ owner_user_id: ownerUserId, limit: String(limit) });
  if (platform) qs.set("platform", platform);
  return studioRequest<{ records: Record<string, unknown>[]; total: number }>(
    `/agent/analytics/records?${qs.toString()}`,
    { method: "GET" },
    30_000,
  );
}

export function predictStudioAnalytics(
  ownerUserId: string,
  features: Record<string, unknown>,
): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>("/agent/analytics/predict", {
    method: "POST",
    body: JSON.stringify({ owner_user_id: ownerUserId, ...features }),
  }, 30_000);
}

export function getStudioAnalyticsInsights(ownerUserId: string): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>("/agent/analytics/insights", {
    method: "POST",
    body: JSON.stringify({ owner_user_id: ownerUserId }),
  }, 30_000);
}

export function createStudioExperiment(
  ownerUserId: string,
  experiment: Record<string, unknown>,
): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>("/agent/analytics/experiments", {
    method: "POST",
    body: JSON.stringify({ owner_user_id: ownerUserId, ...experiment }),
  }, 30_000);
}

export function getStudioExperiment(
  ownerUserId: string,
  experimentId: string,
): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>(
    `/agent/analytics/experiments/${encodeURIComponent(experimentId)}?owner_user_id=${encodeURIComponent(ownerUserId)}`,
    { method: "GET" },
    30_000,
  );
}

export function addStudioExperimentObservation(
  ownerUserId: string,
  experimentId: string,
  observation: Record<string, unknown>,
): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>(
    `/agent/analytics/experiments/${encodeURIComponent(experimentId)}/observations`,
    { method: "POST", body: JSON.stringify({ owner_user_id: ownerUserId, ...observation }) },
    30_000,
  );
}

export function evaluateStudioExperiment(
  ownerUserId: string,
  experimentId: string,
): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>(
    `/agent/analytics/experiments/${encodeURIComponent(experimentId)}/evaluate`,
    { method: "POST", body: JSON.stringify({ owner_user_id: ownerUserId }) },
    30_000,
  );
}

export function listStudioOptimizationProfiles(ownerUserId: string): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>(
    `/agent/analytics/profiles?owner_user_id=${encodeURIComponent(ownerUserId)}`,
    { method: "GET" },
    30_000,
  );
}

export function proposeStudioOptimizationProfile(ownerUserId: string): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>("/agent/analytics/profiles/propose", {
    method: "POST",
    body: JSON.stringify({ owner_user_id: ownerUserId }),
  }, 30_000);
}

export function applyStudioOptimizationProfile(ownerUserId: string, version: number): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>(`/agent/analytics/profiles/${version}/apply`, {
    method: "POST",
    body: JSON.stringify({ owner_user_id: ownerUserId }),
  }, 30_000);
}

export function rollbackStudioOptimizationProfile(ownerUserId: string): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>("/agent/analytics/profiles/rollback", {
    method: "POST",
    body: JSON.stringify({ owner_user_id: ownerUserId }),
  }, 30_000);
}

export function getStudioAnalyticsReview(
  ownerUserId: string,
  workerJobId?: string | null,
): Promise<Record<string, any>> {
  return studioRequest<Record<string, any>>("/agent/analytics-review", {
    method: "POST",
    body: JSON.stringify({ owner_user_id: ownerUserId, ...(workerJobId ? { worker_job_id: workerJobId } : {}) }),
  }, 60_000);
}
