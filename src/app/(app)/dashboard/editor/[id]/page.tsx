import { Suspense } from "react";
import { ClipEditor } from "@/features/editor/clip-editor";
import { Loader2, Film } from "lucide-react";

// Explicit parameters interface following Next.js Server Component specifications
interface EditorPageProps {
  params: Promise<{ id: string }>;
}

// Hardware-accelerated workspace skeleton loader to anchor editing canvas paint cycles
function EditorWorkspaceSkeleton() {
  return (
    <div className="w-full min-h-[calc(100vh-140px)] flex flex-col items-center justify-center rounded-xl border border-neutral-900 bg-neutral-950/40 backdrop-blur-md p-8 animate-in fade-in duration-200">
      <div className="relative flex items-center justify-center mb-4">
        {/* Radar Pulse Infrastructure Ring */}
        <div className="absolute inset-0 rounded-full bg-emerald-500/10 animate-ping opacity-40 p-6" />
        <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 text-emerald-400 relative z-10 shadow-inner">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      </div>
      <span className="text-xs font-mono font-bold uppercase tracking-wider text-neutral-200">
        Initializing Video Render Canvas...
      </span>
      <p className="text-[11px] text-neutral-500 font-medium mt-1 text-center max-w-xs leading-normal">
        Allocating ephemeral buffer memory, synchronization locks, and transcode matrices across active compute worker nodes.
      </p>
    </div>
  );
}

export default async function EditorPage({ params }: EditorPageProps) {
  const { id } = await params;

  return (
    <div className="space-y-4 h-full">
      {/* Contextual Header Metadata Group for Mobile Viewports */}
      <div className="flex flex-col gap-1 px-1 lg:hidden">
        <div className="flex items-center gap-2">
          <div className="p-1 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <Film className="h-3.5 w-3.5" />
          </div>
          <h2 className="text-base font-black uppercase font-mono tracking-tight text-neutral-100">
            Linear Clip Canvas
          </h2>
        </div>
        <p className="text-[11px] font-medium text-neutral-400">
          Node Token Reference: <span className="font-mono text-neutral-300 font-bold">{id}</span>
        </p>
      </div>

      {/* Suspense Boundary to Encapsulate Core Timeline Hydration Jitter */}
      <Suspense fallback={<EditorWorkspaceSkeleton />}>
        <ClipEditor clipId={id} />
      </Suspense>
    </div>
  );
}
