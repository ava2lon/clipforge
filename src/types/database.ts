export type Plan = "Free" | "Creator" | "Pro" | "Agency";

export type ProjectStatus =
  | "queued"
  | "processing"
  | "transcribing"
  | "detecting_highlights"
  | "rendering"
  | "completed"
  | "failed";

export type UserProfile = {
  id: string;
  email: string;
  plan: Plan;
  created_at: string;
};

export type Project = {
  id: string;
  user_id: string;
  title: string;
  source_url: string | null;
  status: ProjectStatus;
  duration: number;
  created_at: string;
};

export type Clip = {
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
  video_url: string;
  subtitle_url: string | null;
  platform: "TikTok" | "Shorts" | "Reels" | "X" | "Square";
};

export type Job = {
  id: string;
  project_id: string;
  status: ProjectStatus;
  progress: number;
  stage: string;
  eta_seconds: number;
};
