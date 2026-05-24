"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import { Download, Edit3, Sparkles, Loader2, VideoOff, AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Clip = {
  id: string;
  project_id: string;
  title: string | null;
  start_time: number;
  end_time: number;
  viral_score: number;
  hook_score: number;
  emotion_score: number;
  retention_score: number;
  video_url: string;
};

export function ClipGrid() {
  const [clips, setClips] = useState<Clip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  useEffect(() => {
    async function fetchClips() {
      try {
        setLoading(true);
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("Unauthenticated request worker engine state.");

        // Pull clips through an inner join check tracking owner identifiers
        const { data, error: queryError } = await supabase
          .from("clips")
          .select("id, project_id, title, start_time, end_time, viral_score, hook_score, emotion_score, retention_score, video_url, projects!inner(user_id)")
          .eq("projects.user_id", user.id)
          .order("viral_score", { ascending: false });

        if (queryError) throw queryError;
        setClips(data as unknown as Clip[]);
      } catch (err: any) {
        console.error("Clips query compilation fault:", err);
        setError(err.message || "Failed resolving clip grid metadata.");
      } finally {
        setLoading(false);
      }
    }

    fetchClips();
  }, [supabase]);

  // Forces a clean download pipeline frame without relying on cloud redirection loops
  const handleDownload = async (videoUrl: string, clipId: string) => {
    try {
      setDownloadingId(clipId);
      const response = await fetch(videoUrl);
      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `ai-clip-${clipId}.mp4`;
      document.body.appendChild(link);
      link.click();
      
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      console.error("Asset export transmission failure:", err);
    } finally {
      setDownloadingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
        <p className="text-sm text-neutral-400 font-mono">Aggregating extracted media blocks...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 max-w-md mx-auto mt-12">
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 pt-6">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0" />
            <p className="text-sm font-medium text-destructive">{error}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">AI Generated Clip Workspace</h1>
        <p className="mt-1 text-sm text-neutral-400">Ranked elements filtered by kinetic structural parameters and hook weights.</p>
      </div>

      {clips.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-800 p-16 text-center bg-neutral-950/20 max-w-xl mx-auto mt-8 w-full">
          <VideoOff className="h-10 w-10 mx-auto text-neutral-600 mb-4" />
          <p className="text-sm font-medium text-neutral-400">No output clips resolved.</p>
          <p className="text-xs text-neutral-500 mt-1">Upload a video project to initiate automated feature mining blocks.</p>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {clips.map((clip) => (
            <Card key={clip.id} className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm group overflow-hidden flex flex-col justify-between hover:border-neutral-700 transition-all duration-300 shadow-xl">
              <CardHeader className="p-4 space-y-3">
                {/* Embedded Inline Micro Video Preview Container Frame */}
                <div className="relative aspect-[9/16] w-full rounded-lg overflow-hidden border border-neutral-900 bg-neutral-950">
                  <video 
                    src={clip.video_url} 
                    preload="metadata" 
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    muted
                    playsInline
                    onMouseEnter={(e) => e.currentTarget.play().catch(() => {})}
                    onMouseLeave={(e) => {
                      e.currentTarget.pause();
                      e.currentTarget.currentTime = 0;
                    }}
                  />
                  <div className="absolute top-3 right-3 pointer-events-none">
                    <Badge className="bg-neutral-900/90 text-neutral-300 font-mono text-[10px] uppercase border-neutral-800 backdrop-blur-sm">
                      {((clip.end_time - clip.start_time) || 0).toFixed(0)}s
                    </Badge>
                  </div>
                  <div className="absolute bottom-0 inset-x-0 p-3 bg-gradient-to-t from-neutral-950 to-transparent pointer-events-none">
                    <p className="text-xs font-black uppercase text-white truncate drop-shadow-md">
                      {clip.title || "AI Target Clip"}
                    </p>
                  </div>
                </div>
                <CardTitle className="text-base font-bold tracking-tight text-neutral-200 line-clamp-1 pt-1">
                  {clip.title || "Untitled Extraction"}
                </CardTitle>
              </CardHeader>

              <CardContent className="p-4 pt-0 grid gap-4">
                {/* Scoring Parameters Breakdown Module Matrix */}
                <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                  <div className="rounded-lg bg-neutral-900/60 border border-neutral-900 p-2.5 flex justify-between items-center">
                    <span className="text-neutral-500">Viral</span>
                    <span className="font-bold text-emerald-400">{clip.viral_score}%</span>
                  </div>
                  <div className="rounded-lg bg-neutral-900/60 border border-neutral-900 p-2.5 flex justify-between items-center">
                    <span className="text-neutral-500">Hook</span>
                    <span className="font-bold text-blue-400">{clip.hook_score}%</span>
                  </div>
                  <div className="rounded-lg bg-neutral-900/60 border border-neutral-900 p-2.5 flex justify-between items-center">
                    <span className="text-neutral-500">Emotion</span>
                    <span className="font-bold text-purple-400">{clip.emotion_score}%</span>
                  </div>
                  <div className="rounded-lg bg-neutral-900/60 border border-neutral-900 p-2.5 flex justify-between items-center">
                    <span className="text-neutral-500">Retain</span>
                    <span className="font-bold text-amber-400">{clip.retention_score}%</span>
                  </div>
                </div>

                {/* Operations Execution Block Container */}
                <div className="flex gap-2 pt-2 border-t border-neutral-900">
                  <Button asChild className="flex-1 bg-neutral-900 border border-neutral-800 hover:bg-emerald-500 hover:text-neutral-950 text-neutral-300 font-semibold text-xs transition-colors">
                    <Link href={`/dashboard/editor/${clip.id}`}>
                      <Edit3 className="h-3.5 w-3.5 mr-1.5" /> Edit Workspace
                    </Link>
                  </Button>
                  
                  <Button 
                    variant="outline" 
                    size="icon" 
                    className="border-neutral-800 hover:bg-neutral-900 hover:text-white shrink-0 h-9 w-9"
                    onClick={() => handleDownload(clip.video_url, clip.id)}
                    disabled={downloadingId !== null}
                    title="Download raw media asset"
                  >
                    {downloadingId === clip.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                  </Button>

                  <Button 
                    variant="outline" 
                    size="icon" 
                    className="border-neutral-800 hover:bg-neutral-900 hover:text-white shrink-0 h-9 w-9"
                    title="Generate descriptive dynamic content captions"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </main>
  );
}
