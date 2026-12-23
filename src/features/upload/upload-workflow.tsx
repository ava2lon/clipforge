"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { useEffect, useMemo, useRef, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { Loader2, UploadCloud, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { JobProcessingStatus } from "@/features/upload/job-processing-status";
import { SourceUploadStatus } from "@/features/upload/source-upload-status";
import { useProjects } from "@/features/projects/use-projects";
import { createStorageTimeoutFetch } from "@/lib/supabase/storage-timeout-fetch";
import { shouldRetryUploadFinalize } from "@/lib/upload-storage-path";
import { LOCALIZATION_LANGUAGES } from "@/lib/localization/policy";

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
const POLL_INTERVAL_MS = 5_000;
const POLL_MAX_INTERVAL_MS = 30_000;
const POLL_REQUEST_TIMEOUT_MS = 20_000;
const POLL_MAX_DURATION_MS = 105 * 60 * 1_000;
const LAST_JOB_SESSION_KEY = "clipforge:last-job-id";
const LAST_JOB_REQUEST_KEY = "clipforge:last-job-request";
const PENDING_SOURCE_UPLOAD_KEY = "clipforge:pending-source-upload";
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function submitJobSafely(clientJobId: string, requestBody: Record<string, unknown>) {
  const send = () => fetch("/api/studio/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...requestBody, clientJobId }),
  });

  let response: Response | null = null;
  try { response = await send(); } catch { /* The server may have committed despite a lost response. */ }

  if (!response || response.status >= 500) {
    try {
      const recovery = await fetch(`/api/studio/jobs/${encodeURIComponent(clientJobId)}`, { cache: "no-store" });
      if (recovery.ok) {
        const recovered = await recovery.json();
        return { ...recovered, jobId: clientJobId, trackingPending: true, idempotentReplay: true };
      }
      if (recovery.status !== 404) return { jobId: clientJobId, status: "processing", trackingPending: true };
    } catch { /* Retry with the same idempotency key. */ }
    try { response = await send(); } catch {
      return { jobId: clientJobId, status: "processing", trackingPending: true };
    }
    if (response.status >= 500) {
      return { jobId: clientJobId, status: "processing", trackingPending: true };
    }
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : `Could not submit clipping job (HTTP ${response.status}).`);
  return { ...payload, jobId: payload.jobId || clientJobId };
}

const FINALIZE_REQUEST_TIMEOUT_MS = 30_000;
const FINALIZE_RETRY_DELAY_MS = 500;

async function finalizeSourceUpload(projectId: string, storagePath: string) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), FINALIZE_REQUEST_TIMEOUT_MS);
    let response: Response;

    try {
      response = await fetch("/api/upload/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, storagePath }),
        signal: controller.signal,
      });
    } catch {
      window.clearTimeout(timeout);
      if (attempt === 0) {
        await new Promise((resolve) => window.setTimeout(resolve, FINALIZE_RETRY_DELAY_MS));
        continue;
      }
      throw new Error("The source is uploaded, but project attachment is still pending. Reload this page to retry safely.");
    } finally {
      window.clearTimeout(timeout);
    }

    const payload = await response.json().catch(() => ({}));
    const code = typeof payload.code === "string" ? payload.code : undefined;
    if (response.ok) return payload;

    if (attempt === 0 && shouldRetryUploadFinalize(response.status, code)) {
      await new Promise((resolve) => window.setTimeout(resolve, FINALIZE_RETRY_DELAY_MS));
      continue;
    }

    throw new Error(typeof payload.error === "string"
      ? payload.error
      : "The source is uploaded, but could not be attached to the project.");
  }

  throw new Error("The source is uploaded, but project attachment is still pending. Reload this page to retry safely.");
}

export function UploadWorkflow() {
  const searchParams = useSearchParams();
  const {
    projects,
    loading: loadingProjects,
    creating: creatingProject,
    error: projectLoadError,
    selectedProjectId: projectId,
    setSelectedProjectId: setProjectId,
    createProject,
  } = useProjects();
  const [newProjectName, setNewProjectName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [brollFiles, setBrollFiles] = useState<File[]>([]);
  const [brollKeywords, setBrollKeywords] = useState("");
  const [brollLicense, setBrollLicense] = useState("");
  const [sourceMode, setSourceMode] = useState<"upload" | "url">("upload");
  const [sourceUrl, setSourceUrl] = useState("");
  const [clipPrompt, setClipPrompt] = useState("");
  const [targetDurationSeconds, setTargetDurationSeconds] = useState("");
  const [maxClips, setMaxClips] = useState("");
  const [audience, setAudience] = useState("");
  const [tone, setTone] = useState("");
  const [transcriptionLanguage, setTranscriptionLanguage] = useState("");
  const [targetLanguages, setTargetLanguages] = useState<string[]>([]);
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
  const [pollWarning, setPollWarning] = useState<string | null>(null);
  const [pollingPaused, setPollingPaused] = useState(false);
  const [pollGeneration, setPollGeneration] = useState(0);
  const [busy, setBusy] = useState(false);

  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: createStorageTimeoutFetch() } },
  ), []);

  const uploadSignedStorageObject = async (
    bucket: string,
    storagePath: string,
    uploadToken: string,
    uploadFile: File,
  ) => {
    const { error: uploadError } = await supabase.storage
      .from(bucket)
      .uploadToSignedUrl(storagePath, uploadToken, uploadFile, {
        contentType: uploadFile.type,
        upsert: false,
      });

    if (!uploadError) return;

    // The upload request may time out after Storage has committed the object.
    // Probe the exact private path before reporting failure; never replay the
    // same signed upload request blindly.
    const { data: verified, error: verificationError } = await supabase.storage
      .from(bucket)
      .createSignedUrl(storagePath, 60);

    if (!verificationError && verified?.signedUrl) return;
    throw new Error("Storage could not confirm the upload. Start a new upload; the previous attempt was not replayed.");
  };

  const pendingUploadRecoveryStarted = useRef(false);

  useEffect(() => {
    if (loadingProjects || pendingUploadRecoveryStarted.current) return;
    const raw = window.sessionStorage.getItem(PENDING_SOURCE_UPLOAD_KEY);
    if (!raw) return;

    let pendingValue: unknown;
    try {
      pendingValue = JSON.parse(raw);
    } catch {
      window.sessionStorage.removeItem(PENDING_SOURCE_UPLOAD_KEY);
      setError("A previous upload recovery record was invalid and has been cleared.");
      return;
    }

    if (!pendingValue || typeof pendingValue !== "object") {
      window.sessionStorage.removeItem(PENDING_SOURCE_UPLOAD_KEY);
      setError("A previous upload recovery record was invalid and has been cleared.");
      return;
    }
    const pending = pendingValue as { projectId?: unknown; storagePath?: unknown };
    const pendingProjectId = typeof pending.projectId === "string" ? pending.projectId.trim() : "";
    const pendingStoragePath = typeof pending.storagePath === "string" ? pending.storagePath.trim() : "";
    if (!pendingProjectId || !pendingStoragePath) {
      window.sessionStorage.removeItem(PENDING_SOURCE_UPLOAD_KEY);
      setError("A previous upload recovery record was invalid and has been cleared.");
      return;
    }
    if (!projects.some((item) => item.id === pendingProjectId)) {
      window.sessionStorage.removeItem(PENDING_SOURCE_UPLOAD_KEY);
      setError("The project associated with a previous source upload is no longer available. The pending recovery record was cleared.");
      return;
    }

    pendingUploadRecoveryStarted.current = true;
    setProjectId(pendingProjectId);
    setBusy(true);
    setJob({ status: "uploading", progress: 100, stage: "Recovering source upload attachment" });
    let active = true;

    void finalizeSourceUpload(pendingProjectId, pendingStoragePath)
      .then(() => {
        window.sessionStorage.removeItem(PENDING_SOURCE_UPLOAD_KEY);
        if (active) {
          setError(null);
          setJob({ status: "queued", progress: 0, stage: "Previous source upload recovered. Ready to start clipping." });
        }
      })
      .catch((recoveryError) => {
        if (active) {
          setError(recoveryError instanceof Error ? recoveryError.message : "Could not recover the previous source upload.");
          setJob({ status: "failed", progress: 100, stage: "Source attachment pending" });
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });

    return () => { active = false; };
  }, [loadingProjects, projects, setProjectId]);

  useEffect(() => {
    const savedJobId = window.sessionStorage.getItem(LAST_JOB_SESSION_KEY);
    const savedRequest = window.sessionStorage.getItem(LAST_JOB_REQUEST_KEY);
    if (savedJobId && UUID_V4_PATTERN.test(savedJobId)) {
      setJobId(savedJobId);
      setJob({ status: "processing", progress: 5, stage: "Resuming job status tracking" });

      // If the original POST response and the subsequent status lookup were both
      // lost, replay the exact same request ID and payload. The API's UUID
      // idempotency check makes this safe; project ownership is revalidated.
      if (savedRequest) {
        void (async () => {
          try {
            const statusResponse = await fetch(`/api/studio/jobs/${encodeURIComponent(savedJobId)}`, {
              cache: "no-store",
            });
            if (statusResponse.status !== 404) return;
            const requestBody = JSON.parse(savedRequest) as Record<string, unknown>;
            const replay = await fetch("/api/studio/jobs", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...requestBody, clientJobId: savedJobId }),
            });
            if (replay.ok) {
              setPollWarning(null);
              setPollingPaused(false);
              setJob({ status: "processing", progress: 5, stage: "Submission recovered; resuming job tracking" });
            } else if (replay.status < 500 && ![408, 425, 429].includes(replay.status)) {
              const payload = await replay.json().catch(() => ({}));
              setPollWarning(typeof payload.error === "string" ? payload.error : "Saved submission could not be recovered. Check project access before retrying.");
              setPollingPaused(true);
            }
          } catch {
            // Keep both recovery records. The status poll and a later reload can retry.
          }
        })();
      }
    } else if (savedJobId) {
      window.sessionStorage.removeItem(LAST_JOB_SESSION_KEY);
      window.sessionStorage.removeItem(LAST_JOB_REQUEST_KEY);
    }
  }, []);

  useEffect(() => {
    const requestedProjectId = searchParams.get("projectId");
    if (requestedProjectId && projects.some((project) => project.id === requestedProjectId)) {
      setProjectId(requestedProjectId);
    }
  }, [searchParams, projects, setProjectId]);

  useEffect(() => {
    if (!jobId) return;

    let cancelled = false;
    let timer: number | undefined;
    let activeController: AbortController | undefined;
    let consecutiveFailures = 0;
    let serverRetryAfterMs = 0;
    const startedAt = Date.now();

    const scheduleNext = (delay: number) => {
      if (!cancelled) timer = window.setTimeout(() => void poll(), delay);
    };

    const poll = async () => {
      if (cancelled) return;
      if (Date.now() - startedAt >= POLL_MAX_DURATION_MS) {
        setPollingPaused(true);
        setPollWarning("Automatic status checks reached the 105-minute limit. The job was not cancelled.");
        return;
      }

      activeController = new AbortController();
      const requestTimeout = window.setTimeout(() => activeController?.abort(), POLL_REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(`/api/studio/jobs/${encodeURIComponent(jobId)}`, {
          cache: "no-store",
          signal: activeController.signal,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          const message = typeof payload.error === "string" ? payload.error : `Status check failed with HTTP ${response.status}.`;
          if (response.status < 500 && ![404, 408, 425, 429].includes(response.status)) {
            setPollWarning(message);
            setPollingPaused(true);
            return;
          }
          const retryAfterSeconds = Number(response.headers.get("Retry-After"));
          serverRetryAfterMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
            ? Math.min(retryAfterSeconds * 1_000, POLL_MAX_INTERVAL_MS)
            : 0;
          throw new Error(message);
        }

        const nextStatus = payload.status as JobState;
        if (!["queued", "processing", "completed", "failed"].includes(nextStatus)) {
          throw new Error("The status endpoint returned an unrecognized job state.");
        }

        consecutiveFailures = 0;
        serverRetryAfterMs = 0;
        if (cancelled) return;
        setPollWarning(null);
        setJob({
          status: nextStatus,
          progress: Number.isFinite(Number(payload.progress)) ? Number(payload.progress) : 0,
          stage: typeof payload.stage === "string" ? payload.stage : "Processing in Ava2lon Studio",
          downloadUrl: typeof payload.downloadUrl === "string" ? payload.downloadUrl : null,
          error: typeof payload.failureReason === "string" ? payload.failureReason : undefined,
        });

        if (nextStatus === "completed" || nextStatus === "failed") {
          window.sessionStorage.removeItem(LAST_JOB_SESSION_KEY);
          window.sessionStorage.removeItem(LAST_JOB_REQUEST_KEY);
          setPollingPaused(false);
          return;
        }
        scheduleNext(POLL_INTERVAL_MS);
      } catch (pollError) {
        if (cancelled) return;
        consecutiveFailures += 1;
        const message = pollError instanceof Error
          ? pollError.name === "AbortError" ? "Status check timed out; automatic retry is scheduled." : pollError.message
          : "Status check failed; automatic retry is scheduled.";
        setPollWarning(message);
        const backoff = Math.min(POLL_INTERVAL_MS * (2 ** Math.min(consecutiveFailures - 1, 3)), POLL_MAX_INTERVAL_MS);
        scheduleNext(Math.max(backoff, serverRetryAfterMs));
      } finally {
        window.clearTimeout(requestTimeout);
      }
    };

    setPollingPaused(false);
    void poll();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      activeController?.abort();
    };
  }, [jobId, pollGeneration]);

  const checkStatusAgain = () => {
    setPollingPaused(false);
    setPollWarning(null);
    setPollGeneration((current) => current + 1);
  };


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
      await uploadSignedStorageObject(initPayload.bucket, initPayload.storagePath, initPayload.uploadToken, brollFile);
      assets.push({ storagePath: initPayload.storagePath, keywords });
    }
    return assets;
  };

  const startClipping = async () => {
    setError(null);
    if (!projectId.trim() || !projects.some((project) => project.id === projectId)) {
      setError("Select a valid destination project.");
      return;
    }
    if (sourceMode === "url") {
      if (!sourceUrl.trim()) {
        setError("Paste a source video URL first.");
        return;
      }
      try {
        const parsed = new URL(sourceUrl.trim());
        if (sourceUrl.trim().length > 2048 || parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) {
          setError("Use an HTTPS URL of 2,048 characters or fewer, without embedded credentials or a fragment.");
          return;
        }
      } catch {
        setError("Enter a valid HTTPS video URL.");
        return;
      }

      setBusy(true);
      setJob({ status: "queued", progress: 0, stage: "Validating source URL" });
      try {
        const uploadedBrollAssets = await uploadBrollAssets();
        const clientJobId = crypto.randomUUID();
        const requestBody = { projectId: projectId.trim(), mediaUrl: sourceUrl.trim(), clipPrompt: clipPrompt.trim() || undefined, aspectRatio, captionStyle, captionPosition, audioCleanup, transition, transitionDuration: Number(transitionDuration), brollAssets: uploadedBrollAssets, ...(brollLicense.trim() ? { brollLicense: brollLicense.trim() } : {}), ...(targetDurationSeconds ? { targetDurationSeconds: Number(targetDurationSeconds) } : {}), ...(maxClips ? { maxClips: Number(maxClips) } : {}), ...(audience ? { audience } : {}), ...(tone ? { tone } : {}), ...(transcriptionLanguage ? { transcriptionLanguage } : {}), ...(targetLanguages.length ? { targetLanguages } : {}) };
        window.sessionStorage.setItem(LAST_JOB_SESSION_KEY, clientJobId);
        window.sessionStorage.setItem(LAST_JOB_REQUEST_KEY, JSON.stringify(requestBody));
        setJobId(clientJobId);
        const payload = await submitJobSafely(clientJobId, requestBody);
        setJobId(payload.jobId);
        setJob({ status: "processing", progress: 5, stage: payload.trackingPending ? "Submission received; recovering job tracking" : "Queued in Ava2lon Studio" });
      } catch (submitError) {
        window.sessionStorage.removeItem(LAST_JOB_SESSION_KEY);
        window.sessionStorage.removeItem(LAST_JOB_REQUEST_KEY);
        setJobId(null);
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
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (!extension || !["mp4", "mov", "mkv", "webm"].includes(extension)) {
      setError("The file extension must be MP4, MOV, MKV, or WebM.");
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
      await uploadSignedStorageObject(initPayload.bucket, initPayload.storagePath, initPayload.uploadToken, file);
      setUploadProgress(100);
      window.sessionStorage.setItem(PENDING_SOURCE_UPLOAD_KEY, JSON.stringify({
        projectId: projectId.trim(),
        storagePath: initPayload.storagePath,
      }));
      setJob({ status: "uploading", progress: 100, stage: "Confirming uploaded source and attaching it to the project" });
      await finalizeSourceUpload(projectId.trim(), initPayload.storagePath);
      window.sessionStorage.removeItem(PENDING_SOURCE_UPLOAD_KEY);

      setJob({ status: "queued", progress: 0, stage: "Submitting to Ava2lon Studio" });
      const uploadedBrollAssets = await uploadBrollAssets();
      const clientJobId = crypto.randomUUID();
      const requestBody = { projectId: projectId.trim(), clipPrompt: clipPrompt.trim() || undefined, aspectRatio, captionStyle, captionPosition, audioCleanup, transition, transitionDuration: Number(transitionDuration), brollAssets: uploadedBrollAssets, ...(brollLicense.trim() ? { brollLicense: brollLicense.trim() } : {}), ...(targetDurationSeconds ? { targetDurationSeconds: Number(targetDurationSeconds) } : {}), ...(maxClips ? { maxClips: Number(maxClips) } : {}), ...(audience ? { audience } : {}), ...(tone ? { tone } : {}), ...(transcriptionLanguage ? { transcriptionLanguage } : {}), ...(targetLanguages.length ? { targetLanguages } : {}) };
      window.sessionStorage.setItem(LAST_JOB_SESSION_KEY, clientJobId);
      window.sessionStorage.setItem(LAST_JOB_REQUEST_KEY, JSON.stringify(requestBody));
      setJobId(clientJobId);
      const submitPayload = await submitJobSafely(clientJobId, requestBody);

      setJobId(submitPayload.jobId);
      setJob({ status: "processing", progress: 5, stage: submitPayload.trackingPending ? "Submission received; recovering job tracking" : "Queued in Ava2lon Studio" });
    } catch (submitError) {
      window.sessionStorage.removeItem(LAST_JOB_SESSION_KEY);
      window.sessionStorage.removeItem(LAST_JOB_REQUEST_KEY);
      setJobId(null);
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
              disabled={busy || loadingProjects}
              className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60"
            >
              <option value="">{loadingProjects ? "Loading projects..." : "Select a project"}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.title}</option>
              ))}
            </select>
            {projectLoadError && <p role="alert" className="text-xs text-red-300">{projectLoadError}</p>}
            <div className="space-y-2 rounded-md border border-neutral-800 bg-neutral-900/30 p-3">
              <Label htmlFor="clipforge-new-project-name">New project name</Label>
              <div className="flex gap-2">
                <Input
                  id="clipforge-new-project-name"
                  value={newProjectName}
                  onChange={(event) => setNewProjectName(event.target.value)}
                  disabled={busy || creatingProject}
                  placeholder="e.g. Product launch campaign"
                  maxLength={100}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || creatingProject || !newProjectName.trim()}
                  onClick={async () => {
                    const created = await createProject(newProjectName);
                    if (created) setNewProjectName("");
                  }}
                >
                  {creatingProject ? "Creating..." : "Create project"}
                </Button>
              </div>
            </div>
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

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="clipforge-target-duration">Target clip length (optional)</Label>
              <select id="clipforge-target-duration" value={targetDurationSeconds} onChange={(event) => setTargetDurationSeconds(event.target.value)} disabled={busy} className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60">
                <option value="">Automatic</option>
                <option value="20">About 20 seconds</option>
                <option value="30">About 30 seconds</option>
                <option value="45">About 45 seconds</option>
                <option value="60">About 60 seconds</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="clipforge-max-clips">Maximum clips (optional)</Label>
              <select id="clipforge-max-clips" value={maxClips} onChange={(event) => setMaxClips(event.target.value)} disabled={busy} className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60">
                <option value="">Automatic</option>
                <option value="3">Up to 3 clips</option>
                <option value="5">Up to 5 clips</option>
                <option value="8">Up to 8 clips</option>
                <option value="12">Up to 12 clips</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="clipforge-audience">Target audience (optional)</Label>
              <select id="clipforge-audience" value={audience} onChange={(event) => setAudience(event.target.value)} disabled={busy} className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60">
                <option value="">General ranking</option>
                <option value="entrepreneurs">Entrepreneurs</option>
                <option value="business_professionals">Business professionals</option>
                <option value="students">Students</option>
                <option value="creators">Content creators</option>
                <option value="technology">Technology enthusiasts</option>
                <option value="entertainment">Entertainment audiences</option>
              </select>
              <p className="text-xs text-neutral-500">Adjusts clip selection order only; the explainable score itself is unchanged.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="clipforge-tone">Generated metadata tone (optional)</Label>
              <select id="clipforge-tone" value={tone} onChange={(event) => setTone(event.target.value)} disabled={busy} className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60">
                <option value="">Neutral</option>
                <option value="informative">Informative</option>
                <option value="entertaining">Entertaining</option>
                <option value="motivational">Motivational</option>
                <option value="neutral">Neutral</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="clipforge-transcription-language">Source language (optional)</Label>
              <select id="clipforge-transcription-language" value={transcriptionLanguage} onChange={(event) => setTranscriptionLanguage(event.target.value)} disabled={busy} className="h-10 w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none focus:border-emerald-500 disabled:opacity-60">
                <option value="">Auto-detect (WhisperX)</option>
                {LOCALIZATION_LANGUAGES.map((l) => (<option key={l.code} value={l.code}>{l.name} ({l.native_name})</option>))}
              </select>
              <p className="text-xs text-neutral-500">Mixed-language audio uses the dominant detected language.</p>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm text-neutral-300">Pre-generate localized captions (maximum 3)</legend>
              <div className="flex flex-wrap gap-2">
                {LOCALIZATION_LANGUAGES.map((l) => {
                  const checked = targetLanguages.includes(l.code);
                  return (
                    <label key={l.code} className="flex items-center gap-1.5 rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-200">
                      <input type="checkbox" checked={checked} disabled={busy || (!checked && targetLanguages.length >= 3)} onChange={(event) => setTargetLanguages((prev) => event.target.checked ? [...prev, l.code] : prev.filter((c) => c !== l.code))} className="accent-emerald-500 disabled:opacity-60" />
                      {l.name}
                    </label>
                  );
                })}
              </div>
              <p className="text-xs text-neutral-500">Requires the server LLM translation provider; failures are recorded per clip without blocking the original captions.</p>
            </fieldset>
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
            <Label htmlFor="clipforge-broll-license">B-roll licence / credit note (optional)</Label>
            <Input
              id="clipforge-broll-license"
              type="text"
              maxLength={120}
              placeholder="e.g. Mine — filmed by me, or CC-BY credit text"
              value={brollLicense}
              disabled={busy || brollFiles.length === 0}
              onChange={(event) => setBrollLicense(event.target.value)}
            />
            <p className="text-xs text-neutral-500">
              Recorded with your uploads so placements can be attributed. Leave blank if you own the footage and do not need a note.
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

          {job.status === "uploading" ? (
            <SourceUploadStatus stage={job.stage} progress={uploadProgress} />
          ) : job.status !== "idle" ? (
            <JobProcessingStatus
              status={job.status}
              progress={job.progress}
              stage={job.stage}
              jobId={jobId}
              downloadUrl={downloadUrl}
              pollWarning={pollWarning}
              pollingPaused={pollingPaused}
              onCheckStatus={checkStatusAgain}
            />
          ) : null}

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
