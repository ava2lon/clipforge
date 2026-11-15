import type { Job } from "@/types/database";

const API_BASE_URL = (
  process.env.HF_SPACE_API_URL ||
  process.env.AI_CORE_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_AI_API_URL ||
  "http://localhost:7860"
).replace(/\/$/, "");
const API_KEY = process.env.HF_SPACE_API_KEY;

export type SupportedPlatform = "tiktok" | "youtube_shorts" | "instagram_reels" | "landscape" | "square";
export type CaptionStyle = "tiktok" | "minimal" | "karaoke" | "dynamic_bounce";

export interface ClipJobRequest {
  projectId: string;
  workspaceId: string;
  userId: string;
  sourceUrl?: string | null;
  platform: SupportedPlatform;
  captionStyle: CaptionStyle;
  enableAiCropping?: boolean;
}
export interface ExportResponse { url: string; storagePath: string; expiresAt: string; }
interface CustomRequestOptions extends RequestInit { timeoutMs?: number; }

async function request<T>(path: string, options?: CustomRequestOptions): Promise<T> {
  const { timeoutMs = Number(process.env.HF_SPACE_API_TIMEOUT_MS || 45000), ...init } = options || {};
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init, signal: controller.signal, cache: "no-store",
      headers: {
        Accept: "application/json", "Content-Type": "application/json",
        ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {}),
        ...init.headers,
      },
    });
    if (!response.ok) {
      const type = response.headers.get("content-type") || "";
      const detail = type.includes("application/json")
        ? await response.json().catch(() => ({}))
        : { message: (await response.text().catch(() => "")).slice(0, 300) };
      throw new Error(`[ClipForge API ${response.status}] ${detail.detail || detail.message || JSON.stringify(detail)}`);
    }
    if (response.status === 204) return {} as T;
    return await response.json() as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`ClipForge API request timed out after ${timeoutMs}ms: ${path}`);
    }
    throw error;
  } finally { clearTimeout(timeoutId); }
}

export async function createClipJob(payload: ClipJobRequest): Promise<Job> {
  if (!payload.sourceUrl) throw new Error("A sourceUrl is required to submit a clipping job.");
  return request<Job>("/api/clip", { method: "POST", body: JSON.stringify(payload), timeoutMs: 45000 });
}
export async function getJobStatus(jobId: string): Promise<Job> {
  return request<Job>(`/api/job/${encodeURIComponent(jobId)}`, { method: "GET", timeoutMs: 15000 });
}
export async function getExportUrl(clipId: string): Promise<ExportResponse> {
  return request<ExportResponse>(`/api/export/${encodeURIComponent(clipId)}`, { method: "GET" });
}
