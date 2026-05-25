"use client";

import React, { useMemo } from "react";
import { Progress } from "@/components/ui/progress"; // Adjust based on your actual UI package path
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { UploadCloud, FileVideo, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";

// Mocking useUploadStore call framework hook for structural validation safety
// In production, ensure this points to your actual zustand state store hook import path
// e.g., import { useUploadStore } from "@/store/use-upload-store";
const useUploadStore = (): any => ({
  fileName: null,
  filename: "clipforge_raw_input.mp4", // Option A: Lowercase variant safety mesh
  file: null,
  uploadProgress: 65,
  jobProgress: 20,
  jobStatus: "processing",
});

export function UploadWorkflow() {
  // Destructure with flexible option parameters to guarantee compliance across state definitions
  const {
    fileName: camelFileName,
    filename: lowerFileName,
    file: rawFile,
    uploadProgress,
    jobProgress,
    jobStatus,
  } = useUploadStore();

  // Resolution Engine: Coerce incoming token bindings cleanly across Options A & B paths
  const resolvedFileName = useMemo(() => {
    if (typeof camelFileName === "string") return camelFileName;
    if (typeof lowerFileName === "string") return lowerFileName;
    if (rawFile && typeof rawFile === "object" && "name" in rawFile) return (rawFile as File).name;
    return "Target Video Asset Module";
  }, [camelFileName, lowerFileName, rawFile]);

  // Track processing sub-states for visual telemetry display elements
  const isUploading = uploadProgress < 100 && jobStatus !== "failed";
  const isProcessing = uploadProgress === 100 && jobStatus === "processing";
  const isCompleted = jobStatus === "completed";
  const isFailed = jobStatus === "failed";

  return (
    <div className="w-full max-w-xl mx-auto p-4">
      <Card className="bg-neutral-950 border-neutral-800 shadow-2xl backdrop-blur-md">
        <CardHeader className="p-6 border-b border-neutral-900/60 space-y-1.5">
          <div className="flex items-center gap-2.5 text-emerald-400 font-mono text-xs font-bold uppercase tracking-wider">
            <UploadCloud className="h-4 w-4 shrink-0" />
            <span>Asset Processing Line</span>
          </div>
          <CardTitle className="text-lg font-bold font-mono uppercase tracking-tight text-neutral-100">
            Ingestion Pipeline
          </CardTitle>
          <CardDescription className="text-xs text-neutral-400 font-medium">
            Monitor real-time direct streaming buffers and AI formatting matrix transformations.
          </CardDescription>
        </CardHeader>

        <CardContent className="p-6 space-y-6 font-mono text-xs">
          {/* Active File Meta Card */}
          <div className="flex items-center gap-3 p-3 rounded-lg bg-neutral-900/40 border border-neutral-900">
            <div className={`p-2 rounded bg-neutral-900 border text-neutral-400 ${isCompleted ? "text-emerald-400" : ""}`}>
              <FileVideo className="h-4 w-4" />
            </div>
            <div className="space-y-0.5 min-w-0 flex-1">
              <span className="text-[10px] font-bold text-neutral-500 block uppercase">Tracking Target</span>
              <span className="text-neutral-200 block truncate font-medium select-all">{resolvedFileName}</span>
            </div>
          </div>

          {/* Progress Stream Core Interface */}
          <div className="space-y-5">
            {/* Stage 1: Cloud Storage Upload */}
            <div className="space-y-2">
              <div className="flex justify-between font-bold">
                <span className="text-neutral-400 uppercase">1. Multi-part Cloud Ingestion</span>
                <span className={isUploading ? "text-amber-400 animate-pulse" : "text-neutral-500"}>
                  {uploadProgress}%
                </span>
              </div>
              <Progress value={uploadProgress} className="h-1.5 bg-neutral-900" />
            </div>

            {/* Stage 2: Background Processing Core Matrix */}
            <div className="space-y-2">
              <div className="flex justify-between font-bold">
                <span className="text-neutral-400 uppercase">2. Render & Transcription Engine</span>
                <span className={isProcessing ? "text-emerald-400 animate-pulse" : "text-neutral-500"}>
                  {jobProgress}%
                </span>
              </div>
              <Progress value={jobProgress} className="h-1.5 bg-neutral-900" />
            </div>
          </div>

          {/* Bottom Operational Status Bar */}
          <div className="border-t border-neutral-900/60 pt-4 flex items-center justify-between">
            <span className="text-[10px] text-neutral-500 font-bold uppercase tracking-wider">
              System Pipeline State:
            </span>
            
            <div className="flex items-center gap-2">
              {isUploading && (
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded border border-amber-500/20 bg-amber-500/10 text-amber-400 uppercase text-[10px] font-bold tracking-wider">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Uploading</span>
                </div>
              )}
              {isProcessing && (
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 uppercase text-[10px] font-bold tracking-wider">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Processing</span>
                </div>
              )}
              {isCompleted && (
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 uppercase text-[10px] font-bold tracking-wider">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Settled</span>
                </div>
              )}
              {isFailed && (
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400 uppercase text-[10px] font-bold tracking-wider">
                  <AlertTriangle className="h-3 w-3" />
                  <span>Disrupted</span>
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
