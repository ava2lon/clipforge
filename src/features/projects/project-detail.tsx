"use client";

import React, { useEffect, useState, useMemo } from "react";
import { useJobSocket } from "@/hooks/use-job-socket"; // Adjust based on your actual hook location path

interface Project {
  id: string;
  name: string;
  status: "pending" | "processing" | "completed" | "failed" | string;
  videoUrl?: string | null;
  [key: string]: any;
}

interface ProjectDetailProps {
  projectId: string;
}

export default function ProjectDetail({ projectId }: ProjectDetailProps) {
  const [project, setProject] = useState<Project | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // OPTION B: Clean short-circuit orchestration pattern
  // Isolates double state logic matrix to determine active execution windows cleanly
  const isProcessing = useMemo(() => {
    if (!project) return false;
    return project.status !== "completed" && project.status !== "failed";
  }, [project?.status]);

  // OPTION A: Ternary assignment execution fallback
  // Pass explicit 'undefined' downstream instead of 'null' if processing pipeline settles out
  useJobSocket(isProcessing ? projectId : undefined);

  useEffect(() => {
    async function fetchProjectPayload() {
      try {
        setIsLoading(true);
        const response = await fetch(`/api/projects/${projectId}`);
        
        if (!response.ok) {
          throw new Error("Failed to extract active workspace project matrix parameters");
        }
        
        const data = await response.json();
        setProject(data);
      } catch (err: any) {
        setError(err.message || "Internal data streaming error block encountered");
      } finally {
        setIsLoading(false);
      }
    }

    if (projectId) {
      fetchProjectPayload();
    }
  }, [projectId]);

  if (isLoading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center text-sm font-mono text-neutral-500">
        Streaming workspace tracking telemetry...
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="flex min-h-[400px] items-center justify-center text-sm font-mono text-red-400 border border-red-900/30 rounded-lg bg-red-950/10 p-4">
        Pipeline Disruption: {error || "Project metadata context missing"}
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6 bg-neutral-950 border border-neutral-800 rounded-xl max-w-4xl mx-auto">
      {/* Systemic Operational Header */}
      <div className="flex items-center justify-between border-b border-neutral-900 pb-4">
        <div>
          <span className="text-[10px] font-mono text-emerald-500 uppercase tracking-widest font-bold">
            Project Node Matrix
          </span>
          <h1 className="text-xl font-bold font-mono uppercase tracking-tight text-neutral-100">
            {project.name}
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-neutral-500">STATUS:</span>
          <span className={`text-xs font-mono font-bold uppercase tracking-wider rounded px-2.5 py-0.5 border ${
            project.status === "completed" 
              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
              : project.status === "failed"
              ? "bg-red-500/10 text-red-400 border-red-500/20"
              : "bg-amber-500/10 text-amber-400 border-amber-500/20 animate-pulse"
          }`}>
            {project.status}
          </span>
        </div>
      </div>

      {/* Main Metadata Dashboard Grid */}
      <div className="grid gap-4 sm:grid-cols-2 text-xs font-mono">
        <div className="p-4 bg-neutral-900/40 border border-neutral-900 rounded-lg space-y-2">
          <span className="text-neutral-500 font-bold block">TELEMETRY ID</span>
          <span className="text-neutral-300 select-all block break-all">{project.id}</span>
        </div>
        <div className="p-4 bg-neutral-900/40 border border-neutral-900 rounded-lg space-y-2">
          <span className="text-neutral-500 font-bold block">SOCKET LISTENER STREAM</span>
          <span className="text-neutral-300 block">
            {isProcessing ? "📡 ACTIVE WIRESTREAM POLLING" : "💤 DISCONNECTED / SETTLED"}
          </span>
        </div>
      </div>

      {/* Video Content Block Output Handler */}
      {project.videoUrl && (
        <div className="mt-6 border border-neutral-900 rounded-lg overflow-hidden bg-black aspect-video flex items-center justify-center">
          <video 
            src={project.videoUrl} 
            controls 
            className="w-full h-full max-h-[480px]"
            poster="/fallback-render-poster.png"
          />
        </div>
      )}
    </div>
  );
}
