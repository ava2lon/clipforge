/**
 * Database Schema Core Definition Contracts
 * Maps 1:1 with PostgreSQL relational tables and Supabase Row-Level Security contexts.
 */

export const SUBSCRIPTION_PLANS = ["Free", "Creator", "Pro", "Agency"] as const;
export type Plan = (typeof SUBSCRIPTION_PLANS)[number];

export const WORKSPACE_PROJECT_STATUSES = [
  "queued",
  "processing",
  "transcribing",
  "detecting_highlights",
  "rendering",
  "completed",
  "failed"
] as const;
export type ProjectStatus = (typeof WORKSPACE_PROJECT_STATUSES)[number];

export const TARGET_DISTRIBUTION_PLATFORMS = [
  "tiktok",
  "youtube_shorts",
  "instagram_reels",
  "landscape",
  "square"
] as const;
export type TargetPlatform = (typeof TARGET_DISTRIBUTION_PLATFORMS)[number];

/**
 * User Profiles Table Structure
 * Table: user_profiles
 */
export interface UserProfile {
  id: string; // References auth.users UUID primary key
  email: string;
  plan: Plan;
  workspace_id: string; // Active structural tenant boundary pointer
  created_at: string; // ISO 8601 Timestamp format
  updated_at: string;
}

/**
 * Primary Video Ingestion Projects
 * Table: projects
 */
export interface Project {
  id: string;
  user_id: string; // References creator identity UUID
  workspace_id: string; // Multi-tenant logical database separator
  title: string;
  source_url: string | null; // Third-party ingress links (YouTube/Twitch VODs)
  storage_path: string; // Private Supabase storage location mapping for incoming source files
  status: ProjectStatus;
  duration_seconds: number; // Stored as explicit integer tracking seconds
  aspect_ratio: "16:9" | "9:16" | "1:1";
  created_at: string;
  updated_at: string;
}

/**
 * High-Viral Transcoded Video Clip Extractions
 * Table: clips
 */
export interface Clip {
  id: string;
  project_id: string; // References relational parent projects table
  workspace_id: string; // Verifies tenant boundary constraints inside RLS filters
  title: string;
  transcript_summary: string | null; // AI-generated context narrative summarizing the video chunk
  start_time_seconds: number; // Floating point indicator for precise FFmpeg clipping boundaries
  end_time_seconds: number;
  duration_seconds: number;
  viral_score: number; // Metric index bounds: 0 - 100
  hook_score: number;
  emotion_score: number;
  retention_score: number;
  subtitle_density_pct: number; // Tracks text percentage coverage metrics
  storage_path: string; // Targeted asset location vector in your CDN delivery infrastructure
  subtitle_storage_path: string | null; // Location mapping for WebVTT/SRT text file pointers
  target_platform: TargetPlatform; // Standardized string literal classification
  created_at: string;
  updated_at: string;
}

/**
 * Active Background Rendering Tasks
 * Table: jobs
 */
export interface Job {
  id: string;
  project_id: string;
  status: ProjectStatus;
  progress: number; // Runtime progression metric boundaries: 0 - 100
  stage: string; // Status message updates (e.g., "Burning animated subtitles")
  eta_seconds: number | null; // Estimated remaining timeline allocation value
  worker_node_id: string | null; // Dedicated tracker linking to your FastAPI rendering pod cluster
  created_at: string;
  updated_at: string;
}
