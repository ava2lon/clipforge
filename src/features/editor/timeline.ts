import type { StudioManifestCaption } from "./types";

/** Minimum editable trim length, matching the backend contract. */
export const MIN_TRIM_SECONDS = 0.25;

export function clampSeconds(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(Math.max(0, max), value));
}

/** Clamp a trim range into [0, duration] while preserving the minimum length. */
export function clampTrimRange(start: number, end: number, duration: number): [number, number] {
  const max = Math.max(0, duration);
  const safeStart = clampSeconds(start, max);
  const safeEnd = clampSeconds(end, max);
  if (safeEnd - safeStart >= MIN_TRIM_SECONDS) return [safeStart, safeEnd];
  if (safeEnd >= MIN_TRIM_SECONDS && safeEnd - MIN_TRIM_SECONDS >= safeStart - 1) {
    return [Math.max(0, safeEnd - MIN_TRIM_SECONDS), safeEnd];
  }
  return [safeStart, Math.min(max, safeStart + MIN_TRIM_SECONDS)];
}

export function timeAtFraction(fraction: number, duration: number): number {
  const bounded = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  return bounded * Math.max(0, duration);
}

export function fractionAtTime(time: number, duration: number): number {
  if (!Number.isFinite(time) || duration <= 0) return 0;
  return Math.max(0, Math.min(1, time / duration));
}

/** Format seconds as m:ss.t for transcript/timeline labels. */
export function formatTimestamp(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const minutes = Math.floor(safe / 60);
  const remainder = safe - minutes * 60;
  return `${minutes}:${remainder.toFixed(1).padStart(4, "0")}`;
}

/** Indexes of captions whose text contains the query (case-insensitive). */
export function searchCaptionIndexes(captions: StudioManifestCaption[], query: string): number[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return captions.flatMap((caption, index) =>
    caption.text.toLowerCase().includes(needle) ? [index] : []);
}

/** Active caption index at a playhead position, or -1 when none is active. */
export function activeCaptionIndex(captions: StudioManifestCaption[], time: number): number {
  return captions.findIndex((caption) => time >= caption.start && time < caption.end);
}

/** Caption words shown together around the active word (mirrors the renderer grouping). */
export function captionGroupAround(captions: StudioManifestCaption[], activeIndex: number, maxWords = 4): StudioManifestCaption[] {
  if (activeIndex < 0 || activeIndex >= captions.length) return [];
  const groups: StudioManifestCaption[][] = [];
  for (const caption of captions) {
    const current = groups[groups.length - 1];
    const previous = current?.[current.length - 1];
    const gap = previous ? caption.start - previous.end : 0;
    const punctuationBreak = previous && /[.!?]$/.test(previous.text.trim());
    if (!current || current.length >= maxWords || gap > 0.48 || punctuationBreak) groups.push([caption]);
    else current.push(caption);
  }
  return groups.find((group) => group.includes(captions[activeIndex])) || [captions[activeIndex]];
}
