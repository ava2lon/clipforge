import { Suspense } from "react";
import ProjectDetail from "@/features/projects/project-detail"; // FIX: Default import matching module exports
import { Loader2, FolderKanban } from "lucide-react";

interface ProjectPageProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function ProjectPage({ params }: ProjectPageProps) {
  // Await the asynchronous route segment parameter matrix under modern Next.js conventions
  const { id } = await params;

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 antialiased selection:bg-emerald-500/20 selection:text-emerald-400">
      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8 space-y-8">
        
        {/* Dynamic Context Breadcrumb Navigation Block */}
        <div className="flex items-center gap-2 text-xs font-mono text-neutral-500 border-b border-neutral-900/40 pb-4">
          <FolderKanban className="h-3.5 w-3.5 text-neutral-600" />
          <span className="hover:text-neutral-400 transition-colors cursor-pointer">Workspace Control</span>
          <span className="text-neutral-700">/</span>
          <span className="hover:text-neutral-400 transition-colors cursor-pointer">Projects</span>
          <span className="text-neutral-700">/</span>
          <span className="text-emerald-500 font-bold tracking-tight select-all">{id}</span>
        </div>

        {/* Isolation boundary container for asynchronous layout streaming */}
        <Suspense 
          fallback={
            <div className="flex min-h-[400px] flex-col items-center justify-center gap-3 border border-neutral-900 bg-neutral-950/40 backdrop-blur-sm rounded-xl p-8">
              <Loader2 className="h-6 w-6 text-emerald-500 animate-spin" />
              <p className="text-xs font-mono text-neutral-500 tracking-wider uppercase animate-pulse">
                Mounting Project Telemetry Matrix...
              </p>
            </div>
          }
        >
          <ProjectDetail projectId={id} />
        </Suspense>

      </main>
    </div>
  );
}
