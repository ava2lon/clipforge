/**
 * ClipForge public API client (Phase 12 SDK, Node >= 18, server-side).
 * Dependency-free fetch client with typed models, idempotency and
 * pagination helpers, plus webhook signature verification. Browser apps
 * must use Supabase session auth instead of developer keys.
 */
import { verifyWebhookSignature } from "./crypto";
import type { DeveloperEventType } from "./policy";

export { verifyWebhookSignature };

export type ClipForgeClientOptions = {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

export type ApiEnvelope<T> = { data: T; correlation_id?: string; meta?: Record<string, unknown> };

export class ClipForgeApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly correlationId: string | null;
  readonly retryable: boolean;
  constructor(status: number, code: string, message: string, correlationId: string | null, retryable = false) {
    super(message);
    this.name = "ClipForgeApiError";
    this.status = status; this.code = code; this.correlationId = correlationId; this.retryable = retryable;
  }
}

export type Project = { id: string; title: string | null; status: string | null; workspace_id: string | null; created_at: string | null };
export type Job = { id: string; project_id: string; status: string; progress: number | null; stage: string | null; worker_job_id: string | null; created_at: string | null };
export type Clip = { name: string; start: number; end: number; duration: number; score: number; [key: string]: unknown };
export type Render = { edit_id: string; job_id: string; clip_name: string; state: string; [key: string]: unknown };
export type WebhookEndpoint = { id: string; url: string; events: string[]; disabled_at: string | null; created_at: string };
export type DeveloperEvent = { id: string; type: DeveloperEventType | string; timestamp: string; status: string | null; project_id: string | null; data: Record<string, unknown> };

export class ClipForgeClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: ClipForgeClientOptions) {
    if (!options.apiKey?.startsWith("cf_")) throw new Error("apiKey must be a ClipForge developer key (cf_live_...).");
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fetchFn = options.fetch ?? fetch;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<ApiEnvelope<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchFn(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(init.headers ?? {}),
        },
      });
      const payload: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        const err = payload?.error ?? {};
        throw new ClipForgeApiError(
          response.status,
          String(err.code ?? "internal_error"),
          String(err.message ?? `ClipForge API returned HTTP ${response.status}.`),
          err.correlation_id ?? response.headers.get("x-correlation-id"),
          err.retryable === true || response.status === 429,
        );
      }
      return payload as ApiEnvelope<T>;
    } finally {
      clearTimeout(timer);
    }
  }

  async listProjects(opts: { limit?: number; offset?: number } = {}): Promise<ApiEnvelope<{ projects: Project[] }>> {
    const qs = new URLSearchParams({ limit: String(opts.limit ?? 50), offset: String(opts.offset ?? 0) });
    return this.request(`/projects?${qs}`);
  }

  async createProject(title: string): Promise<ApiEnvelope<{ project: Project }>> {
    return this.request("/projects", { method: "POST", body: JSON.stringify({ title }) });
  }

  async submitJob(input: {
    projectId: string; mediaUrl?: string; storagePath?: string; clipPrompt?: string;
    aspectRatio?: string; idempotencyKey?: string;
  }): Promise<ApiEnvelope<{ job: Job; idempotent_replay: boolean }>> {
    return this.request("/jobs", {
      method: "POST",
      headers: input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {},
      body: JSON.stringify({
        project_id: input.projectId, media_url: input.mediaUrl, storage_path: input.storagePath,
        clip_prompt: input.clipPrompt, aspect_ratio: input.aspectRatio,
      }),
    });
  }

  async getJob(jobId: string): Promise<ApiEnvelope<{ job: Job }>> {
    return this.request(`/jobs/${encodeURIComponent(jobId)}`);
  }

  async listClips(jobId: string): Promise<ApiEnvelope<{ job_id: string; clips: Clip[] }>> {
    return this.request(`/jobs/${encodeURIComponent(jobId)}/clips`);
  }

  async createRender(input: { jobId: string; clipFilename: string; settings: Record<string, unknown> }): Promise<ApiEnvelope<{ render: Render }>> {
    return this.request("/renders", {
      method: "POST",
      body: JSON.stringify({ job_id: input.jobId, clip_filename: input.clipFilename, settings: input.settings }),
    });
  }

  async getRender(jobId: string, editId: string): Promise<ApiEnvelope<{ render: Render }>> {
    return this.request(`/renders/${encodeURIComponent(jobId)}/${encodeURIComponent(editId)}`);
  }

  async listEvents(opts: { limit?: number; offset?: number; type?: string } = {}): Promise<ApiEnvelope<{ events: DeveloperEvent[] }>> {
    const qs = new URLSearchParams({ limit: String(opts.limit ?? 50), offset: String(opts.offset ?? 0) });
    if (opts.type) qs.set("type", opts.type);
    return this.request(`/events?${qs}`);
  }

  async createWebhook(input: { url: string; events?: string[]; description?: string }): Promise<ApiEnvelope<{ webhook: WebhookEndpoint; secret: string }>> {
    return this.request("/webhooks", { method: "POST", body: JSON.stringify(input) });
  }

  /** Verify a webhook delivery: secret + raw body + ClipForge-Signature header. */
  static verifyWebhook(secret: string, rawBody: Buffer | string, signatureHeader: string | null | undefined): boolean {
    return verifyWebhookSignature(secret, rawBody, signatureHeader);
  }
}
