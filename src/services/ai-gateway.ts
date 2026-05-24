import type { Job } from "@/types/database";

const apiBaseUrl = process.env.NEXT_PUBLIC_AI_API_URL ?? "http://localhost:8000";

export type ClipJobRequest = {
  projectId: string;
  sourceUrl?: string;
  platform: "tiktok" | "shorts" | "reels" | "landscape" | "square";
  captionStyle: "tiktok" | "minimal" | "karaoke";
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers
    }
  });

  if (!response.ok) {
    throw new Error(`AI gateway request failed: ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export function createClipJob(payload: ClipJobRequest) {
  return request<Job>("/api/clip", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function getJobStatus(jobId: string) {
  return request<Job>(`/api/job/${jobId}`);
}

export function getExportUrl(clipId: string) {
  return request<{ url: string; expiresAt: string }>(`/api/export/${clipId}`);
}
