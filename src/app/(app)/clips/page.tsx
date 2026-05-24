import { Suspense } from "react";
import { ClipGrid } from "@/features/clips/clip-grid";
import { Loader2, Scissors } from "lucide-react";

export const metadata = {
  title: "AI Clips Tracker | Mercā Video Engine",
  description: "Monitor and review algorithmically segmented short-form video hooks, virality scores, and rendering pipelines.",
};

// Fallback skeleton loader frame for server component hydration cycles
function ClipGridSkeleton() {
  return (
    <div className="w-full min-h-[400px] flex flex-col items-center justify-center rounded-xl border border-neutral-900 bg-neutral-950/20 backdrop-blur-sm p-8">
      <div className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 text-emerald-400 mb-4 shadow-inner">
        <Loader2 className="h-6 w-6 animate-spin stroke-[2]" />
      </div>
      <p className="text-xs font-mono font-bold uppercase tracking-wider text-neutral-300">
        Synchronizing Clip Manifest...
      </p>
      <p className="text-[11px] text-neutral-500 font-medium mt-1">
        Querying regional database nodes for active video segments.
      </p>
    </div>
  );
}

export default function ClipsPage() {
  return (
    <div className="space-y-6">
      {/* Contextual Header Metadata Group */}
      <div className="flex flex-col gap-1 px-1">
        <div className="flex items-center gap-2">
          <div className="p-1 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 lg:hidden">
            <Scissors className="h-3.5 w-3.5" />
          </div>
          <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">
            AI Generated Clips
          </h2>
        </div>
        <p className="text-xs font-medium text-neutral-400">
          Review automated hooks, inspect virality indexing matrices, and manage vertical render exports.
        </p>
      </div>

      {/* Suspense Wrapper to Isolate Network Hydration Jitter */}
      <Suspense fallback={<ClipGridSkeleton />}>
        <ClipGrid />
      </Suspense>
    </div>
  );
}
