"use client";

import Link from "next/link";
import { AlertTriangle, CheckCircle2, Download, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export type ProcessingJobState = "uploading" | "queued" | "processing" | "completed" | "failed";

interface JobProcessingStatusProps {
  status: ProcessingJobState;
  progress: number;
  stage: string;
  uploadProgress: number;
  jobId: string | null;
  downloadUrl?: string | null;
  pollWarning: string | null;
  pollingPaused: boolean;
  onCheckStatus: () => void;
}

export function JobProcessingStatus({
  status,
  progress,
  stage,
  uploadProgress,
  jobId,
  downloadUrl,
  pollWarning,
  pollingPaused,
  onCheckStatus,
}: JobProcessingStatusProps) {
  const displayedProgress = status === "uploading" ? uploadProgress : progress;

  return (
    <section aria-live="polite" className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{stage}</span>
        {status === "completed" ? <CheckCircle2 className="h-5 w-5 text-emerald-400" />
          : status === "failed" ? <AlertTriangle className="h-5 w-5 text-red-400" />
          : <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />}
      </div>
      <Progress value={displayedProgress} />
      <p className="text-xs capitalize text-neutral-500">{status} · {displayedProgress}%</p>
      {pollWarning && (
        <p role="status" className="text-xs text-amber-300">{pollWarning}</p>
      )}
      {pollingPaused && status !== "completed" && status !== "failed" && (
        <div className="space-y-2">
          <p className="text-xs text-neutral-400">
            Automatic status checks are paused. The job may still be processing; checking again will not submit another job.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={onCheckStatus}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Check status again
          </Button>
        </div>
      )}
      {downloadUrl && (
        <a href={downloadUrl} className="inline-flex items-center rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-black hover:bg-emerald-400">
          <Download className="mr-2 h-4 w-4" />
          Download generated clips
        </a>
      )}
      {status === "completed" && jobId && (
        <Link href={`/dashboard/studio/${jobId}/editor`} className="ml-2 inline-flex items-center rounded-md border border-neutral-700 px-4 py-2 text-sm font-semibold text-neutral-100 hover:border-emerald-500 hover:text-emerald-300">
          Open Studio editor
        </Link>
      )}
    </section>
  );
}
