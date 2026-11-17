/**
 * ClipForge database contracts.
 * Keep these interfaces aligned with the live public schema in Supabase.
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
  "failed",
] as const;
export type ProjectStatus = (typeof WORKSPACE_PROJECT_STATUSES)[number];

// Application-level distribution target; not a persisted database enum.
export const TARGET_DISTRIBUTION_PLATFORMS = [
  "tiktok",
  "youtube_shorts",
  "instagram_reels",
  "landscape",
  "square",
] as const;
export type TargetPlatform = (typeof TARGET_DISTRIBUTION_PLATFORMS)[number];

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

/** public.profiles */
export interface UserProfile {
  id: string;
  email: string;
  plan: Plan;
  usage_quota_minutes: number;
  used_minutes: number;
  reserved_minutes: number;
  created_at: string;
}

/** public.teams */
export interface Team {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
}

/** public.team_members */
export interface TeamMember {
  team_id: string;
  user_id: string;
  role: "owner" | "admin" | "editor" | "viewer";
  created_at: string;
}

/** public.projects */
export interface Project {
  id: string;
  user_id: string;
  team_id: string | null;
  title: string;
  source_url: string | null;
  storage_path: string | null;
  status: ProjectStatus;
  duration: number;
  created_at: string;
}

/** public.clips */
export interface Clip {
  id: string;
  project_id: string;
  title: string;
  start_time: number;
  end_time: number;
  viral_score: number;
  hook_score: number;
  emotion_score: number;
  retention_score: number;
  subtitle_density: number;
  video_url: string | null;
  subtitle_url: string | null;
  created_at: string;
}

/** public.jobs */
export interface Job {
  id: string;
  project_id: string;
  status: ProjectStatus;
  progress: number;
  stage: string;
  error: string | null;
  eta_seconds: number | null;
  worker_node_id: string | null;
  artifact_path: string | null;
  reserved_minutes: number;
  billed_minutes: number;
  source_duration_seconds: number | null;
  created_at: string;
  updated_at: string;
}

/** public.studio_usage_reservations */
export interface StudioUsageReservation {
  id: string;
  job_id: string | null;
  user_id: string;
  reserved_minutes: number;
  billed_minutes: number;
  state: "RESERVED" | "SETTLED" | "RELEASED";
  worker_node_id: string | null;
  created_at: string;
  updated_at: string;
}

/** public.studio_clip_edits */
export type StudioClipEditState = "SAVED" | "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";

export interface StudioClipEdit {
  job_id: string;
  edit_id: string;
  project_id: string;
  user_id: string;
  clip_name: string;
  settings: Json;
  state: StudioClipEditState;
  failure_reason: string | null;
  artifact_path: string | null;
  created_at: string;
  updated_at: string;
}
