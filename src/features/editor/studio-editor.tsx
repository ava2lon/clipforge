"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Download, Loader2, Pause, Play, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";

type StudioManifestCaption = { start: number; end: number; text: string };
type StudioManifestClip = {
  name: string;
  start: number;
  end: number;
  duration: number;
  score: number;
  virality_score: number;
  transcript: string;
  captions: StudioManifestCaption[];
  score_factors?: Record<string, number>;
  score_reasons?: string[];
};
type StudioManifest = {
  job_id: string;
  source_duration_seconds: number;
  clips: StudioManifestClip[];
  analysis?: Record<string, unknown>;
};

export function StudioEditor({ jobId }: { jobId: string }) {
  const [manifest, setManifest] = useState<StudioManifest | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [playing, setPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/studio/jobs/${encodeURIComponent(jobId)}/manifest`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not load the clip manifest.");
        return payload as StudioManifest;
      })
      .then((payload) => {
        if (!active) return;
        if (!Array.isArray(payload.clips) || payload.clips.length === 0) {
          throw new Error("This job has no editable clips in its manifest.");
        }
        setManifest(payload);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Manifest loading failed.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [jobId]);

  const clip = manifest?.clips[selectedIndex] as StudioManifestClip | undefined;
  const clipUrl = clip
    ? `/api/studio/jobs/${encodeURIComponent(jobId)}/clips/${encodeURIComponent(clip.name)}`
    : "";

  const seek = useCallback((time: number) => {
    const bounded = Math.max(0, Math.min(duration || clip?.duration || 0, time));
    if (videoRef.current) videoRef.current.currentTime = bounded;
    setCurrentTime(bounded);
  }, [clip?.duration, duration]);

  const selectClip = (index: number) => {
    setSelectedIndex(index);
    setCurrentTime(0);
    setDuration(0);
    setTrimStart(0);
    setTrimEnd(0);
    setPlaying(false);
  };

  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    const time = video.currentTime;
    if (trimEnd > trimStart && time >= trimEnd) {
      video.pause();
      video.currentTime = trimStart;
      setCurrentTime(trimStart);
      setPlaying(false);
      return;
    }
    setCurrentTime(time);
  };

  const setBoundary = (which: "in" | "out", value: number) => {
    const max = duration || clip?.duration || 0;
    const next = Math.max(0, Math.min(max, Number.isFinite(value) ? value : 0));
    if (which === "in") {
      const bounded = Math.min(next, Math.max(0, trimEnd - 0.25));
      setTrimStart(bounded);
      if (currentTime < bounded) seek(bounded);
    } else {
      const bounded = Math.max(Math.min(max, trimStart + 0.25), next);
      setTrimEnd(bounded);
      if (videoRef.current && videoRef.current.currentTime > bounded) seek(bounded);
    }
  };

  const togglePlayback = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) {
      video.pause();
      setPlaying(false);
      return;
    }
    if (video.currentTime < trimStart || video.currentTime >= trimEnd) {
      video.currentTime = trimStart;
    }
    try {
      await video.play();
      setPlaying(true);
    } catch {
      setError("Browser playback was blocked. Use the video play control to start playback.");
    }
  };

  if (loading) {
    return <div className="flex min-h-[50vh] items-center justify-center gap-3 text-sm text-neutral-400"><Loader2 className="h-5 w-5 animate-spin" />Loading Studio manifest…</div>;
  }
  if (error || !manifest || !clip) {
    return <div className="mx-auto max-w-2xl rounded-xl border border-red-500/30 bg-red-500/5 p-6 text-sm text-red-300"><AlertCircle className="mb-2 h-5 w-5" />{error || "No clips are available for this job."}<div className="mt-4"><Link href="/dashboard" className="text-neutral-200 underline">Return to dashboard</Link></div></div>;
  }

  return (
    <main className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard" className="mb-2 inline-flex items-center gap-2 text-xs text-neutral-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" />Dashboard</Link>
          <h1 className="text-2xl font-bold tracking-tight text-white">Studio editor</h1>
          <p className="text-xs text-neutral-500">Job {jobId} · {manifest.clips.length} generated clips</p>
        </div>
        <a href={`${clipUrl}?download=1`} className="inline-flex items-center gap-2 rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-400"><Download className="h-4 w-4" />Download selected clip</a>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-neutral-800 bg-black">
            <div className="flex min-h-[320px] items-center justify-center p-3">
              <video
                key={clip.name}
                ref={videoRef}
                src={clipUrl}
                controls
                playsInline
                preload="metadata"
                className="max-h-[72vh] max-w-full rounded-md"
                onLoadedMetadata={(event) => {
                  const length = event.currentTarget.duration;
                  setDuration(length);
                  setTrimEnd(length);
                }}
                onTimeUpdate={onTimeUpdate}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-800 bg-neutral-950 p-3">
              <div className="text-xs text-neutral-400">Preview {currentTime.toFixed(2)}s / {(duration || clip.duration).toFixed(2)}s</div>
              <Button size="sm" variant="outline" onClick={togglePlayback}>{playing ? <Pause className="mr-2 h-4 w-4" /> : <Play className="mr-2 h-4 w-4" />}{playing ? "Pause" : "Play selection"}</Button>
            </div>
          </div>

          <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><Scissors className="h-4 w-4 text-emerald-400" />Trim preview</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2 text-xs text-neutral-400">In point · {trimStart.toFixed(2)}s
                <input className="w-full accent-emerald-500" type="range" min={0} max={duration || clip.duration} step={0.05} value={Math.min(trimStart, duration || clip.duration)} onChange={(event) => setBoundary("in", Number(event.target.value))} />
              </label>
              <label className="space-y-2 text-xs text-neutral-400">Out point · {trimEnd.toFixed(2)}s
                <input className="w-full accent-emerald-500" type="range" min={0} max={duration || clip.duration} step={0.05} value={Math.min(trimEnd, duration || clip.duration)} onChange={(event) => setBoundary("out", Number(event.target.value))} />
              </label>
            </div>
            <p className="mt-3 text-[11px] text-amber-300">Trim points currently control playback preview only. The export action downloads the generated clip unchanged; edited rendering is the next editor-engine integration.</p>
          </section>

          <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
            <h2 className="mb-3 text-sm font-semibold text-white">Transcript timeline</h2>
            {clip.captions?.length ? (
              <div className="flex flex-wrap gap-2">
                {clip.captions.map((caption, index) => (
                  <button key={`${caption.start}-${index}`} type="button" onClick={() => seek(caption.start)} className={`rounded-md border px-2 py-1 text-xs transition-colors ${currentTime >= caption.start && currentTime <= caption.end ? "border-emerald-500 bg-emerald-500/15 text-emerald-300" : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-neutral-600"}`} title={`Seek to ${caption.start.toFixed(2)} seconds`}>
                    <span className="mr-1 font-mono text-[10px] text-neutral-500">{caption.start.toFixed(1)}s</span>{caption.text}
                  </button>
                ))}
              </div>
            ) : <p className="text-xs text-neutral-500">{clip.transcript || "No word-level transcript was included in this clip manifest."}</p>}
          </section>
        </section>

        <aside className="space-y-3">
          <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-3">
            <h2 className="mb-3 text-sm font-semibold text-white">Generated clips</h2>
            <div className="space-y-2">
              {manifest.clips.map((item, index) => (
                <button key={item.name} type="button" onClick={() => selectClip(index)} className={`w-full rounded-lg border p-3 text-left transition-colors ${index === selectedIndex ? "border-emerald-500/60 bg-emerald-500/10" : "border-neutral-800 bg-neutral-900/50 hover:border-neutral-600"}`}>
                  <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium text-neutral-100">{item.name}</span><span className="font-mono text-xs text-emerald-300">{Math.round(item.virality_score ?? item.score ?? 0)}/100</span></div>
                  <p className="mt-1 line-clamp-2 text-xs text-neutral-400">{item.transcript || "Transcript unavailable"}</p>
                  <p className="mt-2 text-[10px] text-neutral-500">{Number(item.duration || 0).toFixed(1)} seconds</p>
                </button>
              ))}
            </div>
          </section>
          <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-3">
            <h2 className="mb-2 text-sm font-semibold text-white">Why this clip ranked</h2>
            {clip.score_factors ? <div className="space-y-2">{Object.entries(clip.score_factors).map(([name, score]) => <div key={name} className="flex items-center justify-between gap-3 text-xs"><span className="text-neutral-400">{name.replaceAll("_", " ")}</span><span className="font-mono text-neutral-200">{Number(score).toFixed(1)}</span></div>)}</div> : <p className="text-xs text-neutral-500">Scoring details are not available.</p>}
            {clip.score_reasons?.length ? <p className="mt-3 border-t border-neutral-800 pt-3 text-xs text-neutral-400">{clip.score_reasons.join(" · ")}</p> : null}
          </section>
        </aside>
      </div>
    </main>
  );
}
