"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Send, Link2, Unlink, CalendarClock, XCircle, RotateCcw, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ProviderCapabilities, PublishingProvider } from "@/lib/publishing/types";

export interface PublishingPostView {
  id: string;
  job_id: string;
  clip_filename: string;
  provider: string;
  preset_id: string | null;
  caption: string;
  hashtags: string[];
  status: string;
  scheduled_at: string | null;
  timezone: string;
  published_at: string | null;
  provider_post_id: string | null;
  attempt_count: number;
  failure_category: string | null;
  failure_reason: string | null;
  created_at: string;
}

export interface ConnectionView {
  provider: string;
  status: string;
  username: string | null;
  connected_at: string | null;
}

const RETRYABLE = new Set(["rate_limited", "provider_error"]);

function formatInZone(iso: string | null, timeZone: string): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone, dateStyle: "medium", timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function PublishingDashboard({
  capabilities,
  connections,
  posts,
  completedJobs,
  timeZones,
}: {
  capabilities: Record<PublishingProvider, ProviderCapabilities>;
  connections: ConnectionView[];
  posts: PublishingPostView[];
  completedJobs: { id: string; label: string }[];
  timeZones: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [messageIsError, setMessageIsError] = useState(false);

  const [jobId, setJobId] = useState(completedJobs[0]?.id ?? "");
  const [clipFilename, setClipFilename] = useState("clip-01.mp4");
  const [provider, setProvider] = useState<PublishingProvider>("youtube");
  const [presetId, setPresetId] = useState("");
  const [caption, setCaption] = useState("");
  const [hashtags, setHashtags] = useState("");
  const [mode, setMode] = useState<"draft" | "publish" | "schedule">("schedule");
  const [scheduledAtLocal, setScheduledAtLocal] = useState("");
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return "UTC";
    }
  });

  function setResult(text: string, isError = false) {
    setMessage(text);
    setMessageIsError(isError);
  }

  async function act(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  }

  async function connect(p: PublishingProvider) {
    await act(`connect:${p}`, async () => {
      const res = await fetch("/api/auth/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: p }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) throw new Error(body.message || "Could not start connection.");
      window.location.href = body.url;
    }).catch((e) => setResult(e instanceof Error ? e.message : "Connection failed.", true));
  }

  async function disconnect(p: string) {
    await act(`disconnect:${p}`, async () => {
      const res = await fetch("/api/auth/oauth/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: p }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || "Could not disconnect.");
      setResult(`${p} disconnected.`);
      router.refresh();
    }).catch((e) => setResult(e instanceof Error ? e.message : "Disconnection failed.", true));
  }

  async function submitPost() {
    await act("create", async () => {
      const res = await fetch("/api/publishing/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId,
          clipFilename,
          provider,
          presetId: presetId || null,
          caption,
          hashtags: hashtags.split(",").map((t) => t.trim()).filter(Boolean),
          mode: mode === "publish" ? "draft" : mode,
          scheduledAtLocal: mode === "schedule" ? scheduledAtLocal : null,
          timezone,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || "Could not create the publish post.");
      const post = body.post;
      if (mode === "publish") {
        const pub = await fetch(`/api/publishing/posts/${post.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "publish" }),
        });
        const pubBody = await pub.json().catch(() => ({}));
        if (!pub.ok) throw new Error(pubBody.message || "Publish failed.");
        setResult(pubBody.message || "Published.");
      } else {
        setResult(body.deduplicated ? "This exact post already exists (deduplicated)." : "Post saved.");
      }
      router.refresh();
    }).catch((e) => setResult(e instanceof Error ? e.message : "Could not create the post.", true));
  }

  async function postAction(post: PublishingPostView, action: "publish" | "cancel" | "retry", confirmUnknown = false) {
    await act(`${action}:${post.id}`, async () => {
      const res = await fetch(`/api/publishing/posts/${post.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, confirmUnknownOutcome: confirmUnknown }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || `Action ${action} failed.`);
      setResult(`Post ${body.status ?? "updated"}.`);
      router.refresh();
    }).catch((e) => setResult(e instanceof Error ? e.message : "Action failed.", true));
  }

  const connectionByProvider = new Map(connections.map((c) => [c.provider, c]));

  return (
    <div className="space-y-6">
      {message && (
        <div className={`flex items-start gap-2 rounded-md border p-3 text-sm ${messageIsError ? "border-red-500/30 bg-red-500/5 text-red-200" : "border-emerald-500/30 bg-emerald-500/5 text-emerald-200"}`}>
          {messageIsError && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{message}</span>
        </div>
      )}

      <Card className="border-neutral-800 bg-neutral-950/40">
        <CardHeader>
          <CardTitle className="text-sm text-neutral-100">Connected accounts</CardTitle>
          <CardDescription className="text-xs">Tokens stay server-side. Public URL ingestion never requires a connection.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {(Object.keys(capabilities) as PublishingProvider[]).map((p) => {
            const caps = capabilities[p];
            const conn = connectionByProvider.get(p);
            const needsReauth = conn?.status === "needs_reauth";
            return (
              <div key={p} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-neutral-800 p-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium capitalize text-neutral-100">{p}</span>
                    {conn ? (
                      <Badge variant={needsReauth ? "destructive" : "secondary"}>{needsReauth ? "Needs reauthorization" : "Connected"}</Badge>
                    ) : (
                      <Badge variant="outline">Not connected</Badge>
                    )}
                    {!caps.publishingSupported && <Badge variant="outline">Publishing unavailable</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-neutral-500">
                    {conn ? `${conn.username ?? "Account"} · connected ${conn.connected_at ? formatInZone(conn.connected_at, "UTC") : ""}` : caps.unavailableReason ?? "Not connected."}
                  </p>
                </div>
                <div className="flex gap-2">
                  {conn ? (
                    <>
                      {needsReauth && caps.oauthConfigured && (
                        <Button size="sm" disabled={busy !== null} onClick={() => connect(p)}>
                          <Link2 className="mr-1 h-3.5 w-3.5" /> Reconnect
                        </Button>
                      )}
                      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => disconnect(p)}>
                        <Unlink className="mr-1 h-3.5 w-3.5" /> Disconnect
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" disabled={!caps.oauthConfigured || busy !== null} onClick={() => connect(p)}>
                      <Link2 className="mr-1 h-3.5 w-3.5" /> Connect
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card className="border-neutral-800 bg-neutral-950/40">
        <CardHeader>
          <CardTitle className="text-sm text-neutral-100">New publish post</CardTitle>
          <CardDescription className="text-xs">Scheduled posts are published by the server cron — closing this tab does not cancel them.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <label className="block text-xs text-neutral-400">Completed job
            <select value={jobId} onChange={(e) => setJobId(e.target.value)} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
              {completedJobs.length === 0 && <option value="">No completed jobs yet</option>}
              {completedJobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}
            </select>
          </label>
          <label className="block text-xs text-neutral-400">Clip filename
            <input value={clipFilename} onChange={(e) => setClipFilename(e.target.value)} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" placeholder="clip-01.mp4" />
          </label>
          <label className="block text-xs text-neutral-400">Provider account
            <select value={provider} onChange={(e) => setProvider(e.target.value as PublishingProvider)} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
              {(Object.keys(capabilities) as PublishingProvider[]).map((p) => (
                <option key={p} value={p} disabled={!capabilities[p].publishingSupported}>
                  {p}{capabilities[p].publishingSupported ? "" : " (publishing unavailable)"}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-neutral-400">Export preset (optional)
            <select value={presetId} onChange={(e) => setPresetId(e.target.value)} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
              <option value="">None</option>
              <option value="tiktok">TikTok · Vertical</option>
              <option value="youtube-shorts">YouTube Shorts</option>
              <option value="instagram-reels">Instagram Reels</option>
              <option value="instagram-feed-square">Instagram Feed · Square</option>
              <option value="youtube-landscape">YouTube · Landscape</option>
            </select>
          </label>
          <label className="block text-xs text-neutral-400 md:col-span-2">Caption
            <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={3} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
          </label>
          <label className="block text-xs text-neutral-400 md:col-span-2">Hashtags (comma separated)
            <input value={hashtags} onChange={(e) => setHashtags(e.target.value)} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" placeholder="clipforge, shorts" />
          </label>
          <div className="flex gap-4 md:col-span-2">
            {(["draft", "publish", "schedule"] as const).map((m) => (
              <label key={m} className="flex items-center gap-1.5 text-xs text-neutral-300">
                <input type="radio" checked={mode === m} onChange={() => setMode(m)} />
                {m === "draft" ? "Save draft" : m === "publish" ? "Publish now" : "Schedule"}
              </label>
            ))}
          </div>
          {mode === "schedule" && (
            <>
              <label className="block text-xs text-neutral-400">Publication time
                <input type="datetime-local" value={scheduledAtLocal} onChange={(e) => setScheduledAtLocal(e.target.value)} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100" />
              </label>
              <label className="block text-xs text-neutral-400">Timezone
                <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100">
                  {timeZones.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                </select>
              </label>
            </>
          )}
          <div className="md:col-span-2">
            <Button disabled={busy !== null || !jobId} onClick={submitPost}>
              <Send className="mr-1 h-4 w-4" /> {mode === "publish" ? "Publish now" : mode === "schedule" ? "Schedule post" : "Save draft"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-neutral-800 bg-neutral-950/40">
        <CardHeader>
          <CardTitle className="text-sm text-neutral-100">Scheduled posts &amp; history</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {posts.length === 0 && <p className="text-sm text-neutral-500">No publish posts yet. Create one above.</p>}
          {posts.map((post) => (
            <div key={post.id} className="rounded-md border border-neutral-800 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium capitalize text-neutral-100">{post.provider}</span>
                  <Badge variant="secondary">{post.status}</Badge>
                  {post.preset_id && <Badge variant="outline">{post.preset_id}</Badge>}
                </div>
                <div className="flex gap-2">
                  {(post.status === "draft" || post.status === "scheduled") && (
                    <Button size="sm" disabled={busy !== null} onClick={() => postAction(post, "publish")}>
                      <Send className="mr-1 h-3.5 w-3.5" /> Publish now
                    </Button>
                  )}
                  {post.status === "failed" && RETRYABLE.has(post.failure_category ?? "") && (
                    <Button size="sm" disabled={busy !== null} onClick={() => postAction(post, "retry")}>
                      <RotateCcw className="mr-1 h-3.5 w-3.5" /> Retry
                    </Button>
                  )}
                  {post.status === "failed" && post.failure_category === "unknown_outcome" && (
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => {
                      if (window.confirm("The provider outcome is uncertain. Only retry if you are sure no post was created.")) {
                        void postAction(post, "retry", true);
                      }
                    }}>
                      <RotateCcw className="mr-1 h-3.5 w-3.5" /> Retry anyway
                    </Button>
                  )}
                  {(post.status === "draft" || post.status === "scheduled" || post.status === "queued") && (
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => postAction(post, "cancel")}>
                      <XCircle className="mr-1 h-3.5 w-3.5" /> Cancel
                    </Button>
                  )}
                </div>
              </div>
              <p className="mt-2 line-clamp-2 text-sm text-neutral-300">{post.caption || "(no caption)"}</p>
              <p className="mt-1 text-xs text-neutral-500">
                {post.clip_filename} · attempts {post.attempt_count}
                {post.scheduled_at && <> · <CalendarClock className="inline h-3 w-3" /> {formatInZone(post.scheduled_at, post.timezone)} ({post.timezone})</>}
                {post.published_at && <> · published {formatInZone(post.published_at, post.timezone)}</>}
                {post.provider_post_id && <> · provider ID {post.provider_post_id}</>}
              </p>
              {post.failure_reason && (
                <p className="mt-1 text-xs text-red-300">Failure ({post.failure_category ?? "uncategorized"}): {post.failure_reason}</p>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
