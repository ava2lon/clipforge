"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Loader2, RefreshCw, Send, Webhook } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EVENT_TYPES } from "@/lib/developer/policy";
import { fetchMyWorkspaces, type WorkspaceSummary } from "@/lib/workspaces/client";

type ApiKeyRow = { id: string; name: string; key_prefix: string; scopes: string[]; workspace_id: string | null; expires_at: string | null; revoked_at: string | null; last_used_at: string | null; created_at: string };
type WebhookRow = { id: string; url: string; description: string | null; events: string[]; workspace_id: string | null; disabled_at: string | null; created_at: string };
type DeliveryRow = { id: string; event_type: string; status: string; attempts: number; last_status_code: number | null; last_error: string | null; created_at: string };
type Usage = { requests_last_7d: number; by_status: Record<string, number> };

const selectClass = "w-full rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500";

async function fetchJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
  const payload: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload?.error?.message ?? payload?.error ?? `Request failed (${res.status}).`);
  return payload;
}

export function DeveloperDashboard() {
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [freshSecret, setFreshSecret] = useState<{ label: string; value: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const [keyName, setKeyName] = useState("");
  const [keyScope, setKeyScope] = useState<"read" | "execute">("execute");
  const [keyWorkspace, setKeyWorkspace] = useState("");
  const [hookUrl, setHookUrl] = useState("");
  const [hookEvents, setHookEvents] = useState<string[]>([...EVENT_TYPES]);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [k, w, d, u] = await Promise.all([
        fetchJson("/api/studio/developer/keys"),
        fetchJson("/api/studio/developer/webhooks"),
        fetchJson("/api/studio/developer/deliveries"),
        fetchJson("/api/studio/developer/usage"),
      ]);
      setKeys(k.keys ?? []); setWebhooks(w.webhooks ?? []); setDeliveries(d.deliveries ?? []); setUsage(u);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load developer resources.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    fetchMyWorkspaces().then((r) => setWorkspaces(r.workspaces ?? [])).catch(() => setWorkspaces([]));
  }, []);

  async function act(label: string, fn: () => Promise<void>) {
    setBusy(label); setError(null); setNotice(null);
    try { await fn(); }
    catch (err) { setError(err instanceof Error ? err.message : "Action failed."); }
    finally { setBusy(null); }
  }

  async function copySecret() {
    if (!freshSecret) return;
    try { await navigator.clipboard.writeText(freshSecret.value); setCopied(true); }
    catch { setCopied(false); }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <header>
        <h1 className="text-xl font-semibold text-neutral-50">Developer Platform</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Programmatic access to ClipForge via <code className="text-emerald-300">/api/v1</code>. Keys are hash-only at rest, scoped to you and optionally a workspace, and share your processing quota. Secrets are shown once — store them in your own vault.
        </p>
      </header>

      {error ? <div className="rounded-lg border border-red-900 bg-red-950/40 px-4 py-3 text-sm text-red-200" role="alert">{error}</div> : null}
      {notice ? <div className="rounded-lg border border-emerald-900 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200">{notice}</div> : null}

      {freshSecret ? (
        <Card className="border-amber-800 bg-amber-950/30">
          <CardHeader>
            <CardTitle className="text-sm text-amber-200">{freshSecret.label} — copy it now</CardTitle>
            <CardDescription className="text-amber-200/70">Shown once. It cannot be retrieved again; closing this panel discards it from the page.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-neutral-950 px-3 py-2 font-mono text-xs text-amber-100">{freshSecret.value}</code>
            <Button type="button" size="sm" variant="outline" onClick={copySecret}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy"}</Button>
            <Button type="button" size="sm" onClick={() => { setFreshSecret(null); setCopied(false); }}>Done</Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm"><KeyRound className="h-4 w-4" /> API keys</CardTitle>
          <CardDescription>Read keys can only GET. Execute keys can submit jobs, render, publish and manage webhooks. Revocation is immediate.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="grid gap-3 sm:grid-cols-[1fr_160px_180px_auto]" onSubmit={(e) => { e.preventDefault(); void act("create-key", async () => {
            const res = await fetchJson("/api/studio/developer/keys", { method: "POST", body: JSON.stringify({ name: keyName, scopes: [keyScope], workspace_id: keyWorkspace || null }) });
            setFreshSecret({ label: `API key "${keyName}"`, value: String(res.secret) });
            setKeyName(""); setNotice("API key created. Copy the secret now — it is shown only once.");
            await reload();
          }); }}>
            <div><Label htmlFor="key-name">Name</Label><Input id="key-name" value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Production automation" required /></div>
            <div><Label htmlFor="key-scope">Permission</Label>
              <select id="key-scope" className={selectClass} value={keyScope} onChange={(e) => setKeyScope(e.target.value as "read" | "execute")}>
                <option value="read">read (GET only)</option><option value="execute">execute (read + actions)</option>
              </select></div>
            <div><Label htmlFor="key-ws">Workspace (optional)</Label>
              <select id="key-ws" className={selectClass} value={keyWorkspace} onChange={(e) => setKeyWorkspace(e.target.value)}>
                <option value="">Personal (only me)</option>
                {workspaces.map((w) => <option key={w.workspace_id} value={w.workspace_id}>{w.name}</option>)}
              </select></div>
            <div className="flex items-end"><Button type="submit" disabled={busy === "create-key" || !keyName.trim()}>{busy === "create-key" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Create key</Button></div>
          </form>

          {loading ? <p className="flex items-center gap-2 text-sm text-neutral-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading keys…</p>
            : keys.length === 0 ? <p className="text-sm text-neutral-400">No API keys yet. Create one to call <code>/api/v1</code> from your automation.</p>
            : (
              <div className="overflow-x-auto"><table className="w-full text-left text-xs text-neutral-300">
                <thead><tr className="border-b border-neutral-800 text-neutral-500"><th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Prefix</th><th className="py-2 pr-3">Scopes</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Last used</th><th className="py-2">Actions</th></tr></thead>
                <tbody>{keys.map((k) => (
                  <tr key={k.id} className="border-b border-neutral-900">
                    <td className="py-2 pr-3 text-neutral-100">{k.name}</td>
                    <td className="py-2 pr-3 font-mono">{k.key_prefix}…</td>
                    <td className="py-2 pr-3">{k.scopes.join(", ")}</td>
                    <td className="py-2 pr-3">{k.revoked_at ? <span className="text-red-300">revoked</span> : k.expires_at && new Date(k.expires_at).getTime() <= Date.now() ? <span className="text-red-300">expired</span> : <span className="text-emerald-300">active</span>}</td>
                    <td className="py-2 pr-3">{k.last_used_at ? new Date(k.last_used_at).toLocaleString() : "never"}</td>
                    <td className="py-2">
                      {!k.revoked_at ? (
                        <span className="flex gap-2">
                          <Button type="button" size="sm" variant="outline" disabled={busy === `rotate-${k.id}`} onClick={() => void act(`rotate-${k.id}`, async () => {
                            const res = await fetchJson(`/api/studio/developer/keys/${k.id}`, { method: "POST", body: JSON.stringify({ action: "rotate" }) });
                            setFreshSecret({ label: `Rotated key "${k.name}"`, value: String(res.secret) });
                            setNotice("Key rotated: the old secret was revoked immediately.");
                            await reload();
                          })}>Rotate</Button>
                          <Button type="button" size="sm" variant="outline" disabled={busy === `revoke-${k.id}`} onClick={() => void act(`revoke-${k.id}`, async () => {
                            await fetchJson(`/api/studio/developer/keys/${k.id}`, { method: "DELETE" });
                            setNotice(`Key "${k.name}" revoked.`);
                            await reload();
                          })}>Revoke</Button>
                        </span>
                      ) : <span className="text-neutral-500">—</span>}
                    </td>
                  </tr>))}
                </tbody>
              </table></div>
            )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm"><Webhook className="h-4 w-4" /> Webhooks</CardTitle>
          <CardDescription>Signed, at-least-once delivery (dedupe on event id). Endpoints must be public HTTPS. Delivery runs asynchronously via the webhook worker.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void act("create-hook", async () => {
            const res = await fetchJson("/api/studio/developer/webhooks", { method: "POST", body: JSON.stringify({ url: hookUrl, events: hookEvents }) });
            setFreshSecret({ label: "Webhook signing secret", value: String(res.secret) });
            setHookUrl(""); setNotice("Webhook endpoint created. Save the signing secret now.");
            await reload();
          }); }}>
            <div><Label htmlFor="hook-url">Endpoint URL</Label><Input id="hook-url" type="url" value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} placeholder="https://your-automation.example/clipforge" required /></div>
            <fieldset>
              <legend className="mb-2 text-xs font-medium text-neutral-300">Events</legend>
              <div className="flex flex-wrap gap-2">
                {EVENT_TYPES.map((t) => (
                  <label key={t} className="flex items-center gap-1.5 rounded border border-neutral-800 px-2 py-1 text-[11px] text-neutral-300">
                    <input type="checkbox" checked={hookEvents.includes(t)} onChange={(e) => setHookEvents((prev) => e.target.checked ? [...prev, t] : prev.filter((x) => x !== t))} /> {t}
                  </label>
                ))}
              </div>
            </fieldset>
            <Button type="submit" disabled={busy === "create-hook" || !hookUrl.trim()}>{busy === "create-hook" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Create webhook</Button>
          </form>

          {webhooks.length === 0 ? <p className="text-sm text-neutral-400">No webhook endpoints yet.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-left text-xs text-neutral-300">
              <thead><tr className="border-b border-neutral-800 text-neutral-500"><th className="py-2 pr-3">URL</th><th className="py-2 pr-3">Events</th><th className="py-2 pr-3">Status</th><th className="py-2">Actions</th></tr></thead>
              <tbody>{webhooks.map((w) => (
                <tr key={w.id} className="border-b border-neutral-900">
                  <td className="py-2 pr-3 font-mono text-neutral-100">{w.url}</td>
                  <td className="py-2 pr-3">{w.events.length ? w.events.join(", ") : "all"}</td>
                  <td className="py-2 pr-3">{w.disabled_at ? <span className="text-red-300">disabled</span> : <span className="text-emerald-300">active</span>}</td>
                  <td className="py-2">
                    {!w.disabled_at ? (
                      <span className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="outline" disabled={busy === `test-${w.id}`} onClick={() => void act(`test-${w.id}`, async () => {
                          await fetchJson(`/api/studio/developer/webhooks/${w.id}`, { method: "POST", body: JSON.stringify({ action: "test" }) });
                          setNotice("Test event queued. It is delivered asynchronously — check the delivery log below.");
                          await reload();
                        })}><Send className="h-3.5 w-3.5" /> Test</Button>
                        <Button type="button" size="sm" variant="outline" disabled={busy === `rot-${w.id}`} onClick={() => void act(`rot-${w.id}`, async () => {
                          const res = await fetchJson(`/api/studio/developer/webhooks/${w.id}`, { method: "POST", body: JSON.stringify({ action: "rotate_secret" }) });
                          setFreshSecret({ label: "New webhook signing secret", value: String(res.secret) });
                          setNotice("Secret rotated. The previous secret remains verifiable for 24 hours.");
                          await reload();
                        })}>Rotate secret</Button>
                        <Button type="button" size="sm" variant="outline" disabled={busy === `dis-${w.id}`} onClick={() => void act(`dis-${w.id}`, async () => {
                          await fetchJson(`/api/studio/developer/webhooks/${w.id}`, { method: "DELETE" });
                          setNotice("Webhook endpoint disabled.");
                          await reload();
                        })}>Disable</Button>
                      </span>
                    ) : <span className="text-neutral-500">—</span>}
                  </td>
                </tr>))}
              </tbody>
            </table></div>
          )}

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-400">Recent deliveries</h3>
            {deliveries.length === 0 ? <p className="text-sm text-neutral-400">No deliveries yet. Send a test event above.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-left text-xs text-neutral-300">
                <thead><tr className="border-b border-neutral-800 text-neutral-500"><th className="py-2 pr-3">Event</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Attempts</th><th className="py-2 pr-3">Last result</th><th className="py-2">Action</th></tr></thead>
                <tbody>{deliveries.map((d) => (
                  <tr key={d.id} className="border-b border-neutral-900">
                    <td className="py-2 pr-3 font-mono">{d.event_type}</td>
                    <td className="py-2 pr-3">{d.status}</td>
                    <td className="py-2 pr-3">{d.attempts}</td>
                    <td className="py-2 pr-3">{d.last_status_code ?? "—"}{d.last_error ? ` · ${d.last_error}` : ""}</td>
                    <td className="py-2">{d.status !== "succeeded" ? (
                      <Button type="button" size="sm" variant="outline" disabled={busy === `red-${d.id}`} onClick={() => void act(`red-${d.id}`, async () => {
                        await fetchJson(`/api/studio/developer/deliveries/${d.id}/redeliver`, { method: "POST", body: "{}" });
                        setNotice("Redelivery queued (attempt budget reset).");
                        await reload();
                      })}>Redeliver</Button>
                    ) : <span className="text-neutral-500">—</span>}</td>
                  </tr>))}
                </tbody>
              </table></div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Usage (last 7 days)</CardTitle>
          <CardDescription>API requests by this account. Processing minutes are billed against your ClipForge allocation at job submission, shared across all your keys.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-4 text-sm text-neutral-300">
          <span><strong className="text-neutral-50">{usage?.requests_last_7d ?? 0}</strong> requests</span>
          {usage ? Object.entries(usage.by_status).map(([s, n]) => <span key={s}>{s}: {n}</span>) : null}
          <Button type="button" size="sm" variant="outline" onClick={() => void reload()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Quickstart</CardTitle>
          <CardDescription>Interactive reference: <code className="text-emerald-300">GET /api/v1/openapi.json</code>. Full guide in the repository <code>DEVELOPER_API.md</code>.</CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded-lg bg-neutral-950 p-4 font-mono text-[11px] leading-relaxed text-neutral-300">{`# 1. Create a project
curl -X POST $BASE/projects -H "Authorization: Bearer $KEY" \\
  -H "Content-Type: application/json" -d '{"title":"Launch clips"}'

# 2. Submit a job from a public video URL (idempotent)
curl -X POST $BASE/jobs -H "Authorization: Bearer $KEY" \\
  -H "Idempotency-Key: launch-001" -H "Content-Type: application/json" \\
  -d '{"project_id":"<uuid>","media_url":"https://example.com/video.mp4"}'

# 3. Poll (or wait for the job.completed webhook)
curl $BASE/jobs/<job-uuid> -H "Authorization: Bearer $KEY"
curl $BASE/jobs/<job-uuid>/clips -H "Authorization: Bearer $KEY"`}</pre>
        </CardContent>
      </Card>
    </div>
  );
}
