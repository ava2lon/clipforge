import type { AspectRatio } from "./types";

export type ExportPresetId =
  | "tiktok"
  | "youtube-shorts"
  | "instagram-reels"
  | "instagram-feed-square"
  | "youtube-landscape";

export type ExportPreset = {
  id: ExportPresetId;
  label: string;
  platform: "TikTok" | "YouTube" | "Instagram";
  placement: string;
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  guidance: string;
  sourceUrl: string;
  /** Phase 5: mirror of the backend preset limits (renderer/export_presets.py). */
  maxDurationSeconds: number | null;
  maxFileBytes: number | null;
  maxFps: number;
};

/**
 * Presets mirror the backend catalog (renderer/export_presets.py), which
 * validates aspect ratio at save time and measured render metadata against
 * configured duration/size/fps/bitrate guidance limits afterwards. Passing
 * those checks means "within ClipForge configured preset limits" — it is
 * NOT a guarantee that a platform will accept the upload. Re-check provider
 * specifications before publishing.
 */
export const EXPORT_PRESETS: readonly ExportPreset[] = [
  {
    id: "tiktok",
    label: "TikTok · Vertical",
    platform: "TikTok",
    placement: "Short-form vertical",
    aspectRatio: "9:16",
    width: 1080,
    height: 1920,
    guidance: "Vertical 9:16. TikTok also accepts square and landscape in some ad placements.",
    sourceUrl: "https://ads.tiktok.com/business/en/guides/video-advertising-guide",
    maxDurationSeconds: 600,
    maxFileBytes: 2_000_000_000,
    maxFps: 60,
  },
  {
    id: "youtube-shorts",
    label: "YouTube Shorts",
    platform: "YouTube",
    placement: "Short-form vertical or square",
    aspectRatio: "9:16",
    width: 1080,
    height: 1920,
    guidance: "YouTube classifies square or vertical videos up to 3 minutes as Shorts.",
    sourceUrl: "https://support.google.com/youtube/answer/12779649",
    maxDurationSeconds: 180,
    maxFileBytes: null,
    maxFps: 60,
  },
  {
    id: "instagram-reels",
    label: "Instagram Reels",
    platform: "Instagram",
    placement: "Full-screen vertical",
    aspectRatio: "9:16",
    width: 1080,
    height: 1920,
    guidance: "9:16 output. Meta recommends 1440 × 2560 for Reels ads; this preset uses ClipForge's current 1080 × 1920 renderer output.",
    sourceUrl: "https://www.facebook.com/business/ads-guide/update/video/instagram-reels/outcome-engagement",
    maxDurationSeconds: 1200,
    maxFileBytes: null,
    maxFps: 60,
  },
  {
    id: "instagram-feed-square",
    label: "Instagram Feed · Square",
    platform: "Instagram",
    placement: "Square feed post",
    aspectRatio: "1:1",
    width: 1080,
    height: 1080,
    guidance: "Square 1:1 feed export using the renderer's supported dimensions.",
    sourceUrl: "https://www.facebook.com/business/ads-guide",
    maxDurationSeconds: 600,
    maxFileBytes: null,
    maxFps: 60,
  },
  {
    id: "youtube-landscape",
    label: "YouTube · Landscape",
    platform: "YouTube",
    placement: "Standard widescreen video",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    guidance: "16:9 landscape export using the renderer's supported dimensions.",
    sourceUrl: "https://support.google.com/youtube/answer/1722171",
    maxDurationSeconds: null,
    maxFileBytes: null,
    maxFps: 60,
  },
] as const;

export function getExportPreset(id: string): ExportPreset | undefined {
  return EXPORT_PRESETS.find((preset) => preset.id === id);
}
