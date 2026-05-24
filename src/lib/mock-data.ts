import type { Clip, Job, Project } from "@/types/database";

export const planUsage = {
  plan: "Creator",
  usedMinutes: 382,
  includedMinutes: 600,
  storageUsedGb: 42,
  storageLimitGb: 100
};

export const projects: Project[] = [
  {
    id: "prj_83x9",
    user_id: "usr_demo",
    title: "Founder podcast episode 42",
    source_url: "https://youtube.com/watch?v=demo",
    status: "rendering",
    duration: 4180,
    created_at: "2026-05-24T08:40:00Z"
  },
  {
    id: "prj_71ka",
    user_id: "usr_demo",
    title: "Creator economy webinar",
    source_url: null,
    status: "completed",
    duration: 3600,
    created_at: "2026-05-23T20:11:00Z"
  },
  {
    id: "prj_64qp",
    user_id: "usr_demo",
    title: "Twitch VOD: launch stream",
    source_url: "https://twitch.tv/videos/demo",
    status: "detecting_highlights",
    duration: 9120,
    created_at: "2026-05-23T16:02:00Z"
  }
];

export const jobs: Job[] = [
  {
    id: "job_render_01",
    project_id: "prj_83x9",
    status: "rendering",
    progress: 74,
    stage: "Burning animated subtitles and vertical crops",
    eta_seconds: 188
  },
  {
    id: "job_detect_03",
    project_id: "prj_64qp",
    status: "detecting_highlights",
    progress: 48,
    stage: "Scoring emotional spikes and hook strength",
    eta_seconds: 431
  }
];

export const clips: Clip[] = [
  {
    id: "clip_01",
    project_id: "prj_71ka",
    title: "The moment the offer clicked",
    start_time: 324,
    end_time: 384,
    viral_score: 94,
    hook_score: 91,
    emotion_score: 88,
    retention_score: 96,
    subtitle_density: 82,
    video_url: "/demo/clip-01.mp4",
    subtitle_url: "/demo/clip-01.vtt",
    platform: "TikTok"
  },
  {
    id: "clip_02",
    project_id: "prj_71ka",
    title: "A sharper way to explain pricing",
    start_time: 902,
    end_time: 956,
    viral_score: 88,
    hook_score: 84,
    emotion_score: 79,
    retention_score: 90,
    subtitle_density: 76,
    video_url: "/demo/clip-02.mp4",
    subtitle_url: "/demo/clip-02.vtt",
    platform: "Shorts"
  },
  {
    id: "clip_03",
    project_id: "prj_83x9",
    title: "The spicy customer acquisition take",
    start_time: 1180,
    end_time: 1246,
    viral_score: 91,
    hook_score: 95,
    emotion_score: 92,
    retention_score: 87,
    subtitle_density: 79,
    video_url: "/demo/clip-03.mp4",
    subtitle_url: null,
    platform: "Reels"
  }
];

export const analytics = [
  { label: "Clips rendered", value: "128", delta: "+18%" },
  { label: "Avg viral score", value: "87", delta: "+6 pts" },
  { label: "Minutes processed", value: "382", delta: "+41%" },
  { label: "Exports", value: "219", delta: "+24%" }
];

export const pipelineStages = [
  "Ingestion",
  "Transcription",
  "Highlight detection",
  "Clip segmentation",
  "Subtitle generation",
  "Vertical rendering",
  "Export delivery"
];
