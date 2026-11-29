import { Suspense } from "react";
import { ClipGrid } from "@/features/clips/clip-grid";
import { Loader2, Scissors } from "lucide-react";

export const metadata = {
  title: "My Clips | ClipForge",
  description: "Review generated clips, inspect AI scoring explanations, preview media, and open Studio edits.",
};

function ClipGridSkeleton() {
  return (
    <div className="flex min-h-[400px] w-full flex-col items-center justify-center rounded-xl border border-neutral-900 bg-neutral-950/20 p-8">
      <Loader2 className="mb-3 h-7 w-7 animate-spin text-emerald-500" />
      <p className="text-sm font-medium text-neutral-300">Loading your clips</p>
      <p className="mt-1 text-xs text-neutral-500">Retrieving completed jobs and their clip manifests.</p>
    </div>
  );
}

export default function ClipsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1 px-1">
        <div className="flex items-center gap-2">
          <div className="rounded-md border border-emerald-500/20 bg-emerald-500/10 p-1 text-emerald-400 lg:hidden">
            <Scissors className="h-3.5 w-3.5" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-100">My clips</h1>
        </div>
        <p className="text-sm text-neutral-400">
          Browse generated clips, review explainable AI scores, preview video, and open the Studio editor.
        </p>
      </div>

      <Suspense fallback={<ClipGridSkeleton />}>
        <ClipGrid />
      </Suspense>
    </div>
  );
}
