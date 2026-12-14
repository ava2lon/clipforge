"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import { AlertCircle, Download, Edit3, Loader2, Search, VideoOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type ManifestClip = {
  name: string;
  start: number;
  end: number;
  duration: number;
  score: number;
  virality_score: number;
  transcript: string;
  score_factors?: Record<string, number>;
  score_reasons?: string[];
  score_factor_details?: Record<string, { normalized: number; weight: number; contribution: number }>;
  score_explanation?: string;
  prompt_match?: number;
  prompt_terms_matched?: string[];
  prompt_intents?: string[];
  prompt_explanation?: string[];
};

type ClipCardData = ManifestClip & {
  id: string;
  jobId: string;
  projectId: string;
  projectTitle: string;
  createdAt: string;
};

type CompletedJob = {
  id: string;
  project_id: string;
  created_at: string;
  projects: { title: string } | { title: string }[] | null;
};

type SortMode = "score" | "newest" | "duration";

const FACTOR_LABELS: Record<string, string> = {
  speech_density: "Speech density",
  hook_strength: "Hook strength",
  emotional_intensity: "Emotional intensity",
  information_value: "Information value",
  context_completeness: "Context",
  standalone_context: "Standalone context",
  ending_strength: "Ending",
  scene_alignment: "Scene alignment",
  audio_activity: "Audio activity",
  duration_suitability: "Duration fit",
  prompt_relevance: "Prompt relevance",
};

function stringList(value: unknown, limit = 12): string[] | undefined {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string").map((entry) => entry.slice(0, 200)).slice(0, limit)
    : undefined;
}

function factorDetails(value: unknown): ManifestClip["score_factor_details"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const entries = Object.entries(value as Record<string, unknown>).flatMap(([name, detail]): [string, { normalized: number; weight: number; contribution: number }][] => {
    if (!detail || typeof detail !== "object") return [];
    const record = detail as Record<string, unknown>;
    return typeof record.normalized === "number" && Number.isFinite(record.normalized)
      && typeof record.weight === "number" && Number.isFinite(record.weight)
      && typeof record.contribution === "number" && Number.isFinite(record.contribution)
      ? [[name, { normalized: record.normalized, weight: record.weight, contribution: record.contribution }]]
      : [];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function projectTitleOf(job: CompletedJob): string {
  const relation = Array.isArray(job.projects) ? job.projects[0] : job.projects;
  return relation?.title || "Untitled project";
}

function isManifestClip(value: unknown): value is ManifestClip {
  if (!value || typeof value !== "object") return false;
  const clip = value as Record<string, unknown>;
  return typeof clip.name === "string"
    && /^clip-\d{2}\.mp4$/.test(clip.name)
    && Number.isFinite(clip.start)
    && Number.isFinite(clip.end)
    && Number.isFinite(clip.duration)
    && Number.isFinite(clip.score)
    && Number.isFinite(clip.virality_score)
    && typeof clip.transcript === "string";
}

export function ClipGrid() {
  const [clips, setClips] = useState<ClipCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [manifestWarnings, setManifestWarnings] = useState(0);
  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState("all");
  const [sortMode, setSortMode] = useState<SortMode>("score");

  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ), []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function fetchClips() {
      setLoading(true);
      setError(null);
      setManifestWarnings(0);

      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) throw new Error("Your session has expired. Sign in again.");

        // RLS scopes rows to projects the user owns or can access through a
        // workspace (Phase 10 policies are additive to the owner policies),
        // so shared projects appear here without an owner-only filter.
        const { data, error: jobsError } = await supabase
          .from("jobs")
          .select("id, project_id, created_at, projects!inner(title, user_id)")
          .eq("status", "completed")
          .order("created_at", { ascending: false })
          .limit(30);

        if (jobsError) throw jobsError;
        const jobs = (data || []) as unknown as CompletedJob[];
        const collected: ClipCardData[] = [];
        let warnings = 0;

        // Limit upstream manifest fan-out to three concurrent requests.
        for (let offset = 0; offset < jobs.length; offset += 3) {
          if (controller.signal.aborted) return;
          const batch = jobs.slice(offset, offset + 3);
          const results = await Promise.all(batch.map(async (job) => {
            try {
              const response = await fetch(
                `/api/studio/jobs/${encodeURIComponent(job.id)}/manifest`,
                { cache: "no-store", signal: controller.signal }
              );
              if (!response.ok) throw new Error(`Manifest request failed (HTTP ${response.status}).`);
              const manifest = await response.json() as { clips?: unknown[] };
              if (!Array.isArray(manifest.clips)) throw new Error("Manifest clip list is invalid.");

              return manifest.clips.filter(isManifestClip).map((clip) => ({
                ...clip,
                id: `${job.id}:${clip.name}`,
                jobId: job.id,
                projectId: job.project_id,
                projectTitle: projectTitleOf(job),
                createdAt: job.created_at,
                score_factors: clip.score_factors && typeof clip.score_factors === "object"
                  ? Object.fromEntries(Object.entries(clip.score_factors).filter(([, value]) => typeof value === "number" && Number.isFinite(value)))
                  : undefined,
                score_reasons: Array.isArray(clip.score_reasons)
                  ? clip.score_reasons.filter((reason): reason is string => typeof reason === "string").slice(0, 6)
                  : undefined,
                score_factor_details: factorDetails(clip.score_factor_details),
                score_explanation: typeof clip.score_explanation === "string" ? clip.score_explanation.slice(0, 500) : undefined,
                prompt_match: typeof clip.prompt_match === "number" && Number.isFinite(clip.prompt_match) ? clip.prompt_match : undefined,
                prompt_terms_matched: stringList(clip.prompt_terms_matched),
                prompt_intents: stringList(clip.prompt_intents),
                prompt_explanation: stringList(clip.prompt_explanation, 3),
              } satisfies ClipCardData));
            } catch (cause) {
              if (controller.signal.aborted) return [];
              warnings += 1;
              console.warn("Could not load a completed job manifest:", {
                jobId: job.id,
                error: cause instanceof Error ? cause.message : String(cause),
              });
              return [];
            }
          }));
          collected.push(...results.flat());
        }

        if (active && !controller.signal.aborted) {
          setClips(collected);
          setManifestWarnings(warnings);
        }
      } catch (cause) {
        if (active && !controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Could not load your generated clips.");
        }
      } finally {
        if (active && !controller.signal.aborted) setLoading(false);
      }
    }

    void fetchClips();
    return () => {
      active = false;
      controller.abort();
    };
  }, [supabase]);

  const projectOptions = useMemo(() => {
    const unique = new Map<string, string>();
    for (const clip of clips) unique.set(clip.projectId, clip.projectTitle);
    return [...unique.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [clips]);

  const visibleClips = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = clips.filter((clip) => {
      if (projectFilter !== "all" && clip.projectId !== projectFilter) return false;
      if (!term) return true;
      return clip.name.toLowerCase().includes(term)
        || clip.projectTitle.toLowerCase().includes(term)
        || clip.transcript.toLowerCase().includes(term)
        || (clip.score_reasons || []).some((reason) => reason.toLowerCase().includes(term));
    });

    return filtered.sort((a, b) => {
      if (sortMode === "newest") return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (sortMode === "duration") return b.duration - a.duration;
      return finiteNumber(b.virality_score, b.score) - finiteNumber(a.virality_score, a.score);
    });
  }, [clips, projectFilter, search, sortMode]);

  if (loading) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-neutral-400">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
        <p className="text-sm">Loading completed jobs and clip manifests…</p>
      </div>
    );
  }

  if (error) {
    return (
      <Card className="mx-auto mt-8 max-w-xl border-destructive/30 bg-destructive/5">
        <CardContent className="flex items-start gap-3 pt-6">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <div>
            <p className="font-medium text-destructive">{error}</p>
            <p className="mt-1 text-sm text-muted-foreground">Your projects and generated media have not been changed.</p>
            <Button className="mt-4" variant="outline" onClick={() => window.location.reload()}>Retry</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <main className="grid w-full gap-6">
      <div className="flex flex-col gap-3 rounded-xl border border-neutral-800 bg-neutral-950/30 p-4 md:flex-row md:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
          <input
            aria-label="Search clips"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search titles, projects, transcripts, or score reasons"
            className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-950 pl-9 pr-3 text-sm text-neutral-100 outline-none focus:border-emerald-500"
          />
        </div>
        <select
          aria-label="Filter by project"
          value={projectFilter}
          onChange={(event) => setProjectFilter(event.target.value)}
          className="h-10 rounded-md border border-neutral-800 bg-neutral-950 px-3 text-sm text-neutral-200"
        >
          <option value="all">All projects</option>
          {projectOptions.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select>
        <select
          aria-label="Sort clips"
          value={sortMode}
          onChange={(event) => setSortMode(event.target.value as SortMode)}
          className="h-10 rounded-md border border-neutral-800 bg-neutral-950 px-3 text-sm text-neutral-200"
        >
          <option value="score">Highest score</option>
          <option value="newest">Newest</option>
          <option value="duration">Longest</option>
        </select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-neutral-400">
          {visibleClips.length} clip{visibleClips.length === 1 ? "" : "s"} from {projectOptions.length} project{projectOptions.length === 1 ? "" : "s"}
        </p>
        {manifestWarnings > 0 && (
          <p role="status" className="text-xs text-amber-400">
            {manifestWarnings} completed job manifest{manifestWarnings === 1 ? "" : "s"} could not be loaded.
          </p>
        )}
      </div>

      {visibleClips.length === 0 && clips.length === 0 && manifestWarnings > 0 ? (
        <div role="alert" className="mx-auto mt-4 w-full max-w-xl rounded-xl border border-amber-500/30 bg-amber-500/5 p-8 text-center">
          <AlertCircle className="mx-auto mb-4 h-9 w-9 text-amber-400" />
          <p className="font-medium text-neutral-100">Some clip data could not be loaded.</p>
          <p className="mt-2 text-sm text-neutral-400">
            {manifestWarnings} completed job manifest{manifestWarnings === 1 ? "" : "s"} failed to load. This does not mean those jobs contain no clips.
          </p>
          <Button className="mt-5" variant="outline" onClick={() => window.location.reload()}>Retry loading clips</Button>
        </div>
      ) : visibleClips.length === 0 ? (
        <div className="mx-auto mt-4 w-full max-w-xl rounded-xl border border-dashed border-neutral-800 p-12 text-center">
          <VideoOff className="mx-auto mb-4 h-10 w-10 text-neutral-600" />
          <p className="font-medium text-neutral-200">{clips.length ? "No clips match these filters." : "No generated clips yet."}</p>
          <p className="mt-2 text-sm text-neutral-500">
            {clips.length ? "Clear the search or choose another project." : "Completed processing jobs will appear here when their clip manifests are available."}
          </p>
          {!clips.length && <Button asChild className="mt-5"><Link href="/dashboard/upload">Create clips</Link></Button>}
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {visibleClips.map((clip) => {
            const score = Math.round(Math.max(0, Math.min(100, finiteNumber(clip.virality_score, clip.score))));
            const previewUrl = `/api/studio/jobs/${encodeURIComponent(clip.jobId)}/clips/${encodeURIComponent(clip.name)}`;
            const downloadUrl = `${previewUrl}?download=1`;

            return (
              <Card key={clip.id} className="overflow-hidden border-neutral-800 bg-neutral-950/40">
                <div className="relative aspect-[9/16] max-h-[420px] bg-black">
                  <video
                    src={previewUrl}
                    controls
                    preload="metadata"
                    playsInline
                    className="h-full w-full object-contain"
                    aria-label={`Preview ${clip.name}`}
                  />
                  <Badge className="absolute right-3 top-3 border-neutral-700 bg-neutral-950/90 text-neutral-100">
                    {clip.duration.toFixed(1)}s
                  </Badge>
                </div>
                <CardHeader className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle className="truncate text-base">{clip.name.replace(".mp4", "").replace("-", " ")}</CardTitle>
                      <p className="mt-1 truncate text-xs text-neutral-500">{clip.projectTitle}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xl font-bold tabular-nums text-emerald-400">{score}</p>
                      <p className="text-[10px] uppercase tracking-wide text-neutral-500">AI score</p>
                    </div>
                  </div>
                  <p className="text-xs text-neutral-500">{formatTime(clip.start)}–{formatTime(clip.end)} · {new Date(clip.createdAt).toLocaleDateString()}</p>
                </CardHeader>
                <CardContent className="grid gap-3 p-4 pt-0">
                  {clip.transcript && (
                    <p className="line-clamp-3 text-sm leading-relaxed text-neutral-300">{clip.transcript}</p>
                  )}
                  {clip.score_factors && Object.keys(clip.score_factors).length > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      {Object.entries(clip.score_factors).map(([factor, value]) => (
                        <div key={factor} className="rounded-md border border-neutral-800 bg-neutral-900/60 p-2">
                          <p className="truncate text-[10px] text-neutral-500">{FACTOR_LABELS[factor] || factor.replaceAll("_", " ")}</p>
                          <p className="mt-0.5 text-sm font-semibold tabular-nums text-neutral-200">{clip.score_factor_details?.[factor] ? `${Math.round(Math.max(0, Math.min(1, clip.score_factor_details[factor].normalized)) * 100)}%` : Math.round(value)}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  {clip.score_explanation && (
                    <p className="line-clamp-2 text-[11px] leading-relaxed text-neutral-500" title={clip.score_explanation}>{clip.score_explanation}</p>
                  )}
                  {(clip.prompt_match !== undefined || (clip.prompt_explanation && clip.prompt_explanation.length > 0)) && (
                    <div className="rounded-md border border-emerald-900/60 bg-emerald-950/30 p-2">
                      {clip.prompt_match !== undefined && (
                        <p className="text-[11px] font-medium tabular-nums text-emerald-300">Prompt match {Math.round(Math.max(0, Math.min(1, clip.prompt_match)) * 100)}%</p>
                      )}
                      {clip.prompt_intents && clip.prompt_intents.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-neutral-400">Intent: {clip.prompt_intents.join(", ")}</p>
                      )}
                      {clip.prompt_explanation && clip.prompt_explanation.length > 0 && (
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-neutral-400">
                          {clip.prompt_explanation.map((line, index) => <li key={index}>{line}</li>)}
                        </ul>
                      )}
                    </div>
                  )}
                  {clip.score_reasons && clip.score_reasons.length > 0 && (
                    <ul className="list-disc space-y-1 pl-4 text-xs text-neutral-400">
                      {clip.score_reasons.slice(0, 3).map((reason, index) => <li key={index}>{reason}</li>)}
                    </ul>
                  )}
                  <div className="flex gap-2 border-t border-neutral-800 pt-3">
                    <Button asChild className="min-w-0 flex-1">
                      <Link href={`/dashboard/studio/${encodeURIComponent(clip.jobId)}/editor`}>
                        <Edit3 className="mr-2 h-4 w-4" /> Open job editor
                      </Link>
                    </Button>
                    <Button asChild variant="outline" size="icon" aria-label={`Download ${clip.name}`}>
                      <a href={downloadUrl} download>
                        <Download className="h-4 w-4" />
                      </a>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </main>
  );
}
