import { EDITING_PRESETS } from "../editor/editing-presets";
import { EXPORT_PRESETS } from "../editor/export-presets";
import { validateTargetLanguages, validateTranscriptionLanguage } from "@/lib/localization/policy";

/**
 * Pure helpers for the Content Agent workspace (Phase 8).
 * These build the validated backend workflow configuration and the Phase 5
 * publishing-post body from agent publish payloads. They perform no I/O, so
 * they can be unit-tested without a browser or backend.
 */

export const AGENT_APPROVAL_POLICIES = [
  { id: "manual", label: "Manual approval", description: "Approve clips before rendering and again before publication preparation." },
  { id: "pre_render", label: "Approve before render", description: "Approve the selected clips, then render and prepare publication automatically." },
  { id: "pre_publish", label: "Approve before publishing", description: "Render automatically, then approve clips before publication is prepared." },
  { id: "auto_publish_explicit", label: "Automatic (explicit authorization)", description: "No approval gates. Publication preparation still requires the separate authorization checkbox below." },
] as const;
export type AgentApprovalPolicy = (typeof AGENT_APPROVAL_POLICIES)[number]["id"];

export const AGENT_PUBLISH_PROVIDERS = ["tiktok", "youtube", "instagram", "facebook"] as const;
export const AGENT_AUDIENCES = ["", "entrepreneurs", "business_professionals", "students", "creators", "technology", "entertainment"] as const;
export const AGENT_TONES = ["", "informative", "entertaining", "motivational", "neutral"] as const;
export const AGENT_ASPECTS = ["9:16", "1:1", "16:9"] as const;

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const WORKER_RE = /^[a-f0-9]{32}$/;
const CLIP_RE = /^clip-\d{2}\.mp4$/;
const LOCAL_SCHEDULE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

export interface AgentCreateInput {
  name: string;
  supabaseJobId: string;
  workerJobId: string;
  prompt?: string;
  targetCount: number;
  approvalPolicy: AgentApprovalPolicy | string;
  editingPreset?: string;
  exportPreset?: string;
  aspectRatio?: string;
  audience?: string;
  tone?: string;
  publishProvider?: string;
  publishPresetId?: string;
  publishScheduledAtLocal?: string;
  publishTimezone?: string;
  publishAuthorized: boolean;
  transcriptionLanguage?: string | null;
  targetLanguages?: string[];
  dubbing?: boolean;
  generateMetadata?: boolean;
  render?: boolean;
  budget?: { maxMetadataCalls?: number | null; maxRenders?: number | null };
}

export interface AgentWorkflowCreateBody {
  name: string;
  config: Record<string, unknown>;
}

function budgetValue(value: number | null | undefined, field: string): number | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 10) {
    throw new Error(`${field} must be an integer between 0 and 10 or blank.`);
  }
  return value;
}

export function buildAgentWorkflowCreate(input: AgentCreateInput): AgentWorkflowCreateBody {
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 120) throw new Error("Workflow name is required (max 120 characters).");
  if (!UUID_RE.test(input.supabaseJobId ?? "")) throw new Error("Select a completed source job.");
  if (!WORKER_RE.test(input.workerJobId ?? "")) throw new Error("The selected job has no worker linkage and cannot start a workflow.");
  if (typeof input.targetCount !== "number" || !Number.isInteger(input.targetCount) || input.targetCount < 1 || input.targetCount > 10) {
    throw new Error("Target clip count must be an integer between 1 and 10.");
  }
  const policyIds = AGENT_APPROVAL_POLICIES.map((p) => p.id) as string[];
  if (!policyIds.includes(String(input.approvalPolicy))) throw new Error("Select a valid approval policy.");

  const aspectRatio = input.aspectRatio ? String(input.aspectRatio) : "9:16";
  if (!(AGENT_ASPECTS as readonly string[]).includes(aspectRatio)) throw new Error("Aspect ratio must be 9:16, 1:1, or 16:9.");

  let exportPreset: string | undefined;
  if (input.exportPreset) {
    const preset = EXPORT_PRESETS.find((p) => p.id === input.exportPreset);
    if (!preset) throw new Error(`Unknown export preset: ${input.exportPreset}`);
    if (preset.aspectRatio !== aspectRatio) {
      throw new Error(`Export preset "${preset.label}" requires aspect ratio ${preset.aspectRatio}, not ${aspectRatio}.`);
    }
    exportPreset = preset.id;
  }

  let editingPreset: string | undefined;
  if (input.editingPreset) {
    if (!EDITING_PRESETS.some((p) => p.id === input.editingPreset)) throw new Error(`Unknown editing preset: ${input.editingPreset}`);
    editingPreset = input.editingPreset;
  }

  if (input.audience && !(AGENT_AUDIENCES as readonly string[]).includes(input.audience)) throw new Error("Select a valid audience.");
  if (input.tone && !(AGENT_TONES as readonly string[]).includes(input.tone)) throw new Error("Select a valid tone.");

  const provider = input.publishProvider ? String(input.publishProvider) : "";
  if (provider && !(AGENT_PUBLISH_PROVIDERS as readonly string[]).includes(provider)) throw new Error("Select a valid publishing provider.");
  if (input.publishAuthorized === true && !provider) {
    throw new Error("Publishing authorization requires a publishing provider. The agent never publishes without this explicit authorization.");
  }
  let publish: Record<string, unknown> | undefined;
  if (provider) {
    let publishPresetId: string | undefined;
    if (input.publishPresetId) {
      if (!EXPORT_PRESETS.some((p) => p.id === input.publishPresetId)) throw new Error(`Unknown publish export preset: ${input.publishPresetId}`);
      publishPresetId = input.publishPresetId;
    }
    publish = {
      provider,
      ...(publishPresetId ? { preset_id: publishPresetId } : {}),
      ...(input.publishScheduledAtLocal ? { scheduled_at: String(input.publishScheduledAtLocal).slice(0, 16) } : {}),
      timezone: (input.publishTimezone ?? "").trim() || "UTC",
    };
  }

  const transcriptionLanguage = validateTranscriptionLanguage(input.transcriptionLanguage);
  const targetLanguages = validateTargetLanguages(input.targetLanguages);
  if (input.dubbing !== undefined && typeof input.dubbing !== "boolean") throw new Error("Dubbing must be true or false.");
  const maxMetadataCalls = budgetValue(input.budget?.maxMetadataCalls, "Metadata call budget");
  const maxRenders = budgetValue(input.budget?.maxRenders, "Render budget");

  const config: Record<string, unknown> = {
    source: {
      type: "existing_job",
      worker_job_id: input.workerJobId,
      supabase_job_id: input.supabaseJobId,
    },
    target_count: input.targetCount,
    aspect_ratio: aspectRatio,
    approval_policy: input.approvalPolicy,
    // Authorization is only ever true when the user explicitly set it AND a
    // provider is configured; it is never inferred from the policy alone.
    publish_authorized: provider ? input.publishAuthorized === true : false,
    generate_metadata: input.generateMetadata !== false,
    render: input.render !== false,
  };
  const prompt = (input.prompt ?? "").trim();
  if (prompt) config.prompt = prompt.slice(0, 500);
  if (input.audience) config.audience = input.audience;
  if (input.tone) config.tone = input.tone;
  if (editingPreset) config.editing_preset = editingPreset;
  if (exportPreset) config.export_preset = exportPreset;
  if (transcriptionLanguage) config.transcription_language = transcriptionLanguage;
  if (targetLanguages.length) config.target_languages = targetLanguages;
  if (input.dubbing) config.dubbing = true;
  if (publish) config.publish = publish;
  if (maxMetadataCalls !== undefined || maxRenders !== undefined) {
    config.budget = {
      ...(maxMetadataCalls !== undefined ? { max_metadata_calls: maxMetadataCalls } : {}),
      ...(maxRenders !== undefined ? { max_renders: maxRenders } : {}),
    };
  }
  return { name, config };
}

/* ------------------------------------------------------------------ */
/* Client-side views of backend agent payloads (mirrors the server    */
/* service types without importing server-only code).                  */
/* ------------------------------------------------------------------ */

export interface AgentPublishPayloadView {
  provider?: string | null;
  preset_id?: string | null;
  caption?: string;
  hashtags?: string[];
  scheduled_at?: string | null;
  timezone?: string;
  supabase_job_id?: string | null;
  clip_filename?: string;
  status?: string;
  [key: string]: unknown;
}

export interface AgentClipView {
  filename: string;
  score?: number;
  status: string;
  metadata_status?: string;
  metadata?: { title?: string | null; description?: string | null; hashtags?: string[]; hook?: string | null } | null;
  edit_id?: string | null;
  render_status?: string;
  publish_approved?: boolean;
  publish_status?: string;
  publish_payload?: AgentPublishPayloadView | null;
}

export interface AgentWorkflowView {
  workflow_id: string;
  name: string;
  state: string;
  stage: string;
  config: {
    source: { type: string; worker_job_id?: string; supabase_job_id?: string | null };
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
  clips: AgentClipView[];
  usage?: { metadata_calls: number; renders_submitted: number; [key: string]: unknown };
  failure_reason?: string | null;
  history?: Array<{ ts: number; event: string; detail?: string }>;
  created_at?: number;
  updated_at?: number;
}

export interface AgentMemoryView {
  owner_user_id: string;
  preferences: Record<string, unknown>;
  updated_at?: number | null;
}

export interface AgentStrategyView {
  worker_job_id: string;
  recommendations: Array<{ kind: string; recommendation: string; basis: string }>;
  measured_feedback: Record<string, unknown>;
  note: string;
}

/**
 * Convert an agent-prepared publish payload into a Phase 5 publishing-post
 * body. Returns null when the payload cannot be queued (not prepared, no
 * provider, or missing job/clip references). Scheduling is only used when
 * the stored value is a plain local datetime (YYYY-MM-DDTHH:mm), which is
 * what the agent workspace writes; anything else falls back to a draft so a
 * timezone is never guessed.
 */
export function buildPublishingQueueBody(payload: AgentPublishPayloadView | null | undefined): {
  jobId: string;
  clipFilename: string;
  provider: string;
  presetId: string | null;
  caption: string;
  hashtags: string[];
  mode: "schedule" | "draft";
  scheduledAtLocal: string | null;
  timezone: string;
} | null {
  if (!payload || payload.status !== "prepared_not_published") return null;
  const jobId = String(payload.supabase_job_id ?? "");
  const clipFilename = String(payload.clip_filename ?? "");
  const provider = String(payload.provider ?? "");
  if (!UUID_RE.test(jobId) || !CLIP_RE.test(clipFilename)) return null;
  if (!(AGENT_PUBLISH_PROVIDERS as readonly string[]).includes(provider)) return null;
  const scheduledAt = typeof payload.scheduled_at === "string" ? payload.scheduled_at : "";
  const schedulable = LOCAL_SCHEDULE_RE.test(scheduledAt);
  return {
    jobId,
    clipFilename,
    provider,
    presetId: payload.preset_id ? String(payload.preset_id) : null,
    caption: String(payload.caption ?? "").slice(0, 2200),
    hashtags: Array.isArray(payload.hashtags) ? payload.hashtags.filter((h): h is string => typeof h === "string").slice(0, 30) : [],
    mode: schedulable ? "schedule" : "draft",
    scheduledAtLocal: schedulable ? scheduledAt.slice(0, 16) : null,
    timezone: (typeof payload.timezone === "string" && payload.timezone.trim()) || "UTC",
  };
}
