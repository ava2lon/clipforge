"use client";

import { CheckCircle2, Loader2, UploadCloud } from "lucide-react";
import { Progress } from "@/components/ui/progress";

interface SourceUploadStatusProps {
  stage: string;
  progress: number;
}

export function SourceUploadStatus({ stage, progress }: SourceUploadStatusProps) {
  return (
    <section aria-live="polite" className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
      <div className="flex items-center gap-3">
        {progress >= 100 ? <CheckCircle2 className="h-5 w-5 text-emerald-400" />
          : progress > 0 ? <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
          : <UploadCloud className="h-5 w-5 text-neutral-400" />}
        <span className="text-sm font-medium">{stage}</span>
      </div>
      <Progress value={progress} />
      <p className="text-xs text-neutral-500">Source upload · {progress}%</p>
    </section>
  );
}
