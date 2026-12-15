import { Suspense } from "react";
import { UploadWorkflow } from "@/features/upload/upload-workflow";
import { PageHeader } from "@/components/app/page-header";
import { Loader2 } from "lucide-react";

export const metadata = {
  title: "Upload video | ClipForge",
  description: "Upload a source video or add a supported public URL and ClipForge will process it in the background.",
};

// Hardware-accelerated skeleton boundary loader to preserve dashboard shell layout parity
function IngestionPipelineSkeleton() {
  return (
    <div className="w-full space-y-6 animate-in fade-in duration-200">
      {/* Primary Ingestion Upload Dropzone Target Box Mimic */}
      <div className="w-full min-h-[320px] flex flex-col items-center justify-center rounded-xl border border-dashed border-neutral-800 bg-neutral-950/20 backdrop-blur-sm p-8">
        <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 text-neutral-500 mb-4 shadow-inner">
          <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
        </div>
        <span className="text-xs font-mono font-bold uppercase tracking-wider text-neutral-300">
          Mounting Storage Allocation Buffer...
        </span>
        <p className="text-[11px] text-neutral-500 font-medium mt-1 text-center max-w-xs leading-normal">
          Initializing multi-part upload workers, validating cloud storage tokens, and verifying active Redis queues.
        </p>
      </div>

      {/* Auxiliary Settings Config Pane Mimic */}
      <div className="h-40 rounded-xl border border-neutral-900 bg-neutral-950/10 p-5 space-y-3">
        <div className="h-3.5 w-32 rounded bg-neutral-900" />
        <div className="h-2 w-full rounded bg-neutral-900" />
        <div className="h-2 w-2/3 rounded bg-neutral-900" />
      </div>
    </div>
  );
}

export default function UploadPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Upload video"
        description="Upload a source video or add a supported public URL. Transcription, scene analysis and clip discovery run in the background."
      />

      {/* Suspense Block sandboxing deep hydration gaps during stream configuration cycles */}
      <Suspense fallback={<IngestionPipelineSkeleton />}>
        <UploadWorkflow />
      </Suspense>
    </div>
  );
}
