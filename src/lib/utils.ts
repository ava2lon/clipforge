import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * High-performance Tailwind CSS Class Merger
 * Combines conditional class strings via clsx and deduplicates conflicts using twMerge.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Formats flat minute durations into clean, human-readable layout structures.
 * Explicitly guards against float precision issues from API payloads.
 */
export function formatMinutes(minutes: number): string {
  if (!minutes || isNaN(minutes) || minutes < 0) return "0m";

  // Floor the primary minute count to prevent raw float leaks
  const totalMinutes = Math.floor(minutes);
  const hours = Math.floor(totalMinutes / 60);
  const remainingMinutes = totalMinutes % 60;

  if (hours >= 1) {
    return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
  }

  return `${remainingMinutes}m`;
}

/**
 * Converts raw database media duration counters (seconds) into standardized timecodes.
 * Format Output: HH:MM:SS (or MM:SS if hours compile to zero)
 */
export function formatSecondsToTimecode(seconds: number): string {
  if (!seconds || isNaN(seconds) || seconds < 0) return "00:00";

  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;

  const paddedMinutes = String(minutes).padStart(2, "0");
  const paddedSeconds = String(remainingSeconds).padStart(2, "0");

  if (hours > 0) {
    const paddedHours = String(hours).padStart(2, "0");
    return `${paddedHours}:${paddedMinutes}:${paddedSeconds}`;
  }

  return `${paddedMinutes}:${paddedSeconds}`;
}

/**
 * Enforces safe integer rounding limits for dashboard percentage metrics.
 * Safely guards against negative inputs or out-of-bounds metrics.
 */
export function formatPercent(value: number): string {
  if (isNaN(value) || value === null) return "0%";
  const boundedValue = Math.max(0, Math.min(100, value));
  return `${Math.round(boundedValue)}%`;
}

/**
 * Transforms raw byte sizes into scaled, human-readable storage units.
 * Used to monitor tenant workspace capacity allocations.
 */
export function formatBytes(bytes: number, decimals: number = 1): string {
  if (!bytes || isNaN(bytes) || bytes < 0) return "0 B";

  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["B", "KB", "MB", "GB", "TB", "PB"];

  // Find the log scale step to select the correct size indicator
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const safeIndex = Math.min(i, sizes.length - 1);

  return `${parseFloat((bytes / Math.pow(k, safeIndex)).toFixed(dm))} ${sizes[safeIndex]}`;
}

/**
 * Formats numbers into high-level shortened visual analytics counts (e.g., 1.2M, 45.2K).
 * Used for tracking viral clip view counts or export telemetry metrics.
 */
export function formatCompactNumber(value: number): string {
  if (!value || isNaN(value)) return "0";
  
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    compactDisplay: "short",
    maximumFractionDigits: 1,
  }).format(value);
}
