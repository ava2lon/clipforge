import type { Job } from "@/types/database";

// Fall back to server-side internal service communication URLs when running in node execution shells
const API_BASE_URL = 
  process.env.AI_CORE_INTERNAL_URL || 
  process.env.NEXT_PUBLIC_AI_API_URL || 
  "http://localhost:8000";

export type SupportedPlatform = "tiktok" | "youtube_shorts" | "instagram_reels" | "landscape" | "square";
export type CaptionStyle = "tiktok" | "minimal" | "karaoke" | "dynamic_bounce";

export interface ClipJobRequest {
  projectId: string;
  workspaceId: string;    // Mandatory multi-tenant isolation parameter
  userId: string;         // Used by worker clusters to track user subscription quotas
  sourceUrl?: string | null;
  platform: SupportedPlatform;
  captionStyle: CaptionStyle;
  enableAiCropping?: boolean;
}

export interface ExportResponse {
  url: string;
  storagePath: string;
  expiresAt: string;
}

interface CustomRequestOptions extends RequestInit {
  timeoutMs?: number;    // Custom per-request timeout ceiling
}

/**
 * Resilient, type-safe core wrapper for handling outgoing requests to the AI processing mesh.
 * Features automated timeouts and defensive response header inspection.
 */
async function request<T>(path: string, options?: CustomRequestOptions): Promise<T> {
  const { timeoutMs = 30000, ...init } = options || {};
  
  // Set up an AbortController to act as an automated network timeout fallback circuit-breaker
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const targetUrl = `${API_BASE_URL}${path}`;

  try {
    const response = await fetch(targetUrl, {
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        ...init?.headers,
      },
    });

    clearTimeout(timeoutId);

    // Defensive Verification Layer: Safely handle non-2xx status codes without crashing the JSON parser
    if (!response.ok) {
      let errorDetails = `HTTP error across cluster gateway status code: ${response.status}`;
      const contentType = response.headers.get("content-type");

      if (contentType && contentType.includes("application/json")) {
        const errorJson = await response.json().catch(() => ({}));
        errorDetails = errorJson.detail || errorJson.message || JSON.stringify(errorJson);
      } else {
        const textFallback = await response.text().catch(() => "");
        if (textFallback) errorDetails = textFallback.slice(0, 200); // Clamp long HTML error output
      }

      throw new Error(`[AI Gateway Execution Refusal] [${response.status}]: ${errorDetails}`);
    }

    // Guard against empty content drops (e.g., 204 No Content status states)
    if (response.status === 204) {
      return {} as T;
    }

    return await response.json() as T;

  } catch (error: any) {
    clearTimeout(timeoutId);
    
    if (error.name === "AbortError") {
      throw new Error(`[AI Gateway Timeout Exception]: Request to target route node '${path}' exceeded your allocated allocation budget of ${timeoutMs}ms.`);
    }
    
    throw error;
  }
}

/**
 * Dispatches a request to dispatch a background AI clipping and subtitle generation worker process.
 */
export async function createClipJob(payload: ClipJobRequest): Promise<Job> {
  return request<Job>("/api/clip", {
    method: "POST",
    body: JSON.stringify(payload),
    timeoutMs: 45000, // Allocate a longer timeout budget for initial ingestion handshakes
  });
}

/**
 * Pulls active telemetry updates from a specific processing worker node.
 */
export async function getJobStatus(jobId: string): Promise<Job> {
  return request<Job>(`/api/job/${jobId}`, {
    method: "GET",
    timeoutMs: 10000, // Shorter timeout threshold for recurring status checks
  });
}

/**
 * Returns a secure, short-lived presigned CDN download URL for a rendered video asset.
 */
export async function getExportUrl(clipId: string): Promise<ExportResponse> {
  return request<ExportResponse>(`/api/export/${clipId}`, {
    method: "GET",
    headers: {
      "Cache-Control": "no-cache", // Bypass intermediate caches to guarantee fresh asset paths
    },
  });
}
