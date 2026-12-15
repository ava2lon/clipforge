import { Suspense } from "react";
import { ClipGrid } from "@/features/clips/clip-grid";
import { PageHeader } from "@/components/app/page-header";
import { Loader2 } from "lucide-react";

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
      <PageHeader
        title="My clips"
        description="Browse generated clips, review explainable AI scores, preview video, and open the Studio editor."
      />

      <Suspense fallback={<ClipGridSkeleton />}>
        <ClipGrid />
      </Suspense>
    </div>
  );
}
