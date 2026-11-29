"use client";

import Link from "next/link";

import { useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { AlertTriangle, CheckCircle2, Download, Loader2, UploadCloud, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";

type JobState = "idle" | "uploading" | "queued" | "processing" | "completed" | "failed";

interface JobStatus {
  status: JobState;
  progress: number;
  stage: string;
  downloadUrl?: string | null;
  error?: string;
}

const MAX_FILE_SIZE = 50_000_000;
const MAX_BROLL_FILES = 3;
const MAX_BROLL_TOTAL_SIZE = 100_000_000;
const ALLOWED_TYPES = new Set(["video/mp4", "video/quicktime", "video/x-matroska", "video/webm"]);

export function UploadWorkflow() {
  const [projectId, setProjectId] = useState("");
  const [projects, setProjects] = useState<Array<{ id: string; title: string }>>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [projectLoadError, setProjectLoadError] = useState<string | null>(null);
  const [newProjectTitle, setNewProjectTitle] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [brollFiles, setBrollFiles] = useState<File[]>([]);
  const [brollKeywords, setBrollKeywords] = useState("");
  const [sourceMode, setSourceMode] = useState<"upload" | "url">("upload");
  const [sourceUrl, setSourceUrl] = useState("");
  const [clipPrompt, setClipPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "1:1" | "16:9">("9:16");
  const [captionStyle, setCaptionStyle] = useState<"karaoke" | "bold" | "minimal">("karaoke");
  const [captionPosition, setCaptionPosition] = useState<"top" | "center" | "bottom">("bottom");
  const [audioCleanup, setAudioCleanup] = useState(true);
  const [transition, setTransition] = useState<"none" | "fade">("fade");
  const [transitionDuration, setTransitionDuration] = useState("0.5");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [job, setJob] = useState<JobStatus>({ status: "idle", progress: 0, stage: "Ready for video" });
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ), []);

  useEffect(() => {
    let cancelled = false;
    const loadProjects = async () => {
      setLoadingProjects(true);
      setProjectLoadError(null);
      const { data, error } = await supabase
        .from("projects")
        .select("id, title")
        .order("created_at", { ascending: false });
      if (cancelled) return;
      if (error) {
        setProjectLoadError("Could not load your projects. Refresh the page and try again.");
      } else {
        const available = data || [];
        setProjects(available);
        if (available.length > 0) setProjectId((current) => current || available[0].id);
      }
      setLoadingProjects(false);
    };
    void loadProjects();
    return () => { cancelled = true; };
  }, [supabase]);

  const createProject = async () => {
    const title = newProjectTitle.trim();
    if (!title) {
      setProjectLoadError("Enter a project name.");
      return;
    }
    if (title.length > 100) {
      setProjectLoadError("Project names must be 100 characters or fewer.");
      return;
    }

    setCreatingProject(true);
    setProjectLoadError(null);
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error("Your session has expired. Sign in again.");

      const { data, error: insertError } = await supabase
        .from("projects")
        .insert({ user_id: user.id, title })
        .select("id, title")
        .single();
      if (insertError) throw insertError;

      setProjects((current) => [data, ...current]);
      setProjectId(data.id);
      setNewProjectTitle("");
    } catch (createError) {
      setProjectLoadError(createError instanceof Error ? createError.message : "Could not create your project.");
    } finally {
      setCreatingProject(false);
    }
  };

  useEffect(() => {
    if (!jobId || job.status === "completed" || job.status === "failed") return;

    let cancelled = false;
    const poll = async () => {
      try {
        const response = await fetch(`/api/studio/jobs/${encodeURIComponent(jobId)}`, { cache: "no-store" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not refresh job status.");
        if (!cancelled) {
          setJob({
            status: payload.status,
            progress: Number(payload.progress || 0),
            stage: payload.stage || "Processing in Ava2lon Studio",
            downloadUrl: payload.downloadUrl || null,
          });
        }
      } catch (pollError) {
        if (!cancelled) setError(pollError instanceof Error ? pollError.message : "Status polling failed.");
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [jobId, job.status]);


  const uploadBrollAssets = async (): Promise<Array<{ storagePath: string; keywords: string[] }>> => {
    if (brollFiles.length === 0) return [];
    if (brollFiles.length > MAX_BROLL_FILES || brollFiles.some((item) => !ALLOWED_TYPES.has(item.type) || item.size <= 0 || item.size > MAX_FILE_SIZE) || brollFiles.reduce((total, item) => total + item.size, 0) > MAX_BROLL_TOTAL_SIZE) {
      throw new Error("Choose up to 3 valid B-roll videos, each no larger than 50MB and 100MB combined.");
    }
    const keywords = brollKeywords.split(",").map((value) => value.trim()).filter(Boolean);
    if (keywords.length === 0 || keywords.length > 8 || keywords.some((value) => value.length > 40)) {
      throw new Error("Add 1–8 B-roll keywords (each 40 characters or fewer) before uploading B-roll.");
    }
    const assets: Array<{ storagePath: string; keywords: string[] }> = [];
    for (const brollFile of brollFiles) {
      const initResponse = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: brollFile.name,
          fileSize: brollFile.size,
          mimeType: brollFile.type,
          projectId: projectId.trim(),
          assetType: "broll",
        }),
      });
      const initPayload = await initResponse.json();
      if (!initResponse.ok) throw new Error(initPayload.error || "Could not initialize B-roll upload.");
      const { error: uploadError } = await supabase.storage
        .from(initPayload.bucket)
        .uploadToSignedUrl(initPayload.storagePath, initPayload.uploadToken, brollFile, {
          contentType: brollFile.type,
          upsert: false,
        });
      if (uploadError) throw uploadError;
      assets.push({ storagePath: initPayload.storagePath, keywords });
    }
    return assets;
  };

  const startClipping = async () => {
    setError(null);
    if (!projectId.trim()) {
      setError("Enter the project ID that should own this video.");
      return;
    }
    if (sourceMode === "url") {
      if (!sourceUrl.trim()) {
        setError("Paste a source video URL first.");
        return;
      }
      try {
        const parsed = new URL(sourceUrl.trim());
        if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) {
          setError("Use an HTTPS URL without embedded credentials or a fragment.");
          return;
        }
      } catch {
        setError("Enter a valid HTTPS video URL.");
        return;
      }

      setBusy(true);
      setJobId(null);
      setJob({ status: "queued", progress: 0, stage: "Validating source URL" });
      try {
        const uploadedBrollAssets = await uploadBrollAssets();
        const response = await fetch("/api/studio/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: projectId.trim(), mediaUrl: sourceUrl.trim(), clipPrompt: clipPrompt.trim() || undefined, aspectRatio, captionStyle, captionPosition, audioCleanup, transition, transitionDuration: Number(transitionDuration), brollAssets: uploadedBrollAssets }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not submit source URL.");
        setJobId(payload.jobId);
        setJob({ status: "processing", progress: 5, stage: "Queued in Ava2lon Studio" });
      } catch (submitError) {
        const message = submitError instanceof Error ? submitError.message : "URL ingestion failed.";
        setError(message);
        setJob({ status: "failed", progress: 100, stage: "Source ingestion failed", error: message });
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!file) {
      setError("Choose a video file first.");
      return;
    }
    if (!ALLOWED_TYPES.has(file.type)) {
      setError("Choose an MP4, MOV, MKV, or WebM video.");
      return;
    }
    if (brollFiles.length > MAX_BROLL_FILES || brollFiles.some((item) => !ALLOWED_TYPES.has(item.type) || item.size <= 0 || item.size > MAX_FILE_SIZE) || brollFiles.reduce((total, item) => total + item.size, 0) > MAX_BROLL_TOTAL_SIZE) {
      setError("Choose up to 3 valid B-roll videos, each no larger than 50MB and 100MB combined.");
      return;
    }
    if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
      setError("Video must be larger than 0 bytes and no larger than 50MB on the current storage configuration.");
      return;
    }

    setBusy(true);
    setUploadProgress(0);
    setJob({ status: "uploading", progress: 0, stage: "Preparing secure upload" });
    setJobId(null);

    try {
      const initResponse = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type,
          projectId: projectId.trim(),
        }),
      });
      const initPayload = await initResponse.json();
      if (!initResponse.ok) throw new Error(initPayload.error || "Could not initialize upload.");

      setJob({ status: "uploading", progress: 5, stage: "Uploading directly to private Supabase Storage" });
      const { error: uploadError } = await supabase.storage
        .from(initPayload.bucket)
        .uploadToSignedUrl(initPayload.storagePath, initPayload.uploadToken, file, {
          contentType: file.type,
          upsert: false,
        });
      if (uploadError) throw uploadError;
      setUploadProgress(100);

      const completeResponse = await fetch("/api/upload/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: projectId.trim(), storagePath: initPayload.storagePath }),
      });
      const completePayload = await completeResponse.json();
      if (!completeResponse.ok) throw new Error(completePayload.error || "Could not finalize video upload.");

      setJob({ status: "queued", progress: 0, stage: "Submitting to Ava2lon Studio" });
      const uploadedBrollAssets = await uploadBrollAssets();
      const submitResponse = await fetch("/api/studio/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: projectId.trim(), clipPrompt: clipPrompt.trim() || undefined, aspectRatio, captionStyle, captionPosition, audioCleanup, transition, transitionDuration: Number(transitionDuration), brollAssets: uploadedBrollAssets }),
      });
      const submitPayload = await submitResponse.json();
      if (!submitResponse.ok) throw new Error(submitPayload.error || "Could not submit clipping job.");

      setJobId(submitPayload.jobId);
      setJob({ status: "processing", progress: 5, stage: "Queued in Ava2lon Studio" });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Video processing failed.";
      setError(message);
      setJob({ status: "failed", progress: 100, stage: "Pipeline failed", error: message });
    } finally {
      setBusy(false);
    }
  };

  const downloadUrl = job.downloadUrl;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <Card className="border-neutral-800 bg-neutral-950 text-neutral-100 shadow-2xl">
        <CardHeader className="space-y-2 border-b border-neutral-900">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
            <UploadCloud className="h-4 w-4" />
            <span>AI Auto-Clipper</span>
          </div>
          <CardTitle className="text-xl font-bold">Turn a long video into short clips</CardTitle>
          <CardDescription className="text-neutral-400">
            Upload a video or paste a public video URL from a supported social platform. No account connection is required; platform access restrictions may still prevent retrieval.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5 p-6">
          <div className="space-y-2">
            <Label htmlFor="clipforge-project-id">Destination project</Label>
            <select
              id="clipforge-project-id"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              disabled={busy || loadingProjects || projects.length === 0}
              className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60"
            >
              <option value="">{loadingProjects ? "Loading projects..." : "Select a project"}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.title}</option>
              ))}
            </select>
            {projectLoadError && <p role="alert" className="text-xs text-red-300">{projectLoadError}</p>}
            {!loadingProjects && projects.length === 0 && (
              <div className="space-y-2 rounded-md border border-neutral-800 bg-neutral-900/30 p-3">
                <p className="text-xs text-neutral-400">Create a project to organize this video and its generated clips.</p>
                <Label htmlFor="clipforge-new-project-title">New project name</Label>
                <Input
                  id="clipforge-new-project-title"
                  value={newProjectTitle}
                  maxLength={100}
                  placeholder="e.g. Product launch campaign"
                  disabled={creatingProject}
                  onChange={(event) => setNewProjectTitle(event.target.value)}
                />
                <Button type="button" onClick={createProject} disabled={creatingProject || !newProjectTitle.trim()} className="w-full">
                  {creatingProject ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {creatingProject ? "Creating project..." : "Create project"}
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <Label>Source type</Label>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant={sourceMode === "upload" ? "default" : "outline"} disabled={busy} onClick={() => setSourceMode("upload")}>
                Upload file
              </Button>
              <Button type="button" variant={sourceMode === "url" ? "default" : "outline"} disabled={busy} onClick={() => setSourceMode("url")}>
                Video URL
              </Button>
            </div>
            {sourceMode === "upload" ? (
              <div className="space-y-2">
                <Label htmlFor="clipforge-video">Source video (max 50MB)</Label>
                <Input
                  id="clipforge-video"
                  type="file"
                  accept="video/mp4,video/quicktime,video/x-matroska,video/webm"
                  disabled={busy}
                  onChange={(event) => setFile(event.target.files?.[0] || null)}
                />
                {file && (
                  <div className="flex items-center gap-2 text-xs text-neutral-400">
                    <Video className="h-4 w-4" />
                    <span className="truncate">{file.name}</span>
                    <span className="shrink-0">({(file.size / (1024 * 1024)).toFixed(1)} MB)</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="clipforge-source-url">Video URL</Label>
                <Input
                  id="clipforge-source-url"
                  type="url"
                  inputMode="url"
                  placeholder="https://cdn.example.com/video.mp4"
                  value={sourceUrl}
                  disabled={busy}
                  onChange={(event) => setSourceUrl(event.target.value)}
                />
                <p className="text-xs text-neutral-500">
                  Public HTTPS MP4 links and supported YouTube, TikTok, Facebook and Instagram URLs are accepted without connecting an account. Retrieval depends on the platform allowing public access; private, login-gated or bot-challenged videos cannot be imported.
                </p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="clipforge-discovery-prompt">What moments should ClipForge find? (optional)</Label>
            <Input
              id="clipforge-discovery-prompt"
              type="text"
              maxLength={500}
              placeholder="e.g. funny moments about dogs, key lessons, product insights"
              value={clipPrompt}
              disabled={busy}
              onChange={(event) => setClipPrompt(event.target.value)}
            />
            <p className="text-xs text-neutral-500">
              Focus discovery on transcript topics. Leave blank for automatic highlight selection.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="clipforge-aspect-ratio">Output format</Label>
            <select
              id="clipforge-aspect-ratio"
              value={aspectRatio}
              onChange={(event) => setAspectRatio(event.target.value as "9:16" | "1:1" | "16:9")}
              disabled={busy}
              className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60"
            >
              <option value="9:16">9:16 · Vertical (Shorts / Reels / TikTok)</option>
              <option value="1:1">1:1 · Square</option>
              <option value="16:9">16:9 · Landscape</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="clipforge-caption-style">Caption style</Label>
              <select
                id="clipforge-caption-style"
                value={captionStyle}
                onChange={(event) => setCaptionStyle(event.target.value as "karaoke" | "bold" | "minimal")}
                disabled={busy}
                className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60"
              >
                <option value="karaoke">Karaoke · Highlight active word</option>
                <option value="bold">Bold · High-contrast phrase</option>
                <option value="minimal">Minimal · Clean text</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="clipforge-caption-position">Caption position</Label>
              <select
                id="clipforge-caption-position"
                value={captionPosition}
                onChange={(event) => setCaptionPosition(event.target.value as "top" | "center" | "bottom")}
                disabled={busy}
                className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60"
              >
                <option value="top">Top</option>
                <option value="center">Center</option>
                <option value="bottom">Bottom</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="clipforge-transition">Clip transition</Label>
              <select id="clipforge-transition" value={transition} onChange={(event) => setTransition(event.target.value as "none" | "fade")} disabled={busy} className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60">
                <option value="none">None · Hard cut</option>
                <option value="fade">Fade · Black in/out</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="clipforge-transition-duration">Fade duration</Label>
              <select id="clipforge-transition-duration" value={transitionDuration} onChange={(event) => setTransitionDuration(event.target.value)} disabled={busy || transition === "none"} className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60">
                <option value="0.25">0.25 seconds</option>
                <option value="0.5">0.5 seconds</option>
                <option value="0.75">0.75 seconds</option>
                <option value="1">1 second</option>
                <option value="1.5">1.5 seconds</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 rounded-md border border-neutral-800 bg-neutral-900/30 p-3">
            <Label htmlFor="clipforge-broll">Optional B-roll videos (up to 3, 50MB each)</Label>
            <Input
              id="clipforge-broll"
              type="file"
              multiple
              accept="video/mp4,video/quicktime,video/x-matroska,video/webm"
              disabled={busy}
              onChange={(event) => setBrollFiles(Array.from(event.target.files || []))}
            />
            {brollFiles.length > 0 && (
              <p className="text-xs text-neutral-400">
                {brollFiles.length} asset(s) selected · {(brollFiles.reduce((total, item) => total + item.size, 0) / (1024 * 1024)).toFixed(1)} MB
              </p>
            )}
            <Label htmlFor="clipforge-broll-keywords">B-roll matching keywords</Label>
            <Input
              id="clipforge-broll-keywords"
              type="text"
              maxLength={320}
              placeholder="e.g. office, laptop, teamwork"
              value={brollKeywords}
              disabled={busy || brollFiles.length === 0}
              onChange={(event) => setBrollKeywords(event.target.value)}
            />
            <p className="text-xs text-neutral-500">
              Comma-separated topics are matched against the transcript. Assets without a matching spoken keyword are not inserted.
            </p>
          </div>

          <label className="flex items-start gap-3 rounded-md border border-neutral-800 bg-neutral-900/40 p-3">
            <input
              type="checkbox"
              checked={audioCleanup}
              onChange={(event) => setAudioCleanup(event.target.checked)}
              disabled={busy}
              className="mt-1 h-4 w-4 accent-emerald-500"
            />
            <span className="space-y-1">
              <span className="block text-sm font-medium text-neutral-100">Clean up audio</span>
              <span className="block text-xs text-neutral-500">Reduce background noise, filter rumble and normalize loudness. Enabled by default.</span>
            </span>
          </label>

          <Button onClick={startClipping} disabled={busy || !projectId.trim() || (sourceMode === "upload" ? !file : !sourceUrl.trim())} className="w-full">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UploadCloud className="mr-2 h-4 w-4" />}
            {busy ? "Submitting video..." : sourceMode === "upload" ? "Upload and generate clips" : "Import URL and generate clips"}
          </Button>

          {(job.status !== "idle" || uploadProgress > 0) && (
            <div className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">{job.stage}</span>
                {job.status === "completed" ? <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                  : job.status === "failed" ? <AlertTriangle className="h-5 w-5 text-red-400" />
                  : <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />}
              </div>
              <Progress value={job.status === "uploading" ? uploadProgress : job.progress} />
              <p className="text-xs capitalize text-neutral-500">{job.status} · {job.status === "uploading" ? uploadProgress : job.progress}%</p>
              {downloadUrl && (
                <a href={downloadUrl} className="inline-flex items-center rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-black hover:bg-emerald-400">
                  <Download className="mr-2 h-4 w-4" />
                  Download generated clips
                </a>
              )}
              {job.status === "completed" && jobId && (
                <Link href={`/dashboard/studio/${jobId}/editor`} className="ml-2 inline-flex items-center rounded-md border border-neutral-700 px-4 py-2 text-sm font-semibold text-neutral-100 hover:border-emerald-500 hover:text-emerald-300">
                  Open Studio editor
                </Link>
              )}
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
              {error}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
