"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Film, Video, Play, Loader2, AlertCircle } from "lucide-react";
import { useJobSocket } from "@/hooks/use-job-socket";

type Project = {
  id: string;
  user_id: string;
  title: string;
  source_url: string | null;
  storage_path: string | null;
  status: "queued" | "processing" | "transcribing" | "detecting_highlights" | "rendering" | "completed" | "failed";
  duration_seconds: number;
  created_at: string;
};

type Clip = {
  id: string;
  project_id: string;
  start_time: number;
  end_time: number;
  hook_score: number;
  viral_score: number;
  video_url: string;
  subtitle_url: string | null;
  title: string | null;
};

export function ProjectDetail({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  // Connect real-time state updates to the project's background execution process
  useJobSocket(project?.status !== "completed" && project?.status !== "failed" ? projectId : null);

  useEffect(() => {
    async function fetchProjectPayload() {
      try {
        setLoading(true);
        
        // 1. Fetch parent project record
        const { data: projectData, error: projectError } = await supabase
          .from("projects")
          .select("*")
          .eq("id", projectId)
          .single();

        if (projectError) throw projectError;
        setProject(projectData);

        // 2. Fetch associated AI-generated clips
        const { data: clipsData, error: clipsError } = await supabase
          .from("clips")
          .select("*")
          .eq("project_id", projectId)
          .order("viral_score", { ascending: false });

        if (clipsError) throw clipsError;
        setClips(clipsData || []);

      } catch (err: any) {
        console.error("Project context resolution failed:", err);
        setError(err.message || "Failed to resolve project context.");
      } finally {
        setLoading(false);
      }
    }

    fetchProjectPayload();
  }, [projectId, supabase]);

  // Handle Supabase Realtime tracking for project processing states
  useEffect(() => {
    if (!project) return;

    const channel = supabase
      .channel(`realtime:project:${projectId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "projects", filter: `id=eq.${projectId}` },
        (payload) => {
          setProject(payload.new as Project);
          
          // Re-fetch clips if the pipeline finishes rendering elements
          if (payload.new.status === "completed") {
            supabase
              .from("clips")
              .select("*")
              .eq("project_id", projectId)
              .then(({ data }) => setClips(data || []));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [projectId, project, supabase]);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
        <p className="text-sm text-muted-foreground font-medium">Resolving media context pipeline...</p>
      </div>
    );
  }

  if (error || !project) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-4">
        <Card className="max-w-md border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 pt-6">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0" />
            <p className="text-sm font-medium text-destructive">{error || "Requested project blueprint was not found."}</p>
          </CardContent>
        </Card>
      </main>
    );
  }

  const isProcessing = project.status !== "completed" && project.status !== "failed";
  
  // Calculate dynamic visual indicator ranges for client layout preview
  const getProgressPercentage = (status: string) => {
    switch (status) {
      case "queued": return 15;
      case "transcribing": return 40;
      case "detecting_highlights": return 70;
      case "rendering": return 90;
      case "completed": return 100;
      default: return 0;
    }
  };

  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
      {/* Header Context Deck */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-neutral-900 pb-6">
        <div>
          <div className="flex items-center gap-3">
            <Video className="h-5 w-5 text-neutral-400" />
            <h1 className="text-2xl font-bold tracking-tight text-neutral-100">{project.title}</h1>
          </div>
          <p className="mt-2 text-sm text-neutral-400 font-mono max-w-xl truncate">
            {project.source_url ?? "Direct File Upload Block"} • {project.duration_seconds}s
          </p>
        </div>
        <Badge 
          className={`capitalize px-3 py-1 font-semibold text-xs tracking-wide ${
            project.status === "completed" 
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400" 
              : project.status === "failed" 
                ? "bg-destructive/10 border-destructive/30 text-destructive"
                : "bg-neutral-900 border-neutral-700 text-neutral-300 animate-pulse"
          }`}
          variant="outline"
        >
          {project.status.replaceAll("_", " ")}
        </Badge>
      </div>

      {/* Active Async Worker Progress Card */}
      {isProcessing && (
        <Card className="border-neutral-800 bg-neutral-950/40 backdrop-blur-md shadow-xl">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm font-medium text-neutral-300 capitalize">
                Current Pipeline Phase: {project.status.replaceAll("_", " ")}
              </CardTitle>
              <span className="text-xs font-mono text-neutral-500">{getProgressPercentage(project.status)}%</span>
            </div>
          </CardHeader>
          <CardContent>
            <Progress value={getProgressPercentage(project.status)} className="h-2 bg-neutral-900" />
            <p className="mt-2.5 text-xs text-neutral-500">
              The stateless media infrastructure workers are running Faster-Whisper models and processing frames. You can safely leave this tab.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Grid Canvas Listing Generated Clips */}
      <div>
        <h2 className="text-lg font-semibold text-neutral-200 mb-4 flex items-center gap-2">
          <Film className="h-4 w-4 text-emerald-400" /> 
          AI Generated Clip Highlights ({clips.length})
        </h2>

        {clips.length === 0 && !isProcessing ? (
          <div className="rounded-xl border border-dashed border-neutral-800 p-12 text-center bg-neutral-950/20">
            <p className="text-sm text-neutral-400">The algorithmic highlight layer finished running but no virality indices cleared your baseline scoring thresholds.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            {clips.map((clip) => (
              <Card 
                key={clip.id} 
                className="group border-neutral-800 bg-neutral-950/30 hover:bg-neutral-950/60 hover:border-neutral-700 transition-all duration-300 shadow-md flex flex-col justify-between overflow-hidden"
              >
                <CardHeader className="pb-2">
                  <CardTitle className="text-base font-bold text-neutral-200 line-clamp-2 tracking-tight group-hover:text-white transition-colors">
                    {clip.title || "Refining Output Name..."}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 space-y-4">
                  <div className="text-xs font-mono text-neutral-500 bg-neutral-900/60 px-2.5 py-1.5 rounded w-fit border border-neutral-900">
                    Range: {clip.start_time.toFixed(1)}s — {clip.end_time.toFixed(1)}s
                  </div>
                  
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-900">
                    <div className="flex flex-col">
                      <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-semibold">Viral Index Score</span>
                      <span className="text-lg font-black text-emerald-400 font-mono tracking-tight">{clip.viral_score}%</span>
                    </div>
                    
                    <Link href={`/dashboard/editor/${clip.id}`} passHref>
                      <Button 
                        size="sm" 
                        className="bg-neutral-900 border border-neutral-800 hover:bg-emerald-500 hover:text-neutral-950 text-neutral-300 font-medium transition-all group-hover:shadow-lg"
                      >
                        <Play className="h-3 w-3 mr-1.5 fill-current" /> Open Editor
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
