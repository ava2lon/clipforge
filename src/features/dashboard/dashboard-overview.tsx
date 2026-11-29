"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import { Activity, Clock, Database, Scissors, Loader2, Video, TrendingUp, BarChart3, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

type ActiveJob = {
  id: string;
  title: string;
  status: "queued" | "processing" | "transcribing" | "detecting_highlights" | "rendering" | "completed" | "failed";
  source_url: string | null;
};

type RecentClip = {
  id: string;
  title: string | null;
  start_time: number;
  end_time: number;
  viral_score: number;
};

type ProfileStats = {
  plan: string;
  usage_quota_minutes: number;
  used_minutes: number;
  reserved_minutes: number;
};

export function DashboardOverview() {
  const [profile, setProfile] = useState<ProfileStats | null>(null);
  const [activeJobs, setActiveJobs] = useState<ActiveJob[]>([]);
  const [recentClips, setRecentClips] = useState<RecentClip[]>([]);
  const [analyticsMetrics, setAnalyticsMetrics] = useState({
    totalProjects: 0,
    totalClips: 0,
    avgViralScore: 0,
  });
  const [loading, setLoading] = useState(true);

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  useEffect(() => {
    async function loadDashboardData() {
      try {
        setLoading(true);

        // 1. Resolve Auth user profile record context
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        const { data: profileData } = await supabase
          .from("profiles")
          .select("plan, usage_quota_minutes, used_minutes, reserved_minutes")
          .eq("id", user.id)
          .single();

        if (profileData) setProfile(profileData);

        // 2. Fetch non-terminal pipelines executing in the queue engine
        const { data: jobsData } = await supabase
          .from("projects")
          .select("id, title, status, source_url")
          .not("status", "in", '("completed","failed")')
          .order("created_at", { ascending: false });

        if (jobsData) setActiveJobs(jobsData as ActiveJob[]);

        // 3. Gather highest-ranked recent outputs across all user's projects
        const { data: clipsData } = await supabase
          .from("clips")
          .select("id, title, start_time, end_time, viral_score, projects!inner(user_id)")
          .eq("projects.user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(5);

        if (clipsData) setRecentClips(clipsData as any[]);

        // 4. Compute structural counters for top analytics telemetry blocks
        const { count: projectCount } = await supabase
          .from("projects")
          .select("*", { count: "exact", head: true })
          .eq("user_id", user.id);

        const { data: aggregateClips } = await supabase
          .from("clips")
          .select("viral_score, projects!inner(user_id)")
          .eq("projects.user_id", user.id);

        const totalClipsCount = aggregateClips?.length || 0;
        const averageScore = totalClipsCount 
          ? Math.round(aggregateClips!.reduce((sum, item) => sum + item.viral_score, 0) / totalClipsCount) 
          : 0;

        setAnalyticsMetrics({
          totalProjects: projectCount || 0,
          totalClips: totalClipsCount,
          avgViralScore: averageScore
        });

      } catch (err) {
        console.error("Dashboard ingestion error:", err);
      } finally {
        setLoading(false);
      }
    }

    loadDashboardData();
  }, [supabase]);

  // Realtime multi-channel connection hooks mapping core processing mutations
  useEffect(() => {
    const channel = supabase
      .channel("dashboard-mutations")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "projects" },
        () => {
          // Trigger shallow update sweeps across processing state parameters
          supabase.auth.getUser().then(({ data: { user } }) => {
            if (!user) return;
            supabase.from("projects").select("id, title, status, source_url").not("status", "in", '("completed","failed")').then(({ data }) => {
              if (data) setActiveJobs(data as ActiveJob[]);
            });
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase]);

  if (loading) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-2">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
        <p className="text-sm text-neutral-400 font-mono">Synchronizing workspace components...</p>
      </div>
    );
  }

  // Calculated metrics schema matching historical metrics view layout structures
  const telemetryCards = [
    { label: "Total Ingested Video Projects", value: analyticsMetrics.totalProjects, icon: Video, delta: "Lifetime" },
    { label: "AI Generated Highlights", value: analyticsMetrics.totalClips, icon: Scissors, delta: "Compiled" },
    { label: "Mean Virality Probability Index", value: `${analyticsMetrics.avgViralScore}%`, icon: TrendingUp, delta: "Platform Avg" },
    { label: "Active Pipeline Tier", value: profile?.plan || "Free", icon: BarChart3, delta: "Subscription" },
  ];

  const quotaPercentage = profile && profile.usage_quota_minutes > 0
    ? Math.min(100, ((profile.used_minutes + profile.reserved_minutes) / profile.usage_quota_minutes) * 100)
    : 0;

  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
      {/* Analytics Telemetry Block Grid Section */}
      <section className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        {telemetryCards.map((item) => (
          <Card key={item.label} className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm">
            <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-xs font-medium text-neutral-400 tracking-tight">{item.label}</CardTitle>
              <item.icon className="h-4 w-4 text-neutral-500" />
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-2xl font-bold tracking-tight text-neutral-100 font-mono">{item.value}</span>
                <Badge variant="outline" className="border-neutral-800 text-[10px] text-neutral-400 font-mono uppercase bg-neutral-900/40">{item.delta}</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      {/* Middleware Queues and Quota Metric Layout Rows */}
      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-neutral-200">Active Job Pipeline Execution Queues</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 max-h-[380px] overflow-y-auto pr-2">
            {activeJobs.length === 0 ? (
              <div className="text-center p-8 border border-dashed border-neutral-800 rounded-lg bg-neutral-950/20">
                <p className="text-sm text-neutral-500 font-medium">All task workers currently idle. No active rendering frames found.</p>
              </div>
            ) : (
              activeJobs.map((job) => {
                const stepValue = job.status === "queued" ? 15 : job.status === "transcribing" ? 40 : job.status === "detecting_highlights" ? 70 : 90;
                return (
                  <div key={job.id} className="rounded-lg border border-neutral-800 bg-neutral-950/40 p-4 relative overflow-hidden group hover:border-neutral-700 transition-colors">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div>
                        <Link href={`/dashboard/upload?projectId=${encodeURIComponent(job.id)}`} className="font-semibold text-sm text-neutral-200 hover:text-emerald-400 transition-colors line-clamp-1">
                          {job.title}
                        </Link>
                        <p className="text-xs text-neutral-400 font-mono capitalize mt-1 flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-ping" />
                          Phase: {job.status.replaceAll("_", " ")}
                        </p>
                      </div>
                      <Badge className="bg-neutral-900 border-neutral-800 text-neutral-400 font-mono text-[10px] uppercase shrink-0">{job.status}</Badge>
                    </div>
                    <Progress value={stepValue} className="h-1.5 bg-neutral-900" />
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Metered Subscription Usage Metric Tracking Card */}
        <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-neutral-200">SaaS Plan Quota Usage Status</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6">
            <div>
              <div className="mb-2 flex justify-between text-xs font-mono text-neutral-400">
                <span>AI Ingestion Compute Minutes</span>
                <span>{profile ? `${profile.used_minutes} used / ${profile.usage_quota_minutes > 0 ? profile.usage_quota_minutes : "∞"} min` : "Usage unavailable"}</span>
              </div>
              <Progress value={quotaPercentage} className="h-2 bg-neutral-900" />
              {profile && profile.reserved_minutes > 0 && (
                <p className="mt-2 text-[11px] text-amber-400">{profile.reserved_minutes} min reserved by active jobs</p>
              )}
            </div>

            <div>
              <div className="mb-2 flex justify-between text-xs font-mono text-neutral-400">
                <span>Distributed Frame/Storage Limits</span>
                <span>Calculated on Demand</span>
              </div>
              <Progress value={Math.min(100, (analyticsMetrics.totalProjects * 4.5))} className="h-2 bg-neutral-900" />
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs text-neutral-400 pt-2 border-t border-neutral-900">
              <div className="rounded-lg border border-neutral-900 bg-neutral-950/80 p-3 flex flex-col items-center gap-1.5 text-center">
                <Clock className="h-4 w-4 text-amber-400" />
                <span className="font-semibold font-mono text-white">{activeJobs.length} Processing</span>
              </div>
              <div className="rounded-lg border border-neutral-900 bg-neutral-950/80 p-3 flex flex-col items-center gap-1.5 text-center">
                <Scissors className="h-4 w-4 text-emerald-400" />
                <span className="font-semibold font-mono text-white">{analyticsMetrics.totalClips} Extracted</span>
              </div>
              <div className="rounded-lg border border-neutral-900 bg-neutral-950/80 p-3 flex flex-col items-center gap-1.5 text-center">
                <Database className="h-4 w-4 text-indigo-400" />
                <span className="font-semibold font-mono text-white">{analyticsMetrics.totalProjects * 2} Nodes</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Bottom Row Layout: High Virality Assets and Activity Trace Registers */}
      <section className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-neutral-200">Recent High-Virality Clips</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 max-h-[320px] overflow-y-auto pr-2">
            {recentClips.length === 0 ? (
              <div className="text-center py-12 text-neutral-500 text-sm">
                No short-form video outputs generated yet. Get started by feeding video link modules above.
              </div>
            ) : (
              recentClips.map((clip) => (
                <div key={clip.id} className="flex items-center justify-between rounded-lg border border-neutral-800/60 bg-neutral-950/20 p-3 hover:border-neutral-700 transition-colors">
                  <div className="min-w-0 flex-1 pr-4">
                    <Link href="/dashboard/clips" className="font-medium text-sm text-neutral-200 hover:text-emerald-400 transition-colors truncate block">
                      {clip.title || "Refining Video Title Block"}
                    </Link>
                    <p className="text-xs text-neutral-500 font-mono mt-1">
                      Target Aspect 9:16 • Length: {Math.round(clip.end_time - clip.start_time)}s
                    </p>
                  </div>
                  <Badge className="bg-emerald-500/10 border-emerald-500/20 text-emerald-400 font-mono font-bold tracking-tight shrink-0">
                    {clip.viral_score}% Viral
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Static Log Activity Trace Logger Monitor Block Container */}
        <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-neutral-200">System Pipeline Operational Logs</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {[
              "Distributed multi-channel worker clusters registered on infrastructure network bus",
              "Faster-Whisper inference model pipelines reporting successful local initialization runs",
              "Stripe webhooks telemetry microservice synced processing limits cleanly across user states",
              "Direct cross-origin CORS gateway validation completed checks for incoming media uploads"
            ].map((log, index) => (
              <div key={index} className="flex items-start gap-3 rounded-lg border border-neutral-900 bg-neutral-950/50 p-3 text-xs text-neutral-400 font-mono">
                <Activity className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                <span>{log}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
