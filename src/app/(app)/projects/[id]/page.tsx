import { Suspense } from "react";
import { ProjectDetail } from "@/features/projects/project-detail";
import { Loader2, FolderKanban } from "lucide-react";

interface ProjectPageProps {
  params: Promise<{ id: string }>;
}

// Hardware-accelerated structural shell skeleton to handle asset hydration loops
function ProjectDetailSkeleton() {
  return (
    <div className="w-full space-y-6 animate-in fade-in duration-200">
      {/* Top Meta Stats Section Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-5 rounded-xl border border-neutral-900 bg-neutral-950/20">
        <div className="space-y-2">
          <div className="h-4 w-48 rounded bg-neutral-900" />
          <div className="h-3 w-32 rounded bg-neutral-900" />
        </div>
        <div className="h-8 w-24 rounded bg-neutral-900 shrink-0" />
      </div>

      {/* Main Core Detail Panel Mock Canvas */}
      <div className="w-full min-h-[400px] flex flex-col items-center justify-center rounded-xl border border-neutral-900 bg-neutral-950/40 backdrop-blur-md p-8">
        <div className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 text-emerald-400 mb-4 shadow-inner">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
        <span className="text-xs font-mono font-bold uppercase tracking-wider text-neutral-200">
          Hydrating Project Manifest...
        </span>
        <p className="text-[11px] text-neutral-500 font-medium mt-1 text-center max-w-xs leading-normal">
          Resolving media asset paths, parsing transcoder configuration history, and pooling worker thread metadata states.
        </p>
      </div>
    </div>
  );
}

export default async function ProjectPage({ params }: ProjectPageProps) {
  const { id } = await params;

  return (
    <div className="space-y-4 h-full">
      {/* Contextual Mobile Navigation Header */}
      <div className="flex flex-col gap-1 px-1 lg:hidden">
        <div className="flex items-center gap-2">
          <div className="p-1 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <FolderKanban className="h-3.5 w-3.5" />
          </div>
          <h2 className="text-base font-black uppercase font-mono tracking-tight text-neutral-100">
            Cluster Detail View
          </h2>
        </div>
        <p className="text-[11px] font-medium text-neutral-400">
          Cluster ID Reference: <span className="font-mono text-neutral-300 font-bold">{id}</span>
        </p>
      </div>

      {/* Suspense Boundary to Shield UI From Heavy Data Hydration Latency */}
      <Suspense fallback={<ProjectDetailSkeleton />}>
        <ProjectDetail projectId={id} />
      </Suspense>
    </div>
  );
}
