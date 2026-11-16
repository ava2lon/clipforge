import type { Clip, Job, Project } from "@/types/database";

export interface PlanUsage {
  plan: string;
  usedMinutes: number;
  includedMinutes: number;
  storageUsedGb: number;
  storageLimitGb: number;
}

export interface AnalyticsMetric {
  label: string;
  value: string;
  delta: string;
  trend: "positive" | "negative" | "neutral";
}

// 1. Plan Subscriptions Usage Limits Map
export const planUsage: PlanUsage = {
  plan: "Creator",
  usedMinutes: 382,
  includedMinutes: 600,
  storageUsedGb: 42.5,
  storageLimitGb: 100.0
};

// Helper utility to generate dynamic ISO timestamps relative to runtime
const getRelativeIsoTimestamp = (offsetHours: number): string => {
  const targetDate = new Date();
  targetDate.setHours(targetDate.getHours() - offsetHours);
  return targetDate.toISOString();
};

// 2. Mock Multi-Tenant Project Arrays (Matches table: projects)
export const projects: Project[] = [
  {
    id: "prj_83x9",
    user_id: "usr_demo_01",
    title: "Founder Podcast Episode 42 — Scaling AI Nodes",
    source_url: "https://youtube.com/watch?v=demo",
    storage_path: "raw-ingestion/usr_demo_01/prj_83x9/source.mp4",
    status: "rendering",
    duration: 4180,
    created_at: getRelativeIsoTimestamp(2), // 2 hours ago
  },
  {
    id: "prj_71ka",
    user_id: "usr_demo_01",
    workspace_id: "wsp_demo_01",
    title: "Creator Economy Masterclass Webinar",
    source_url: null,
    storage_path: "raw-ingestion/usr_demo_01/prj_71ka/upload.mov",
    status: "completed",
    duration: 3600,
    created_at: getRelativeIsoTimestamp(24), // 1 day ago
  },
  {
    id: "prj_64qp",
    user_id: "usr_demo_01",
    workspace_id: "wsp_demo_01",
    title: "Twitch VOD: Live Launch Stream Processing Loop",
    source_url: "https://twitch.tv/videos/demo",
    storage_path: "raw-ingestion/usr_demo_01/prj_64qp/stream.mkv",
    status: "detecting_highlights",
    duration: 9120,
    created_at: getRelativeIsoTimestamp(48), // 2 days ago
  }
];

// 3. Mock Active Background Tasks (Matches table: jobs)
export const jobs: Job[] = [
  {
    id: "job_render_01",
    project_id: "prj_83x9",
    status: "rendering",
    progress: 74,
    stage: "Burning animated subtitles and vertical crops",
    eta_seconds: 188,
    worker_node_id: "worker_pod_ff_09",
    created_at: getRelativeIsoTimestamp(1),
  },
  {
    id: "job_detect_03",
    project_id: "prj_64qp",
    status: "detecting_highlights",
    progress: 48,
    stage: "Scoring emotional spikes and hook strength parameters",
    error: null,
    eta_seconds: 431,
    worker_node_id: "worker_pod_ai_12",
    artifact_path: null,
    created_at: getRelativeIsoTimestamp(3),
    updated_at: getRelativeIsoTimestamp(0)
  }
];

// 4. Mock High-Viral Clips Extractions (Matches table: clips)
export const clips: Clip[] = [
  {
    id: "clip_01",
    project_id: "prj_71ka",
    title: "The Moment the SaaS Offer Clicked",
    start_time: 324.5,
    end_time: 384.2,
    viral_score: 94,
    hook_score: 91,
    emotion_score: 88,
    retention_score: 96,
    subtitle_density: 82,
    video_url: null,
    subtitle_url: null,
    created_at: getRelativeIsoTimestamp(20)
  },
  {
    id: "clip_02",
    project_id: "prj_71ka",
    title: "A Sharper Way to Explain Complexity",
    start_time: 902.1,
    end_time: 956.8,
    viral_score: 88,
    hook_score: 84,
    emotion_score: 79,
    retention_score: 90,
    subtitle_density: 76,
    video_url: null,
    subtitle_url: null,
    created_at: getRelativeIsoTimestamp(18)
  },
  {
    id: "clip_03",
    project_id: "prj_83x9",
    title: "The Spicy Customer Acquisition Strategy Take",
    start_time: 1180.0,
    end_time: 1246.5,
    viral_score: 91,
    hook_score: 95,
    emotion_score: 92,
    retention_score: 87,
    subtitle_density: 79,
    video_url: null,
    subtitle_url: null,
    created_at: getRelativeIsoTimestamp(1)
  }
];

// 5. Hardened Interface Analytics Aggregations
export const analytics: AnalyticsMetric[] = [
  { label: "Clips Rendered", value: "128", delta: "+18%", trend: "positive" },
  { label: "Avg Viral Score", value: "87", delta: "+6 pts", trend: "positive" },
  { label: "Minutes Processed", value: "382", delta: "+41%", trend: "positive" },
  { label: "Direct Exports", value: "219", delta: "+24%", trend: "positive" }
];

// 6. Pipeline Execution Core Blueprint Tree Array
export const pipelineStages = [
  "Asset Ingestion",
  "Whisper Transcription",
  "Highlight Detection Scoring",
  "Clip Segmentation Markers",
  "Subtitle Overlay Engineering",
  "Parallel FFmpeg Vertical Rendering",
  "Multi-Platform Export Delivery"
] as const;
