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
  plan: "Creator Elite",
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
    workspace_id: "wsp_demo_01",
    title: "Founder Podcast Episode 42 — Scaling AI Nodes",
    source_url: "https://youtube.com/watch?v=demo",
    storage_path: "raw-ingestion/usr_demo_01/prj_83x9/source.mp4",
    status: "rendering",
    duration_seconds: 4180,
    aspect_ratio: "16:9",
    created_at: getRelativeIsoTimestamp(2), // 2 hours ago
    updated_at: getRelativeIsoTimestamp(0)
  },
  {
    id: "prj_71ka",
    user_id: "usr_demo_01",
    workspace_id: "wsp_demo_01",
    title: "Creator Economy Masterclass Webinar",
    source_url: null,
    storage_path: "raw-ingestion/usr_demo_01/prj_71ka/upload.mov",
    status: "completed",
    duration_seconds: 3600,
    aspect_ratio: "16:9",
    created_at: getRelativeIsoTimestamp(24), // 1 day ago
    updated_at: getRelativeIsoTimestamp(22)
  },
  {
    id: "prj_64qp",
    user_id: "usr_demo_01",
    workspace_id: "wsp_demo_01",
    title: "Twitch VOD: Live Launch Stream Processing Loop",
    source_url: "https://twitch.tv/videos/demo",
    storage_path: "raw-ingestion/usr_demo_01/prj_64qp/stream.mkv",
    status: "detecting_highlights",
    duration_seconds: 9120,
    aspect_ratio: "16:9",
    created_at: getRelativeIsoTimestamp(48), // 2 days ago
    updated_at: getRelativeIsoTimestamp(46)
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
    updated_at: getRelativeIsoTimestamp(0)
  },
  {
    id: "job_detect_03",
    project_id: "prj_64qp",
    status: "detecting_highlights",
    progress: 48,
    stage: "Scoring emotional spikes and hook strength parameters",
    eta_seconds: 431,
    worker_node_id: "worker_pod_ai_12",
    created_at: getRelativeIsoTimestamp(3),
    updated_at: getRelativeIsoTimestamp(0)
  }
];

// 4. Mock High-Viral Clips Extractions (Matches table: clips)
export const clips: Clip[] = [
  {
    id: "clip_01",
    project_id: "prj_71ka",
    workspace_id: "wsp_demo_01",
    title: "The Moment the SaaS Offer Clicked",
    transcript_summary: "Founder breaks down the psychological shift when restructuring pricing models from flat tiers to active execution metrics.",
    start_time_seconds: 324.5,
    end_time_seconds: 384.2,
    duration_seconds: 59.7,
    viral_score: 94,
    hook_score: 91,
    emotion_score: 88,
    retention_score: 96,
    subtitle_density_pct: 82,
    storage_path: "rendered-clips/usr_demo_01/prj_71ka/clip_01_9_16.mp4",
    subtitle_storage_path: "rendered-clips/usr_demo_01/prj_71ka/clip_01.vtt",
    target_platform: "tiktok",
    created_at: getRelativeIsoTimestamp(20),
    updated_at: getRelativeIsoTimestamp(20)
  },
  {
    id: "clip_02",
    project_id: "prj_71ka",
    workspace_id: "wsp_demo_01",
    title: "A Sharper Way to Explain Complexity",
    transcript_summary: "Analysis of communication frameworks that simplify enterprise pipeline concepts for visual audiences.",
    start_time_seconds: 902.1,
    end_time_seconds: 956.8,
    duration_seconds: 54.7,
    viral_score: 88,
    hook_score: 84,
    emotion_score: 79,
    retention_score: 90,
    subtitle_density_pct: 76,
    storage_path: "rendered-clips/usr_demo_01/prj_71ka/clip_02_9_16.mp4",
    subtitle_storage_path: "rendered-clips/usr_demo_01/prj_71ka/clip_02.vtt",
    target_platform: "youtube_shorts",
    created_at: getRelativeIsoTimestamp(18),
    updated_at: getRelativeIsoTimestamp(18)
  },
  {
    id: "clip_03",
    project_id: "prj_83x9",
    workspace_id: "wsp_demo_01",
    title: "The Spicy Customer Acquisition Strategy Take",
    transcript_summary: "A breakdown of why direct-response marketing channels are failing modern developer-focused software tooling setups.",
    start_time_seconds: 1180.0,
    end_time_seconds: 1246.5,
    duration_seconds: 66.5,
    viral_score: 91,
    hook_score: 95,
    emotion_score: 92,
    retention_score: 87,
    subtitle_density_pct: 79,
    storage_path: "rendered-clips/usr_demo_01/prj_83x9/clip_03_9_16.mp4",
    subtitle_storage_path: null,
    target_platform: "instagram_reels",
    created_at: getRelativeIsoTimestamp(1),
    updated_at: getRelativeIsoTimestamp(1)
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
