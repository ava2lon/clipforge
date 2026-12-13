import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { publishingCapabilities } from "@/lib/publishing/providers";
import { supportedTimeZones } from "@/lib/publishing/timezone";
import {
  PublishingDashboard,
  type ConnectionView,
  type PublishingPostView,
} from "@/features/publishing/publishing-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function PublishingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  let connections: ConnectionView[] = [];
  let posts: PublishingPostView[] = [];
  let completedJobs: { id: string; label: string }[] = [];
  let storeError: string | null = null;

  if (user) {
    try {
      const admin = createAdminClient();
      const { data: connRows } = await admin
        .from("oauth_integrations")
        .select("provider, status, provider_username, connected_at")
        .eq("user_id", user.id);
      connections = (connRows ?? []).map((r: any) => ({
        provider: r.provider,
        status: r.status,
        username: r.provider_username ?? null,
        connected_at: r.connected_at ?? null,
      }));

      const { data: postRows, error: postError } = await admin
        .from("publish_posts")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(100);
      if (postError) {
        storeError = "Publishing store is not available yet (apply supabase/migrations/publishing_phase5.sql).";
      } else {
        posts = (postRows ?? []) as PublishingPostView[];
      }

      const { data: projects } = await admin.from("projects").select("id, title").eq("user_id", user.id);
      const projectIds = (projects ?? []).map((p: any) => p.id);
      if (projectIds.length > 0) {
        const { data: jobs } = await admin
          .from("jobs")
          .select("id, project_id, created_at, status")
          .in("project_id", projectIds)
          .limit(50);
        completedJobs = (jobs ?? [])
          .filter((j: any) => String(j.status ?? "").toLowerCase() === "completed")
          .map((j: any) => ({
            id: String(j.id),
            label: `Job ${String(j.id).slice(0, 8)} · ${new Date(j.created_at).toLocaleDateString()}`,
          }));
      }
    } catch {
      storeError = "Publishing store is not available on this deployment.";
    }
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1 px-1">
        <h1 className="font-mono text-xl font-black uppercase tracking-tight text-neutral-100">Publishing</h1>
        <p className="text-xs font-medium text-neutral-400">
          Connect accounts, schedule posts, and manage publication history. Status is only shown as published after the provider confirms it.
        </p>
      </header>
      {storeError && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-200">{storeError}</div>
      )}
      <PublishingDashboard
        capabilities={publishingCapabilities()}
        connections={connections}
        posts={posts}
        completedJobs={completedJobs}
        timeZones={supportedTimeZones()}
      />
    </div>
  );
}
