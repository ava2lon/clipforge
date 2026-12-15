import { Suspense } from "react";
import { DashboardOverview } from "@/features/dashboard/dashboard-overview";
import { PageHeader } from "@/components/app/page-header";
import { Loader2 } from "lucide-react";

export const metadata = {
  title: "Overview | ClipForge",
  description: "Track your projects, processing jobs and generated clips in one place.",
};

// Hardware-accelerated shell skeleton to stabilize page loading paint cycles
function DashboardSkeleton() {
  return (
    <div className="w-full space-y-6 animate-in fade-in duration-300">
      {/* Top Grid Layer Metrics Mimic */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-xl border border-neutral-900 bg-neutral-950/20 p-4 flex flex-col justify-between">
            <div className="h-3 w-24 rounded bg-neutral-900" />
            <div className="h-6 w-16 rounded bg-neutral-900" />
            <div className="h-2 w-full rounded bg-neutral-900" />
          </div>
        ))}
      </div>
      
      {/* Main Structural Layout Block Mimic */}
      <div className="w-full min-h-[300px] flex flex-col items-center justify-center rounded-xl border border-neutral-900 bg-neutral-950/20 backdrop-blur-sm p-8">
        <Loader2 className="h-5 w-5 animate-spin text-emerald-400 mb-3" />
        <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-neutral-400">
          Syncing Engine Compute Views...
        </span>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Track your projects, active processing jobs and generated clips."
      />

      {/* Suspense Boundary to Encapsulate Core Hydration Jitter */}
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardOverview />
      </Suspense>
    </div>
  );
}
